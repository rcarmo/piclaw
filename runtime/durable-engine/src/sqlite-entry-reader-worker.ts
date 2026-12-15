import { Database, constants } from 'bun:sqlite';
import { realpathSync, statSync } from 'node:fs';
import { prepareSqliteRead } from '../../src/db/sqlite-read.js';
import type { EntryPageRequest, EntryPageResponse } from './sqlite-entry-reader.js';

declare const self: Worker;
let db: Database | undefined;
let binding: { file: string; identity: string } | undefined;
const moved = new Int32Array(2);
const reply = (message: EntryPageResponse) => self.postMessage(message);

function assertFile(file: string, identity: string): void {
  const stat = statSync(file);
  if (realpathSync(file) !== file || stat.nlink !== 1 || `${stat.dev}:${stat.ino}` !== identity ||
      (db && (db.fileControl('main', constants.SQLITE_FCNTL_HAS_MOVED, moved) !== 0 || moved[0] !== 0)))
    throw new Error('Committed entry reader database identity changed');
}

self.addEventListener('message', (event: MessageEvent<EntryPageRequest>) => {
  const message = event.data;
  if (message.type === 'close') {
    try { db?.close(); db = undefined; reply({ type: 'closed' }); }
    catch { reply({ type: 'close-error' }); }
    return;
  }
  const { file, identity, sql, params } = message;
  try {
    // Only the SDK's committed entry payload SELECT, never transaction-local
    // SQL, schema inspection, metadata backfill, or arbitrary query execution.
    if (!/^SELECT record(?:, octet_length\(record\) AS raw_bytes)? FROM entries WHERE conversation_id = \?(?: AND id >= \?)?(?: AND id <= \?)? ORDER BY id (?:ASC|DESC) LIMIT \+\?$/.test(sql) ||
        params.length !== (sql.match(/\?/g)?.length ?? 0) || !params.every(Number.isSafeInteger) || params.at(-1)! <= 0)
      throw new Error('Unsupported committed entry page');
    if (binding && (binding.file !== file || binding.identity !== identity)) throw new Error('Committed entry reader binding changed');
    assertFile(file, identity);
    if (!db) {
      binding = { file, identity };
      db = new Database(file, { readonly: true, create: false, strict: true });
      try {
        db.exec('PRAGMA busy_timeout=0; PRAGMA query_only=ON; PRAGMA mmap_size=0;');
        assertFile(file, identity);
        if ((db.query('PRAGMA journal_mode').get() as {journal_mode:string}).journal_mode !== 'wal')
          throw new Error('Committed entry reader requires WAL');
      } catch (error) {
        db.close(); db = undefined;
        throw error;
      }
    }
    const rows = (prepareSqliteRead(db, sql).all(...params) as { record: string; raw_bytes?: number }[])
      .map(row => ({ entry: JSON.parse(row.record), ...(row.raw_bytes === undefined ? {} : { raw_bytes: row.raw_bytes }) }));
    assertFile(file, identity);
    reply({ type: 'page', rows });
  } catch (error) {
    const code = error instanceof Error ? (error as Error & { code?: string }).code : undefined;
    reply({ type: 'read-error', ...(/^SQLITE_[A-Z_]+$/.test(code ?? '') ? { code } : {}) });
  }
});
