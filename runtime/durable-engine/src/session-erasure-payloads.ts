import { createHash } from "node:crypto";
import { closeSync, constants, fsyncSync, lstatSync, openSync, realpathSync, unlinkSync } from "node:fs";
import { join, resolve } from "node:path";
import type { Database } from "bun:sqlite";

// A crash after COMMIT must not orphan known private files. Persist only the
// basenames of exact owned answer-store files, never a path or transcript.
const namespace = "piclaw.session-erasure";
const digest = (ref: string) => createHash("sha256").update(ref).digest("hex");
const missing = (error: unknown) => (error as NodeJS.ErrnoException)?.code === "ENOENT";

export function stageErasedAnswerFiles(db: Database, chat: string, domain: string, submissionIds: readonly number[]) {
  if (!db.inTransaction) throw Error("Session payload erasure requires the host writer");
  const refs = new Set(submissionIds.map(id => `runtime-answer:${domain}:${id}`));
  const sideSources = db.query<{ source_id: string }, [string]>(`SELECT source_id FROM service_effect_s01_sources
    WHERE chat_jid=? AND kind='internal' AND source_id=payload_ref AND source_id LIKE 'side-prompt:%'`).all(chat);
  for (const { source_id } of sideSources) {
    if (!/^side-prompt:[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(source_id)) continue;
    if (db.query("SELECT 1 FROM service_effect_s01_sources WHERE chat_jid<>? AND payload_ref=?").get(chat, source_id)) continue;
    refs.add(source_id);
    refs.add(`side-result:${source_id}`);
  }
  const insert = db.query("INSERT OR IGNORE INTO extension_kv(extension_id,scope,scope_key,key,value) VALUES (?,'global','',?,'true')");
  for (const ref of refs) insert.run(namespace, digest(ref));
}

/** No arbitrary path input. A known committed removals journal is idempotent across crashes. */
export function drainErasedAnswerFiles(db: Database, directory: string, assertOwner: () => void): string[] {
  if (db.inTransaction) throw Error("Session payload cleanup requires a committed erasure");
  const dir = resolve(directory), removed: string[] = [];
  const pending = db.query<{ key: string }, [string]>(
    "SELECT key FROM extension_kv WHERE extension_id=? AND scope='global' AND scope_key='' ORDER BY key").all(namespace);
  const done = db.query("DELETE FROM extension_kv WHERE extension_id=? AND scope='global' AND scope_key='' AND key=?");
  for (const { key } of pending) {
    assertOwner();
    if (!/^[a-f0-9]{64}$/.test(key)) throw Error("Invalid private payload cleanup receipt");
    const path = join(dir, key);
    try {
      if (realpathSync(dir) !== dir) throw Error("Private answer store path changed");
      try {
        const file = lstatSync(path);
        if (!file.isFile() || file.nlink !== 1 || realpathSync(path) !== path) throw Error("Private answer file identity changed");
        unlinkSync(path);
        removed.push(key);
      } catch (error) {
        if (!missing(error)) throw error;
      }
      // Also sync on the missing-file recovery path: a previous cleanup may
      // have unlinked the file but not yet made that directory change durable.
      const directoryHandle = openSync(dir, constants.O_RDONLY | constants.O_DIRECTORY | constants.O_NOFOLLOW);
      try { fsyncSync(directoryHandle); }
      finally { closeSync(directoryHandle); }
    } catch (error) {
      if (!missing(error)) throw error; // Leave the durable receipt for retry.
    }
    assertOwner();
    done.run(namespace, key);
  }
  return removed;
}
