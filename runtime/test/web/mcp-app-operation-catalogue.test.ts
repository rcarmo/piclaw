import { expect, test } from 'bun:test';
import { selectMcpAppOperation, validateMcpAppArguments } from '../../durable-engine/src/mcp/app-operation-catalogue.ts';
import type { Tool } from '@earendil-works/pi-mcp';

const make = (name: string, visibility?: unknown): Tool => ({
  name, inputSchema: { type: 'object' }, _meta: { ui: { visibility } },
});
const fixture = {
  tools: [make('app-only', ['app']), make('model-only', ['model']), make('both'),
    make('malformed', ['app', 'other']), make('duplicate', ['app']), make('duplicate', ['model']),
    { ...make('needs-task'), execution: { taskSupport: 'required' } } as Tool],
  resources: [{ uri: 'memory://workspace/result%31', name: 'Result' }],
  appResourceUri: 'ui://fixture/view',
};

test('selects only an unambiguous app-visible tool in the supplied connection publication', () => {
  const select = (name: string) => selectMcpAppOperation(fixture, { method: 'tools/call', name, arguments: {} });
  expect(select('app-only')).toEqual({ method: 'tools/call', tool: fixture.tools[0] });
  expect(select('both')).toEqual({ method: 'tools/call', tool: fixture.tools[2] });
  for (const name of ['model-only', 'malformed', 'duplicate', 'needs-task', 'App-only', 'foreign'])
    expect(select(name)).toBeUndefined();
  expect(selectMcpAppOperation({ ...fixture, tools: [] }, { method: 'tools/call', name: 'app-only', arguments: {} })).toBeUndefined();
});

test('validates a bounded safe subset before presenting a tool operation', () => {
  const schema = { type: 'object', required: ['command', 'files'], additionalProperties: false, properties: {
    command: { type: 'string', enum: ['scan', 'read'] }, files: { type: 'array', maxItems: 3, uniqueItems: true,
      items: { type: 'string', minLength: 1, maxLength: 128 } }, limit: { type: 'integer', minimum: 1, maximum: 20 },
    nested: { allOf: [{ type: 'object', properties: { enabled: { type: 'boolean' } } }, { maxProperties: 2 }] },
  } };
  expect(validateMcpAppArguments(schema, { command: 'scan', files: ['piclaw://result'], limit: 5 })).toBe(true);
  for (const args of [{ command: 'other', files: ['a'] }, { command: 'read' },
    { command: 'read', files: ['a', 'b', 'c', 'd'] }, { command: 'read', files: ['a', 'a'] },
    { command: 'read', files: [''] }, { command: 'read', files: ['a'], surprise: true }])
      expect(validateMcpAppArguments(schema, args)).toBe(false);
  const selected = selectMcpAppOperation({ ...fixture, tools: [{ ...make('scoped', ['app']), inputSchema: schema }] },
    { method: 'tools/call', name: 'scoped', arguments: { command: 'scan', files: ['a'] } });
  expect(selected?.method).toBe('tools/call');
  expect(selectMcpAppOperation({ ...fixture, tools: [{ ...make('scoped', ['app']), inputSchema: schema }] },
    { method: 'tools/call', name: 'scoped', arguments: { command: 'destroy', files: ['a'] } })).toBeUndefined();
});

test('unsupported or oversized schemas stay unavailable rather than weakening consent checks', () => {
  const value = { value: 'fixture' };
  expect(validateMcpAppArguments({ $schema: 'http://json-schema.org/draft-07/schema#', type: 'object', properties: { value: { type: 'string' } } }, value)).toBe(true);
  for (const schema of [
    { $ref: '#/definitions/operation' },
    { type: 'object', properties: { value: { type: 'string', pattern: '.*' } } },
    { type: 'object', format: 'uri', properties: {} },
    { $schema: 'https://example.invalid/custom-schema', type: 'object' },
    { type: 'object', properties: { absent: { $ref: '#/other' } } },
    { type: 'object', required: ['value', 'value'] },
    'oversize',
  ]) expect(validateMcpAppArguments(schema, value)).toBe(false);
  expect(validateMcpAppArguments({ type: 'object', description: 'x'.repeat(70 * 1024) }, value)).toBe(false);
});

test('selects only listed resource keys or the source App URI without normalising', () => {
  const read = (uri: string) => selectMcpAppOperation(fixture, { method: 'resources/read', uri });
  expect(read(fixture.appResourceUri)).toEqual({ method: 'resources/read', uri: fixture.appResourceUri });
  expect(read(fixture.resources[0]!.uri)).toEqual({ method: 'resources/read', uri: fixture.resources[0]!.uri });
  for (const uri of ['memory://workspace/result1', 'ui://other/view', 'ui://fixture/another', 'https://example.test/unlisted'])
    expect(read(uri)).toBeUndefined();
});
