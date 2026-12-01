import { closeSync, constants, fstatSync, openSync, readSync, realpathSync, statSync } from 'node:fs';
import { basename, dirname, join, resolve } from 'node:path';
import { createHash } from 'node:crypto';
import { BACKGROUND_CONTEXT, type Context } from '@earendil-works/chord/context';
import { createSession, type ConversationId, type EntryId } from '@earendil-works/pi-durable';
import { SqliteStorage } from '@earendil-works/pi-durable/storage/sqlite';
import { BunSqliteDatabase } from './bun-sqlite.js';
import { importSessionName, readOfflineSessionSource, SESSION_IMPORT_LIMITS, type OfflineSessionEntry } from '../../src/session-import/source.js';

import { prepareImportedAvatarConfig } from '../../src/session-import/avatars.js';
import { SessionHistoryImportDoc, type SessionHistoryImport } from "./session-history-import-record.js";
export { SessionHistoryImportDoc } from "./session-history-import-record.js";
export type { SessionHistoryImport } from "./session-history-import-record.js";
type ImportedMapping = SessionHistoryImport["entries"][number];

/** Explicit offline data import. The SDK Session kernel commits records; no
 * Harness, model registry, scheduler, provider, tool or legacy runtime is opened.
 * Only a fresh, exclusively-created destination is allowed. A failed/uncertain
 * destination stays in place and repeat invocations refuse it, never resume it. */
export async function importSessionHistory(options: SessionImportSource & { destinationFile: string }, context: Context = BACKGROUND_CONTEXT): Promise<SessionHistoryImport> {
  return (await importSessionHistories({ sources: [options], destinationFile: options.destinationFile }, context))[0]!;
}

export type SessionImportSource = { sourceFile: string; leaves?: readonly string[]; name?: string };
const MAX_SOURCES = 32;
const MAX_BATCH_BYTES = 128 * 1024 * 1024;

function prepareSource(options: SessionImportSource, destination: string, context: Context, remainingBytes: number, historyOnly: boolean) {
  context.abortSignal?.throwIfAborted();
  const suppliedName = importSessionName(options.name);
  if (options.name !== undefined && !suppliedName) throw Error('Session import name must contain visible text');
  const fallbackName = importSessionName(basename(options.sourceFile).replace(/\.jsonl$/i, ''));
  const sourceFile = realpathSync(options.sourceFile);
  if (sourceFile === destination) throw Error('Session import requires a fresh separate destination');
  const source = openSync(sourceFile, constants.O_RDONLY | constants.O_NONBLOCK | constants.O_NOFOLLOW);
  try {
    const identity = fstatSync(source);
    if (!identity.isFile() || identity.size > Math.min(SESSION_IMPORT_LIMITS.bytes, remainingBytes)) throw Error('Session source must be a bounded regular JSONL file');
    const read = () => {
      const bytes = Buffer.alloc(identity.size + 1);
      let count = 0;
      while (count < bytes.length) {
        const n = readSync(source, bytes, count, bytes.length - count, count);
        if (!n) break;
        count += n;
      }
      if (count !== identity.size || count > SESSION_IMPORT_LIMITS.bytes) throw Error('Session source changed or exceeds byte bound');
      return bytes.subarray(0, count);
    };
    const bytes = read(), sourceSha256 = createHash('sha256').update(bytes).digest('hex');
    const decoded = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
    const prepared = readOfflineSessionSource(decoded, options.leaves, historyOnly);
    const check = () => {
      context.abortSignal?.throwIfAborted();
      const file = statSync(sourceFile), descriptor = fstatSync(source);
      if (file.dev !== identity.dev || file.ino !== identity.ino || descriptor.size !== identity.size
        || createHash('sha256').update(read()).digest('hex') !== sourceSha256) throw Error('Offline session source changed during import');
    };
    check();
    return { sourceFile, sourceSha256, suppliedName, fallbackName, prepared, check, historyOnly, size: identity.size, close: () => closeSync(source) };
  } catch (error) {
    closeSync(source);
    throw error;
  }
}

/** Validate every selection before reserving one destination. The completion
 * marker is shared by the batch and written only after every source commits. */
export async function importSessionHistories(options: { sources: readonly SessionImportSource[]; destinationFile: string; historyOnly?: boolean; avatarConfigFile?: string }, context: Context = BACKGROUND_CONTEXT): Promise<SessionHistoryImport[]> {
  context.abortSignal?.throwIfAborted();
  if (!options.sources.length || options.sources.length > MAX_SOURCES) throw Error('Session import requires 1–32 sources');
  const target = resolve(options.destinationFile);
  const destination = join(realpathSync(dirname(target)), basename(target));
  const sources: ReturnType<typeof prepareSource>[] = [];
  let remainingBytes = MAX_BATCH_BYTES;
  let session: ReturnType<typeof createSession> | undefined;
  let database: BunSqliteDatabase | undefined;
  const checkAll = () => { for (const source of sources) source.check(); };
  try {
    for (const selection of options.sources) {
      const source = prepareSource(selection, destination, context, remainingBytes, options.historyOnly ?? false);
      sources.push(source);
      remainingBytes -= source.size;
    }
    if (new Set(sources.map(source => source.prepared.sourceSessionId)).size !== sources.length
      || new Set(sources.map(source => source.sourceSha256.slice(0, 16))).size !== sources.length) throw Error('Duplicate session import source');
    const writeAvatarConfig = options.avatarConfigFile === undefined ? undefined : await prepareImportedAvatarConfig(options.avatarConfigFile, destination);
    checkAll();
    // O_EXCL refuses files, hardlinks and symlinks, including dangling symlinks.
    // It runs only after complete decoding/selection/refusal checks.
    const reserved = openSync(destination, 'wx', 0o600); closeSync(reserved);
    database = new BunSqliteDatabase(destination, undefined, { create: false, checkpoint: 'builtin' });
    const storage = await SqliteStorage.open(database);
    session = createSession(storage);
    const results: SessionHistoryImport[] = [];
    for (const source of sources) results.push(await appendSource(session, source, context));
    checkAll();
    writeAvatarConfig?.();
    await session.commit(async tx => {
      checkAll();
      (await tx.doc(SessionHistoryImportDoc)).complete = results.length === 1 ? results[0]! : results;
      checkAll();
    }, context);
    await session.close(BACKGROUND_CONTEXT); session = undefined; database = undefined;
    return results;
  } finally {
    try { if (session) await session.close(BACKGROUND_CONTEXT); else await database?.close(); }
    finally { for (const source of sources) source.close(); }
  }
}

async function appendSource(session: ReturnType<typeof createSession>, source: ReturnType<typeof prepareSource>, context: Context): Promise<SessionHistoryImport> {
  const { sourceFile, sourceSha256, suppliedName, fallbackName, prepared, check, historyOnly } = source;
  const locations = new Map<string, { conversationId: ConversationId; entryId: EntryId }>();
  const byId = new Map(prepared.entries.map(entry => [entry.id, entry]));
  const entries: ImportedMapping[] = [];
  const names = new Map<string, string>();
  // Public SDK forks read committed ancestry. Commit each bounded selected
  // branch before another can fork it; only the final commit marks completion.
  for (const leaf of prepared.selectedLeaves) {
    const chain: OfflineSessionEntry[] = [];
    for (let entry = byId.get(leaf); entry; entry = entry.parentId ? byId.get(entry.parentId) : undefined) chain.push(entry);
    const latest = chain.find(entry => entry.type === 'session_info');
    const name = suppliedName ?? importSessionName(latest?.original.name) ?? fallbackName;
    if (name) names.set(leaf, name);
    chain.reverse();
    let start = 0; while (start < chain.length && locations.has(chain[start]!.id)) start++;
    const parent = start ? locations.get(chain[start - 1]!.id) : undefined;
    const added = await session.commit(async tx => {
      check();
      const conversationId = parent ? (await tx.forkConversation(parent.conversationId, parent.entryId, { ownership: { kind: 'ownerless' } })).id
        : (await tx.createConversation({ ownership: { kind: 'ownerless' } })).id;
      const added: ImportedMapping[] = [];
      for (const original of chain.slice(start)) {
        context.abortSignal?.throwIfAborted();
        // History/provenance only: no current instructions, model selection,
        // compaction execution, tool receipts, tasks or submissions are created.
        const record = await tx.appendEntry(conversationId, { kind: 'app.imported-history', data: { sourceEntry: original.original, ...(historyOnly ? { historyOnly: true } : {}) },
          ...(!historyOnly && original.message && original.message.role !== 'system' ? { model: [original.message] } : {}) });
        added.push({ sourceEntryId: original.id, conversationId, entryId: record.id });
      }
      check(); return added;
    }, context);
    for (const entry of added) { entries.push(entry); locations.set(entry.sourceEntryId, { conversationId: entry.conversationId as ConversationId, entryId: entry.entryId as EntryId }); }
  }
  const result: SessionHistoryImport = { format: 4, sourceVersion: 3, sourceFile, sourceSessionId: prepared.sourceSessionId, sourceSha256,
    sourceEntries: prepared.entries.length, importedEntries: entries.length, excludedEntries: prepared.entries.length - entries.length, entries,
    leaves: prepared.selectedLeaves.map(sourceLeafId => {
      const name = names.get(sourceLeafId);
      return { sourceLeafId, conversationId: locations.get(sourceLeafId)!.conversationId, ...(name ? { name } : {}) };
    }) };
  return result;
}
