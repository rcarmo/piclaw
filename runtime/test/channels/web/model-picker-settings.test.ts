import { expect, test } from 'bun:test';
import { join } from 'node:path';
import { getRuntimeConfigPaths } from '../../../src/core/config.js';
import { withTempWorkspaceEnv } from '../../helpers.js';
import { closeDatabase, getDb, initDatabase } from '../../../src/db/connection.js';
import { extensionKvSet, extensionKvGet } from '../../../src/db/extension-kv.js';
import { handleModelPickerSettings, readModelPickerPreferences } from '../../../src/channels/web/handlers/model-picker-settings.js';
import { handleAgentModelsRequest, type AgentStatusContext } from '../../../src/channels/web/agent/agent-status.js';
import type { AuthenticatedPrincipal } from '../../../src/core/access-types.js';
import { filterModelPickerEntries, latestModelPickerScope } from '../../../web/src/ui/model-picker-scope.js';

const origin = 'https://local';
const owner: AuthenticatedPrincipal = {
  kind: 'local', userId: 'default', username: 'default', displayName: 'Owner', role: 'admin', mode: 'single-user', homeChatJid: 'web:default',
  authentication: { method: 'local', sessionId: null, expiresAt: null },
};
const a = 'fixture-a/vendor/Model', b = 'fixture-b/vendor/Model';
const json = (body: unknown, status = 200) => Response.json(body, { status });

test('one durable picker preference applies across chat reads without changing their models or Pi/Delegate policy', async () => {
  await withTempWorkspaceEnv('picker-settings-', {}, async ({ store }) => {
    const paths = { ...getRuntimeConfigPaths(), databasePath: join(store, 'picker.sqlite') };
    initDatabase(paths);
    const events: unknown[] = [];
    let principal: AuthenticatedPrincipal | null = owner;
    let available = [a, b];
    const channel = {
      json, authGateway: { getPrincipal: () => principal, isAuthEnabled: () => true },
      agentPool: { getAvailableModelPickerIds: () => available },
      broadcastEvent: (type: string, value: unknown) => events.push([type, value]),
    } as unknown as Parameters<typeof handleModelPickerSettings>[0];
    const post = (body: unknown, requestOrigin: string | null = origin) => handleModelPickerSettings(channel,
      new Request(`${origin}/agent/settings/model-picker`, { method: 'POST', headers: requestOrigin ? { origin: requestOrigin } : {}, body: JSON.stringify(body) }));
    const selection = { revision: 0, enabled: true, model_ids: [b, a, b] };
    const chatModels = new Map([['web:one', a], ['web:two', b]]);
    const read = async (id: string) => (await handleAgentModelsRequest(new Request(`${origin}/agent/models?chat_jid=${id}`), {
      json, defaultChatJid: 'web:one', getProviderReadyCompletedForInstance: () => true,
      getAvailableModels: async (chat: string) => ({ current: chatModels.get(chat), models: [a, b], scoped_model_filter_active: true, enabled_model_patterns: ['fixture-*/vendor/*'] }),
    } as AgentStatusContext)).json();
    try {
      getDb().transaction(() => extensionKvSet('delegate', 'config', { approved_models: [a] }, 'global')).immediate();
      expect((await post(selection, null)).status).toBe(403);
      expect((await post(selection, 'https://other.invalid')).status).toBe(403);
      principal = null;
      expect((await post(selection)).status).toBe(403);
      principal = owner;
      for (const model_ids of [[], ['fixture-a/*'], ['fixture-a/vendor/model'], ['notQualified']]) {
        expect((await post({ ...selection, model_ids })).status).toBe(400);
      }
      expect((await post({ ...selection, excess: 'x'.repeat(1024 * 1024) })).status).toBe(400);
      expect(events).toHaveLength(0);
      const first = await post(selection);
      expect(first.status).toBe(200);
      expect((await first.json()).model_picker).toEqual({ revision: 1, enabled: true, model_ids: [a, b] });
      expect((await post(selection)).status).toBe(409);
      available = [b];
      expect((await post({ revision: 1, enabled: true, model_ids: [a] })).status).toBe(400);
      expect((await post({ revision: 1, enabled: false, model_ids: [a, b] })).status).toBe(200);
      expect((await post({ revision: 2, enabled: true, model_ids: [b] })).status).toBe(200);
      await closeDatabase(); initDatabase(paths);
      const persisted = { revision: 3, enabled: true, model_ids: [b] };
      expect(readModelPickerPreferences()).toEqual(persisted);
      expect(events.at(-1)).toEqual(['model_picker_scope_changed', persisted]);
      expect(events).toHaveLength(3);
      for (const [chat, model] of chatModels) {
        const payload = await read(chat);
        expect(payload).toMatchObject({ current: model, models: [a, b], model_picker: persisted, enabled_model_patterns: ['fixture-*/vendor/*'] });
        expect(filterModelPickerEntries(payload.models.map((key: string) => ({ key })), payload.model_picker)).toEqual([{ key: b }]);
      }
      expect(extensionKvGet('delegate', 'config', 'global')).toEqual({ approved_models: [a] });
    } finally { await closeDatabase(); }
  });
});

test('picker scopes intersect the supplied catalogue and ignore older reads or events', () => {
  const catalogue = [{ key: a, current: true }, { key: b, current: false }];
  const scope = { revision: 2, enabled: true, model_ids: [b, 'retired/model'] };
  expect(latestModelPickerScope(scope, { revision: 1, enabled: false, model_ids: [] })).toBe(scope);
  expect(filterModelPickerEntries(catalogue, scope)).toEqual([catalogue[1]!]);
  expect(filterModelPickerEntries([catalogue[0]!], scope)).toEqual([]);
  expect(filterModelPickerEntries(catalogue, { ...scope, enabled: false })).toBe(catalogue);
  expect(catalogue[0]?.current).toBe(true);
});
