import "./src/test-guard.js";
import { expect, test } from "bun:test";
import { Database } from "bun:sqlite";
import { join } from "node:path";
import { defineDoc } from "../../runtime/durable-engine/qualification/durable.ts";
import { SqliteStorage } from "../../runtime/durable-engine/qualification/sqlite.ts";
import { BunSqliteDatabase } from "../../runtime/durable-engine/src/bun-sqlite.js";
import { eraseSdkRows, planSdkErasure } from "../../runtime/durable-engine/src/online-session-erase-sdk.js";
import { barrier, context, openFixture } from "./src/fixture.js";

const eraseKey = Symbol.for("piclaw.durable.session.erase.v1");
type ErasedIds = { conversationIds: number[]; taskIds: number[]; submissionIds: number[]; documentIds: number[] };
type EraseOverlay = { [eraseKey](ids: ErasedIds, commit: () => Promise<ErasedIds>): Promise<ErasedIds> };
const proof = defineDoc({ kind: "qualification.erase-proof", version: 1, scope: "conversation", history: "latest",
  fork: "initial", checkpointWhen: () => false, initial: () => ({ text: "" }) });

// This fixture proves the SDK publication seam, not host routing or erase SQL policy.
test("erase overlay evicts a warm target without aborting unrelated in-flight generation", async () => {
  const database = new BunSqliteDatabase(join(process.env.PICLAW_WORKSPACE!, "erase-overlay.db"));
  const fixture = await openFixture({ acquired: true }, undefined, () => SqliteStorage.open(database));
  const hold = barrier(), entered = barrier();
  try {
    const { harness, root, host } = fixture;
    const erase = (harness as unknown as EraseOverlay)[eraseKey].bind(harness);
    const target = await harness.createConversation({ ownership: { kind: "ownerless" } }, context);
    const original = "erase-overlay sentinel";
    await target.commit(async tx => {
      const doc = await tx.doc(proof, target.id);
      doc.text = original;
      await tx.appendEntry(target.id, { kind: "qualification.erase-entry", head: "self", model: [{ role: "user", content: original, timestamp: 1 }] });
    }, context);
    expect(await harness.conversation(target.id, context)).toBeDefined();
    expect(await harness.snapshot(proof, target.id, context)).toEqual({ text: original });
    expect((await target.entries({}, 5, undefined, context)).items).toHaveLength(1);
    const documents = await database.all<{ id: number }>("SELECT id FROM documents WHERE owner_id = ? AND scope_kind = 'conversation'", target.id);
    const ids = { conversationIds: [target.id], taskIds: [], submissionIds: [], documentIds: documents.map(row => row.id) };
    expect(ids.documentIds.length).toBeGreaterThan(0);

    host.modelHold = hold;
    let generationSignal: AbortSignal | undefined;
    host.onModelEnter = signal => { generationSignal = signal; entered.release(); };
    const survivor = await fixture.submit("overlay-survivor", "keep this unrelated generation running");
    await entered.promise;
    expect(generationSignal).toBeDefined();
    expect(generationSignal?.aborted).toBe(false);

    await expect(erase(ids, () => database.transaction(async tx => {
      await tx.run("DELETE FROM entries WHERE conversation_id = ?", target.id);
      throw Error("synthetic refusal at transaction boundary");
    }))).rejects.toThrow("synthetic refusal at transaction boundary");
    expect((await target.entries({}, 5, undefined, context)).items).toHaveLength(1);
    expect(await harness.snapshot(proof, target.id, context)).toEqual({ text: original });

    expect(await erase(ids, () => database.transaction(async tx => {
      for (const id of ids.documentIds) await tx.run("DELETE FROM document_revisions WHERE document_id = ?", id);
      await tx.run("DELETE FROM documents WHERE owner_id = ? AND scope_kind = 'conversation'", target.id);
      await tx.run("DELETE FROM entries WHERE conversation_id = ?", target.id);
      await tx.run("DELETE FROM conversations WHERE id = ?", target.id);
      return ids;
    }))).toEqual(ids);
    expect(await harness.conversation(target.id, context)).toBeUndefined();
    expect(await harness.snapshot(proof, target.id, context)).toBeUndefined();
    await expect(target.entries({}, 5, undefined, context)).rejects.toThrow(`Unknown conversation: ${target.id}`);
    await expect(target.commit(tx => tx.appendEntry(target.id, { kind: "qualification.erase-entry" }), context)).rejects.toThrow();
    expect(await database.get("SELECT record_type FROM record_ids WHERE id = ?", target.id)).toEqual({ record_type: "conversation" });
    expect(generationSignal?.aborted).toBe(false);
    expect(await harness.conversation(root.id, context)).toBeDefined();

    hold.release();
    await survivor.wait(context);
    expect((await fixture.settlement(survivor)).status.status).toBe("done");
    expect(host.modelCalls).toBe(1);
    expect(host.credentialLookups).toBe(0);
  } finally {
    hold.release();
    await fixture.close();
  }
}, 10_000);

test("erasing through a prior ancestry carrier keeps only entries a surviving leaf can see", async () => {
  const path = join(process.env.PICLAW_WORKSPACE!, "erase-carriers.db");
  const fixture = await openFixture({ acquired: true }, undefined, () => SqliteStorage.open(new BunSqliteDatabase(path)));
  const options = { ownership: { kind: "ownerless" as const } };
  try {
    const a = await fixture.harness.createConversation(options, context);
    const [early, late] = await a.commit(async tx => [
      await tx.appendEntry(a.id, { kind: "qualification.early" }),
      await tx.appendEntry(a.id, { kind: "qualification.late" }),
    ], context);
    const b = await a.fork(late.id, options, context);
    await b.fork(early.id, options, context);
    using root = new Database(path, { strict: true });
    root.transaction(() => {
      const first = planSdkErasure(root, [b.id]);
      expect(first.retainThrough.has(b.id)).toBe(true);
      eraseSdkRows(root, first, 10_000);
      const second = planSdkErasure(root, [a.id]);
      expect(second.retainThrough.get(a.id)).toBe(early.id);
      eraseSdkRows(root, second, 10_001);
    }).immediate();
    expect(root.query("SELECT id FROM entries WHERE conversation_id=? ORDER BY id").all(a.id)).toEqual([{ id: early.id }]);
  } finally { await fixture.close(); }
});
