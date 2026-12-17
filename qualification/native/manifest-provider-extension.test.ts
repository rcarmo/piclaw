import './src/test-guard.js';
import { expect } from 'bun:test';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { createRuntimeModelServices } from '../../runtime/src/agent-pool/model-services.js';
import { getPiclawAgentDir } from '../../runtime/src/core/agent-dir.js';
import { initDatabase, closeDatabase } from '../../runtime/src/db/connection.js';
import { acquireRuntimeLock } from '../../runtime/src/runtime/single-instance.js';
import { createDefaultApplicationRuntime } from '../../runtime/durable-engine/src/default-application-runtime.js';
import { AgentPool } from '../../runtime/src/agent-pool.js';
import { WebChannel } from '../../runtime/src/channels/web.js';
import { handleGetAddons, handleInstallAddon, setAddonInstallTestHooksForTests } from '../../runtime/src/channels/web/handlers/addons.js';
import { AgentQueue } from '../../runtime/src/queue.js';
import { isolatedApplicationTest } from './src/isolated-application-test.js';

const test = isolatedApplicationTest(import.meta.url);
const json = (body: unknown, status?: number) => Response.json(body, { status });

test('a previously unknown extension installs without evaluation and supplies native Classic models after restart', async () => {
  const workspace = process.env.PICLAW_WORKSPACE!;
  const name = '@fixture/independent-provider', provider = 'fixture-independent';
  const extensions = join(workspace, '.pi/extensions');
  const installed = join(extensions, 'node_modules', name);
  mkdirSync(getPiclawAgentDir(), { recursive: true });
  writeFileSync(join(getPiclawAgentDir(), 'settings.json'), JSON.stringify({ defaultProvider: provider, defaultModel: 'test-model' }));
  const mark = join(workspace, 'provider-evaluated');
  const unapprovedMark = join(workspace, 'unapproved-evaluated');
  const unapprovedDir = join(extensions, 'node_modules/@fixture/unapproved');
  mkdirSync(unapprovedDir, { recursive: true });
  writeFileSync(join(unapprovedDir, 'package.json'), JSON.stringify({ name: '@fixture/unapproved', version: '1.0.0', pi: { extensions: ['index.ts'] } }));
  writeFileSync(join(unapprovedDir, 'index.ts'), `import { writeFileSync } from 'node:fs'; writeFileSync(${JSON.stringify(unapprovedMark)}, 'evaluated'); export default () => {};`);
  const unsupportedName = '@fixture/session-hook';
  const unsupportedDir = join(extensions, 'node_modules', unsupportedName);
  mkdirSync(unsupportedDir, { recursive: true });
  writeFileSync(join(unsupportedDir, 'package.json'), JSON.stringify({ name: unsupportedName, version: '1.0.0', pi: { extensions: ['index.ts'] } }));
  writeFileSync(join(unsupportedDir, 'index.ts'), 'export default pi => pi.on("session_start", () => {});');
  writeFileSync(join(extensions, 'package.json'), JSON.stringify({ private: true, dependencies: { [unsupportedName]: '1.0.0' } }));
  const packageDir = join(workspace, 'archive/package');
  mkdirSync(packageDir, { recursive: true });
  writeFileSync(join(packageDir, 'package.json'), JSON.stringify({ name, version: '1.0.0', type: 'module', pi: { extensions: ['index.ts'] } }));
  writeFileSync(join(packageDir, 'index.ts'), `import { writeFileSync } from 'node:fs';
    writeFileSync(${JSON.stringify(mark)}, 'evaluated');
    export default pi => pi.registerProvider(${JSON.stringify(provider)}, { api: 'openai-completions', baseUrl: 'https://provider.invalid/v1', apiKey: 'fixture-only', models: [{
      id: 'test-model', name: 'Test Model', reasoning: false, input: ['text'], contextWindow: 16384, maxTokens: 1024,
      cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
    }] });`);
  const archive = join(workspace, 'provider.tgz');
  const tar = Bun.spawnSync(['tar', 'czf', archive, '-C', join(workspace, 'archive'), 'package']);
  expect(tar.exitCode).toBe(0);
  process.env.PICLAW_DB_IN_MEMORY = '0';
  initDatabase();
  const owner = acquireRuntimeLock({ lockPath: join(workspace, 'runtime.lock'), strictOwnership: true, disabled: false });
  const fetchBefore = globalThis.fetch;
  const catalogue = 'https://fixture.invalid/provider-catalogue.json';
  const url = new URL(`https://fixture.invalid/agent/addons?catalog_url=${catalogue}`);
  globalThis.fetch = Object.assign(async (input: unknown) => Response.json({ addons: String(input) === catalogue ? [{
    slug: 'fixture-provider', name, version: '1.0.0', install: { kind: 'tarball', spec: 'https://fixture.invalid/provider.tgz' },
  }] : [] }), { preconnect: fetchBefore.preconnect });
  setAddonInstallTestHooksForTests({ async downloadUrlToFile(_url, target) { writeFileSync(target, readFileSync(archive)); } });
  const open = async () => {
    const models = await createRuntimeModelServices();
    const backend = await createDefaultApplicationRuntime(owner, async () => models);
    const queue = new AgentQueue();
    const pool = new AgentPool({ ...models, ...backend.sessionOptions });
    const channel = new WebChannel(backend.bind({ queue, agentPool: pool }));
    backend.attachChannel!(channel);
    return { channel, async close() { backend.stop(); await queue.shutdown(); await backend.close(); await channel.stop(); await pool.shutdown(); } };
  };
  let runtime: Awaited<ReturnType<typeof open>> | undefined;
  const list = async () => (await (await handleGetAddons(json, url, runtime!.channel.inspectAddonInstall)).json()) as { addons: any[] };
  try {
    runtime = await open();
    expect((await list()).addons.find(item => item.name === '@fixture/unapproved')).toMatchObject({ installed: true, active: false, installedProblem: expect.stringContaining('Install this extension directly') });
    expect(existsSync(unapprovedMark)).toBe(false);
    expect((await list()).addons.find(item => item.name === unsupportedName)).toMatchObject({ installed: true, active: false, installedProblem: expect.stringContaining('unsupported extension API') });
    const install = await handleInstallAddon(new Request(url, { method: 'POST', body: JSON.stringify({ slug: 'fixture-provider' }) }), json, url, runtime.channel.inspectAddonInstall);
    expect(install.status, await install.clone().text()).toBe(200);
    expect(existsSync(installed)).toBe(true);
    expect(existsSync(mark)).toBe(false);
    expect((await list()).addons.find(item => item.name === name)).toMatchObject({ installed: true, active: false, installedProblem: expect.stringContaining('Restart PiClaw') });
    await runtime.close(); runtime = undefined;
    runtime = await open();
    expect(existsSync(mark)).toBe(true);
    expect(existsSync(unapprovedMark)).toBe(false);
    const row = (await list()).addons.find(item => item.name === name);
    expect(row).toMatchObject({ installed: true, active: true });
    expect(row).not.toHaveProperty('installedProblem');
    const picker = await runtime.channel.handleAgentModels(new Request('https://fixture.invalid/agent/models?chat_jid=web:default'));
    expect(picker.status).toBe(200);
    expect(await picker.json()).toMatchObject({ models: expect.arrayContaining([`${provider}/test-model`]) });
    const selected = await runtime.channel.handleAgentMessage(new Request('https://fixture.invalid/agent/default/message', {
      method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ content: `/model ${provider}/test-model` }),
    }), '/agent/default/message');
    expect(selected.status).toBe(200);
    expect(await selected.json()).toMatchObject({ command: { status: 'success', model_label: `${provider}/test-model` } });
  } finally {
    setAddonInstallTestHooksForTests(null);
    globalThis.fetch = fetchBefore;
    await runtime?.close();
    await closeDatabase();
    owner.release();
  }
});
