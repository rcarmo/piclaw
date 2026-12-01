import { expect, test } from 'bun:test';
import { buildSessionContext } from '@earendil-works/pi-coding-agent';
import { adoptedJsonl } from './adopted-session-fixture.js';

const stamp = '2026-09-06T00:00:00.000Z';
const append = (rows: any[], entries: any[]) => {
  const copy = [...rows];
  let parentId = copy.at(-1).id;
  for (const entry of entries) {
    copy.push({ ...entry, parentId, timestamp: stamp });
    parentId = entry.id;
  }
  return JSON.stringify(copy[0]) + '\n' + copy.slice(1).map((entry) => JSON.stringify(entry)).join('\n') + '\n';
};

test('0.87.1 canonical projection omits context-edited content on reopen', () => {
  const { rows } = adoptedJsonl('/tmp/adoption', '/tmp/parent.jsonl');
  const jsonl = append(rows, [{ type: 'context_edit', id: 'omit', targetId: 'user', replacement: null }]);
  const entries = jsonl.trim().split("\n").slice(1).map(line => JSON.parse(line));
  // The upgraded SDK applies the edit; 0.85.1 would ignore this same JSONL.
  // Rollback must restore the pre-upgrade snapshot instead of reopening it.
  expect(buildSessionContext(entries).messages.some((message) => message.role === 'user')).toBe(false);
});
