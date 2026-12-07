import './src/test-guard.js';
import { expect } from 'bun:test';
import { join, dirname } from 'node:path';
import { mkdirSync, writeFileSync, readFileSync } from 'node:fs';
import { isolatedApplicationTest } from './src/isolated-application-test.js';
import { importSessionHistories } from '../../runtime/durable-engine/src/session-history-import.js';
import { createDefaultApplicationRuntime } from '../../runtime/durable-engine/src/default-application-runtime.js';
import { initDatabase, getDb, closeDatabase } from '../../runtime/src/db/connection.js';
import { getRuntimeConfigPaths } from '../../runtime/src/core/config.js';
import { acquireRuntimeLock } from '../../runtime/src/runtime/single-instance.js';
import { createTestCredentialStore } from '../../runtime/test/model-services-fixture.js';
import { ModelRuntime } from '../../node_modules/@earendil-works/pi-coding-agent';
import { AgentPool } from '../../runtime/src/agent-pool.js';
import { createRuntimeBaseServices } from '../../runtime/src/runtime/composition.js';
const applicationTest = isolatedApplicationTest(import.meta.url);
applicationTest('completed native session import binds to Core histories without source/config/task replay and reopens with stable identities', async () => {
  const workspace = process.env.PICLAW_WORKSPACE!, source = join(workspace, 'offline.jsonl'), timestamp = '2026-01-01T00:00:00.000Z';
  const usage = { input: 10, output: 1, cacheRead: 0, cacheWrite: 0, totalTokens: 11, cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 } };
  const messages = [
    { type: 'session', version: 3, id: 'source-history', timestamp, cwd: '/offline/source' },
    { type: 'message', id: 'user', parentId: null, timestamp, message: { role: 'user', timestamp: 1, content: 'HISTORY_ONLY' } },
    ...['a', 'b'].map(id => ({ type: 'message', id, parentId: 'user', timestamp, message: { role: 'assistant', timestamp: 2, content: [{ type: 'text', text: `SOURCE_BRANCH_${id}` }], api: 'openai-completions', provider: 'old-provider', model: 'old-model', stopReason: 'stop', usage } })),
    { type: 'session_info', id: 'a-name', parentId: 'a', timestamp, name: ' Shared Label ' },
    { type: 'session_info', id: 'b-name', parentId: 'b', timestamp, name: 'Previous Label' },
    { type: 'session_info', id: 'b-clear', parentId: 'b-name', timestamp, name: '' },
  ];
  writeFileSync(source, messages.map(entry => JSON.stringify(entry)).join('\n') + '\n'); const sourceBefore = readFileSync(source);
  const second = join(workspace, 'second.jsonl');
  const secondMessages = [{ ...messages[0], id: 'second-history' }, messages[1], messages[2],
    { type: 'custom_message', id: 'notice', parentId: 'a', timestamp, customType: 'legacy-notice', display: true, content: 'INERT_NOTICE' },
    { type: 'context_edit', id: 'edit', parentId: 'notice', timestamp, targetId: 'omitted-by-export', replacement: null },
  ];
  writeFileSync(second, secondMessages.map(entry => JSON.stringify(entry)).join('\n') + '\n');
  const secondBefore = readFileSync(second);
  process.env.PICLAW_DB_IN_MEMORY = '0';
  const paths = getRuntimeConfigPaths(); mkdirSync(dirname(paths.databasePath), { recursive: true });
  const imported = await importSessionHistories({ sources: [{ sourceFile: source, leaves: ['a-name', 'b-clear'] }, { sourceFile: second, name: 'Shared Label' }], destinationFile: paths.databasePath, historyOnly: true });
  expect(imported.flatMap(item => item.leaves.map(leaf => leaf.name))).toEqual(['Shared Label', 'offline', 'Shared Label']);
  const owner = acquireRuntimeLock({ lockPath: join(workspace, 'import-native-owner.lock'), strictOwnership: true, disabled: false });
  initDatabase(paths); const root = getDb();
  const historicalRows = root.query("SELECT id,record FROM entries WHERE json_extract(record,'$.kind')='app.imported-history' ORDER BY id").all();
  expect(historicalRows).toHaveLength(imported.reduce((total, item) => total + item.importedEntries, 0));
  expect(root.query("SELECT COUNT(*) AS count FROM entries WHERE json_extract(record,'$.model') IS NOT NULL").get()).toEqual({ count: 0 });
  let modelCalls = 0;
  const credentials = createTestCredentialStore({}), models = await ModelRuntime.create({ credentials, modelsPath: null, modelsStore: { read: async () => undefined, write: async () => {}, delete: async () => {} }, refreshOnCreate: false, allowModelNetwork: false });
  const model = { provider: 'fixture', id: 'gpt-6.1-sol', name: 'Current native default', api: 'openai-completions', baseUrl: 'https://invalid.invalid', contextWindow: 100000, maxTokens: 1000, input: ['text'], reasoning: false, cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 } };
  const forbidden = () => { modelCalls++; throw Error('History import/bootstrap must not call a model'); };
  models.registerNativeProvider({ id: 'fixture', name: 'Fixture', getModels: () => [model] as any, auth: { apiKey: { name: 'Keyless', resolve: async () => ({ auth: {}, source: 'fixture' }) } }, stream: forbidden as any, streamSimple: forbidden as any });
  const services: any = { modelRuntime: models, modelRegistry: { getAvailable: () => [model] } };
  let backend: Awaited<ReturnType<typeof createDefaultApplicationRuntime>> | undefined, pool: AgentPool | undefined;
  const base = createRuntimeBaseServices({ dataDir: workspace });
  try {
    backend = await createDefaultApplicationRuntime(owner, async () => services);
    pool = new AgentPool({ credentialStore: credentials, modelRuntime: models, modelRegistry: services.modelRegistry, ...backend.sessionOptions } as any);
    backend.bind({ queue: base.queue, agentPool: pool });
    const listBranches = () => root.query("SELECT chat_jid,branch_id,agent_name FROM chat_branches WHERE chat_jid LIKE 'web:imported:%' ORDER BY agent_name").all() as { chat_jid: string; branch_id: string; agent_name: string }[];
    const chats = listBranches();
    expect(chats.map(chat => chat.agent_name)).toEqual(['offline', 'shared-label', 'shared-label-2']);
    for (const chat of chats) {
      const tree = await pool.getSessionTreeForChat(chat.chat_jid);
      expect(JSON.stringify(tree)).toContain('HISTORY_ONLY');
      expect(tree.nodes.some(node => node.type === 'message' && node.role === 'assistant')).toBe(true);
    }
    expect(root.query("SELECT id,record FROM entries WHERE json_extract(record,'$.kind')='app.imported-history' ORDER BY id").all()).toEqual(historicalRows);
    expect(root.query('SELECT COUNT(*) AS count FROM tasks').get()).toEqual({ count: 0 }); expect(root.query('SELECT COUNT(*) AS count FROM submissions').get()).toEqual({ count: 0 });
    const identities = root.query(`SELECT owner_id,content FROM documents JOIN document_revisions ON document_id=documents.id WHERE documents.kind='app.application-identity' ORDER BY owner_id`).all();
    for (const item of imported) for (const leaf of item.leaves) expect(JSON.stringify(identities)).toContain(String(leaf.conversationId));
    await backend.close(); await pool.shutdown();
    // Migration 3 changes only these indexed values, not schema objects or records.
    // Reconstruct the v2 encoding on this disposable store before the real startup path.
    root.transaction(() => root.exec(`UPDATE tasks SET kind=json_quote(kind);
      UPDATE submissions SET request_id=json_quote(request_id) WHERE request_id IS NOT NULL;
      UPDATE documents SET kind=json_quote(kind), key_value=json_quote(key_value);
      UPDATE durable_schema SET version=2 WHERE singleton=1;`))();
    expect(root.query("SELECT id FROM documents WHERE owner_id=1 AND kind=?").get(JSON.stringify('app.application-conversations'))).not.toBeNull();
    backend = await createDefaultApplicationRuntime(owner, async () => services);
    expect(root.query('SELECT version FROM durable_schema').get()).toEqual({ version: 3 });
    expect(root.query(`SELECT owner_id,content FROM documents JOIN document_revisions ON document_id=documents.id WHERE documents.kind='app.application-identity' ORDER BY owner_id`).all()).toEqual(identities);
    expect(listBranches()).toEqual(chats);
    expect(readFileSync(source).equals(sourceBefore)).toBe(true); expect(readFileSync(second).equals(secondBefore)).toBe(true); expect(modelCalls).toBe(0);
  } finally { await backend?.close(); await pool?.shutdown(); await base.queue.shutdown(); await closeDatabase(); owner.release(); }
});
