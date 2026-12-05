import { test, expect } from "bun:test";
import { Database } from "bun:sqlite";
import { createHash } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { BACKGROUND_CONTEXT as context, withAbortSignal } from "@earendil-works/chord/context";
import { createModels, fauxAssistantMessage } from "@earendil-works/pi-ai";
import { estimateContextTokens } from "@earendil-works/pi-ai/utils/estimate";
import { AssistantEntry, Harness, SystemEntry, UserEntry, createRegistry, type Conversation, type ContextView, type EntryId } from "@earendil-works/pi-durable";
import { SqliteStorage } from "@earendil-works/pi-durable/storage/sqlite";
import { BunSqliteDatabase } from "../src/bun-sqlite.ts";
import { estimateCommittedContext } from "../src/compact-history-usage.ts";
import { eraseSessionOverlay, planSdkErasure, eraseSdkRows, type EraseIds } from "../src/online-session-erase-sdk.ts";

const compact = Symbol.for("piclaw.durable.compact-history.v1");
type Reader = Conversation & { [compact](ctx: typeof context, at?: EntryId): AsyncGenerator<ContextView["messages"][number]> | undefined };
const reader = (conversation: Conversation) => conversation as Reader;
const ownerless = { ownership: { kind: "ownerless" } } as const;
const addUser = (c: Conversation, content: string, timestamp: number) => c.commit(tx => tx.appendEntry(UserEntry, c.id, {
  model: [{ role: "user", content, timestamp }],
}), context);

async function collect(c: Conversation, at?: EntryId) {
  const messages = [];
  for await (const m of reader(c)[compact](context, at)!) messages.push(m);
  return messages;
}

// Real private SDK and Bun bridge, with a physically separate raw observer for the same disposable file.
test("legacy rows, new transactional metadata, fork visibility and erase survive reopen", async () => {
  const dir = mkdtempSync(join(tmpdir(), "compact-history-"));
  const path = join(dir, "history.sqlite");
  const open = async (enable: boolean) => Harness.open(await SqliteStorage.open(
    new BunSqliteDatabase(path, undefined, { checkpoint: "builtin" }), { piclawCompactHistory: enable },
  ), { models: createModels(), registry: createRegistry() }, context);
  let harness: Awaited<ReturnType<typeof open>> | undefined;
  let db: Database | undefined;
  try {
    harness = await open(false);
    const old = await harness.createConversation(ownerless, context);
    const legacy = await addUser(old, "legacy 雪😀".repeat(16_384), 10);
    expect(reader(old)[compact](context)).toBeUndefined();
    await harness.close(context); harness = undefined;

    harness = await open(true);
    db = new Database(path, { create: false }); db.exec("PRAGMA foreign_keys=ON");
    const counts = () => db!.query("SELECT (SELECT count(*) FROM entries) entries, (SELECT count(*) FROM entries_order_v1) meta, (SELECT count(*) FROM record_ids) ids").get();
    expect(counts()).toMatchObject({ entries: 1, meta: 0 });
    let c = (await harness.conversation(old.id, context))!;
    await c.commit(tx => tx.appendEntry(SystemEntry, c.id, { model: [{ role: "system", content: "policy", timestamp: 0 }] }), context);
    const response = fauxAssistantMessage("result");
    const answer = await c.commit(tx => tx.appendEntry(AssistantEntry, c.id, {
      model: [{ ...response, timestamp: 11, usage: { ...response.usage, totalTokens: 123 } }],
    }), context);
    let fork = await c.fork(answer.id, ownerless, context);
    const own = await addUser(fork, "fork tail", 12);
    const lost = await addUser(c, "parent only", 13);
    const expected = (await fork.context(context)).messages;
    expect(expected.map(m => m.role)).toEqual(["system", "user", "assistant", "user"]);
    expect(await collect(fork)).toEqual([...expected]);
    expect(await estimateCommittedContext(fork, context, own.id)).toBe(estimateContextTokens(expected).tokens);
    const stored = db.query<{ meta: string }, [number]>("SELECT meta FROM entries_order_v1 WHERE id=?").get(own.id)!.meta;
    const [order, checksum] = JSON.parse(stored);
    const item = JSON.parse(order);
    const envelope = (value: string) => JSON.stringify([value, createHash("sha256").update(value).digest("hex")]);
    const setMetadata = db.query("UPDATE entries_order_v1 SET meta=? WHERE id=?");
    for (const corrupt of [
      JSON.stringify([JSON.stringify({ ...item, bytes: 1 }), checksum]),
      envelope("not JSON"),
      envelope(JSON.stringify({ ...item, originals: [] })),
      envelope(JSON.stringify({ ...item, originals: [null] })),
      envelope(JSON.stringify({ ...item, edits: [{ target: item.id, messages: [null] }] })),
      // A valid envelope above the wire budget must be skipped by the SQL projection.
      envelope(JSON.stringify({ ...item, padding: "x".repeat(32_768) })),
    ]) {
      setMetadata.run(corrupt, own.id);
      expect(await collect(fork)).toEqual([...expected]);
    }
    setMetadata.run(stored, own.id);

    // Same-size divergence of the authoritative row cannot produce a stale estimate.
    const source = db.query<{ record: string }, [number]>("SELECT record FROM entries WHERE id=?").get(own.id)!.record;
    const divergent = source.replace('"role":"user","content":"fork tail"', '"role":"system","content":"fork ta"');
    expect(divergent).not.toBe(source);
    expect(Buffer.byteLength(divergent)).toBe(Buffer.byteLength(source));
    db.query("UPDATE entries SET record=? WHERE id=?").run(divergent, own.id);
    await expect(estimateCommittedContext(fork, context, own.id)).rejects.toThrow("ordering metadata differs");
    db.query("UPDATE entries SET record=? WHERE id=?").run(source, own.id);
    expect(await estimateCommittedContext(fork, context, own.id)).toBe(estimateContextTokens(expected).tokens);
    expect(await collect(fork, legacy.id)).toEqual([...(await fork.context(context, { at: legacy.id })).messages]);
    await expect(collect(fork, lost.id)).rejects.toThrow("not visible");
    expect(counts()).toMatchObject({ entries: 5, meta: 4 });

    const before = counts();
    db.exec("CREATE TRIGGER test_metadata_refusal BEFORE INSERT ON entries_order_v1 BEGIN SELECT RAISE(ABORT,'metadata refused'); END");
    await expect(addUser(c, "must not commit", 14)).rejects.toThrow();
    expect(counts()).toEqual(before);
    db.exec("DROP TRIGGER test_metadata_refusal");
    // The SDK fails the session on a storage error; no subsequent reads may reuse it.
    await expect(collect(fork)).rejects.toThrow("close and reopen");
    await harness.close(context); harness = undefined;
    harness = await open(true);
    c = (await harness.conversation(c.id, context))!;
    fork = (await harness.conversation(fork.id, context))!;

    const stop = new AbortController();
    const aborted = reader(fork)[compact](withAbortSignal(stop.signal, context))!;
    expect((await aborted.next()).done).toBe(false);
    stop.abort(new Error("test cancellation"));
    await expect(aborted.next()).rejects.toThrow("test cancellation");
    const victim = reader(c)[compact](context)!, survivor = reader(fork)[compact](context)!;
    expect((await victim.next()).done).toBe(false);
    const first = await survivor.next();
    const erase = (harness as unknown as { [eraseSessionOverlay](preflight: () => EraseIds, commit: () => EraseIds, publish: () => void): Promise<EraseIds> })[eraseSessionOverlay];
    const plan = () => planSdkErasure(db!, [c.id]);
    await erase.call(harness, () => plan().ids, () => db!.transaction(() => {
      const p = plan(); eraseSdkRows(db!, p, 999_999); return p.ids;
    }).immediate(), () => {});
    await expect(victim.next()).rejects.toThrow("erased");
    const rest = [first.value]; for await (const m of survivor) rest.push(m);
    expect(rest).toEqual([...expected]);
    expect(db.query("SELECT id FROM entries_order_v1 WHERE id=?").get(lost.id)).toBeNull();
    expect(db.query("PRAGMA foreign_key_check").all()).toEqual([]);
    expect(db.query("PRAGMA journal_mode").get()).toEqual({ journal_mode: "wal" });
    await harness.close(context); harness = undefined;

    // A compatible older writer ignores the side table. New readers project its additional row on demand.
    harness = await open(false);
    const compatible = (await harness.conversation(fork.id, context))!;
    const mixed = await addUser(compatible, "written without metadata", 15);
    expect(db.query("SELECT id FROM entries_order_v1 WHERE id=?").get(mixed.id)).toBeNull();
    await harness.close(context); harness = undefined;
    harness = await open(true);
    const reopened = (await harness.conversation(fork.id, context))!;
    const reopenedStock = (await reopened.context(context)).messages;
    expect(reopenedStock).toEqual([...expected, { role: "user", content: "written without metadata", timestamp: 15 }]);
    expect(await collect(reopened)).toEqual([...reopenedStock]);
    expect(await estimateCommittedContext(reopened, context, mixed.id)).toBe(estimateContextTokens(reopenedStock).tokens);
    await harness.close(context); harness = undefined;

    db.exec("DROP TABLE entries_order_v1; CREATE TABLE entries_order_v1 (id INTEGER PRIMARY KEY, meta TEXT NOT NULL) STRICT");
    await expect(open(true)).rejects.toThrow("Unrecognised compact history schema");
    expect(db.query("SELECT count(*) n FROM entries").get()).toEqual({ n: 5 });
  } finally {
    try { await harness?.close(context); } finally { db?.close(); rmSync(dir, { recursive: true, force: true }); }
  }
});

test("erasing between legacy locator and body read does not fail the harness", async () => {
  const dir = mkdtempSync(join(tmpdir(), "compact-history-erase-"));
  const path = join(dir, "history.sqlite");
  const open = async (enable: boolean) => {
    const bridge = new BunSqliteDatabase(path, undefined, { checkpoint: "builtin" });
    const harness = await Harness.open(await SqliteStorage.open(bridge, { piclawCompactHistory: enable }),
      { models: createModels(), registry: createRegistry() }, context);
    return { harness, bridge };
  };
  let harness: Awaited<ReturnType<typeof open>>["harness"] | undefined;
  let db: Database | undefined;
  try {
    ({ harness } = await open(false));
    const c = await harness.createConversation(ownerless, context);
    const entry = await addUser(c, "legacy target", 1);
    await harness.close(context); harness = undefined;
    const reopened = await open(true); harness = reopened.harness;
    db = new Database(path, { create: false }); db.exec("PRAGMA foreign_keys=ON");
    const victim = (await harness.conversation(c.id, context))!;
    const survivor = await harness.createConversation(ownerless, context);
    await addUser(survivor, "unrelated", 2);
    const entered = Promise.withResolvers<void>(), resume = Promise.withResolvers<void>();
    const get = reopened.bridge.get.bind(reopened.bridge);
    reopened.bridge.get = async (sql, ...args) => {
      if (sql === "SELECT record FROM entries WHERE id = ?" && args[0] === entry.id) {
        entered.resolve(); await resume.promise;
      }
      return get(sql, ...args);
    };
    const stream = collect(victim);
    try {
      await Promise.race([entered.promise, stream.then(() => { throw Error("No legacy body read"); })]);
      const erase = (harness as unknown as { [eraseSessionOverlay](preflight: () => EraseIds, commit: () => EraseIds, publish: () => void): Promise<EraseIds> })[eraseSessionOverlay];
      const plan = () => planSdkErasure(db!, [c.id]);
      await erase.call(harness, () => plan().ids, () => db!.transaction(() => {
        const p = plan(); eraseSdkRows(db!, p, 999_999); return p.ids;
      }).immediate(), () => {});
    } finally { resume.resolve(); }
    await expect(stream).rejects.toThrow("Pinned history entry was removed");
    await addUser(survivor, "still writable", 3);
    expect((await collect(survivor)).map(m => m.timestamp)).toEqual([2, 3]);
  } finally {
    try { await harness?.close(context); } finally { db?.close(); rmSync(dir, { recursive: true, force: true }); }
  }
});

test("non-UTF-8 durable stores retain the stock context path", async () => {
  const dir = mkdtempSync(join(tmpdir(), "compact-history-utf16-"));
  const path = join(dir, "history.sqlite");
  let harness: Awaited<ReturnType<typeof Harness.open>> | undefined;
  try {
    {
      using db = new Database(path);
      db.exec("PRAGMA encoding='UTF-16le'; CREATE TABLE encoding_fixture(id INTEGER PRIMARY KEY)");
      expect(db.query("PRAGMA encoding").get()).toEqual({ encoding: "UTF-16le" });
    }
    harness = await Harness.open(await SqliteStorage.open(new BunSqliteDatabase(path, undefined, { checkpoint: "builtin" }),
      { piclawCompactHistory: true }), { models: createModels(), registry: createRegistry() }, context);
    const conversation = await harness.createConversation(ownerless, context);
    const entry = await addUser(conversation, "UTF-16 雪😀", 1);
    expect(reader(conversation)[compact](context)).toBeUndefined();
    expect(await estimateCommittedContext(conversation, context, entry.id)).toBe(estimateContextTokens((await conversation.context(context)).messages).tokens);
  } finally { try { await harness?.close(context); } finally { rmSync(dir, { recursive: true, force: true }); } }
});

test("legacy history yields within one page across many fork segments", async () => {
  const dir = mkdtempSync(join(tmpdir(), "compact-history-lineage-"));
  const path = join(dir, "history.sqlite");
  const open = async (enable: boolean) => {
    const bridge = new BunSqliteDatabase(path, undefined, { checkpoint: "builtin" });
    const harness = await Harness.open(await SqliteStorage.open(bridge, { piclawCompactHistory: enable }),
      { models: createModels(), registry: createRegistry() }, context);
    return { harness, bridge };
  };
  let harness: Awaited<ReturnType<typeof open>>["harness"] | undefined;
  try {
    ({ harness } = await open(false));
    let conversation = await harness.createConversation(ownerless, context);
    for (let i = 0; i < 35; i++) {
      const entry = await addUser(conversation, `legacy ${i}`, i);
      if (i < 34) conversation = await conversation.fork(entry.id, ownerless, context);
    }
    const expected = (await conversation.context(context)).messages;
    await harness.close(context); harness = undefined;
    const reopened = await open(true); harness = reopened.harness;
    const leaf = (await harness.conversation(conversation.id, context))!;
    const controller = new AbortController();
    const reason = new Error("cancel legacy projection at first yield");
    const get = reopened.bridge.get.bind(reopened.bridge);
    let legacyReads = 0;
    reopened.bridge.get = async (sql, ...args) => {
      if (sql === "SELECT record FROM entries WHERE id = ?" && ++legacyReads === 1)
        setImmediate(() => controller.abort(reason));
      return get(sql, ...args);
    };
    const iterator = reader(leaf)[compact](withAbortSignal(controller.signal, context))!;
    await expect(iterator.next()).rejects.toThrow(reason.message);
    expect(legacyReads).toBe(32);
    expect(await collect(leaf)).toEqual([...expected]);
  } finally { try { await harness?.close(context); } finally { rmSync(dir, { recursive: true, force: true }); } }
});
