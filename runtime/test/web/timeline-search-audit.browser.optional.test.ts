import { afterAll, beforeAll, expect, test } from "bun:test";
import { join, resolve } from "node:path";
import { chromium, webkit } from "playwright";

// Audit the shipped Classic shell with disposable search and timeline responses.
const enabled = process.env.PICLAW_RUN_OPTIONAL_BROWSER_TESTS === "1";
const browserTest = enabled ? test : test.skip;
const webRoot = resolve(import.meta.dir, "../../web");
let server: ReturnType<typeof Bun.serve>;
beforeAll(() => {
  if (!enabled) return;
  server = Bun.serve({ hostname: "127.0.0.1", port: 0, async fetch(req) {
    const url = new URL(req.url);
    if (url.pathname === "/") return new Response(Bun.file(join(webRoot, "static/classic/index.html")), { headers: { "content-type": "text/html" } });
    if (url.pathname === "/editor-vendor/codemirror.js") return new Response(Bun.file(resolve(webRoot, "../extensions/viewers/editor/vendor/codemirror.js")), { headers: { "content-type": "text/javascript" } });
    if (url.pathname.startsWith("/static/")) {
      const path = resolve(webRoot, url.pathname.slice(1));
      if (path.startsWith(webRoot + "/static/") && await Bun.file(path).exists()) return new Response(Bun.file(path));
    }
    return new Response(null, { status: 404 });
  } });
});
afterAll(() => server?.stop(true));


for (const [engineName, engine] of Object.entries({ chromium, webkit })) browserTest(`${engineName}: audit Classic search from entry through jump and exit`, async () => {
  const touch = engineName === 'webkit';
  const browser = await engine.launch({ headless: true });
  const context = await browser.newContext({ viewport: touch ? { width: 390, height: 844 } : { width: 1280, height: 800 }, hasTouch: touch, reducedMotion: 'reduce', serviceWorkers: 'block' });
  const page = await context.newPage();
  page.setDefaultTimeout(7500);
  const errors: string[] = [];
  page.on('pageerror', err => errors.push(err.message));
  const chat = 'web:main';
  const rows = [chat, 'web:other'].map(chat_jid => ({ chat_jid, root_chat_jid: chat_jid, agent_name: chat_jid.slice(4) }));
  const post = (id: number, content: string, chat_jid = chat) => ({ id, chat_jid, data: { content, type: 'agent_response', timestamp: '2026-01-01T00:00:00Z' } });
  const result = 'Needle in prose.\n\n```text\nNeedle in code\n```\n\nReferenced messages:\n- message:91';
  const windowFrame = () => page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
  const gates = new Map<string, ReturnType<typeof Promise.withResolvers<void>>>(['Needle', 'Old request', 'Exit request'].map(query => [query, Promise.withResolvers<void>()]));
  const calls: { query: string; scope: string | null; chat: string | null; images: boolean; attachments: boolean }[] = [];
  const threads: string[] = [];
  const heldHashtag = Promise.withResolvers<void>();
  await page.addInitScript(() => {
    localStorage.setItem('piclaw_wizard_dismissed', '1');
    localStorage.setItem('piclaw-active-panel', 'chat');
    localStorage.setItem('workbench.activityBarHidden', 'true');
    localStorage.setItem('workspaceOpen.desktop', 'false');
    localStorage.setItem('sessionsOpen.desktop', 'false');
    class FixtureEventSource extends EventTarget { readyState = 0; close() { this.readyState = 2; } }
    Object.defineProperty(window, 'EventSource', { value: FixtureEventSource });
    Object.defineProperty(navigator, 'sendBeacon', { value: () => true });
  });
  await page.route('**/*', async route => {
    const url = new URL(route.request().url());
    if (url.origin !== server.url.origin) return route.abort();
    if (url.pathname === '/' || url.pathname.startsWith('/static/') || url.pathname === '/editor-vendor/codemirror.js') return route.continue();
    if (url.pathname === '/search') {
      const query = url.searchParams.get('q') ?? '';
      calls.push({ query, scope: url.searchParams.get('scope'), chat: url.searchParams.get('chat_jid'), images: url.searchParams.get('images') === '1', attachments: url.searchParams.get('attachments') === '1' });
      await gates.get(query)?.promise;
      if (query === 'Failure') return route.fulfill({ status: 503, json: { error: 'Search fixture unavailable' } });
      const results = query === 'Needle' ? [post(5, result)] : query.endsWith('request') ? [post(6, 'Late reply from old search')] : [];
      return route.fulfill({ json: { results } });
    }
    if (url.pathname === '/hashtag/fixturetag') {
      await heldHashtag.promise;
      return route.fulfill({ json: { posts: [post(92, 'Late hashtag result')] } });
    }
    if (url.pathname === '/thread/91') {
      threads.push(url.searchParams.get('chat_jid') ?? '');
      return route.fulfill({ json: { thread: [post(91, 'Jump target from the thread')] } });
    }
    const payloads: Record<string, unknown> = {
      '/timeline': { posts: [post(1, 'Default conversation timeline'), post(2, '#fixturetag')], chat_jid: chat, has_more: false, user: { name: 'Fixture User' }, agent: { name: 'Fixture' } },
      '/agent/status': { status: { status: 'idle' }, errors: [] },
      '/agent/models': { current: 'fixture/plain', available_model_count: 1, supports_thinking: false, oobe: { provider_ready_completed_instance: true } },
      '/agent/addons/web-entries': { entries: [] }, '/agent/queue-state': { items: [] }, '/agent/commands': { commands: [] },
      '/agent/picker-pins': { revision: 0, models: [], sessions: [] }, '/agent/settings-data': { searchMatchMode: 'or' },
      '/agent/branches': { chats: rows }, '/agent/active-chats': { chats: rows }, '/auth/me': { mode: 'single-user', authenticated: false },
    };
    return route.fulfill({ json: payloads[url.pathname] ?? {} });
  });
  try {
    await page.goto(`${server.url}?chat_jid=${encodeURIComponent(chat)}`, { waitUntil: 'domcontentloaded' });
    const normal = page.getByText('Default conversation timeline', { exact: true });
    await normal.waitFor();
    const input = page.getByTestId('compose-input');
    const toggle = page.locator('.search-toggle');
    const activate = (loc: typeof input) => touch ? loc.tap() : loc.click();
    const submit = async (value: string) => { await input.fill(value); await input.press('Enter'); };
    const request = (query: string, match: (params: URLSearchParams) => boolean = () => true) => page.waitForRequest(req => {
      const url = new URL(req.url());
      return url.pathname === '/search' && url.searchParams.get('q') === query && match(url.searchParams);
    });
    await input.fill('Unsubmitted draft');
    await activate(toggle);
    await page.getByPlaceholder('Search (Enter to run)...').waitFor();
    await page.getByText('Enter a query to search messages.', { exact: true }).waitFor();
    expect(calls).toEqual([]);
    await activate(page.getByText('Images', { exact: true }));
    await activate(page.getByText('Attachments', { exact: true }));
    const initialRequest = request('Needle', params => params.get('images') === '1');
    await submit('  Needle  ');
    await page.locator('.loading .spinner').first().waitFor();
    await initialRequest;
    await submit('Needle');
    await windowFrame();
    expect(calls.filter(call => call.query === 'Needle')).toHaveLength(1);
    gates.get('Needle')!.resolve();
    const mark = page.locator('#post-5 mark.search-highlight-term');
    await mark.waitFor();
    expect(await mark.allTextContents()).toEqual(['Needle']);
    expect(await page.locator('#post-5 pre').innerText()).toContain('Needle in code');
    await activate(page.locator('#post-5 .post-msg-pill-link'));
    await page.locator('#post-91.post-highlight').waitFor();
    expect(threads).toEqual([chat]);
    const scopedRequest = request('Needle', params => params.get('scope') === 'all');
    // The checkbox edit is unsubmitted; a scope change uses the submitted filters.
    await activate(page.getByText('Images', { exact: true }));
    await page.locator('.compose-search-scope-select').selectOption('all');
    await page.getByText('Search: Needle · All chats', { exact: true }).waitFor();
    await scopedRequest;
    await mark.waitFor();

    const oldRequest = request('Old request');
    await submit('Old request');
    await oldRequest;
    await submit('Missing');
    const empty = page.getByText('No results for "Missing"', { exact: true });
    await empty.waitFor();
    const releaseResponse = async (query: string) => {
      const response = page.waitForResponse(res => new URL(res.url()).searchParams.get('q') === query);
      gates.get(query)!.resolve();
      await (await response).finished();
      await windowFrame();
      expect(await page.getByText('Late reply from old search', { exact: true }).count()).toBe(0);
    };
    await releaseResponse('Old request');
    expect(await empty.isVisible()).toBe(true);

    await submit('Failure');
    await page.getByText('Search unavailable. Try again.', { exact: true }).waitFor();
    expect(await page.getByText('No results for "Failure"', { exact: true }).count()).toBe(0);
    await activate(page.getByRole('button', { name: 'Back to timeline' }));
    await normal.waitFor();
    expect(await toggle.getAttribute('title')).toBe('Search');
    expect(await input.inputValue()).toBe('Unsubmitted draft');

    await activate(toggle);
    expect(await input.inputValue()).toBe('');
    const exitRequest = request('Exit request');
    await submit('Exit request');
    await exitRequest;
    await input.press('Escape');
    await normal.waitFor();
    await releaseResponse('Exit request');
    expect(await normal.isVisible()).toBe(true);
    expect(await input.inputValue()).toBe('Unsubmitted draft');

    const hashtagRequest = page.waitForRequest(req => new URL(req.url()).pathname === '/hashtag/fixturetag');
    await activate(page.locator('#post-2 .hashtag'));
    await hashtagRequest;
    await activate(page.getByRole('button', { name: 'Back to timeline' }));
    await normal.waitFor();
    const hashtagResponse = page.waitForResponse(res => new URL(res.url()).pathname === '/hashtag/fixturetag');
    heldHashtag.resolve();
    await (await hashtagResponse).finished();
    await windowFrame();
    expect(await page.getByText('Late hashtag result', { exact: true }).count()).toBe(0);
    expect(await normal.isVisible()).toBe(true);
    expect(calls).toEqual([
      { query: 'Needle', scope: 'current', chat, images: true, attachments: true },
      { query: 'Needle', scope: 'all', chat, images: true, attachments: true },
      { query: 'Old request', scope: 'all', chat, images: false, attachments: true },
      { query: 'Missing', scope: 'all', chat, images: false, attachments: true },
      { query: 'Failure', scope: 'all', chat, images: false, attachments: true },
      { query: 'Exit request', scope: 'current', chat, images: false, attachments: true },
    ]);
    expect(errors).toEqual([]);
  } finally {
    for (const gate of gates.values()) gate.resolve();
    heldHashtag.resolve();
    await context.close();
    await browser.close();
  }
}, 60000);
