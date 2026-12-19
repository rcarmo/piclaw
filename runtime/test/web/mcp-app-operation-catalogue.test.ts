import { expect, test } from 'bun:test';
import { selectMcpAppOperation } from '../../durable-engine/src/mcp/app-operation-catalogue.ts';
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

test('selects only listed resource keys or the source App URI without normalising', () => {
  const read = (uri: string) => selectMcpAppOperation(fixture, { method: 'resources/read', uri });
  expect(read(fixture.appResourceUri)).toEqual({ method: 'resources/read', uri: fixture.appResourceUri });
  expect(read(fixture.resources[0]!.uri)).toEqual({ method: 'resources/read', uri: fixture.resources[0]!.uri });
  for (const uri of ['memory://workspace/result1', 'ui://other/view', 'ui://fixture/another', 'https://example.test/unlisted'])
    expect(read(uri)).toBeUndefined();
});
