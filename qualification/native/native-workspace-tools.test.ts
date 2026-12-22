import './src/test-guard.js';
import { expect } from 'bun:test';
import { mkdirSync, symlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { ModelRuntime } from '@earendil-works/pi-coding-agent';
import { createAssistantMessageEventStream, getCurrentTools, type AssistantMessage, type Model, type StreamFunction } from '@earendil-works/pi-ai';
import { createTestCredentialStore } from '../../runtime/test/model-services-fixture.js';
import { createDefaultApplicationRuntime } from '../../runtime/durable-engine/src/default-application-runtime.js';
import { closeDatabase, getDb, initDatabase } from '../../runtime/src/db/connection.js';
import { getPiclawAgentDir } from '../../runtime/src/core/agent-dir.js';
import { acquireRuntimeLock } from '../../runtime/src/runtime/single-instance.js';
import { createRuntimeBaseServices } from '../../runtime/src/runtime/composition.js';
import { AgentPool } from '../../runtime/src/agent-pool.js';
import { WebChannel } from '../../runtime/src/channels/web.js';
import { handleAgentMessage } from '../../runtime/src/channels/web/handlers/agent.js';
import { captureNoteIndexBinding } from '../../runtime/src/note-retrieval/access.js';
import { loadEnvironmentOverrides } from '../../runtime/src/environment-overrides.js';
import { getChatProject } from '../../runtime/src/db/chat-project.js';
import { setBackgroundWorkspaceIndexRefreshRequesterForTests } from '../../runtime/src/workspace-search.js';
import { isolatedApplicationTest } from './src/isolated-application-test.js';

isolatedApplicationTest(import.meta.url)('nine workspace tools run in the default Durable foreground turn', async () => {
  const workspace = process.env.PICLAW_WORKSPACE!;
  mkdirSync(join(workspace, 'notes'), { recursive: true }); mkdirSync(getPiclawAgentDir(), { recursive: true });
  writeFileSync(join(workspace, 'notes/tool-proof.md'), '# Plover handbook\n\nPlover Handbook is the name of the example handbook.\n');
  writeFileSync(join(workspace, 'notes/run-proof.ts'), '#!/usr/bin/env bun\nconsole.log("fixture");\n');
  symlinkSync('/etc/passwd', join(workspace, 'outside.txt'));
  process.env.PICLAW_DB_IN_MEMORY = '0';
  initDatabase(); const db = getDb();
  const owner = acquireRuntimeLock({ lockPath: join(workspace, 'workspace-tools.lock'), strictOwnership: true, disabled: false });
  const credentials = createTestCredentialStore({});
  const model: Model<'openai-completions'> = { provider: 'fixture', id: 'tool-parity', name: 'Workspace fixture', api: 'openai-completions',
    baseUrl: 'https://fixture.invalid', input: ['text'], reasoning: false, contextWindow: 100000, maxTokens: 1000,
    cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 } };
  const models = await ModelRuntime.create({ credentials, modelsPath: null, modelsStore: { read: async () => undefined, write: async () => {}, delete: async () => {} }, allowModelNetwork: false, refreshOnCreate: false });
  let browser: { port: number; identity: object } | null = null;
  const requests: string[] = [], opens: unknown[] = [], refreshes: unknown[] = [];
  const originalFetch = globalThis.fetch, originalSocket = globalThis.WebSocket;
  const endpoint = 'http://127.0.0.1:9224';
  const makeBrowser = () => ({ port: 9224, identity: {} });
  let replaceBrowserAfterFetch = false;
  globalThis.fetch = Object.assign(async (input: string | URL | Request, opts?: RequestInit) => {
    const url = new URL(input instanceof Request ? input.url : input);
    if (url.origin !== endpoint || url.pathname !== "/json/list" || opts?.redirect !== "error") throw Error("Unexpected CDP fixture fetch");
    requests.push('GET /json/list');
    if (replaceBrowserAfterFetch) browser = makeBrowser();
    return Response.json([{ id: 'tab-1', title: 'fixture tab', url: 'https://fixture.invalid/', type: 'page', webSocketDebuggerUrl: 'ws://untrusted.invalid/' }]);
  }, { preconnect: originalFetch.preconnect }) as typeof fetch;
  globalThis.WebSocket = class extends EventTarget {
    static OPEN = 1; readyState = 1;
    constructor(url: string) {
      super(); expect(url).toBe("ws://127.0.0.1:9224/devtools/page/tab-1");
      requests.push('GET /devtools/page/tab-1');
      queueMicrotask(() => this.dispatchEvent(new Event('open')));
    }
    send(message: string) {
      const call = JSON.parse(message); expect(call.method).toBe('Runtime.evaluate');
      queueMicrotask(() => this.dispatchEvent(new MessageEvent('message', { data: JSON.stringify({ id: call.id, result: { result: { value: { title: 'Fixture title', text: 'Fixture body' } } } }) })));
    }
    close() { this.readyState = 3; }
  } as unknown as typeof WebSocket;
  type Step = [name: string, args: object | (() => object), expected: string | null];
  const steps: Step[] = [
    ['env', { action: 'set', name: 'PARITY_DEMO', value: 'blue' }, 'PARITY_DEMO set'],
    ['env', { action: 'get', name: 'PARITY_DEMO' }, 'PARITY_DEMO is set'],
    ['env', { action: 'set', name: 'PATH', value: '/forbidden' }, null],
    ['chat_project', { action: 'set', repository_url: 'https://github.com/example/example' }, 'github.com/example/example'],
    ['list_scripts', { scope: 'workspace', query: 'run-proof' }, 'notes/run-proof.ts'],
    ['provider_quota', {}, 'unsupported'],
    ['open_workspace_file', { path: 'outside.txt' }, null],
    ['open_workspace_file', { path: 'notes/tool-proof.md' }, 'Opened notes/tool-proof.md'],
    ['cdp_browser', { action: 'tabs' }, null],
    ['cdp_browser', () => { browser = makeBrowser(); return { action: 'tabs' }; }, 'fixture tab'],
    ['cdp_browser', { action: 'open', url: 'file:///outside' }, null],
    ['cdp_browser', { action: 'inspect', tab_id: 'tab-1' }, 'Fixture body'],
    ['cdp_browser', () => { replaceBrowserAfterFetch = true; return { action: 'inspect', tab_id: 'tab-1' }; }, null],
    ['memory_query', { query: 'Plover Handbook' }, 'notes/tool-proof.md'],
    ['memory_get', () => reference!, 'Plover Handbook is the name'],
    ['refresh_workspace_index', {}, 'Workspace index refresh queued'],
    ['env', { action: 'clear', name: 'PARITY_DEMO' }, 'PARITY_DEMO cleared'],
  ];
  let calls = 0, reference: { chunk_id: string; source_revision: string } | undefined;
  const toolNames = [...new Set(steps.map(([name]) => name))];
  const stream: StreamFunction<'openai-completions'> = (physical, transcript) => {
    const out = createAssistantMessageEventStream();
    const offered = getCurrentTools(transcript.messages).map(tool => tool.name);
    expect(toolNames).toHaveLength(9);
    for (const name of toolNames) expect(offered).toContain(name);
    if (calls > 0) {
      const [name, , expected] = steps[calls - 1]!;
      const previous = transcript.messages.findLast(message => message.role === 'toolResult');
      expect(previous?.toolName).toBe(name);
      const result = previous?.content.filter(part => part.type === 'text').map(part => part.text).join('\n') ?? '';
      if (expected !== null) expect(result).toContain(expected);
      expect(previous?.isError).toBe(expected === null);
      if (name === 'memory_query') {
        const { chunk_id, source_revision } = JSON.parse(result).hits[0];
        reference = { chunk_id, source_revision };
      }
      if (name === 'env' && expected === 'PARITY_DEMO is set') expect(result).not.toContain('blue');
    }
    const step = steps[calls++];
    const message: AssistantMessage = { role: 'assistant', api: physical.api, provider: physical.provider, model: physical.id, timestamp: Date.now(),
      content: step ? [{ type: 'toolCall', id: `workspace-fixture-${calls}`, name: step[0], arguments: (typeof step[1] === 'function' ? step[1]() : step[1]) as Record<string, unknown> }] : [{ type: 'text', text: 'Nine tools verified' }],
      stopReason: step ? 'toolUse' : 'stop', usage: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, totalTokens: 0,
        cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 } } };
    out.push({ type: 'done', reason: message.stopReason as 'toolUse' | 'stop', message }); out.end(message); return out;
  };
  const base = createRuntimeBaseServices({ dataDir: workspace });
  let backend: Awaited<ReturnType<typeof createDefaultApplicationRuntime>> | undefined, pool: AgentPool | undefined, channel: WebChannel | undefined;
  try {
    const index = spawn(process.execPath, ['-e', "const {runNoteIndexPhase}=await import('./src/note-retrieval/coordinator.ts');await runNoteIndexPhase();"],
      { cwd: join(import.meta.dir, '../../runtime'), env: process.env, stdio: ['ignore', 'ignore', 'inherit', 'pipe'] });
    const settled = once(index, 'exit'); (index.stdio[3] as NodeJS.WritableStream).end(JSON.stringify(captureNoteIndexBinding()));
    expect((await settled)[0]).toBe(0);
    setBackgroundWorkspaceIndexRefreshRequesterForTests(params => refreshes.push(params));
    models.registerNativeProvider({ id: model.provider, name: 'Fixture', getModels: () => [model],
      auth: { apiKey: { name: 'No credential needed', resolve: async () => ({ auth: {}, source: 'fixture' }) } }, stream, streamSimple: stream });
    await models.refresh({ allowNetwork: false });
    const services = { modelRuntime: models, modelRegistry: { getAvailable: () => [model] } };
    backend = await createDefaultApplicationRuntime(owner, async () => services as never);
    pool = new AgentPool({ credentialStore: credentials, ...services, ...backend.sessionOptions } as never);
    channel = new WebChannel(backend.bind({ queue: base.queue, agentPool: pool }));
    channel.requestWorkspaceFileOpen = async (...args) => { opens.push(args); return { opened: true }; };
    channel.currentManagedBrowser = () => browser;
    backend.attachChannel!(channel);
    const request = new Request('https://fixture/agent/default/message', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ content: 'Exercise the workspace tools' }) });
    expect((await handleAgentMessage(channel, request, '/agent/default/message', 'web:default', 'default')).status).toBe(201);
    const replies = () => db.query('SELECT content FROM messages WHERE is_terminal_agent_reply=1').all();
    const deadline = Date.now() + 12000;
    while (!replies().length && Date.now() < deadline) await Bun.sleep(15);
    expect(JSON.stringify(replies())).toContain('Nine tools verified');
    expect(calls).toBe(steps.length + 1);
    expect(requests).toEqual(['GET /json/list', 'GET /json/list', 'GET /devtools/page/tab-1', 'GET /json/list']);
    expect(opens).toEqual([['web:default', 'notes/tool-proof.md', 'tool-proof.md']]);
    expect(refreshes).toContainEqual({ scope: 'all' });
    expect(loadEnvironmentOverrides()).not.toHaveProperty('PARITY_DEMO');
    expect(getChatProject('web:default').repository_url).toBe('https://github.com/example/example');
  } finally {
    await backend?.close(); await channel?.stop(); await pool?.shutdown(); await base.queue.shutdown();
    globalThis.fetch = originalFetch; globalThis.WebSocket = originalSocket; setBackgroundWorkspaceIndexRefreshRequesterForTests(null); await closeDatabase(); owner.release();
  }
}, 35000);
