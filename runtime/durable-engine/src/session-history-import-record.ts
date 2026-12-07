import { durableIndexedText } from '../../src/db/durable-indexed-text.js';
import { defineDoc } from '@earendil-works/pi-durable';
import { importSessionName, SESSION_IMPORT_LIMITS } from '../../src/session-import/source.js';
import type { Database } from 'bun:sqlite';

type ImportedMapping = { sourceEntryId: string; conversationId: number; entryId: number };
export type SessionHistoryImport = {
  format: 4; sourceVersion: 3; sourceFile: string; sourceSessionId: string; sourceSha256: string;
  sourceEntries: number; importedEntries: number; excludedEntries: number;
  entries: ImportedMapping[]; leaves: { sourceLeafId: string; conversationId: number; name?: string }[];
};
export const SessionHistoryImportDoc = defineDoc<{ complete: SessionHistoryImport | SessionHistoryImport[] | null }>({
  kind: 'app.session-history-import', version: 1, scope: 'session',
  initial: () => ({ complete: null }), checkpointWhen: () => true,
});

/** Already-native completion/provenance only. No v3 reader, path discovery,
 * source-file access, SDK open, actor configuration or mutation. */
export function readCompletedSessionImport(database: Database): SessionHistoryImport[] | undefined {
  const docs = database.query(`SELECT id FROM documents WHERE kind=?
    AND scope_kind='session' AND retired_at IS NULL`).all(durableIndexedText(database)('app.session-history-import')) as { id: number }[];
  if (!docs.length) return undefined;
  const fail = () => { throw Error('Invalid or incomplete native session import; use a fresh separate destination'); };
  if (docs.length !== 1) return fail();
  const revisions = database.query('SELECT kind,version,content FROM document_revisions WHERE document_id=? ORDER BY seq').all(docs[0]!.id) as { kind: string; version: number; content: string }[];
  if (revisions.length !== 1 || revisions[0]!.kind !== 'base' || revisions[0]!.version !== 1) return fail();
  let imports: SessionHistoryImport[];
  try {
    const complete = JSON.parse(revisions[0]!.content).complete;
    imports = Array.isArray(complete) ? complete : [complete];
  } catch { return fail(); }
  if (!imports.length || imports.length > 32) return fail();
  const conversations = new Map<number, Map<number, Set<number>>>();
  const entryIds = new Set<number>();
  const sourceIds = new Set<string>();
  const sourceHashes = new Set<string>();
  const lookup = database.query('SELECT record FROM entries WHERE id=? AND conversation_id=?');
  for (const imported of imports) {
    if (!imported || imported.format !== 4 || imported.sourceVersion !== 3 || typeof imported.sourceFile !== 'string' || typeof imported.sourceSessionId !== 'string' || !imported.sourceSessionId || typeof imported.sourceSha256 !== 'string' || !/^[a-f0-9]{64}$/.test(imported.sourceSha256)
      || !Number.isSafeInteger(imported.sourceEntries) || !Number.isSafeInteger(imported.importedEntries) || imported.importedEntries < 1 || imported.sourceEntries < imported.importedEntries || imported.sourceEntries > SESSION_IMPORT_LIMITS.entries
      || imported.excludedEntries !== imported.sourceEntries - imported.importedEntries || !Array.isArray(imported.entries) || imported.entries.length !== imported.importedEntries
      || !Array.isArray(imported.leaves) || !imported.leaves.length || imported.leaves.length > 16) return fail();
    if (sourceIds.has(imported.sourceSessionId) || sourceHashes.has(imported.sourceSha256.slice(0, 16))) return fail();
    sourceIds.add(imported.sourceSessionId); sourceHashes.add(imported.sourceSha256.slice(0, 16));
    const sourceEntries = new Map<string, number>();
    const sourceConversations = new Map<number, Set<number>>();
    for (const entry of imported.entries) {
      if (!entry || typeof entry.sourceEntryId !== 'string' || !entry.sourceEntryId || !Number.isSafeInteger(entry.entryId) || entry.entryId < 1 || !Number.isSafeInteger(entry.conversationId) || entry.conversationId <= 1
        || sourceEntries.has(entry.sourceEntryId) || entryIds.has(entry.entryId)) return fail();
      const native = lookup.get(entry.entryId, entry.conversationId) as { record: string } | null;
      if (!native) return fail();
      const record = JSON.parse(native.record);
      if (record.kind !== 'app.imported-history' || record.byTaskId !== undefined || (record.data?.historyOnly === true && record.model?.length) || record.data?.sourceEntry?.id !== entry.sourceEntryId) return fail();
      sourceEntries.set(entry.sourceEntryId, entry.conversationId); entryIds.add(entry.entryId);
      let ids = sourceConversations.get(entry.conversationId);
      if (!ids) sourceConversations.set(entry.conversationId, ids = new Set());
      ids.add(entry.entryId);
    }
    const leafConversations = new Set<number>();
    for (const leaf of imported.leaves) {
      if (!leaf || !sourceEntries.has(leaf.sourceLeafId) || sourceEntries.get(leaf.sourceLeafId) !== leaf.conversationId || leafConversations.has(leaf.conversationId)
        || (leaf.name !== undefined && (typeof leaf.name !== 'string' || importSessionName(leaf.name) !== leaf.name))) return fail();
      leafConversations.add(leaf.conversationId);
    }
    for (const id of sourceConversations.keys()) {
      if (conversations.has(id)) return fail();
      conversations.set(id, sourceConversations);
    }
  }
  if ((database.query('SELECT COUNT(*) AS count FROM entries').get() as { count: number }).count !== entryIds.size
    || database.query('SELECT 1 FROM tasks UNION ALL SELECT 1 FROM submissions LIMIT 1').get()
    || database.query('SELECT 1 FROM documents WHERE id<>? LIMIT 1').get(docs[0]!.id)) return fail();
  for (const table of ['messages', 'scheduled_tasks', 'extension_kv', 'service_effect_s01_sources', 'service_effect_s01_operations', 'service_effect_s07_tasks', 'service_effect_s07_occurrences']) {
    if (database.query("SELECT 1 FROM sqlite_master WHERE type='table' AND name=?").get(table) && database.query(`SELECT 1 FROM ${table} LIMIT 1`).get()) return fail();
  }
  const rows = database.query('SELECT id,record FROM conversations').all() as { id: number; record: string }[];
  if (rows.length !== conversations.size) return fail();
  for (const row of rows) {
    const record = JSON.parse(row.record);
    const source = conversations.get(row.id);
    if (!source || record.owner || record.parent && !source.get(record.parent.conversationId)?.has(record.parent.at)) return fail();
  }
  return imports;
}
