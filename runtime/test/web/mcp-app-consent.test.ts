import { expect, test } from 'bun:test';
import { createMcpAppConsentChallenges, parseMcpAppOperation } from '../../durable-engine/src/mcp/app-consent.ts';
import type { McpAppWireOperation } from '../../durable-engine/src/mcp/app-wire-grant.ts';

const scope = { owner: 'operator', workspace: 'fixture', chat: 'web:fixture', branch: 'branch', scopeEpoch: 'epoch',
  origin: 'https://classic.fixture.test', sandbox: 'https://apps.isolated.test', attachment: 'view', document: 'document',
  connection: 'fixture', generation: 'first' };
const approved: McpAppWireOperation = { method: 'tools/call', name: 'fixture', arguments: { nested: { token: 'old' }, values: [1, 2] } };

function rpc(method: string, params: object) { return { jsonrpc: '2.0', id: 'fixture', method, params }; }

test('consent accepts only bounded, exact operation shapes, never a destination or arbitrary method', () => {
  expect(parseMcpAppOperation(rpc('tools/call', {name:'fixture',_meta:{progressToken:'fixture'}}))).toEqual({method:'tools/call',name:'fixture',arguments:{}});
  expect(parseMcpAppOperation(rpc('resources/read', {uri:'ui://fixture/%66oo'}))).toEqual({method:'resources/read',uri:'ui://fixture/%66oo'});
  for (const packet of [rpc('tools/list', {}), rpc('tools/call', {name:'fixture', server:'foreign'}),
    rpc('tools/call', {name:'fixture', arguments:[]}), rpc('tools/call', {name:'fixture', _meta:'forged'}), rpc('tools/call', {name:'fixture', arguments:{oversize:'x'.repeat(17 * 1024)}}),
    rpc('resources/read', {uri:' ui://fixture/echo'}), rpc('resources/read', {uri:'ui://fixture/echo', revision:12}),
    {jsonrpc:'2.0',method:'tools/call',params:{name:'fixture'}}]) {
    expect(parseMcpAppOperation(packet)).toBeUndefined();
  }
});

test('confirmation binds the exact view, source, destination and complete arguments; the token is single-use', () => {
  const store = createMcpAppConsentChallenges(() => 1);
  const input = structuredClone(approved);
  const token = store.issue(scope, input)!;
  const shown = store.read(token, scope)!;
  shown.arguments.nested = { token: 'forged' };
  expect(store.read(token, { ...scope, origin: 'https://foreign.test' })).toBeUndefined();
  expect(store.read(token, scope)).toEqual(approved);
  input.arguments.nested = { token: 'replaced' };
  let checks = 0;
  const check = () => { checks++; };
  expect(store.consume(token, scope, input, check)).toBeUndefined();
  for (const key of Object.keys(scope) as (keyof typeof scope)[]) {
    expect(store.consume(token, { ...scope, [key]: 'wrong' }, approved, check)).toBeUndefined();
  }
  expect(checks).toBe(0);
  expect(store.consume(token, scope, approved, check)).toEqual(approved);
  expect(store.consume(token, scope, approved, check)).toBeUndefined();
  expect(checks).toBe(1);
});

test('expiry, denial and a failed authority check cannot authorise a later effect', () => {
  let clock = 1;
  const store = createMcpAppConsentChallenges(() => clock);
  const first = store.issue(scope, approved)!;
  expect(() => store.consume(first, scope, approved, () => {throw Error('App retired');})).toThrow('App retired');
  expect(store.consume(first, scope, approved, () => {})).toBeUndefined();
  const rejected = store.issue(scope, approved)!;
  store.discard(rejected, scope);
  expect(store.consume(rejected, scope, approved, () => {})).toBeUndefined();
  const expired = store.issue(scope, approved)!;
  clock += 60_000;
  expect(store.consume(expired, scope, approved, () => {})).toBeUndefined();
});

test('one pending approval per scope, with exact revocation and bounded global capacity', () => {
  let clock = 1;
  const store = createMcpAppConsentChallenges(() => clock);
  const old = store.issue(scope, approved)!;
  expect(store.issue(scope, approved)).toBeUndefined();
  const replacement = { ...scope, document: 'replacement' };
  const next = store.issue(replacement, approved)!;
  store.revokeScope(scope);
  expect(store.consume(old, scope, approved, () => {})).toBeUndefined();
  expect(store.consume(next, replacement, approved, () => {})).toEqual(approved);
  for (let i = 0; i < 64; i++) expect(store.issue({ ...scope, attachment: String(i) }, approved)).toBeDefined();
  expect(store.issue(scope, approved)).toBeUndefined();
  clock += 60_000;
  expect(store.issue(scope, approved)).toBeDefined();
});
