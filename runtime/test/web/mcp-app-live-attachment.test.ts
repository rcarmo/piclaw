import { expect, test } from 'bun:test';
import { createMcpAppLiveAttachments } from '../../durable-engine/src/mcp/app-live-attachment.ts';
import type { LiveMcpAppTask } from '../../durable-engine/src/mcp/app-live-task.ts';

const target = { conversationId: 7 as LiveMcpAppTask['conversationId'], parentTaskId: 10 as LiveMcpAppTask['parentTaskId'],
  parentCallId: 'fixture', taskId: 11 as LiveMcpAppTask['taskId'], key: 'nested', registeredTool: 'fixture-app' };
const binding = { connectionId: 'fixture', revision: 1, accessEpoch: 'epoch', tool: 'fixture', uri: 'ui://fixture/echo' };

test('live view tokens match the admitted scope and do not refresh their expiry', () => {
  let clock = 1;
  const store = createMcpAppLiveAttachments(() => clock);
  const input = { target: { ...target }, binding: { ...binding }, generation: 'first' };
  const token = store.issue('owner,branch,step,origin,pair', input)!;
  input.target.key = 'different';
  expect(store.read('other,branch,step,origin,pair', token)).toBeUndefined();
  expect(store.read('owner,branch,step,other,pair', token)).toBeUndefined();
  expect(store.read('owner,branch,step,origin,pair', token)).toEqual({ target, binding, generation: 'first' });
  clock += 14 * 60_000;
  expect(store.read('owner,branch,step,origin,pair', token)?.target.key).toBe('nested');
  clock += 60_000;
  expect(store.read('owner,branch,step,origin,pair', token)).toBeUndefined();
});

test('capacity denies a new attachment without replacing existing authority', () => {
  let clock = 1;
  const store = createMcpAppLiveAttachments(() => clock);
  const first = store.issue('first', { target, binding, generation: 'first' })!;
  for (let i = 0; i < 127; i++) expect(store.issue('other', { target, binding, generation: 'other' })).toBeString();
  expect(store.issue('extra', { target, binding, generation: 'extra' })).toBeUndefined();
  expect(store.read('first', first)?.generation).toBe('first');
  clock += 15 * 60_000;
  expect(store.issue('extra', { target, binding, generation: 'extra' })).toBeString();
});
