import { afterAll, beforeAll, expect, test } from 'bun:test';
import { join } from 'node:path';
import { chromium, webkit } from 'playwright';

const enabled = process.env.PICLAW_RUN_OPTIONAL_BROWSER_TESTS === '1';
const browserTest = enabled ? test : test.skip;
let server: ReturnType<typeof Bun.serve>;
const web = join(import.meta.dir, '../../web');

beforeAll(() => {
  if (!enabled) return;
  server = Bun.serve({ hostname: '127.0.0.1', port: 0, async fetch(request) {
    const path = new URL(request.url).pathname;
    if (path === '/') return new Response(Bun.file(join(web, 'static/classic/index.html')));
    if (path === '/editor-vendor/codemirror.js') return new Response(Bun.file(join(web, '../extensions/viewers/editor/vendor/codemirror.js')));
    if (path.startsWith('/static/')) return new Response(Bun.file(join(web, path)));
    if (request.headers.get('accept')?.includes('text/event-stream')) {
      return new Response(new ReadableStream({ start(controller) { controller.enqueue(new TextEncoder().encode(': ready\n\n')); } }), {
        headers: { 'content-type': 'text/event-stream' },
      });
    }
    if (path === '/agent/branch-fork') {
      // Only the timeout case reaches the server instead of a routed reply.
      await Bun.sleep(1000);
      return Response.json({ error: 'Late fixture response' }, { status: 504 });
    }
    if (path === '/agent/push/presence') return new Response(null, { status: 204 });
    const model = { current: 'fixture/model', models: ['fixture/model'], model_options: [], oobe: { provider_ready_completed_instance: true } };
    if (path === '/agent/status') return Response.json({ status: { status: 'idle' }, errors: [], model });
    if (path === '/agent/models') return Response.json(model);
    return Response.json({ chats: [], branches: [], agents: [], posts: [], items: [], messages: [], models: [], entries: [], accounts: [] });
  } });
});
afterAll(() => server?.stop(true));

for (const [engine, launcher] of Object.entries({ chromium, webkit })) {
  browserTest(`${engine}: Classic leaves the branch loader after a fork response`, async () => {
    const browser = await launcher.launch();
    const base = server.url.origin;
    const loader = `${base}/?branch_loader=1&branch_source_chat_jid=web%3Afixture`;
    try {
      for (const outcome of ['unavailable', 'success', 'timeout']) {
        const page = await browser.newPage();
        page.setDefaultTimeout(4000);
        let count = 0;
        const errors: string[] = [];
        page.on('pageerror', error => errors.push(error.message));
        await page.addInitScript(shortTimeout => {
          // WebKit can report an aborted best-effort presence beacon during navigation.
          navigator.sendBeacon = () => true;
          const fetch = window.fetch.bind(window);
          window.fetch = (input, init) => input === '/agent/push/presence'
            ? Promise.resolve(new Response(null, { status: 204 })) : fetch(input, init);
          if (shortTimeout) {
            const timeout = AbortSignal.timeout.bind(AbortSignal);
            AbortSignal.timeout = ms => timeout(ms === 30_000 ? 200 : ms);
          }
        }, outcome === 'timeout');
        await page.route('**/*', route => new URL(route.request().url()).origin === base ? route.continue() : route.abort());
        await page.route('**/agent/branch-fork', async route => {
          expect(route.request().method()).toBe('POST');
          expect(route.request().postDataJSON()).toEqual({ source_chat_jid: 'web:fixture' });
          count++;
          if (outcome === 'timeout') return route.continue();
          if (outcome === 'success') return route.fulfill({ status: 201, json: { branch: { chat_jid: 'web:created' } } });
          return route.fulfill({ status: 400, json: {
            error: 'Native routing identities are immutable; legacy fork requires a supported native lifecycle. Rename the session handle instead.',
          } });
        });
        try {
          await page.goto(loader, { waitUntil: 'domcontentloaded' });
          if (outcome === 'success') {
            await page.waitForURL(url => url.searchParams.get('chat_jid') === 'web:created' && !url.searchParams.has('branch_loader'));
            await page.locator('.branch-loader-shell').waitFor({ state: 'detached' });
          } else {
            await page.getByRole('heading', { name: 'Could not open branch window' }).waitFor();
            const alert = page.getByRole('alert');
            expect(await alert.innerText()).toContain(outcome === 'timeout'
              ? 'Check Sessions before trying again.' : 'does not currently support forking chat branches.');
            const historyLength = await page.evaluate(() => history.length);
            await page.getByRole('link', { name: 'Return to source chat' }).click();
            await page.waitForURL(url => url.searchParams.get('chat_jid') === 'web:fixture' && !url.searchParams.has('branch_loader'));
            expect(await page.evaluate(() => history.length)).toBe(historyLength);
          }
          expect(count).toBe(1);
          expect(errors).toEqual([]);
        } catch (error) {
          const stage = await page.locator('#app').textContent({ timeout: 500 }).catch(() => null);
          throw new Error(`${outcome}: ${count} fork requests, ${stage?.trim().slice(0, 180)}, ${errors.join('; ')}`, { cause: error });
        } finally { await page.close(); }
      }
    } finally { await browser.close(); }
  }, 20000);
}
