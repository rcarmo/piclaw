import './src/test-guard.js';
import { expect, spyOn } from 'bun:test';
import { mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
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
import * as keychain from '../../runtime/src/secure/keychain.js';
import { isolatedApplicationTest } from './src/isolated-application-test.js';

isolatedApplicationTest(import.meta.url)('native SSH publishes the tool, routes only the current turn, and never falls back on remote failure', async () => {
  const workspace = process.env.PICLAW_WORKSPACE!, remote = join(workspace, 'remote fixture'), bin = join(workspace, 'bin');
  mkdirSync(remote); mkdirSync(bin); mkdirSync(getPiclawAgentDir(), { recursive: true });
  writeFileSync(join(workspace, 'sentinel.txt'), 'local proof');
  writeFileSync(join(remote, 'sentinel.txt'), 'remote proof');
  const path = process.env.PATH;
  process.env.PATH = `${bin}:${path}`;
  const wire = join(workspace, 'ssh-requests'), failure = join(workspace, 'fail-ssh');
  // No network, real SSH key or real credentials. Exercise the physical spawn
  // and a second working directory through a deterministic command substitute.
  writeFileSync(join(bin, 'ssh'), `#!/bin/sh
[ "$1" = -F ] && [ "$2" = none ] || exit 255
while [ "$1" != -- ]; do
  [ "$#" -gt 0 ] || exit 255
  if [ "$1" = -o ] && [ "$2" = StrictHostKeyChecking=yes ]; then strict=yes; fi
  shift
done
shift
[ "$strict" = yes ] && [ "$1" = fixture@fixture.invalid ] || exit 255
printf '%s\n' call >> '${wire}'
[ ! -f '${failure}' ] || exit 255
export HOME='${remote}'
cd "$HOME" || exit 255
exec /bin/sh -c "$2"
`, { mode: 0o700 });
  const lookup = spyOn(keychain, 'getKeychainEntry').mockImplementation(async name => {
    if (!['fixture-key', 'fixture-hosts'].includes(name)) throw Error('Unexpected credential lookup');
    return { name, type: 'secret', secret: 'fake fixture bytes' };
  });
  process.env.PICLAW_DB_IN_MEMORY = '0';
  initDatabase();
  const database = getDb();
  const owner = acquireRuntimeLock({ lockPath: join(workspace, 'native-ssh.lock'), strictOwnership: true, disabled: false });
  const credentials = createTestCredentialStore({});
  const model: Model<'openai-completions'> = { provider: 'fixture', id: 'ssh', name: 'SSH fixture', api: 'openai-completions',
    baseUrl: 'https://fixture.invalid', input: ['text'], reasoning: false, contextWindow: 100000, maxTokens: 1000,
    cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 } };
  const models = await ModelRuntime.create({ credentials, modelsPath: null, modelsStore: { read: async () => undefined, write: async () => {}, delete: async () => {} }, allowModelNetwork: false, refreshOnCreate: false });
  const profile = { action: 'set', ssh_target: `fixture@fixture.invalid:${remote}`, private_key_keychain: 'fixture-key', known_hosts_keychain: 'fixture-hosts' };
  const steps = [
    ['ssh', { ...profile, chat_jid: 'web:other' }, 'Cross-chat SSH control denied'],
    ['ssh', profile, 'SSH active for this turn'],
    ['ssh', { action: 'get' }, 'active for this turn'],
    ['read', { path: 'sentinel.txt' }, 'remote proof'],
    ['bash', { command: 'cat sentinel.txt' }, 'remote proof'],
    ['local_bash', { command: 'cat sentinel.txt' }, 'local proof'],
    ['write', { path: "test'file.txt", content: 'remote before' }, ''],
    ['edit', { path: "test'file.txt", edits: [{ oldText: 'remote before', newText: 'remote after' }] }, ''],
    ['find', { pattern: '*.txt' }, "test'file.txt"],
    ['grep', { pattern: 'remote after', path: "test'file.txt" }, 'remote after'],
    ['ls', { path: '.' }, "test'file.txt"],
    ['bash', { command: 'echo unsafe-fallback > forbidden.txt' }, 'Bash execution failed'],
    ['ssh', { action: 'clear' }, 'SSH cleared'],
    ['read', { path: 'sentinel.txt' }, 'local proof'],
    ['ssh', profile, 'SSH active for this turn'],
    null,
    ['ssh', { action: 'get' }, 'inactive'],
    ['read', { path: 'sentinel.txt' }, 'local proof'],
    null,
  ] as const;
  let calls = 0;
  let last: (typeof steps)[number] = null;
  const run: StreamFunction<'openai-completions'> = (physical, transcript) => {
    const out = createAssistantMessageEventStream();
    const advertised = getCurrentTools(transcript.messages).map(tool => tool.name);
    expect(advertised).toContain('ssh'); expect(advertised).toContain('local_bash');
    if (last) {
      const previous = transcript.messages.findLast(message => message.role === 'toolResult');
      expect(previous?.toolName).toBe(last[0]);
      const output = previous?.content.filter(part => part.type === 'text').map(part => part.text).join('\n') ?? '';
      expect(output).toContain(last[2]);
      expect(previous?.isError).toBe(calls === 1 || calls === 12);
    }
    if (calls === 11) writeFileSync(failure, 'unreachable');
    if (calls === 12) require('node:fs').unlinkSync(failure);
    const step = steps[calls++];
    expect(step).not.toBeUndefined();
    last = step ?? null;
    const message: AssistantMessage = { role: 'assistant', api: physical.api, provider: physical.provider, model: physical.id, timestamp: Date.now(),
      content: step ? [{ type: 'toolCall', id: `ssh-fixture-${calls}`, name: step[0], arguments: step[1] }] : [{ type: 'text', text: 'SSH fixture complete' }],
      stopReason: step ? 'toolUse' : 'stop', usage: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, totalTokens: 0,
        cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 } } };
    out.push({ type: 'done', reason: message.stopReason as 'toolUse' | 'stop', message }); out.end(message); return out;
  };
  models.registerNativeProvider({ id: model.provider, name: 'Fixture', getModels: () => [model],
    auth: { apiKey: { name: 'No credential needed', resolve: async () => ({ auth: {}, source: 'fixture' }) } }, stream: run, streamSimple: run });
  await models.refresh({ allowNetwork: false });
  const services = { modelRuntime: models, modelRegistry: { getAvailable: () => [model] } };
  const base = createRuntimeBaseServices({ dataDir: workspace });
  let backend: Awaited<ReturnType<typeof createDefaultApplicationRuntime>> | undefined, pool: AgentPool | undefined, channel: WebChannel | undefined;
  try {
    backend = await createDefaultApplicationRuntime(owner, async () => services as never);
    pool = new AgentPool({ credentialStore: credentials, ...services, ...backend.sessionOptions } as never);
    channel = new WebChannel(backend.bind({ queue: base.queue, agentPool: pool }));
    backend.attachChannel!(channel);
    for (const [index, content] of ['Use the disposable SSH profile', 'New turn stays local'].entries()) {
      const request = new Request('https://fixture/agent/default/message', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ content }) });
      expect((await handleAgentMessage(channel, request, '/agent/default/message', 'web:default', 'default')).status).toBe(201);
      const replies = () => database.query('SELECT content FROM messages WHERE is_terminal_agent_reply=1').all();
      const deadline = Date.now() + 12000;
      while (replies().length <= index && Date.now() < deadline) await Bun.sleep(15);
      expect(replies()).toHaveLength(index + 1);
      expect(JSON.stringify(replies())).toContain('SSH fixture complete');
    }
    expect(calls).toBe(steps.length);
    expect(lookup).toHaveBeenCalled();
    expect(readFileSync(join(remote, "test'file.txt"), 'utf8')).toBe('remote after');
    expect(readdirSync(workspace)).not.toContain('forbidden.txt');
    expect(readdirSync(workspace)).not.toContain("test'file.txt");
    expect(readdirSync(tmpdir()).filter(name => name.startsWith('piclaw-native-ssh-'))).toEqual([]);
    expect(readFileSync(wire, 'utf8').trim().split('\n').length).toBeGreaterThan(7);
  } finally {
    await backend?.close(); await channel?.stop(); await pool?.shutdown(); await base.queue.shutdown();
    await closeDatabase(); owner.release(); lookup.mockRestore(); process.env.PATH = path;
  }
}, 35000);
