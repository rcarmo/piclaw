import { expect, test } from 'bun:test';
import { chromium, webkit } from 'playwright';
import { join } from 'node:path';

const browserTest = process.env.PICLAW_RUN_OPTIONAL_BROWSER_TESTS === '1' ? test : test.skip;
for (const [name, engine] of Object.entries({ chromium, webkit })) browserTest(`${name}: Classic foreground recovery keeps live activity visible and reconciles missed outputs once`, async () => {
  const built = await Bun.build({ entrypoints: [join(import.meta.dir, 'fixtures/classic-foreground-fixture.ts')], target: 'browser' });
  if (!built.success) throw new Error(String(built.logs));
  const script = await built.outputs[0]!.text();
  const row = (id: number, content: string, media?: number) => ({ id, data: {
    content, type: 'agent_response', timestamp: '2026-01-01T00:00:00Z', is_bot_message: true,
    ...(media ? { media_ids: [media], content_blocks: [{ type: 'image', mime_type: 'image/png' }] } : {}),
  } });
  let posts = [row(1, 'Initial tool output')];
  let timelineGate: Promise<void> | undefined;
  let requests = 0;
  const server = Bun.serve({ hostname: '127.0.0.1', port: 0, async fetch(request) {
    switch (new URL(request.url).pathname) {
      case '/fixture.js': return new Response(script, { headers: { 'content-type': 'text/javascript' } });
      case '/timeline': requests++; await timelineGate; return Response.json({ posts, has_more: false });
      case '/media/42/thumbnail': return new Response(Uint8Array.fromBase64('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jH6sAAAAASUVORK5CYII='), { headers: { 'content-type': 'image/png' } });
      default: return new Response('<!doctype html><div id="app"></div><script type="module" src="/fixture.js"></script>', { headers: { 'content-type': 'text/html' } });
    }
  } });
  let browser: Awaited<ReturnType<typeof chromium.launch>> | undefined;
  try {
    browser = await engine.launch({ headless: true });
    const page = await browser.newPage();
    page.setDefaultTimeout(8_000);
    const errors: string[] = [];
    page.on('pageerror', error => { errors.push(error.message); console.error(error.message); });
    await page.goto(server.url.href, { waitUntil: 'commit' });
    const waitForOutput = (text: string) => page.waitForFunction(text => document.querySelector('.timeline')?.textContent?.includes(text), text);
    await waitForOutput('Initial tool output');
    await page.waitForFunction(() => document.getElementById('status')?.textContent === 'Working');
    const snapshot = () => page.evaluate(() => ({ ...(window as any).foregroundMetrics }));
    const setVisibility = (state: string) => page.evaluate(state => (window as any).changeFixtureVisibility(state), state);
    const before = await snapshot();
    const beforeRequests = requests;
    await setVisibility('hidden');
    posts = [row(1, 'Updated tool output'), row(2, 'New chart', 42)];
    const held = Promise.withResolvers<void>();
    timelineGate = held.promise;
    await setVisibility('visible');
    // While HTTP is still held, returning must not blank the live row.
    expect(await page.locator('#status').textContent()).toBe('Working');
    held.resolve();
    await waitForOutput('New chart');
    await waitForOutput('Updated tool output');
    const after = await snapshot();
    expect(await page.locator('#status').textContent()).toBe('Working');
    expect(after.connections).toBe(before.connections);
    expect(after.closed).toBe(before.closed);
    expect(after.timeline - before.timeline).toBe(1);
    expect(after.passive - before.passive).toBe(1);
    expect(requests - beforeRequests).toBe(1);

    const chart = page.locator('img[src*="/media/42"]');
    await page.waitForFunction(() => document.querySelector<HTMLImageElement>('img[src*="/media/42"]')?.naturalWidth === 1);
    await chart.evaluate(node => { (window as any).originalChart = node; });
    await setVisibility('hidden');
    await setVisibility('visible');
    await page.waitForFunction(count => (window as any).foregroundMetrics.timelineSettled > count, after.timelineSettled);
    expect((await snapshot()).rows).toBe(after.rows);
    expect(await chart.evaluate(node => node === (window as any).originalChart)).toBe(true);

    await page.evaluate(() => (window as any).setFixtureSearch(true));
    const beforeSearchReturn = await snapshot();
    await setVisibility('hidden');
    await setVisibility('visible');
    expect((await snapshot()).timeline).toBe(beforeSearchReturn.timeline);
    await page.evaluate(() => (window as any).setFixtureSearch(false));

    // A genuinely stale connection is still replaced. Catch-up must begin
    // before the stream opens, and the open handler joins that same flight.
    const beforeStaleRequests = requests;
    const reconnectGate = Promise.withResolvers<void>();
    timelineGate = reconnectGate.promise;
    await setVisibility('hidden');
    await page.evaluate(() => (window as any).ageFixtureConnection());
    posts = [...posts, row(3, 'Result after stale connection')];
    await setVisibility('visible');
    const reconnecting = await snapshot();
    expect(reconnecting.connections).toBe(after.connections + 1);
    expect(reconnecting.timeline).toBe(beforeSearchReturn.timeline + 1);
    await page.evaluate(() => (window as any).openFixtureConnection());
    reconnectGate.resolve();
    await waitForOutput('Result after stale connection');
    expect(requests - beforeStaleRequests).toBe(1);
    expect(errors).toEqual([]);
  } finally {
    await browser?.close();
    server.stop(true);
  }
}, 35_000);
