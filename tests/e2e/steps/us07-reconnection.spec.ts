import { test, expect } from '../support/world';
import { sel } from '../support/selectors';
import { sendAndRead, stubControl, waitStubStarted } from '../support/deterministic-turn';

const primarySsePath = '/sse/stream';

async function trackNextPrimarySse(page: import('@playwright/test').Page) {
  const before = await page.evaluate((primaryPath) => {
    const state = (window as any).__e2eSse;
    if (!state.recordedSources) {
      state.recordedSources = [];
      const Native = window.EventSource;
      window.EventSource = class extends Native {
        constructor(url: string | URL, options?: EventSourceInit) {
          super(url, options);
          state.recordedSources.push({ source: this, url: String(url) });
        }
      };
    }
    const count = state.recordedSources.filter((entry: { url: string }) => entry.url.includes(primaryPath)).length;
    // The Classic native client treats online as a fresh connectivity
    // opportunity and immediately replaces the current authoritative stream.
    window.dispatchEvent(new Event('online'));
    return count;
  }, primarySsePath);
  await page.waitForFunction(({ before, primaryPath }) => {
    const state = (window as any).__e2eSse;
    const primary = (state.recordedSources || []).filter((entry: { url: string }) => entry.url.includes(primaryPath));
    return primary.length > before && primary.at(-1).source.readyState === EventSource.OPEN;
  }, { before, primaryPath: primarySsePath }, { timeout: 10_000 });
  await expect(page.locator(sel.composeInput)).toBeEditable();
}

async function disconnect(page: import('@playwright/test').Page) {
  // The fixture records the last EventSource, which can be the native A2UI peer
  // after the main stream receives its connected event. Replace the stream so
  // this scenario retains an explicit reference to Classic's /sse/stream.
  await trackNextPrimarySse(page);
  const errors = await page.evaluate(() => (window as any).__e2eSse.errors);
  await page.context().setOffline(true);
  // Chromium's offline switch may leave an established stream open. Close the
  // authoritative Classic stream and inject its transport error; reconnect is
  // still owned by the product SSEClient rather than test-created networking.
  await page.evaluate((primaryPath) => {
    const state = (window as any).__e2eSse;
    const entry = [...state.recordedSources].reverse().find((candidate: { source: EventSource; url: string }) => candidate.url.includes(primaryPath) && candidate.source.readyState !== EventSource.CLOSED);
    if (!entry) throw new Error('Authoritative Classic SSE stream was not found');
    entry.source.close();
    entry.source.dispatchEvent(new Event('error'));
    state.disconnectedPrimarySource = entry.source;
  }, primarySsePath);
  await page.waitForFunction(before => (window as any).__e2eSse.errors > before, errors, { timeout: 10_000 });
}

async function reconnect(page: import('@playwright/test').Page) {
  const before = await page.evaluate((primaryPath) => (window as any).__e2eSse.recordedSources.filter((entry: { url: string }) => entry.url.includes(primaryPath)).length, primarySsePath);
  await page.context().setOffline(false);
  // Some Chromium versions emit online before the context command settles;
  // dispatching it as well is idempotent because the wake lifecycle is guarded.
  await page.evaluate(() => window.dispatchEvent(new Event('online')));
  await page.waitForFunction(({ before, primaryPath }) => {
    const primary = (window as any).__e2eSse.recordedSources.filter((entry: { url: string }) => entry.url.includes(primaryPath));
    return primary.length > before && primary.at(-1).source.readyState === EventSource.OPEN;
  }, { before, primaryPath: primarySsePath }, { timeout: 10_000 });
  // A callback from the closed generation must not enter the live Classic
  // projection. A stale connected frame with impossible version data is a
  // visible canary: only an unfenced handler would show the update warning.
  await page.evaluate(() => {
    const stale = (window as any).__e2eSse.disconnectedPrimarySource as EventSource | undefined;
    stale?.dispatchEvent(new MessageEvent('connected', { data: JSON.stringify({ app_asset_version: 'e2e-stale-stream' }) }));
  });
  await page.waitForTimeout(100);
  await expect(page.getByText('New UI available', { exact: true })).toHaveCount(0);
  await expect(page.locator(sel.composeInput)).toBeEditable();
}

test.afterEach(async ({ authedPage: page }) => {
  await page.context().setOffline(false);
  await stubControl('clear');
});

test.describe('US-07: SSE Reconnection', () => {
  test('SSE reconnects after network drop', async ({ authedPage: page }) => {
    await disconnect(page);
    await reconnect(page);
    await sendAndRead(page, 'after-network-drop', 'Say hello');
  });

  test('messages delivered during disconnect appear after reconnect', async ({ authedPage: page }) => {
    await stubControl('hold', 'disconnected-response');
    await page.locator(sel.composeInput).fill('[e2e-id:disconnected-response] Say hello');
    await page.keyboard.press('Enter');
    await waitStubStarted('disconnected-response');
    await disconnect(page);
    await stubControl('release', 'disconnected-response');
    const chat = new URL(page.url()).searchParams.get('chat_jid')!;
    await expect.poll(async () => {
      const response = await fetch(`${process.env.PICLAW_E2E_URL}/timeline?limit=100&chat_jid=${encodeURIComponent(chat)}`, { headers: { 'x-piclaw-internal-secret': process.env.PICLAW_E2E_INTERNAL_SECRET! }, signal: AbortSignal.timeout(5000) });
      if (!response.ok) throw new Error(`Fixture timeline read failed: ${response.status}`);
      const body = await response.json() as { posts?: Array<{ data?: { content?: string; type?: string } }> };
      return body.posts?.filter(post => post.data?.type === 'agent_response' && String(post.data?.content).includes('E2E response disconnected-response.')).length || 0;
    }, { timeout: 15_000 }).toBe(1);
    await reconnect(page);
    await expect(page.locator(sel.postContent).filter({ hasText: 'E2E response disconnected-response.' })).toHaveCount(1, { timeout: 15_000 });
  });

  test('no auto-reload loop on version drift', async ({ authedPage: page }) => {
    await sendAndRead(page, 'before-version-drift');
    await trackNextPrimarySse(page);
    let navigations = 0;
    page.on('framenavigated', frame => { if (frame === page.mainFrame()) navigations++; });
    const identity = await page.evaluate(() => { (window as any).__e2eDocumentIdentity = 'same-document'; return location.href; });
    await page.evaluate((primaryPath) => {
      const primary = [...(window as any).__e2eSse.recordedSources].reverse().find((entry: { source: EventSource; url: string }) => entry.url.includes(primaryPath));
      if (!primary) throw new Error('Authoritative Classic SSE stream was not found');
      for (let attempt = 0; attempt < 2; attempt++) {
        primary.source.dispatchEvent(new MessageEvent('connected', { data: JSON.stringify({ app_asset_version: 'e2e-new-version' }) }));
      }
    }, primarySsePath);
    await expect(page.getByText('New UI available', { exact: true })).toHaveCount(1);
    await expect(page.getByText('Reload this page to apply the latest interface update.', { exact: true })).toBeVisible();
    await sendAndRead(page, 'after-version-drift');
    expect(navigations).toBe(0);
    expect(page.url()).toBe(identity);
    expect(await page.evaluate(() => (window as any).__e2eDocumentIdentity)).toBe('same-document');
  });

  test('agent status correct after reconnect', async ({ authedPage: page }) => {
    await disconnect(page);
    await reconnect(page);
    await sendAndRead(page, 'status-after-reconnect');
    await expect(page.locator(sel.stopButton)).not.toBeVisible();
  });

  test('page refresh recovers all state', async ({ authedPage: page }) => {
    await sendAndRead(page, 'retained-on-refresh');
    await page.reload({ waitUntil: 'domcontentloaded' });
    await expect(page.locator(sel.postContent).filter({ hasText: 'E2E response retained-on-refresh.' })).toHaveCount(1, { timeout: 10_000 });
    await expect(page.locator(sel.composeInput)).toBeEditable();
  });

  test('queue state refreshes after reconnect', async ({ authedPage: page }) => {
    await stubControl('hold', 'queue-first');
    await page.locator(sel.composeInput).fill('[e2e-id:queue-first] First queued test turn');
    await page.keyboard.press('Enter');
    await waitStubStarted('queue-first');
    await expect(page.locator(sel.stopButton)).toBeVisible();
    await page.locator(sel.composeInput).fill('[e2e-id:queue-second] Named queued follow-up');
    await page.keyboard.press('Enter');
    await expect(page.locator(sel.queueItem).filter({ hasText: 'Named queued follow-up' })).toHaveCount(1, { timeout: 10_000 });
    await disconnect(page);
    await reconnect(page);
    await expect(page.locator(sel.queueItem).filter({ hasText: 'Named queued follow-up' })).toHaveCount(1);
    await stubControl('release', 'queue-first');
    await expect(page.locator(sel.postContent).filter({ hasText: 'E2E response queue-first.' })).toHaveCount(1, { timeout: 15_000 });
    await expect(page.locator(sel.postContent).filter({ hasText: 'E2E response queue-second.' })).toHaveCount(1, { timeout: 15_000 });
    await expect(page.locator(sel.queueItem).filter({ hasText: 'Named queued follow-up' })).toHaveCount(0);
  });
});
