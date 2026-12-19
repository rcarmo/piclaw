import { expect, test } from 'bun:test';
import { createMcpAppToolLifecycle } from '../../web/src/panes/mcp-app-tool-lifecycle.js';

const input = ['ui/notifications/tool-input', { arguments: { chart: 'fixture' } }];
const output = { content: [{ type: 'text', text: 'fixture' }] };
const result = ['ui/notifications/tool-result', output];
const cancelled = ['ui/notifications/tool-cancelled', { reason: 'Tool execution cancelled' }];
const fixture = (saved = false) => {
  const calls: unknown[][] = [];
  const view = createMcpAppToolLifecycle({ chart: 'fixture' }, (...packet) => calls.push(packet), saved ? { kind: 'result', result: output } : undefined);
  return { view, calls };
};

test('a saved view waits for initialization then receives input and result once, in order', () => {
  const { view, calls } = fixture(true);
  expect(calls).toEqual([]);
  view.initialized();
  view.initialized();
  view.settle({ kind: 'cancelled' });
  expect(calls).toEqual([input, result]);
});

test('live cancellation races with initialization without leaking a partial or later result', () => {
  const { view, calls } = fixture();
  view.settle({ kind: 'cancelled' });
  expect(calls).toEqual([]);
  view.initialized();
  view.settle({ kind: 'result', result: output });
  expect(calls).toEqual([input, cancelled]);
});

test('live result arrives later and does not repeat the input', () => {
  const { view, calls } = fixture();
  view.initialized();
  expect(calls).toEqual([input]);
  view.settle({ kind: 'result', result: output });
  view.settle({ kind: 'result', result: output });
  expect(calls).toEqual([input, result]);
});

test('a disposed attachment delivers neither buffered nor late notifications', () => {
  const unopened = fixture(true);
  unopened.view.close();
  unopened.view.initialized();
  expect(unopened.calls).toEqual([]);
  const mounted = fixture();
  mounted.view.initialized();
  mounted.view.close();
  mounted.view.settle({ kind: 'cancelled' });
  mounted.view.settle({ kind: 'result', result: output });
  expect(mounted.calls).toEqual([input]);
});
