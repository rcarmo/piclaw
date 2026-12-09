import type Database from 'bun:sqlite';
import { admitSqliteWrite } from '../../src/db/sqlite-async-admission.js';
import { assertAutoCompactionSettingWritable, getCompactionRuntimeConfig, setCompactionRuntimeConfig } from '../../src/core/config.js';

/** Host-wide settings, matching /auto-compact's existing scope. SDK reads these
 * at each decision; changing a policy never restarts or replays an operation. */
export function createHostCommandPolicy(root: Database, assertCurrent: () => void) {
  const key = 'native.auto-retry.v1';
  const read = () => {
    assertCurrent();
    const saved = root.query('SELECT value FROM router_state WHERE key=?').get(key) as {value:string} | null;
    if (saved && !['on', 'off'].includes(saved.value)) throw Error('Native retry policy is unreadable');
    // Retry transient provider failures by default. A saved 'off' remains an
    // explicit runtime-wide opt-out, which is required for operator control and
    // for upgrade compatibility with existing profiles.
    return { autoCompact: getCompactionRuntimeConfig().autoCompactionEnabled, autoRetry: saved == null ? true : saved.value === 'on' };
  };
  const set = async (name: 'autoCompact' | 'autoRetry', enabled: boolean): Promise<void> => {
    assertCurrent();
    if (typeof enabled !== 'boolean') throw Error('Boolean native policy required');
    if (name === 'autoCompact') {
      assertAutoCompactionSettingWritable(enabled);
      setCompactionRuntimeConfig({autoCompactionEnabled: enabled});
    }
    else if (name === 'autoRetry') await admitSqliteWrite(root, () => {
      root.query('INSERT OR REPLACE INTO router_state (key,value) VALUES (?,?)').run(key, enabled ? 'on' : 'off');
    }, assertCurrent, undefined, undefined, assertCurrent);
    else throw Error('Unknown native policy');
    assertCurrent();
  };
  return {read, set, settings: {
    // The SDK keeps active contexts and reconstructs inactive ones from SQLite.
    // Don't hold full transcripts for every conversation between turns.
    contextRetentionMs: 0,
    afterFailedRun: "continue" as const, // Drain distinct accepted inputs; never retry the failed run.
    // A provider throttle commonly clears after one minute. Keep the existing
    // opt-out, but give enabled retry enough bounded attempts to cross a normal
    // rate-limit window without repeating committed tool effects.
    get retry() { return {enabled: read().autoRetry, maxRetries: 5, baseDelayMs: 2_000, maxAgentDelayMs: 60_000}; },
    get compaction() { return {enabled: read().autoCompact}; },
  }};
}
