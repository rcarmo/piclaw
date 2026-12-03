import "./src/test-guard.js";
import { expect, spyOn, test } from "bun:test";
import { join } from "node:path";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { AgentPool } from "../../runtime/src/agent-pool.js";
import { WebAgentControlPlaneService } from "../../runtime/src/channels/web/agent/agent-control-plane-service.js";
import { closeDatabase, getDb, initDatabase } from "../../runtime/src/db/connection.js";
import { storeChatMetadata, storeMessage } from "../../runtime/src/db/messages.js";
import { acquireRuntimeLock } from "../../runtime/src/runtime/single-instance.js";
import { installTerminalSettlementCompositionSchema } from "../../runtime/src/service-effects/current-piclaw/terminal-settlement-schema.js";
import { createTestCredentialStore } from "../../runtime/test/model-services-fixture.js";
import { ModelRuntime } from "../../node_modules/@earendil-works/pi-coding-agent/dist/index.js";
import { applicationOwnership, createApplicationBootstrapBundle } from "../../runtime/durable-engine/src/application-bootstrap.js";
import { BunSqliteDatabase } from "../../runtime/durable-engine/src/bun-sqlite.js";
import { assertNativeApplicationHistory } from "../../runtime/durable-engine/src/default-application-runtime.js";
import { drainErasedAnswerFiles } from "../../runtime/durable-engine/src/session-erasure-payloads.js";
import { SqliteStorage } from "../../runtime/durable-engine/qualification/sqlite.ts";
import { defineDoc, type Harness, type ConversationId, type TaskId } from "../../runtime/durable-engine/qualification/durable.ts";
import { barrier, context, openFixture } from "./src/fixture.js";

const mapping = defineDoc({ kind: "app.application-conversations", version: 1, scope: "conversation", history: "latest",
  fork: "initial", checkpointWhen: () => false, initial: () => ({ version: 1, domain: "", bindings: [] as
    { chatJid: string; branchId: string; conversationId: number; sessionId: string }[] }) });

const rewindable = defineDoc({ kind: "qualification.erase-rewindable", version: 1, scope: "conversation", history: "rewindable",
  fork: "asOf", checkpointWhen: () => false, initial: () => ({ text: "" }) });

// Real branch action -> AgentPool -> application bundle -> owner transaction and SDK overlay.
test("online Delete permanently erases only the selected branch, keeps fork history and unrelated live work", async () => {
  process.env.PICLAW_DB_IN_MEMORY = "0";
  initDatabase();
  const db = getDb(), workspace = process.env.PICLAW_WORKSPACE!;
  const owner = acquireRuntimeLock({ lockPath: join(workspace, "erase-runtime.lock"), strictOwnership: true, disabled: false });
  const assertOwner = () => owner.assertCurrentOwner();
  const path = (db.query("PRAGMA database_list").all() as { name: string; file: string }[]).find(row => row.name === "main")!.file;
  const storage = () => SqliteStorage.open(new BunSqliteDatabase(path, { root: db, assertOwner }));
  const hostFixture = await openFixture({ acquired: true }, undefined, storage);
  const targetChat = "web:erase-target", childChat = "web:erase-survivor", emptyChat = "web:erase-empty", domain = "qualification-erase";
  const now = new Date().toISOString();
  const keep = "inherited boundary", eraseText = "privateerasemark";
  const model = { provider: "qualification", modelId: "synthetic" };
  const primary = await hostFixture.harness.createConversation({ ownership: { kind: "ownerless" }, agent: { model } }, context);
  const historical = await hostFixture.harness.createConversation({ ownership: { kind: "ownerless" } }, context);
  const target = await hostFixture.harness.createConversation({ ownership: { kind: "ownerless" }, agent: { model } }, context);
  const boundary = await target.commit(async tx => {
    (await tx.doc(rewindable, target.id)).text = keep;
    return tx.appendEntry(target.id, { kind: "qualification.shared", head: "self", model: [{ role:"user", content: keep, timestamp: 1 }] });
  }, context);
  const child = await target.fork(boundary.id, { ownership: { kind: "ownerless" }, agent: { model } }, context);
  await target.commit(async tx => {
    (await tx.doc(rewindable, target.id)).text = eraseText;
    await tx.appendEntry(target.id, { kind: "qualification.private", model: [{ role:"user", content: eraseText, timestamp: 2 }] });
  }, context);
  const deletedRun = await target.submit({ type: "input", requestId: "erased-run", content: eraseText }, context);
  await deletedRun.wait(context);
  expect((await deletedRun.status(context)).status).toBe("done");
  const payloadDir = join(workspace, "durable-answers");
  mkdirSync(payloadDir);
  const removedFile = join(payloadDir, createHash("sha256").update(`runtime-answer:${domain}:${deletedRun.id}`).digest("hex"));
  const retainedFile = join(payloadDir, "0".repeat(64));
  for (const file of [removedFile, retainedFile]) writeFileSync(file, "private fixture content");
  for (const chat of ["web:default", targetChat, childChat, emptyChat]) storeChatMetadata(chat, now);
  const branch = (chat: string) => db.query<{ branch_id: string }, [string]>("SELECT branch_id FROM chat_branches WHERE chat_jid=?").get(chat)!.branch_id;
  const manifest = [["web:default", primary.id], [targetChat, target.id], [childChat, child.id]].map(([chat, id]) =>
    ({ chatJid: chat as string, branchId: branch(chat as string), conversationId: id as ConversationId, sessionId: `q:${chat}` }));
  await hostFixture.root.commit(async tx => {
    const doc = await tx.doc(mapping, hostFixture.root.id);
    doc.domain = domain;
    doc.bindings.push(...manifest);
    for (const { chatJid, branchId, sessionId, conversationId } of manifest) {
      const identity = defineDoc({ kind: "app.application-identity", version: 1, scope: "conversation", history: "latest", fork: "initial",
        checkpointWhen: () => false, initial: () => ({ domain, chatJid, branchId, sessionId }) });
      await tx.doc(identity, conversationId);
    }
  }, context);
  await hostFixture.close();
  installTerminalSettlementCompositionSchema(db);
  db.query("UPDATE chat_branches SET root_chat_jid=?,parent_branch_id=? WHERE chat_jid=?").run(targetChat, branch(targetChat), childChat);
  db.query("UPDATE chat_branches SET archived_at=? WHERE chat_jid IN (?,?)").run(now, targetChat, emptyChat);
  const message = (chat: string, id: string, content: string) => storeMessage({ id, chat_jid: chat, content, timestamp: now,
    sender: "user", sender_name: "User", is_from_me: true });
  const removedRow = message(targetChat, "target-row", eraseText), retainedRow = message(childChat, "retained-row", keep);
  const media = db.query("INSERT INTO media(filename,content_type,data) VALUES ('shared','application/octet-stream',x'01') RETURNING id").get() as { id: number };
  for (const row of [removedRow, retainedRow]) db.query("INSERT INTO message_media VALUES (?,?)").run(row, media.id);
  const stage = db.query(`INSERT INTO native_answer_attachments
    (chat_jid,source_id,incarnation,conversation_id,submission_id,invocation,filename,content_type,sha256,data)
    VALUES (?,?,?,?,?,'fixture','staged.txt','text/plain',?,?)`);
  for (const [chat, source, conversation, submission] of [[targetChat, 'target-row', target.id, deletedRun.id], [childChat, 'retained-row', child.id, 1]] as const) {
    const bytes = Buffer.from(`Staged ${source}`);
    stage.run(chat, source, domain, conversation, submission, createHash('sha256').update(bytes).digest('hex'), bytes);
  }
  const creds = createTestCredentialStore({});
  const modelRuntime = await ModelRuntime.create({ credentials: creds, modelsPath: null, modelsStore: { read: async () => undefined, write: async () => {}, delete: async () => {} },
    allowModelNetwork: false, refreshOnCreate: false });
  let harness!: Harness, blockCleanup = true;
  const open = (routes: typeof manifest) => createApplicationBootstrapBundle({ root: db, path, ownership: applicationOwnership(owner),
    historicalBindings: true, offlineInitialize: true, manifest: routes, sessions: new Map(routes.map(route => [route.chatJid, route.sessionId])),
    answers: { put() { throw Error("No host payload in this test"); }, resolver: { resolve: () => null }, cleanupErased() {
      if (blockCleanup) throw Error("Synthetic cleanup interruption");
      return drainErasedAnswerFiles(db, payloadDir, assertOwner);
    } },
    onRuntime(runtime) { harness = runtime.coreExtensionHarness(); },
    runtime: { incarnation: domain, sessionId: domain, now: () => new Date().toISOString(), harnessOptions: { models: hostFixture.models, registry: hostFixture.registry } },
  }, context);
  let bundle = await open(manifest);
  const pool = new AgentPool({ ...bundle.sessionOptions, credentialStore: creds, modelRuntime });
  const held = barrier(), entered = barrier();
  let allowed = true, inWriter = 0;
  const web = new WebAgentControlPlaneService({ defaultChatJid: "web:default", defaultAgentId: "default", json: (payload, status) => Response.json(payload, { status }),
    queue: { enqueue() { throw Error("Deletion must not enter the execution queue"); } }, broadcastEvent() {}, agentPool: pool,
    captureWriteAuthority: () => () => { if (!allowed && db.inTransaction && ++inWriter === 2) throw Error("Request authority revoked before COMMIT"); },
  });
  const purge = (chat: string) => web.handleAgentBranchPurge(new Request("https://fixture/agent/branch-purge", { method: "POST",
    headers: { "content-type": "application/json" }, body: JSON.stringify({ chat_jid: chat }) }));
  try {
    // Keep the mutation line occupied while another request restores the exact
    // branch. The queued erase must not act on its pre-restore selection.
    const lineEntered = barrier(), lineRelease = barrier();
    const line = harness.commit(async () => { lineEntered.release(); await lineRelease.promise; }, context);
    await lineEntered.promise;
    const stale = pool.permanentPurgeChatBranch(targetChat);
    db.query("UPDATE chat_branches SET archived_at=NULL WHERE chat_jid=?").run(targetChat);
    lineRelease.release();
    await line;
    await expect(stale).rejects.toThrow("Select an archived, inactive session");
    db.query("UPDATE chat_branches SET archived_at=? WHERE chat_jid=?").run(now, targetChat);

    // A corrupted/shared historical reference must not let one route erase
    // a conversation still registered to another route.
    const bindHistorical = db.query(`INSERT INTO piclaw_durable_bindings_v1
      (domain,incarnation,conversation_id,chat_jid,branch_id,operation_id,source_seq,source_id,payload_ref,request_id,request_hash)
      VALUES (?,?,?,?,?,?,1,'qualification-source','qualification-payload',?,'qualification-hash')`);
    for (const chat of [targetChat, childChat]) bindHistorical.run(domain, domain, historical.id, chat, branch(chat), chat, chat);
    const conflict = await purge(targetChat);
    expect(conflict.status).toBe(400);
    expect((await conflict.json() as { error: string }).error).toContain("still owns a historical binding");
    expect(await harness.conversation(historical.id, context)).toBeDefined();
    db.query("DELETE FROM piclaw_durable_bindings_v1 WHERE conversation_id=?").run(historical.id);

    const before = await harness.conversation(target.id, context);
    const fork = await harness.conversation(child.id, context);
    expect(before).toBeDefined(); expect(fork).toBeDefined();
    let targetEnded = false, survivorEnded = false, docEnded = false;
    const docWatch = await harness.observeDoc(rewindable, target.id, { advance() {}, end() { docEnded = true; } }, context);
    expect(docWatch?.value).toEqual({ text: eraseText });
    expect((await harness.snapshot(mapping, hostFixture.root.id, context))?.bindings).toHaveLength(3);
    const targetWatch = await harness.observeConversation(target.id, { advance() {}, end() { targetEnded = true; } }, context);
    const survivorWatch = await harness.observeConversation(child.id, { advance() {}, end() { survivorEnded = true; } }, context);
    const entries = (await fork!.entries({}, 20, undefined, context)).items;
    expect(JSON.stringify(entries)).toContain(keep);
    expect(JSON.stringify(entries)).not.toContain(eraseText);
    hostFixture.host.modelHold = held;
    let signal: AbortSignal | undefined;
    hostFixture.host.onModelEnter = value => { signal = value; entered.release(); };
    const live = await fork!.submit({ type: "input", requestId: "surviving-generation", content: "unrelated live work" }, context);
    await entered.promise;
    expect(signal?.aborted).toBe(false);
    expect((await purge(childChat)).status).toBe(400);
    allowed = false;
    const refused = await purge(targetChat);
    expect(refused.status).toBe(400);
    expect((await refused.json() as { error: string }).error).toContain("revoked before COMMIT");
    expect(await harness.conversation(target.id, context)).toBeDefined();
    expect(targetEnded).toBe(false);
    expect(db.query("SELECT rowid FROM messages WHERE chat_jid=?").get(targetChat)).toEqual({ rowid: removedRow });
    allowed = true;
    // Lose the COMMIT acknowledgement after actual durability. Publication must
    // reconcile the exact branch, not return a retryable failure or replay SQL.
    const exec = db.exec.bind(db);
    let lostAck = 0;
    const commit = spyOn(db, "exec").mockImplementation((sql: string) => {
      const result = exec(sql);
      if (sql === "COMMIT" && ++lostAck === 1) throw Error("Synthetic lost COMMIT acknowledgement");
      return result;
    });
    const result = await purge(targetChat).finally(() => commit.mockRestore());
    expect(lostAck).toBe(1);
    expect(await result.json()).toMatchObject({ status: "ok", branch: { chat_jid: targetChat }, artifactCleanupPending: true });
    expect(existsSync(removedFile)).toBe(true);
    blockCleanup = false;
    expect(drainErasedAnswerFiles(db, payloadDir, assertOwner)).toHaveLength(1);
    expect(existsSync(removedFile)).toBe(false);
    expect(existsSync(retainedFile)).toBe(true);
    expect(result.status).toBe(200);
    expect(targetEnded).toBe(true); expect(survivorEnded).toBe(false); expect(docEnded).toBe(true);
    expect(await harness.snapshot(rewindable, target.id, context)).toBeUndefined();
    expect((await harness.snapshot(mapping, hostFixture.root.id, context))?.bindings).toHaveLength(2);
    expect(signal?.aborted).toBe(false);
    expect(await harness.conversation(target.id, context)).toBeUndefined();
    await expect(before!.entries({}, 20, undefined, context)).rejects.toThrow("Unknown conversation");
    expect(JSON.stringify((await fork!.entries({}, 20, undefined, context)).items)).toContain(keep);
    expect(db.query("SELECT 1 FROM entries WHERE instr(record,?)>0").get(eraseText)).toBeNull();
    expect(db.query("SELECT 1 FROM document_revisions WHERE instr(content,?)>0").get(eraseText)).toBeNull();
    expect(db.query("SELECT rowid FROM messages_fts WHERE messages_fts MATCH ?").get(eraseText)).toBeNull();
    expect(db.query("SELECT rowid FROM messages WHERE chat_jid=?").get(childChat)).toEqual({ rowid: retainedRow });
    expect(db.query("SELECT media_id FROM message_media WHERE message_rowid=?").get(retainedRow)).toEqual({ media_id: media.id });
    expect(db.query("SELECT chat_jid,CAST(data AS TEXT) AS data FROM native_answer_attachments").all()).toEqual([{ chat_jid: childChat, data: 'Staged retained-row' }]);
    expect(db.query("SELECT root_chat_jid,parent_branch_id FROM chat_branches WHERE chat_jid=?").get(childChat)).toEqual({ root_chat_jid: childChat, parent_branch_id: null });
    expect(db.query("SELECT content FROM document_revisions WHERE instr(content,?)>0").get(targetChat)).toBeNull();
    expect((await purge(emptyChat)).status).toBe(200);
    expect((await purge(targetChat)).status).toBe(400);
    expect(web.handleAgentBranchDownload(new Request(`https://fixture/agent/branch-download?chat_jid=${targetChat}`)).status).toBe(400);
    const task = db.query<{ id: TaskId }, [number]>("SELECT id FROM tasks WHERE conversation_id=? AND status='running' ORDER BY id LIMIT 1").get(child.id)!;
    const descendant = await fork!.fork(boundary.id, { ownership: { kind: "task", taskId: task.id }, agent: { model } }, context);
    expect(await harness.snapshot(rewindable, descendant.id, context)).toEqual({ text: keep });
    held.release();
    await live.wait(context);
    expect((await live.status(context)).status).toBe("done");
    expect(hostFixture.host.modelCalls).toBe(2);
    targetWatch.detach(); survivorWatch.detach(); docWatch?.detach();
    await bundle.close();
    bundle = await open(manifest.filter(route => route.chatJid !== targetChat));
    assertNativeApplicationHistory(db);
    expect(await harness.conversation(target.id, context)).toBeUndefined();
    expect(JSON.stringify((await (await harness.conversation(child.id, context))!.entries({}, 20, undefined, context)).items)).toContain(keep);
    db.query("UPDATE chat_branches SET archived_at=? WHERE chat_jid=?").run(now, childChat);
    await bundle.sessionOptions.purgeArchivedSession(childChat, {});
    expect(db.query("SELECT 1 FROM conversations WHERE id IN (?,?)").get(target.id, child.id)).toBeNull();
    expect(db.query("SELECT 1 FROM entries WHERE conversation_id=?").get(target.id)).toBeNull();
    expect(db.query("SELECT 1 FROM media WHERE id=?").get(media.id)).toBeNull();
    expect(db.query("SELECT 1 FROM native_answer_attachments").all()).toEqual([]);
    expect(db.query("PRAGMA foreign_key_check").all()).toEqual([]);
    assertNativeApplicationHistory(db);
  } finally {
    held.release();
    await bundle.close();
    await pool.shutdown();
    await closeDatabase();
    owner.release();
  }
}, 15_000);
