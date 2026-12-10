#!/usr/bin/env bun

import { Database } from 'bun:sqlite';
import { resolve } from 'node:path';
import { auditTerminalSettlementIntegrity } from '../src/service-effects/current-piclaw/terminal-settlement-store.js';

const args = process.argv.slice(2);
const usage = 'Usage: bun runtime/scripts/audit-terminal-settlement.ts <closed-store-or-consistent-backup.sqlite>';
if (args.length === 1 && args[0] === '--help') {
  console.log(usage);
} else if (args.length !== 1 || args[0]!.startsWith('-')) {
  console.error(usage);
  process.exitCode = 2;
} else {
  try {
    using db = new Database(resolve(args[0]!), { readonly: true, strict: true });
    db.exec('PRAGMA foreign_keys=ON; PRAGMA query_only=ON');
    db.transaction(() => auditTerminalSettlementIntegrity(db))();
    console.log('Terminal settlement integrity audit passed.');
  } catch (error) {
    console.error(error instanceof Error ? error.message : 'Terminal settlement integrity audit failed.');
    process.exitCode = 1;
  }
}
