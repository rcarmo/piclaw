import { expect, test } from 'bun:test';
import { isMcpAppRpc } from '../../src/channels/web/http/mcp-app-rpc.js';

const version = { jsonrpc: '2.0' };
const request = (params: unknown) => ({ ...version, id: 1, method: 'ui/initialize', params });

test('MCP App packets accept bounded requests, notifications and responses', () => {
  expect(isMcpAppRpc(request({ appInfo: { name: 'Fixture', version: '1' }, appCapabilities: {} }))).toBe(true);
  expect(isMcpAppRpc({ ...version, method: 'ui/notifications/initialized' })).toBe(true);
  expect(isMcpAppRpc({ ...version, id: 0, result: {} })).toBe(true);
  expect(isMcpAppRpc({ ...version, id: 'close-1', error: { code: -32601, message: 'Unavailable' } })).toBe(true);
});

test('MCP App packets reject ambiguous or malformed envelopes', () => {
  for (const packet of [null, [request({})], request([]), { ...version, id: null, method: 'ping' },
    { ...version, id: 1, method: 'ping', result: {} }, { ...version, result: {} },
    { ...version, id: 1, result: {}, error: { code: 1, message: 'Error' } },
    { ...version, id: 1, error: { code: 1, message: 42 } }]) {
    expect(isMcpAppRpc(packet)).toBe(false);
  }
});

test('MCP App packets reject non-JSON data and bound total text, structure and depth', () => {
  const cyclic: { self?: unknown } = {};
  cyclic.self = cyclic;
  let deep: unknown = {};
  for (let i = 0; i < 13; i++) deep = { deep };
  const shared = { text: 'x'.repeat(9000) };
  for (const params of [cyclic, deep, { a: shared, b: shared }, { text: 'x'.repeat(16 * 1024) },
    { items: Array(513).fill(0) }, { bytes: new Uint8Array(1) }, { value: NaN }, { value: 1n }]) {
    expect(isMcpAppRpc(request(params))).toBe(false);
  }
  expect(isMcpAppRpc(request({ text: 'x'.repeat(1000) }))).toBe(true);
});
