import { expect, test } from 'bun:test';
import { createMcpAppWireGrant } from '../../durable-engine/src/mcp/app-wire-grant.ts';

const uri = 'ui://server/view';
const failure = 'MCP App wire request not authorised';

test('a mounted resource read authorises only one exact wire request', () => {
  const grant = createMcpAppWireGrant({ method: 'resources/read', uri }, () => {});
  for (const [method, verb, params, id] of [
    ['resources/read', 'POST', { uri: 'ui://other/view' }, 1],
    ['resources/read', 'POST', { uri }, undefined],
    ['resources/read', 'POST', { uri, requestState: { retry: true } }, 1],
    ['resources/read', 'GET', { uri }, 1],
    ['tools/call', 'POST', { name: 'view' }, 1],
    ['notifications/cancelled', 'POST', { requestId: 1 }, undefined],
  ] as const) expect(() => grant.assertSend(method, verb, params, id)).toThrow(failure);
  grant.assertSend('resources/read', 'POST', { uri, _meta: { 'io.modelcontextprotocol/protocolVersion': '2026-07-28' } }, 1);
  expect(() => grant.assertSend('resources/read', 'POST', { uri }, 2)).toThrow(failure);
  expect(() => grant.assertSend('notifications/cancelled', 'POST', { requestId: 2 })).toThrow(failure);
  expect(() => grant.assertSend('notifications/cancelled', 'POST', { requestId: 1 }, 2)).toThrow(failure);
  grant.assertSend('notifications/cancelled', 'POST', { requestId: 1, reason: 'Timeout' });
  expect(() => grant.assertSend('notifications/cancelled', 'POST', { requestId: 1 })).toThrow(failure);
  grant.close();
  expect(() => grant.assertSend('resources/read', 'POST', { uri }, 3)).toThrow(failure);
});

test('reserved nested argument keys and values are wire identity; caller mutation cannot alter it', () => {
  const args = { choice: { token: 'fixture', _meta: { label: 1 } }, order: ['a', 'b'] };
  const grant = createMcpAppWireGrant({ method: 'tools/call', name: 'reference', arguments: args }, () => {});
  args.choice.token = 'changed';
  expect(() => grant.assertSend('tools/call', 'POST', { name: 'reference', arguments: args }, 1)).toThrow(failure);
  expect(() => grant.assertSend('tools/call', 'POST', { name: 'reference', arguments: { choice: { _meta: { label: 1 } }, order: ['a', 'b'] } }, 1)).toThrow(failure);
  grant.assertSend('tools/call', 'POST', { name: 'reference', arguments: { order: ['a', 'b'], choice: { _meta: { label: 1 }, token: 'fixture' } } }, 1);
  expect(() => grant.assertSend('tools/list', 'POST', {}, 2)).toThrow(failure);
});

test('a changed owner denies the physical send, including cancellation', () => {
  let current = true;
  const grant = createMcpAppWireGrant({ method: 'resources/read', uri }, () => { if (!current) throw Error('Owner revoked'); });
  grant.assertSend('resources/read', 'POST', { uri }, 1);
  current = false;
  expect(() => grant.assertSend('notifications/cancelled', 'POST', { requestId: 1 })).toThrow('Owner revoked');
});
