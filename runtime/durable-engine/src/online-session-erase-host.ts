import type { Database, SQLQueryBindings } from "bun:sqlite";
import { apply } from "@earendil-works/chord/delta";
import type { ChatBranchRecord } from "../../src/db/types.js";
import { eraseSdkRows, planSdkErasure, type EraseIds, type SdkErasePlan } from "./online-session-erase-sdk.js";

const write = (db: Database, sql: string, ...args: SQLQueryBindings[]) => db.query(sql).run(...args);

interface Route { chatJid: string; branchId: string; conversationId: number; sessionId: string }
interface RouteDocument { version: 1; domain: string; bindings: Route[] }
interface RoutePlan { id: number; value: RouteDocument; sdk?: SdkErasePlan }

const site = (db: Database, table: string) => !!db.query("SELECT 1 FROM sqlite_schema WHERE type='table' AND name=?").get(table);

export function archivedEraseTarget(db: Database, chat: string): ChatBranchRecord {
  const branch = db.query<ChatBranchRecord, [string]>(`SELECT branch_id,chat_jid,root_chat_jid,parent_branch_id,agent_name,
    NULL AS display_name,created_at,updated_at,archived_at FROM chat_branches WHERE chat_jid=?`).get(chat);
  if (!branch?.archived_at || chat === "web:default" || !chat.startsWith("web:")) throw Error("Select an archived, inactive session to delete");
  return branch;
}

function routeDocument(db: Database, domain: string): { id: number; value: RouteDocument } {
  const docs = db.query<{ id: number }, []>(`SELECT id FROM documents WHERE owner_id=1 AND scope_kind='conversation'
    AND kind='"app.application-conversations"' AND retired_at IS NULL`).all();
  if (docs.length !== 1) throw Error("Native routing document unavailable");
  const { id } = docs[0]!;
  const revisions = db.query<{ kind: string; version: number; content: string }, [number]>(
    "SELECT kind,version,content FROM document_revisions WHERE document_id=? ORDER BY seq").all(id);
  let value: RouteDocument | undefined;
  for (const revision of revisions) {
    if (revision.version !== 1) throw Error("Unsupported native routing document version");
    const content = JSON.parse(revision.content);
    if (revision.kind === "base") value = content;
    else if (revision.kind === "delta" && value) value = apply(value, content);
    else throw Error("Invalid native routing document");
  }
  if (!value || value.version !== 1 || value.domain !== domain || !Array.isArray(value.bindings)) throw Error("Native routing identity changed");
  return { id, value };
}

export function planHostErasure(db: Database, branch: ChatBranchRecord, domain: string, route: Route | undefined): RoutePlan {
  const current = archivedEraseTarget(db, branch.chat_jid);
  if (current.branch_id !== branch.branch_id || current.archived_at !== branch.archived_at ||
      current.parent_branch_id !== branch.parent_branch_id || current.root_chat_jid !== branch.root_chat_jid) throw Error("Archived session selection changed");
  const { chat_jid: chat, branch_id: branchId } = branch;
  const { id, value } = routeDocument(db, domain);
  const selected = value.bindings.filter(b => b.chatJid === chat || b.branchId === branchId);
  if (route ? (selected.length !== 1 || selected[0]!.chatJid !== route.chatJid || selected[0]!.branchId !== route.branchId ||
    selected[0]!.conversationId !== route.conversationId || selected[0]!.sessionId !== route.sessionId) : selected.length !== 0) {
    throw Error("Exact native erasure route changed");
  }
  if (route) {
    const anchors = db.query<{ kind: string; version: number; content: string }, [number]>(`SELECT r.kind,r.version,r.content FROM documents d
      JOIN document_revisions r ON r.document_id=d.id WHERE d.scope_kind='conversation' AND d.owner_id=?
      AND d.kind='"app.application-identity"' AND d.retired_at IS NULL`).all(route.conversationId);
    if (anchors.length !== 1 || anchors[0]!.kind !== "base" || anchors[0]!.version !== 1 ||
        anchors[0]!.content !== JSON.stringify({ domain, chatJid: chat, branchId, sessionId: route.sessionId })) {
      throw Error("Archived session identity anchor changed");
    }
  }
  if (site(db, "users") && db.query("SELECT 1 FROM users WHERE home_chat_jid=? LIMIT 1").get(chat)) throw Error("A protected home session cannot be deleted");
  if (db.query(`SELECT 1 FROM service_effect_s01_chats WHERE chat_jid=?1 AND active_operation_id IS NOT NULL
    UNION ALL SELECT 1 FROM service_effect_s01_operations WHERE chat_jid=?1 AND phase<>'terminal'
    UNION ALL SELECT 1 FROM service_effect_s01_sources WHERE chat_jid=?1 AND state NOT IN ('consumed','disposed')
    UNION ALL SELECT 1 FROM service_effect_s01_queued_inputs WHERE chat_jid=?1 AND state NOT IN ('consumed','disposed') LIMIT 1`).get(chat)) {
    throw Error("Selected session has pending or running work");
  }
  if (site(db, "chat_cursors") && db.query("SELECT 1 FROM chat_cursors WHERE chat_jid=? AND queued_followups_json IS NOT NULL AND queued_followups_json NOT IN ('[]','null')").get(chat)) {
    throw Error("Selected session has deferred follow-up work");
  }
  const targetIds = new Set<number>(route ? [route.conversationId] : []);
  const bindingTables = ["piclaw_durable_bindings_v1", "piclaw_durable_intent_bindings_v1"].filter(table => site(db, table));
  for (const table of bindingTables) {
    for (const row of db.query<{ conversation_id: number; chat_jid: string; branch_id: string; domain: string; incarnation: string }, [string, string]>(
      `SELECT DISTINCT conversation_id,chat_jid,branch_id,domain,incarnation FROM ${table} WHERE chat_jid=? OR branch_id=?`).all(chat, branchId)) {
      if (!route || row.chat_jid !== chat || row.branch_id !== branchId || row.domain !== domain || row.incarnation !== domain) {
        throw Error("Conflicting historical erasure route");
      }
      targetIds.add(row.conversation_id);
    }
  }
  const sdk = targetIds.size ? planSdkErasure(db, [...targetIds]) : undefined;
  if (sdk) {
    if (value.bindings.some(b => b.chatJid !== chat && sdk.ids.conversationIds.includes(b.conversationId))) throw Error("Erasure scope also owns another session route");
    const ids = JSON.stringify(sdk.ids.conversationIds);
    for (const table of bindingTables) {
      if (db.query(`SELECT 1 FROM ${table} WHERE conversation_id IN (SELECT value FROM json_each(?))
        AND (chat_jid<>? OR branch_id<>?) LIMIT 1`).get(ids, chat, branchId)) {
        throw Error("Another session still owns a historical binding in the erasure scope");
      }
    }
  }
  return { id, value: { ...value, bindings: value.bindings.filter(b => b.chatJid !== chat) }, sdk };
}

export function hostErasureIds(plan: RoutePlan): EraseIds {
  if (!plan.sdk) return { conversationIds: [], taskIds: [], submissionIds: [], documentIds: [] };
  const ids = plan.sdk.ids;
  return { ...ids, documentIds: [...ids.documentIds, plan.id] };
}

function eraseScheduledRows(db: Database, chat: string): void {
  if (!site(db, "service_effect_s07_tasks")) return;
  const tasks = `SELECT DISTINCT task_id FROM service_effect_s07_task_revisions WHERE json_extract(snapshot_json,'$.chatJid')=?1`;
  if (db.query(`SELECT 1 FROM service_effect_s07_task_revisions WHERE task_id IN (${tasks})
    AND json_extract(snapshot_json,'$.chatJid') IS NOT ?1 LIMIT 1`).get(chat)) throw Error("A retained session shares scheduled task history");
  const runs = `SELECT run_id FROM service_effect_s07_occurrences WHERE task_id IN (${tasks})`;
  if (db.query(`SELECT 1 FROM service_effect_s07_occurrences WHERE run_id IN (${runs}) AND state IN ('claimed','source_bound') LIMIT 1`).get(chat)) {
    throw Error("Selected session has a live scheduled run");
  }
  for (const name of ["outbox_links", "decisions", "abandonments", "next_decisions", "run_logs", "source_bindings", "lease_renewals", "leases", "occurrences"]) {
    write(db, `DELETE FROM service_effect_s07_${name} WHERE run_id IN (${runs})`, chat);
  }
  write(db, `DELETE FROM service_effect_s07_tombstones WHERE task_id IN (${tasks})`, chat);
  const ids = db.query<{ task_id: string }, [string]>(tasks).all(chat);
  for (const { task_id } of ids) {
    if (site(db, "host_scheduled_task_definitions")) write(db, "DELETE FROM host_scheduled_task_definitions WHERE task_id=?", task_id);
    write(db, "DELETE FROM service_effect_s07_task_revisions WHERE task_id=?", task_id);
    write(db, "DELETE FROM service_effect_s07_tasks WHERE task_id=?", task_id);
  }
}

export function eraseHostRows(db: Database, branch: ChatBranchRecord, plan: RoutePlan): void {
  if (!db.inTransaction) throw Error("Host erasure requires its writer transaction");
  const { chat_jid: chat, branch_id: branchId, parent_branch_id: parent } = branch;
  const ownership = site(db, "session_roots") ? db.query<{ owner_user_id: string; created_at: string }, [string]>(
    "SELECT owner_user_id,created_at FROM session_roots WHERE root_branch_id=?").get(branchId) : null;
  if (plan.sdk) {
    // The route document is latest-only, with an initial fork policy. A new
    // base replaces all its old revisions so they cannot retain the old binding.
    const seq = db.query<{ next_seq: number }, []>("SELECT next_seq FROM durable_metadata WHERE singleton=1").get()?.next_seq;
    if (seq === undefined || !Number.isSafeInteger(seq + 1)) throw Error("SDK sequence unavailable");
    write(db, "UPDATE durable_metadata SET next_seq=? WHERE singleton=1", seq + 1);
    write(db, "DELETE FROM document_revisions WHERE document_id=?", plan.id);
    write(db, "INSERT INTO document_revisions(document_id,seq,kind,version,content) VALUES (?,?,'base',1,?)", plan.id, seq, JSON.stringify(plan.value));
    eraseSdkRows(db, plan.sdk, seq);
  }

  const operations = "SELECT operation_id FROM service_effect_s01_operations WHERE chat_jid=?1";
  const outbox = site(db, "service_effect_s05_outbox") ? db.query<{ outbox_id: string; state: string; retry_at: string | null }, [string]>(
    `SELECT outbox_id,state,retry_at FROM service_effect_s05_outbox WHERE operation_id IN (${operations})`).all(chat) : [];
  if (outbox.some(row => row.state === "pending" || row.state === "started" || row.state === "unknown" || row.retry_at !== null)) {
    throw Error("Selected session has unfinished delivery work");
  }
  eraseScheduledRows(db, chat);
  if (site(db, "service_effect_timeline_writes")) write(db, "DELETE FROM service_effect_timeline_writes WHERE chat_jid=?", chat);
  if (site(db, "service_effect_operation_media")) write(db, `DELETE FROM service_effect_operation_media WHERE operation_id IN
    (SELECT operation_id FROM service_effect_s01_operations WHERE chat_jid=?)`, chat);
  if (site(db, "service_effect_s02_commit_outbox")) write(db, `DELETE FROM service_effect_s02_commit_outbox WHERE operation_id IN
    (SELECT operation_id FROM service_effect_s02_commits WHERE chat_jid=?)`, chat);
  if (site(db, "service_effect_s02_commits")) write(db, "DELETE FROM service_effect_s02_commits WHERE chat_jid=?", chat);
  for (const { outbox_id } of outbox) {
    if (["service_effect_s02_commit_outbox", "service_effect_s07_outbox_links"].some(table =>
      site(db, table) && db.query(`SELECT 1 FROM ${table} WHERE outbox_id=?`).get(outbox_id))) continue;
    for (const table of ["service_effect_outbox_media_refs", ...["leases", "outcomes", "resolutions", "decisions", "outbox"].map(name => `service_effect_s05_${name}`)]) {
      if (site(db, table)) write(db, `DELETE FROM ${table} WHERE outbox_id=?`, outbox_id);
    }
  }
  write(db, `DELETE FROM service_effect_s01_decisions WHERE json_extract(result_json,'$.chatJid')=?1
    OR json_extract(result_json,'$.operationId') IN (${operations})`, chat);
  write(db, `DELETE FROM service_effect_s01_intents WHERE operation_id IN (SELECT operation_id FROM service_effect_s01_operations WHERE chat_jid=?)`, chat);
  for (const table of ["piclaw_durable_intent_bindings_v1", "piclaw_durable_bindings_v1", "service_effect_s01_wake_intents",
    "service_effect_s01_queued_inputs", "service_effect_s01_operation_sources", "service_effect_s01_operations", "service_effect_s01_sources",
    "service_effect_s01_chats", "chat_cursors", "ssh_configs", "token_usage", "a2ui_renderer_errors"]) {
    if (site(db, table)) write(db, `DELETE FROM ${table} WHERE chat_jid=?`, chat);
  }

  write(db, "DELETE FROM task_run_logs WHERE task_id IN (SELECT id FROM scheduled_tasks WHERE chat_jid=?)", chat);
  write(db, "DELETE FROM scheduled_tasks WHERE chat_jid=?", chat);
  write(db, "DELETE FROM extension_kv WHERE scope='chat' AND scope_key=?", chat);
  write(db, "DELETE FROM router_state WHERE key=?", chat);
  if (site(db, "picker_pins")) write(db, "DELETE FROM picker_pins WHERE kind='session' AND key=?", chat);

  const messageRows = "SELECT rowid FROM messages WHERE chat_jid=?1";
  write(db, `DELETE FROM thinking_content WHERE message_id IN (SELECT id FROM messages WHERE chat_jid=?1)
    AND message_id NOT IN (SELECT id FROM messages WHERE chat_jid IS NOT ?1)`, chat);
  const media = db.query<{ media_id: number }, [string]>(`SELECT DISTINCT media_id FROM message_media WHERE message_rowid IN (${messageRows})`).all(chat);
  write(db, `DELETE FROM message_media WHERE message_rowid IN (${messageRows})`, chat);
  write(db, `UPDATE messages SET thread_id=NULL WHERE chat_jid IS NOT ?1 AND thread_id IN (${messageRows})`, chat);
  write(db, "DELETE FROM messages WHERE chat_jid=?", chat);
  const mediaOwners = ["message_media", "message_inline_media", "link_preview_image_cache", "service_effect_operation_media",
    "service_effect_outbox_media_refs", "service_effect_media_uploads"].filter(table => site(db, table));
  const unsharedMedia = db.query(`DELETE FROM media WHERE id=?1 ${mediaOwners.map(table =>
    `AND NOT EXISTS (SELECT 1 FROM ${table} WHERE media_id=?1)`).join(" ")}`);
  for (const { media_id } of media) unsharedMedia.run(media_id);

  if (parent) {
    write(db, "UPDATE chat_branches SET parent_branch_id=? WHERE parent_branch_id=?", parent, branchId);
  } else {
    const successors = db.query<{ branch_id: string; chat_jid: string }, [string]>("SELECT branch_id,chat_jid FROM chat_branches WHERE parent_branch_id=?").all(branchId);
    for (const child of successors) {
      write(db, `WITH RECURSIVE tree(id) AS (SELECT ?1 UNION SELECT b.branch_id FROM chat_branches b JOIN tree t ON t.id=b.parent_branch_id)
        UPDATE chat_branches SET root_chat_jid=?2 WHERE branch_id IN (SELECT id FROM tree)`, child.branch_id, child.chat_jid);
      write(db, "UPDATE chat_branches SET parent_branch_id=NULL WHERE branch_id=?", child.branch_id);
      if (ownership) write(db, "INSERT INTO session_roots(root_branch_id,owner_user_id,created_at) VALUES (?,?,?)",
        child.branch_id, ownership.owner_user_id, ownership.created_at);
    }
  }
  if (ownership) write(db, "DELETE FROM session_roots WHERE root_branch_id=?", branchId);
  if (!db.query("DELETE FROM chat_branches WHERE chat_jid=? AND branch_id=? AND archived_at=? RETURNING branch_id").get(chat, branchId, branch.archived_at)) {
    throw Error("Archived session selection changed");
  }
  write(db, "DELETE FROM chats WHERE jid=?", chat);
}
