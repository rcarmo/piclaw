import './src/test-guard.js';
import { expect, spyOn } from 'bun:test';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { SessionManager } from '../../node_modules/@earendil-works/pi-coding-agent';
import { getPiclawAgentDir } from '../../runtime/src/core/agent-dir.js';
import { extensionKvSet } from '../../runtime/src/db/extension-kv.js';
import { storeChatMetadata } from '../../runtime/src/db/messages.js';
import { archiveChatBranch } from '../../runtime/src/db/chat-branches.js';
import { isolatedApplicationTest } from './src/isolated-application-test.js';
import { nativeGoalFixture } from './src/native-goal-default-fixture.js';

const test = isolatedApplicationTest(import.meta.url);
const original = 'web:default';
for (const state of ['available', 'missing', 'disabled'] as const) test(`native Classic can configure a new root and its fork before the first turn (${state} default)`, async () => {
  const profile = getPiclawAgentDir();
  mkdirSync(profile, { recursive: true });
  const settings = join(profile, 'settings.json');
  writeFileSync(settings, JSON.stringify({ defaultProvider: 'fixture', defaultModel: 'lifecycle' }));
  const legacy = [spyOn(SessionManager, 'create'), spyOn(SessionManager, 'open'), spyOn(SessionManager, 'inMemory')];
  const requested: string[] = [];
  const f = await nativeGoalFixture(false, false, (_attempt, _transcript, model) => {
    requested.push(model);
    return [{ type: 'text', text: 'First native reply' }];
  }, undefined, undefined, undefined, true);
  const request = (path: string, value?: unknown) => new Request(`https://fixture${path}`, value === undefined ? undefined : {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(value),
  });
  const picker = async (chat: string) => {
    const response = await f.channel.handleAgentModels(request(`/agent/models?chat_jid=${encodeURIComponent(chat)}`));
    expect(response.status).toBe(200);
    return await response.json() as { current: string | null; models: string[]; model_picker: { enabled: boolean; model_ids: string[] } };
  };
  const send = (chat: string, content: string) => f.channel.handleAgentMessage(request(`/agent/default/message?chat_jid=${encodeURIComponent(chat)}`, { content }), '/agent/default/message');
  try {
    expect((await picker(original)).current).toBe('fixture/lifecycle');
    await f.addAlternateModel();
    if (state === 'missing') writeFileSync(settings, JSON.stringify({ defaultProvider: 'fixture', defaultModel: 'not-in-catalogue' }));
    if (state === 'disabled') f.root.transaction(() => extensionKvSet('piclaw-ui', 'model-picker',
      { revision: 1, enabled: true, model_ids: ['fixture/alternate'] }, 'global')).immediate();
    const priorSettings = readFileSync(settings, 'utf8');
    const created = await f.channel.handleAgentRootSessionCreate(request('/agent/root-session', { agent_name: 'Model Window' }));
    const { branch, error } = await created.json() as { branch: { chat_jid: string; branch_id: string }; error?: string };
    expect(created.status, error).toBe(201);
    const chat = branch.chat_jid;
    const basePort = f.backend.sessionOptions.getDurableSession!(chat)!;
    expect(basePort.branchId).toBe(branch.branch_id);
    expect(await picker(chat)).toMatchObject({ current: state === 'available' ? 'fixture/lifecycle' : null, models: expect.arrayContaining(['fixture/alternate']) });
    const forked = await f.channel.handleAgentBranchFork(request('/agent/branch-fork', { source_chat_jid: chat, agent_name: 'New child' }));
    const child = (await forked.json() as { branch: { chat_jid: string }; error?: string });
    expect(forked.status, child.error).toBe(201);
    const fork = child.branch.chat_jid;
    expect((await picker(fork)).current).toBe(state === 'available' ? 'fixture/lifecycle' : null);
    if (state !== 'available') {
      const denied = await send(chat, 'No model yet');
      expect(denied.status).toBe(409);
      expect(await denied.json()).toMatchObject({ accepted: false, code: 'model_selection_required' });
    }
    if (state === 'disabled') {
      const deniedInheritance = await f.channel.handleAgentBranchFork(request('/agent/branch-fork', { source_chat_jid: original, agent_name: 'Disabled inheritance' }));
      expect(deniedInheritance.status).toBe(201);
      const parentFork = await deniedInheritance.json() as { branch: { chat_jid: string } };
      expect((await picker(parentFork.branch.chat_jid)).current).toBeNull();
      expect((await picker(chat)).model_picker).toMatchObject({ enabled: true, model_ids: ['fixture/alternate'] });
      const disallowed = await send(chat, '/model fixture/lifecycle');
      expect(await disallowed.json()).toMatchObject({ command: { status: 'error' } });
      expect((await picker(chat)).current).toBeNull();
    }
    for (const target of [chat, fork]) {
      const selection = await send(target, '/model fixture/alternate');
      expect(selection.status).toBe(200);
      expect(await selection.json()).toMatchObject({ command: { status: 'success', model_label: 'fixture/alternate' } });
    }
    expect(f.root.query('SELECT count(*) n FROM submissions').get()).toEqual({ n: 0 });
    expect(f.root.query('SELECT count(*) n FROM messages').get()).toEqual({ n: 0 });
    expect(f.calls()).toBe(0);
    expect((await picker(original)).current).toBe('fixture/lifecycle');
    expect(readFileSync(settings, 'utf8')).toBe(priorSettings);
    // Metadata-only session from the affected build. Reopen binds it without
    // prompting, while an archived root does not acquire a new route.
    storeChatMetadata('web:older-root', new Date().toISOString(), 'Older root');
    storeChatMetadata('web:older-archived', new Date().toISOString(), 'Older archived');
    archiveChatBranch('web:older-archived');
    expect(f.backend.sessionOptions.getDurableSession!('web:older-root')).toBeUndefined();
    await f.reopen();
    expect(f.backend.sessionOptions.getDurableSession!('web:older-archived')).toBeUndefined();
    expect(f.backend.sessionOptions.getDurableSession!(chat)?.sessionId).toBe(basePort.sessionId);
    expect((await picker(chat)).current).toBe('fixture/alternate');
    expect((await picker(fork)).current).toBe('fixture/alternate');
    expect((await picker('web:older-root')).current).toBe(state === 'available' ? 'fixture/lifecycle' : null);
    for (const target of [chat, fork]) {
      const accepted = await send(target, 'First native prompt');
      expect(accepted.status).toBe(201);
      const { submission_id } = await accepted.json() as { submission_id: number };
      f.held.release();
      await f.until(() => f.status(submission_id) === 'done' && !!f.root.query('SELECT 1 FROM messages WHERE chat_jid=? AND is_terminal_agent_reply=1').get(target));
      expect((await picker(target)).current).toBe('fixture/alternate');
    }
    expect(f.calls()).toBe(2);
    expect(requested).toEqual(['fixture/alternate', 'fixture/alternate']);
    for (const spy of legacy) expect(spy).not.toHaveBeenCalled();
  } finally { await f.close(); for (const spy of legacy) spy.mockRestore(); }
}, 30_000);

test('native root registration and SDK model controls roll back together on writer failure', async () => {
  const f = await nativeGoalFixture();
  const snapshot = () => ['chats', 'chat_branches', 'conversations', 'documents'].map(table => f.root.query(`SELECT * FROM ${table} ORDER BY rowid`).all());
  try {
    const before = snapshot();
    const controller = new AbortController(); controller.abort();
    await expect(f.pool.createRootChatSession('blocked-root', { signal: controller.signal })).rejects.toMatchObject({ name: 'AbortError' });
    await expect(f.pool.createRootChatSession('blocked-root', { authorise() { throw Error('revoked caller'); } })).rejects.toThrow('revoked caller');
    expect(snapshot()).toEqual(before);
    f.root.exec(`CREATE TRIGGER broken_root BEFORE INSERT ON chat_branches WHEN new.chat_jid='web:blocked-root'
      BEGIN SELECT RAISE(ABORT,'fixture root write refused'); END`);
    await expect(f.pool.createRootChatSession('blocked-root')).rejects.toThrow('fixture root write refused');
    expect(snapshot()).toEqual(before);
    expect(f.backend.sessionOptions.getDurableSession!('web:blocked-root')).toBeUndefined();
    f.root.exec('DROP TRIGGER broken_root');
    await f.reopen();
    const created = await f.pool.createRootChatSession('blocked-root');
    expect(await f.backend.sessionOptions.getDurableSession!(created.chat_jid)?.readModel?.()).toBe('fixture/lifecycle');
    await expect(f.pool.createRootChatSession('blocked-root')).rejects.toThrow('already exists');
    expect(f.root.query("SELECT count(*) n FROM chat_branches WHERE chat_jid='web:blocked-root'").get()).toEqual({ n: 1 });
    expect(f.calls()).toBe(0);
  } finally { await f.close(); }
}, 30_000);
