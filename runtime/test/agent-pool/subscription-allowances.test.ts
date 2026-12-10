import { describe, expect, test } from 'bun:test';
import { createSubscriptionAllowances } from '../../src/agent-pool/subscription-allowances/index.js';
import { handleSubscriptionAllowances } from '../../src/channels/web/handlers/subscription-allowances.js';
import type { WebChannelLike } from '../../src/channels/web/core/web-channel-contracts.js';

const resetAt = '2030-01-01T00:00:00Z';
const jwt = (accountId: string) => `fake.${Buffer.from(JSON.stringify({ 'https://api.openai.com/auth': { chatgpt_account_id: accountId } })).toString('base64url')}.fixture`;
const oauth = (access: string, refresh = `${access}-refresh`) => ({ type: 'oauth' as const, access, refresh, expires: 9e12 });

function fixture(fetcher: (url: string, init: RequestInit) => Promise<Response>) {
  const credentials = new Map<string, ReturnType<typeof oauth> & { enterpriseUrl?: string }>();
  let now = 0;
  let goKey: string | null = null;
  const read = createSubscriptionAllowances({
    getProviderAuthStatus: provider => credentials.has(provider) ? { configured: true, source: 'stored' } :
      provider === 'opencode-go' && goKey ? { configured: true, source: 'environment' } : { configured: false },
    getAuth: async (provider: any) => {
      const token = provider === 'opencode-go' ? goKey : credentials.get(provider)?.access;
      return token ? { auth: { apiKey: token } } : undefined;
    },
  }, '/unused/auth.json', { readStored: provider => credentials.get(provider), fetcher, now: () => now });
  return { credentials, read, advance: (ms: number) => { now += ms; }, enableGo: () => { goKey = 'go-fixture'; } };
}

describe('subscription allowance accounts', () => {
  test('reads all six configured providers, with no inference and no inferred Codex window', async () => {
    const requests: string[] = [];
    const { credentials, read, enableGo } = fixture(async (url, init) => {
      requests.push(url);
      expect(init.method ?? 'GET').toBe('GET');
      expect(init.redirect).toBe('error');
      const headers = new Headers(init.headers);
      if (url.startsWith('https://chatgpt.com/')) {
        expect(headers.get('ChatGPT-Account-Id')).toBe('codex-fixture');
        return Response.json({ plan_type: 'plus', rate_limit: { primary_window: null, secondary_window: { used_percent: 46, reset_at: Date.parse(resetAt) / 1000 } }, credits: { balance: '120' } });
      }
      if (url.startsWith('https://api.github.com/')) {
        expect(headers.get('Authorization')).toBe('token github-refresh-fixture');
        return Response.json({ copilot_plan: 'individual', quota_reset_date: resetAt, token_based_billing: true, quota_snapshots: { premium_models: { entitlement: 100, remaining: 40, overage_permitted: true, overage_count: 7 }, completions: { unlimited: true } } });
      }
      if (url.startsWith('https://api.anthropic.com/')) {
        expect(new URL(url).pathname).toBe('/api/oauth/usage');
        return Response.json({ five_hour: { utilization: 20, resets_at: resetAt }, seven_day_opus: { utilization: 0 }, extra_usage: { is_enabled: false } });
      }
      if (url.startsWith('https://cli-chat-proxy.grok.com/')) return Response.json({ config: { creditUsagePercent: 18, prepaidBalance: { val: 750 } } });
      if (url.startsWith('https://radius.pi.dev/')) return Response.json({ currency: 'USD', balance: { available: 24.8 }, current_period: { ends_at: resetAt, actual_charged: 8.4 } });
      if (url.startsWith('https://opencode.ai/')) {
        expect(headers.get('Authorization')).toBe('Bearer go-fixture');
        const window = { status: 'ok', percent: 86, resetsAt: resetAt };
        return Response.json({ usage: { rolling: window, weekly: window, monthly: window } });
      }
      throw Error('unexpected destination');
    });
    credentials.set('openai-codex', oauth(jwt('codex-fixture')));
    credentials.set('github-copilot', oauth('copilot-fixture', 'github-refresh-fixture'));
    for (const id of ['anthropic', 'xai', 'radius']) credentials.set(id, oauth(`${id}-fixture`));
    enableGo();
    const accounts = await read(null);
    expect(requests).toHaveLength(6);
    expect(accounts).toHaveLength(6);
    const byId = Object.fromEntries(accounts.map(account => [account.provider, account.usage]));
    expect(byId['openai-codex']?.windows).toMatchObject([{ usedPercent: 46, durationSeconds: null }]);
    expect(byId['openai-codex']?.credits?.balance).toBe('120');
    expect(byId['github-copilot']?.windows[0]).toMatchObject({ usedPercent: 60, periodBasis: 'calendar-month-estimate' });
    expect(byId['github-copilot']?.allowances).toMatchObject([{ overageCount: 7, selected: true }, { unlimited: true }]);
    expect(byId.anthropic?.details).toEqual([{ label: 'Extra usage', value: 'Off' }]);
    expect(byId.anthropic?.windows).toMatchObject([{ durationSeconds: 18000 }, { usedPercent: 0, limitName: 'Opus' }]);
    expect(byId.xai?.windows[0]).toMatchObject({ usedPercent: 18, resetsAt: null, durationSeconds: null });
    expect(byId.radius?.balance).toEqual({ currency: 'USD', available: 24.8, monthSpend: 8.4 });
    expect(byId.radius?.windows).toEqual([]);
    expect(byId['opencode-go']?.windows.map(window => window.durationSeconds)).toEqual([18000, 604800, null]);
    expect(JSON.stringify(accounts)).not.toContain('github-refresh-fixture');
    expect(JSON.stringify(accounts)).not.toContain('Bearer');
  });

  test('coalesces reads, preserves same-account stale data, and honours Retry-After on manual refresh', async () => {
    let calls = 0;
    const { read, credentials, advance } = fixture(async () => ++calls === 1
      ? Response.json({ five_hour: { utilization: 20 } }) : new Response(null, { status: 429, headers: { 'Retry-After': '3600' } }));
    credentials.set('anthropic', oauth('anthropic-fixture'));
    const [initial, overlapping] = await Promise.all([read('anthropic'), read('anthropic', true)]);
    expect(initial).toEqual(overlapping);
    expect(calls).toBe(1);
    advance(61_000);
    const stale = await read('anthropic', true);
    expect(stale[0]).toMatchObject({ stale: true, usage: initial[0].usage });
    advance(300_000);
    expect(await read('anthropic', true)).toEqual(stale);
    expect(calls).toBe(2);
    credentials.delete('anthropic');
    expect(await read('anthropic')).toEqual([]);
  });

  test('discards an in-flight account result when its credential is replaced', async () => {
    const { promise, resolve } = Promise.withResolvers<Response>();
    const { promise: entered, resolve: signalEntered } = Promise.withResolvers<void>();
    const { read, credentials } = fixture(async () => { signalEntered(); return promise; });
    credentials.set('anthropic', oauth('old-fixture'));
    const pending = read('anthropic');
    await entered;
    credentials.set('anthropic', oauth('new-fixture'));
    resolve(Response.json({ five_hour: { utilization: 97 } }));
    expect(await pending).toEqual([]);
  });

  test('walks only the requested provider and does not probe unconfigured accounts', async () => {
    const { read, credentials } = fixture(async () => { throw new Error('must not fetch'); });
    expect(await read(null)).toEqual([]);
    credentials.set('anthropic', oauth('fixture'));
    expect(await read('xai')).toEqual([]);
  });
});

test('allowance route denies shared mode and rechecks the owner after the provider read', async () => {
  const req = new Request('http://localhost/agent/subscription-allowances?provider=radius');
  let mode = 'isolated-containers';
  let revoked = false;
  let reads = 0;
  const channel = {
    authGateway: { getPrincipal: () => revoked ? null : { mode, role: 'admin', userId: 'default', authentication: { sessionId: 'local' } } },
    agentPool: { getSubscriptionAllowances: (provider: string) => { expect(provider).toBe('radius'); reads++; revoked = true; return []; } },
  } as unknown as WebChannelLike;
  expect((await handleSubscriptionAllowances(channel, req, new URL(req.url))).status).toBe(403);
  expect(reads).toBe(0);
  mode = 'single-user';
  const response = await handleSubscriptionAllowances(channel, req, new URL(req.url));
  expect(response.status).toBe(403);
  expect(response.headers.get('Cache-Control')).toBe('private, no-store');
  expect(reads).toBe(1);
});

test('does not return an account revoked while another provider read is still pending', async () => {
  const slow = Promise.withResolvers<Response>();
  const fast = Promise.withResolvers<void>();
  const { read, credentials } = fixture(async url => {
    if (url.startsWith('https://api.anthropic.com/')) {
      fast.resolve();
      return Response.json({ five_hour: { utilization: 20 } });
    }
    return slow.promise;
  });
  credentials.set('anthropic', oauth('anthropic-fixture'));
  credentials.set('xai', oauth('xai-fixture'));
  const pending = read(null);
  await fast.promise;
  expect(await read('anthropic')).toHaveLength(1);
  credentials.delete('anthropic');
  slow.resolve(Response.json({ config: { creditUsagePercent: 18 } }));
  expect((await pending).map(account => account.provider)).toEqual(['xai']);
});

test('Copilot enterprise metadata cannot send the GitHub OAuth token to another destination', async () => {
  let requests = 0;
  const { read, credentials } = fixture(async url => {
    requests++;
    expect(url).toBe('https://api.ergonomics.ghe.com/copilot_internal/user');
    return Response.json({ copilot_plan: 'business' });
  });
  const credential = { ...oauth('copilot-fixture'), enterpriseUrl: 'other.example' };
  credentials.set('github-copilot', credential);
  expect((await read('github-copilot'))[0]?.usage).toBeNull();
  expect(requests).toBe(0);
  credentials.set('github-copilot', { ...credential, enterpriseUrl: 'https://ergonomics.ghe.com' });
  expect((await read('github-copilot'))[0]?.usage?.plan).toBe('business');
  expect(requests).toBe(1);
});
