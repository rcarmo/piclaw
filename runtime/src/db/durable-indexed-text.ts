import type { Database } from 'bun:sqlite';

/** SDK migration 3 replaces JSON string literals in indexed text columns.
 * Read the ledger, not the contents: stored text can itself look like JSON.
 * Do not cache this across SDK startup, which can migrate the same database. */
export function durableUsesPlainIndexedText(db: Database): boolean {
  const ledger = db.query("SELECT 1 FROM main.sqlite_schema WHERE type='table' AND name='durable_schema'").get();
  if (!ledger) return false; // Historical format probes without an SDK ledger.
  const row = db.query<{ version: number | bigint }, []>('SELECT version FROM main.durable_schema WHERE singleton=1').get();
  switch (Number(row?.version)) {
    case 1: case 2: return false;
    case 3: return true;
    default: throw Error('Unsupported Durable SQLite migration ledger');
  }
}

export function durableIndexedText(db: Database): (text: string) => string {
  return durableUsesPlainIndexedText(db) ? text => text : JSON.stringify;
}
