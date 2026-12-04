import { expect, test } from 'bun:test';

import {
  applyModelStatePayload,
  handleMessageResponseRefresh,
  loadAgentsBootstrap,
  refreshActiveChatAgents,
  refreshCurrentChatBranches,
  refreshModelState,
  updateAgentProfileFromEvent,
} from '../../web/src/ui/app-auth-bootstrap.js';

test('loadAgentsBootstrap maps agents, user profile, and default branding', async () => {
  let agentsState: Record<string, any> = {};
  let userState = { name: 'You', avatar_url: null, avatar_background: null };
  const brandingCalls: Array<[unknown, unknown]> = [];

  await loadAgentsBootstrap({
    getAgents: async () => ({
      agents: [
        { id: 'default', name: 'Pi Prime', avatar_url: 'default.png' },
        { id: 'writer', name: 'Writer' },
      ],
      user: {
        name: ' Ada ',
        avatar_url: ' avatar.png ',
        avatar_background: ' #111111 ',
      },
    }),
    setAgents: (next) => {
      agentsState = typeof next === 'function' ? next(agentsState) : next;
    },
    setUserProfile: (next) => {
      userState = typeof next === 'function' ? next(userState) : next;
    },
    applyBranding: (name, avatarUrl) => {
      brandingCalls.push([name, avatarUrl]);
    },
  });

  expect(Object.keys(agentsState).sort()).toEqual(['default', 'writer']);
  expect(agentsState.default.name).toBe('Pi Prime');
  expect(userState).toEqual({
    name: 'Ada',
    avatar_url: 'avatar.png',
    avatar_background: '#111111',
  });
  expect(brandingCalls).toEqual([['Pi Prime', 'default.png']]);
});

test('updateAgentProfileFromEvent updates default agent + applies branding cache-bust', () => {
  const agentsRef = {
    current: {
      default: { id: 'default', name: 'Pi', avatar_url: 'old.png' },
    },
  };
  let agentsState = { ...agentsRef.current };
  const brandingCalls: Array<{ name: unknown; avatar: unknown; version: number | null | undefined }> = [];

  updateAgentProfileFromEvent({
    payload: {
      agent_id: 'default',
      agent_name: 'Pi New',
      agent_avatar: 'next.png',
    },
    agentsRef,
    setAgents: (next) => {
      agentsState = typeof next === 'function' ? next(agentsState) : next;
    },
    applyBranding: (name, avatar, version) => {
      brandingCalls.push({ name, avatar, version });
    },
  });

  expect(agentsState.default).toMatchObject({
    name: 'Pi New',
    avatar_url: 'next.png',
  });
  expect(brandingCalls).toHaveLength(1);
  expect(brandingCalls[0].name).toBe('Pi New');
  expect(brandingCalls[0].avatar).toBe('next.png');
  expect(brandingCalls[0].version).toBeNull(); // Avatar URL carries the persisted content revision.
});

test('applyModelStatePayload only applies present model fields', () => {
  const updates: Record<string, unknown> = {
    model: null,
    thinkingLevel: 'unchanged',
    supportsThinking: 'unchanged',
    providerUsage: 'unchanged',
  };

  applyModelStatePayload({
    payload: {
      current: 'gpt-5',
      thinking_level: 'xhigh',
      thinking_level_label: 'max',
      supports_thinking: true,
      provider_usage: { prompt: 100 },
    },
    setActiveModel: (next) => {
      updates.model = typeof next === 'function' ? (next as (prev: unknown) => unknown)(updates.model) : next as unknown;
    },
    setActiveThinkingLevel: (next) => {
      updates.thinkingLevel = typeof next === 'function' ? (next as (prev: unknown) => unknown)(updates.thinkingLevel) : next as unknown;
    },
    setSupportsThinking: (next) => {
      updates.supportsThinking = typeof next === 'function'
        ? (next as (prev: boolean | unknown) => unknown)(updates.supportsThinking as boolean)
        : next;
    },
    setActiveModelUsage: (next) => {
      updates.providerUsage = typeof next === 'function' ? (next as (prev: unknown) => unknown)(updates.providerUsage) : next as unknown;
    },
  });

  expect(updates).toEqual({
    model: 'gpt-5',
    thinkingLevel: 'max',
    supportsThinking: true,
    providerUsage: { prompt: 100 },
  });
});

test('refreshModelState applies the initial payload when the active-chat ref has not been primed yet', async () => {
  const applied: any[] = [];

  refreshModelState({
    currentChatJid: 'web:default',
    getAgentModels: async () => ({ current: null, models: [], model_options: [] }),
    activeChatJidRef: { current: '' },
    applyModelState: (payload) => {
      applied.push(payload);
    },
  });

  await new Promise((resolve) => setTimeout(resolve, 0));
  expect(applied).toEqual([{ current: null, models: [], model_options: [] }]);
});

test('refreshModelState applies a null fallback when model refresh fails for the active chat', async () => {
  const applied: any[] = [];

  refreshModelState({
    currentChatJid: 'web:default',
    getAgentModels: async () => {
      throw new Error('network');
    },
    activeChatJidRef: { current: 'web:default' },
    applyModelState: (payload) => {
      applied.push(payload);
    },
  });

  await new Promise((resolve) => setTimeout(resolve, 0));
  expect(applied).toEqual([null]);
});

test('refreshCurrentChatBranches clears rows when branch refresh fails', async () => {
  let rows: any[] = [{ chat_jid: 'stale-branch' }];

  refreshCurrentChatBranches({
    currentRootChatJid: 'chat-a',
    getChatBranches: async () => {
      throw new Error('network');
    },
    setCurrentChatBranches: (next) => {
      rows = typeof next === 'function' ? next(rows) : next;
    },
  });

  await new Promise((resolve) => setTimeout(resolve, 0));
  expect(rows).toEqual([]);
});

test('handleMessageResponseRefresh triggers queue refresh only for queued responses', () => {
  const counters = {
    active: 0,
    branches: 0,
    context: 0,
    autoresearch: 0,
    queue: 0,
  };

  const run = (response: Record<string, unknown>) => {
    handleMessageResponseRefresh({
      response,
      refreshActiveChatAgents: () => { counters.active += 1; },
      refreshCurrentChatBranches: () => { counters.branches += 1; },
      refreshContextUsage: () => { counters.context += 1; },
      refreshAutoresearchStatus: () => { counters.autoresearch += 1; },
      refreshQueueState: () => { counters.queue += 1; },
    });
  };

  run({ ok: true });
  run({ queued: 'followup' });

  expect(counters).toEqual({
    active: 2,
    branches: 2,
    context: 2,
    autoresearch: 2,
    queue: 1,
  });
});

test('refreshActiveChatAgents merges active + archived branch rows for target chat', async () => {
  let rows: any[] = [];

  refreshActiveChatAgents({
    currentChatJid: 'chat-a',
    getActiveChatAgents: async () => ({
      chats: [
        { chat_jid: 'chat-a', root_chat_jid: 'chat-a', agent_name: 'Primary', is_active: true },
      ],
    }),
    getChatBranches: async () => ({
      chats: [
        { chat_jid: 'chat-a', root_chat_jid: 'chat-a', agent_name: 'Primary branch' },
        { chat_jid: 'chat-b', root_chat_jid: 'chat-a', agent_name: 'Branch', archived_at: '2026-01-01T00:00:00.000Z' },
      ],
    }),
    activeChatJidRef: { current: 'chat-a' },
    setActiveChatAgents: (next) => {
      rows = typeof next === 'function' ? next(rows) : next;
    },
  });

  await new Promise((resolve) => setTimeout(resolve, 0));

  expect(rows.map((row) => row.chat_jid).sort()).toEqual(['chat-a', 'chat-b']);
});

test('the inventory owns archive state even when the activity snapshot is older', async () => {
  const archived = { chat_jid: 'web:archived', agent_name: 'Branch', archived_at: '2026-11-27T18:00:00Z' };
  const rows = await refreshActiveChatAgents({
    currentChatJid: 'web:default', activeChatJidRef: { current: 'web:default' },
    getActiveChatAgents: async () => ({ chats: [{ ...archived, archived_at: null, is_active: true }] }),
    getChatBranches: async () => ({ chats: [archived] }),
    setActiveChatAgents: () => {},
  });
  expect(rows).toEqual([{ ...archived, is_active: false }]);
});

test('obsolete and failed post-mutation replies leave both session lists intact', async () => {
  const setRows = () => { throw Error('A stale or failed read must not replace the list'); };
  const expected = { chats: [{ chat_jid: 'web:archived', agent_name: 'Branch' }] };
  const common = { getChatBranches: async () => expected, isCurrent: () => false };
  await refreshCurrentChatBranches({ ...common, currentRootChatJid: 'web:default', setCurrentChatBranches: setRows });
  await refreshActiveChatAgents({ ...common, currentChatJid: 'web:default', activeChatJidRef: { current: 'web:default' },
    getActiveChatAgents: async () => expected, setActiveChatAgents: setRows });
  const failed = { getChatBranches: async () => { throw Error('fixture offline'); }, fresh: true };
  await refreshCurrentChatBranches({ ...failed, currentRootChatJid: 'web:default', setCurrentChatBranches: setRows });
  await refreshActiveChatAgents({ ...failed, currentChatJid: 'web:default', activeChatJidRef: { current: 'web:default' },
    getActiveChatAgents: async () => expected, setActiveChatAgents: setRows });
});

test('unavailable session inventory cannot overwrite the last successful list with an empty result', async () => {
  const setRows = () => { throw Error('A failed session inventory is not empty'); };
  const statuses: string[] = [];
  const options = { currentChatJid: 'web:default', activeChatJidRef: { current: 'web:default' },
    getActiveChatAgents: async () => ({ chats: [{ chat_jid: 'web:default', agent_name: 'main', is_active: true }] }),
    getChatBranches: async () => { throw Error('fixture offline'); },
    setActiveChatAgents: setRows, onInventoryStatus: (status: string) => { statuses.push(status); } };
  expect(await refreshActiveChatAgents(options)).toBeNull();
  expect(statuses).toEqual(['loading', 'unavailable']);
  let settled: unknown;
  expect(await refreshActiveChatAgents({ ...options, getChatBranches: async () => ({ chats: [] }),
    setActiveChatAgents: next => { settled = next; } })).toEqual([]);
  expect(settled).toEqual([]);
  expect(statuses.slice(2)).toEqual(['loading', 'ready']);
});

test('branch rows are usable while activity is held; old activity cannot replace them after navigation', async () => {
  const main = { chat_jid: 'web:default', agent_name: 'main' };
  const research = { chat_jid: 'web:research', agent_name: 'research' };
  const activity = Promise.withResolvers<{ chats: unknown[] }>();
  const committed = Promise.withResolvers<void>();
  const activeChatJidRef = { current: main.chat_jid };
  const writes: unknown[] = [];
  const request = refreshActiveChatAgents({ currentChatJid: main.chat_jid, activeChatJidRef,
    getActiveChatAgents: () => activity.promise, getChatBranches: async () => ({ chats: [main, research] }),
    setActiveChatAgents: rows => { writes.push(rows); committed.resolve(); } });
  await committed.promise;
  expect(await request).toEqual([main, research]);
  expect(writes).toEqual([[main, research]]);
  activeChatJidRef.current = research.chat_jid;
  activity.resolve({ chats: [{ ...main, is_active: true }] });
  await activity.promise;
  await Promise.resolve();
  expect(writes).toEqual([[main, research]]);
});
