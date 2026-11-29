import { afterEach, expect, test } from 'bun:test';
import { createWebChannelTestFixture } from './helpers/web-channel-fixture.js';
import { WebAuthGateway } from '../../../src/channels/web/auth/auth-gateway.js';
import { OOBE_PROVIDER_READY_COMPLETED_INSTANCE_KEY } from '../../../src/channels/web/oobe-instance-state.js';
import { closeDatabase } from '../../../src/db/connection.js';
import { createWebSession, revokeUserWebSession } from '../../../src/db/web-sessions.js';

let cleanup: (() => void) | undefined;
afterEach(async () => { await closeDatabase(); cleanup?.(); cleanup = undefined; });

test.each(['', '&context=0'])('in-flight Classic UI status does not publish after login revocation (%s)', async suffix => {
  const f = await createWebChannelTestFixture({ workspace: 'temp' });
  cleanup = f.cleanup;
  const { channel } = f;
  channel.authGateway = new WebAuthGateway({ accessMode: 'single-user', passkeyMode: 'passkey-only',
    totpSecret: '', internalSecret: '', sessionTtlSeconds: 120, hasTls: true }, {
    json: (value, status = 200) => channel.json(value, status), challenges: {} as never, failureTracker: {} as never,
  });
  expect(channel.authGateway.isAuthEnabled()).toBe(true);
  const row = createWebSession('synthetic-status-cookie', 'default', 120, 'passkey');
  f.db.setRouterState(OOBE_PROVIDER_READY_COMPLETED_INSTANCE_KEY, 'true');

  const entered = Promise.withResolvers<void>(), result = Promise.withResolvers<unknown>();
  const ctx = channel.endpointContexts.agentStatus();
  ctx.getAvailableModels = () => { entered.resolve(); return result.promise; };
  ctx.getContextUsageForChat = async () => null;
  ctx.getContextRevisionForChat = async () => 'synthetic-revision';
  ctx.getTokenUsageForChat = () => null;
  const request = () => new Request(`https://fixture.invalid/agent/status?ui=1${suffix}`, {
    headers: { cookie: 'piclaw_session=synthetic-status-cookie' },
  });
  const pending = channel.handleRequest(request());
  try {
    await Promise.race([entered.promise, pending.then(response => { throw Error(`Fixture did not start UI status (HTTP ${response.status})`); })]);
    expect(revokeUserWebSession('default', row.session_id!)).toBe(true);
    result.resolve({ current: 'synthetic-result-after-revoke' });
    const response = await pending;
    expect(response.status).toBe(403);
    expect(response.headers.get('cache-control')).toBe('private, no-store');
    expect(await response.text()).not.toContain('synthetic-result-after-revoke');
    expect((await channel.handleRequest(request())).status).not.toBe(200);
  } finally {
    result.resolve({});
    await Promise.allSettled([pending]);
  }
});
