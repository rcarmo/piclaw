#!/usr/bin/env bun
import { resolve } from 'node:path';
import type { TimelineMigrationMapping } from '../src/session-import/restore-legacy-timeline.js';

const usage = `Usage: bun runtime/scripts/migrate-v3-sessions.ts \\
  --source <offline-v3.sqlite> --candidate <separate-offline-v4.sqlite> \\
  --mapping <session-mapping.json> [--max-context-bytes <bytes>]`;
const args = process.argv.slice(2);
try {
  if (args.length === 1 && args[0] === '--help') console.log(usage);
  else {
    const inputs = new Map<string, string>();
    const flags = new Set(['--source','--candidate','--mapping','--max-context-bytes']);
    for (let i=0; i<args.length; i+=2) {
      const flag=args[i]!, value=args[i+1];
      if (!flags.has(flag) || inputs.has(flag) || !value || value.startsWith('--')) throw Error(usage);
      inputs.set(flag, value);
    }
    const source=inputs.get('--source'), candidate=inputs.get('--candidate'), mapping=inputs.get('--mapping');
    if (!source || !candidate || !mapping) throw Error(usage);
    const sessions: TimelineMigrationMapping[]=await Bun.file(resolve(mapping)).json();
    const maxContextBytes = inputs.has('--max-context-bytes') ? Number(inputs.get('--max-context-bytes')) : 32 * 1024;
    if (!Number.isSafeInteger(maxContextBytes) || maxContextBytes < 1024) throw Error('Invalid continuation budget');
    process.env.PICLAW_LOG_LEVEL ??= 'warn';
    const { restoreLegacyTimeline } = await import('../src/session-import/restore-legacy-timeline.js');
    const { restoreSessionContinuity } = await import('../durable-engine/src/offline-session-continuity.js');
    const timeline=await restoreLegacyTimeline({source,candidate,sessions});
    const context=await restoreSessionContinuity({source,candidate,sessions,maxContextBytes});
    console.log(JSON.stringify({ complete:true,timeline,context },null,2));
  }
} catch (error) {
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = 2;
}
