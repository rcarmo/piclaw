import type { Database, SQLQueryBindings } from "bun:sqlite";

const write = (db: Database, sql: string, ...args: SQLQueryBindings[]) => db.query(sql).run(...args);

// Release-specific Piclaw overlay; revisit on each SDK update: https://github.com/earendil-works/pi/issues/12641.
export const eraseSessionOverlay = Symbol.for("piclaw.durable.session.erase.v1");
export interface EraseIds {
  conversationIds: number[];
  taskIds: number[];
  submissionIds: number[];
  documentIds: number[];
}
interface ConversationRow {
  id: number;
  owner_task_id: number | null;
  owner_conversation_id: number | null;
  record: string;
}
interface Lineage {
  id: number;
  parent?: { conversationId: number; at: number };
  piclawErasureCarrier?: true;
}
export interface SdkErasePlan {
  ids: EraseIds;
  /** Keep original IDs and exactly the prefixes still visible through surviving forks. */
  retainThrough: ReadonlyMap<number, number>;
  /** Only as-of documents used by future forks at a retained entry. */
  retainDocumentThrough: ReadonlyMap<number, number>;
}

const checkedId = (id: number) => Number.isSafeInteger(id) && id > 0;
const toIds = (ids: Iterable<number>) => [...ids].sort((a, b) => a - b);
const jsonIds = (ids: Iterable<number>) => JSON.stringify(toIds(ids));

export function planSdkErasure(db: Database, owned: readonly number[]): SdkErasePlan {
  if (!owned.length || owned.some(id => !checkedId(id) || id === 1)) throw Error("Invalid SDK erasure scope");
  const rows = db.query<ConversationRow, []>("SELECT id, owner_task_id, owner_conversation_id, record FROM conversations").all();
  const records = new Map(rows.map(row => [row.id, JSON.parse(row.record) as Lineage]));
  const picked = new Set(owned);
  for (const id of picked) if (!records.has(id) || records.get(id)?.piclawErasureCarrier) throw Error("SDK conversation to erase is missing");
  // Owned execution conversations are not independent forks. Include their settled subtrees.
  for (;;) {
    const prior = picked.size;
    for (const row of rows) if (row.owner_conversation_id !== null && picked.has(row.owner_conversation_id)) picked.add(row.id);
    if (prior === picked.size) break;
  }
  if (picked.has(1)) throw Error("The SDK root cannot be erased");

  // Revisit old ancestry carriers on the deleted path so the last dependent's
  // removal also frees the history it was the only one keeping alive.
  const carriers = new Set<number>();
  for (const id of picked) {
    const visited = new Set<number>();
    let next = records.get(id)?.parent;
    while (next && records.get(next.conversationId)?.piclawErasureCarrier) {
      if (visited.has(next.conversationId)) throw Error("Cyclic SDK history lineage");
      visited.add(next.conversationId);
      carriers.add(next.conversationId);
      next = records.get(next.conversationId)?.parent;
    }
  }
  const removed = new Set([...picked, ...carriers]);
  const retainThrough = new Map<number, number>();
  for (const [id, record] of records) {
    // Prior erasure carriers are ancestry, not independent surviving leaves.
    if (removed.has(id) || record.piclawErasureCarrier) continue;
    let next = record.parent, cutoff = Number.MAX_SAFE_INTEGER;
    const visited = new Set([id]);
    while (next) {
      if (visited.has(next.conversationId) || !checkedId(next.at) || !records.has(next.conversationId)) throw Error("Invalid SDK history lineage");
      visited.add(next.conversationId);
      cutoff = Math.min(next.at, cutoff);
      if (removed.has(next.conversationId)) retainThrough.set(next.conversationId, Math.max(retainThrough.get(next.conversationId) ?? 0, cutoff));
      next = records.get(next.conversationId)!.parent;
    }
  }
  const scope = jsonIds(removed);
  const tasks = db.query<{ id: number; status: string }, [string]>("SELECT id,status FROM tasks WHERE conversation_id IN (SELECT value FROM json_each(?))").all(scope);
  const submissions = db.query<{ id: number; status: string }, [string]>("SELECT id,status FROM submissions WHERE conversation_id IN (SELECT value FROM json_each(?))").all(scope);
  if (tasks.some(row => row.status !== "terminal") || submissions.some(row => row.status !== "done" && row.status !== "unanswered")) throw Error("Selected session has unfinished SDK work");
  const taskIds = toIds(tasks.map(row => row.id)), taskScope = jsonIds(taskIds);
  if (db.query(`SELECT 1 FROM tasks t JOIN json_each(t.record,'$.state.on') dependency
    WHERE t.status<>'terminal' AND dependency.value IN (SELECT value FROM json_each(?)) LIMIT 1`).get(taskScope)) {
    throw Error("A running task still needs a result from this session");
  }
  const documents = db.query<{ id: number; owner_id: number; asof: number }, [string, string]>(`SELECT id,owner_id,
    scope_kind='conversation' AND json_extract(record,'$.fork') IS 'asOf' AS asof FROM documents WHERE
    (scope_kind='conversation' AND owner_id IN (SELECT value FROM json_each(?))) OR
    (scope_kind='task' AND owner_id IN (SELECT value FROM json_each(?))) ORDER BY id`).all(scope, taskScope);
  const retainDocumentThrough = new Map<number, number>();
  for (const [id, cutoff] of retainThrough) {
    const seq = db.query<{ seq: number | null }, [number, number]>("SELECT MAX(commit_seq) AS seq FROM entries WHERE conversation_id=? AND id<=?").get(id, cutoff)?.seq;
    if (seq == null) continue;
    for (const doc of documents) if (doc.asof && doc.owner_id === id) retainDocumentThrough.set(doc.id, seq);
  }
  return { ids: { conversationIds: toIds(removed), taskIds, submissionIds: toIds(submissions.map(row => row.id)), documentIds: documents.map(row => row.id) },
    retainThrough, retainDocumentThrough };
}

export function eraseSdkRows(db: Database, plan: SdkErasePlan, erasureSeq: number): void {
  if (!db.inTransaction) throw Error("SDK erasure requires the host writer transaction");
  const { ids, retainThrough, retainDocumentThrough } = plan;
  const documentIds = jsonIds(ids.documentIds.filter(id => !retainDocumentThrough.has(id)));
  write(db, "DELETE FROM document_revisions WHERE document_id IN (SELECT value FROM json_each(?))", documentIds);
  write(db, "DELETE FROM documents WHERE id IN (SELECT value FROM json_each(?))", documentIds);
  for (const [id, seq] of retainDocumentThrough) {
    write(db, "DELETE FROM document_revisions WHERE document_id=? AND seq>?", id, seq);
    // Keep only history visible to descendants at actual inherited entries.
    // Current reads must see no document owned by the erased conversation.
    write(db, "DELETE FROM documents WHERE id=? AND created_at>?", id, seq);
    write(db, "UPDATE documents SET retired_at=? WHERE id=? AND (retired_at IS NULL OR retired_at>?)", erasureSeq, id, seq);
  }
  write(db, "DELETE FROM submissions WHERE id IN (SELECT value FROM json_each(?))", jsonIds(ids.submissionIds));
  write(db, "DELETE FROM tasks WHERE id IN (SELECT value FROM json_each(?))", jsonIds(ids.taskIds));
  for (const id of ids.conversationIds) {
    const through = retainThrough.get(id);
    if (through === undefined) {
      write(db, "DELETE FROM entries WHERE conversation_id=?", id);
      write(db, "DELETE FROM conversations WHERE id=?", id);
    } else {
      write(db, "DELETE FROM entries WHERE conversation_id=? AND id>?", id, through);
      write(db, `UPDATE conversations SET owner_task_id=NULL, owner_conversation_id=NULL,
        record=json_set(json_remove(record,'$.owner'),'$.piclawErasureCarrier',json('true')) WHERE id=?`, id);
    }
  }
  // record_ids and both monotone SDK counters deliberately survive.
}
