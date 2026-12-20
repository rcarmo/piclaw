import { fixturePng } from "../fixtures/raster.js";
import { afterAll, beforeAll, expect, test } from 'bun:test';
import { Database } from 'bun:sqlite';
import { createNativeTurnView } from '../../src/channels/web/agent/native-turn-view.js';
import { join } from 'node:path';
import { chromium, webkit, type Browser } from 'playwright';
import { projectTurnActivity } from '../../src/channels/web/agent/turn-activity.js';
import { formatToolTitle } from '../../src/channels/web/agent/agent-utils.js';
import { createToolCallSummaryResolver, toolCallSummary } from '../../src/tool-call-summary.js';
import { summariseDelegateCall } from '../../src/delegate/tool-summary.js';
import { originalToolInput, readableToolInput } from '../../src/channels/web/agent/tool-presentation.js';

const enabled = process.env.PICLAW_RUN_OPTIONAL_BROWSER_TESTS === '1', browserTest = enabled ? test : test.skip;
let server: ReturnType<typeof Bun.serve>, browser: Browser;
const requests: string[] = [];
const liveAppHandle = '10000000-2000-4000-8000-000000000001';
let referenceAppDiscovery = false;
const imageRequests: string[] = [];
let thumbnail: Uint8Array;
const aborts: unknown[] = [];
const liveActivity = {
  answer_entry_id: null, started_at: null, ended_at: null, duration_ms: null, tool_ms: 0, output_tokens: 0, tools: 1, errors: 0, truncated: false,
  steps: [
    { id: 'thinking:20:0', kind: 'thinking', text: 'Scan the workspace first.', chars: 25 },
    { id: 'tool:call-live', kind: 'tool', tool: { call_id: 'call-live', name: 'bash', title: 'bash: long scan', status: 'running', duration_ms: null,
      args_preview: '{\n  "command": "long scan"\n}', output_preview: '', output_chars: 0, output_lines: 0, images: 0 } },
    { id: 'optimizer:22', kind: 'optimizer', tool: { call_id: 'optimizer:22', name: 'optimizer.learn', title: 'Optimiser · Learn from recent work', status: 'running', duration_ms: null,
      args_preview: '', output_preview: 'Running.', output_chars: 8, output_lines: 1, images: 0 } },
  ],
};
const longOutput = Array.from({ length: 30 }, (_, index) => `line ${index + 1}`).join('\n');
const emittedPages = ['EMITTED full output', '€ final output'];
const activity = {
  answer_entry_id: 8, started_at: 1000, ended_at: 9000, duration_ms: 8000, tool_ms: 4900, output_tokens: 60, tools: 3, errors: 1, truncated: false,
  steps: [
    { id: 'thinking:2:0', kind: 'thinking', text: 'First line of reasoning.\nSecond line.\nThird line.\nFourth line hidden by the clamp.', chars: 80 },
    { id: 'text:2:1', kind: 'text', text: 'Running the **tests** first. <script>window.__xss = 1</script>', chars: 60 },
    { id: 'tool:call-a', kind: 'tool', tool: { call_id: 'call-a', name: 'bash', title: 'bash: bun test', status: 'ok', duration_ms: 4000,
      args_preview: '{\n  "command": "bun test"\n}', output_preview: 'line 1\nline 2…', output_chars: longOutput.length, output_lines: 30, images: 0 } },
    { id: 'tool:call-b', kind: 'tool', tool: { call_id: 'call-b', name: 'read', title: 'read: /tmp/a.txt', status: 'error', duration_ms: 50,
      args_preview: '{\n  "path": "/tmp/a.txt"\n}', output_preview: '<img src=x onerror="window.__xss=2">missing', output_chars: 43, output_lines: 1, images: 0 } },
    { id: 'input:5', kind: 'input', text: 'also check lint', chars: 15 },
    { id: 'tool:call-c', kind: 'tool', tool: { call_id: 'call-c', name: 'codemode', title: 'codemode', status: 'ok', duration_ms: 900,
      args_preview: '{}', output_preview: '', output_chars: 0, output_lines: 0, images: 2,
      nested: [{ name: 'read', title: 'read: /w/x.ts', status: 'ok', duration_ms: 5 }, { name: 'bash', title: 'bash', status: 'error', duration_ms: 7 }] } },
  ],
};

// Delegate entries use the production title and readable-input projections.
const delegateArgs = { prompt: 'Review the timeline scroll fix for regressions.\nRead the shell render module first, then its tests.', task_category: 'analyze',
  model: 'github-copilot/mai-code-1', files: ['/workspace/tmp/notes.md'], tools: 'read,grep,find,ls,bash', system_prompt: '', timeout_sec: 300 };
const delegateSummaries = createToolCallSummaryResolver([{ name: 'delegate', ...toolCallSummary(summariseDelegateCall) }]);
const delegateActivity = {
  answer_entry_id: 9, started_at: 1000, ended_at: 4000, duration_ms: 3000, tool_ms: 3000, output_tokens: 10, tools: 1, errors: 0, truncated: false,
  steps: [{ id: 'tool:call-d', kind: 'tool', tool: { call_id: 'call-d', name: 'delegate', title: formatToolTitle('delegate', delegateArgs, delegateSummaries('delegate', delegateArgs)), status: 'ok', duration_ms: 3000,
    args_preview: JSON.stringify(delegateArgs, null, 2).slice(0, 240), output_preview: 'No regressions found.', output_chars: 21, output_lines: 1, images: 0 } }],
};

beforeAll(async () => {
  if (!enabled) return;
  thumbnail = await new Bun.Image(fixturePng(300, 140, '#2060c0', 10)).webp().buffer();
  const build = await Bun.build({ entrypoints: [join(import.meta.dir, 'fixtures/turn-activity-fixture.ts')], target: 'browser', format: 'esm' });
  if (!build.success) throw new AggregateError(build.logs, 'Turn activity fixture build failed');
  server = Bun.serve({ hostname: '127.0.0.1', port: Number(process.env.PICLAW_BROWSER_FIXTURE_PORT ?? 0), async fetch(req) {
    const url = new URL(req.url);
    if (url.pathname === '/fixture.js') return new Response(build.outputs[0], { headers: { 'Content-Type': 'text/javascript' } });
    if (url.pathname === '/fixture/reference-app') { referenceAppDiscovery = url.searchParams.get('on') === '1'; return new Response(null,{status:204}); }
    if (url.pathname.startsWith('/static/')) return new Response(Bun.file(join(import.meta.dir, '../../web', url.pathname)));
    if (url.pathname === '/agent/mcp-app/open' && url.searchParams.get('live') === '1') {
      if (req.method !== 'POST' || url.searchParams.get('step') !== 'tool:app-live' || url.searchParams.get('chat_jid') !== 'web:fixture')
        return new Response(null, {status:404});
      return Response.json({live_apps:[liveAppHandle]});
    }
    if (url.pathname === '/agent/tool-abort') {
      aborts.push(await req.json());
      return Response.json({ status: 'ok', call_id: 'call-live', aborted: true });
    }
    if (url.pathname === '/agent/turn-activity' && url.searchParams.has('image')) {
      imageRequests.push(url.search);
      // The second image of call-c is unavailable (pruned or undecodable).
      if (url.searchParams.get('step') === 'tool:call-c' && url.searchParams.get('image') === '0') return new Response(thumbnail, { headers: { 'Content-Type': 'image/webp' } });
      return Response.json({ error: 'Not found' }, { status: 404 });
    }
    if (url.pathname === '/agent/turn-activity') {
      requests.push(url.search);
      if (url.searchParams.get('live') === '1') return Response.json(url.searchParams.get('chat_jid') === 'web:fixture' && referenceAppDiscovery
        ? { ...liveActivity, tools: 1, steps: [{ id: 'tool:app-live', kind: 'tool', tool: {
          call_id: 'app-live', name: 'codemode', title: 'codemode: running app', status: 'running', duration_ms: null,
          args_preview: '{}', output_preview: '', output_chars: 0, output_lines: 0, images: 0,
        } }] }
        : liveActivity);
      if (url.searchParams.get('message_id') === '43') {
        if (!url.searchParams.get('step')) return Response.json(delegateActivity);
        return Response.json({ id: 'tool:call-d', kind: 'tool', args: JSON.stringify(delegateArgs, null, 2), output: 'No regressions found.', output_offset: 0, output_chars: 21, truncated: false,
          input: { original: originalToolInput(delegateArgs), readable: readableToolInput('delegate', delegateArgs) } });
      }
      if (url.searchParams.get('message_id') !== '41') return Response.json({ error: 'Not found' }, { status: 404 });
      const step = url.searchParams.get('step');
      if (!step) return Response.json(activity);
      if (step === 'tool:call-a') {
        const offset = Number(url.searchParams.get('offset') ?? 0), page = longOutput.slice(offset, offset + 100);
        const emittedOffset = Number(url.searchParams.get('emitted_offset') ?? 0);
        const emittedText = emittedOffset === 0 ? emittedPages[0]! : emittedPages[1]!;
        return Response.json({ id: step, kind: 'tool', args: '{\n  "command": "bun test"\n}', output: page, output_offset: offset,
          output_chars: longOutput.length, truncated: offset + page.length < longOutput.length,
          input: { original: '{"command":"cd /w && bun test"}', readable: { kind: 'shell', label: 'Command', language: 'shell', text: 'cd /w \\\n  && bun test' } },
          emitted: { kind: 'text', label: 'Output', text: emittedText, offset: emittedOffset,
            next_offset: emittedOffset + Buffer.byteLength(emittedText), total: Buffer.byteLength(emittedPages.join('')),
            truncated: emittedOffset === 0, source: 'tool-output' } });
      }
      if (step === 'tool:call-c') return Response.json({ id: step, kind: 'tool', mcp_apps: [{ entry_id: 39 }, { entry_id: 40 }],
        output: 'Text fallback from Code Mode', output_offset: 0, output_chars: 28, truncated: false });
      if (step === 'thinking:2:0') return Response.json({ id: step, kind: 'thinking', text: activity.steps[0]!.text, truncated: false });
      return Response.json({ error: 'Not found' }, { status: 404 });
    }
    return new Response(`<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1"><link rel="stylesheet" href="/static/classic/dist/app.bundle.css"><main id="app"></main><script type="module" src="/fixture.js"></script>`, { headers: { 'Content-Type': 'text/html' } });
  } });
  browser = process.env.PLAYWRIGHT_CDP_ENDPOINT ? await chromium.connectOverCDP(process.env.PLAYWRIGHT_CDP_ENDPOINT)
    : await (process.env.PLAYWRIGHT_BROWSER === 'webkit' ? webkit : chromium).launch({ headless: true });
}, 20000);
afterAll(async () => { await browser?.close(); server?.stop(true); });

browserTest('turn activity loads when visible, discloses steps progressively and pages tool output', async () => {
  requests.length = 0;
  const page = await browser.newPage({ viewport: { width: 1000, height: 700 } }), errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  page.setDefaultTimeout(4000);
  const base = `http://127.0.0.1:${server.port}`;
  await page.route('**/*', (route) => new URL(route.request().url()).origin === base ? route.continue() : route.abort());
  try {
    await page.goto(base);
    await page.waitForFunction(() => Boolean((window as any).turnActivityFixture));
    await page.waitForTimeout(300);
    expect(requests).toEqual([]);

    await page.locator('#post-41').scrollIntoViewIfNeeded();
    const header = page.locator('#post-41 .turn-activity-header');
    await header.waitFor();
    expect(await header.innerText()).toContain('Worked for 8.0s');
    expect(await header.innerText()).toContain('3 tools · 4.9s in tools · 60 tokens');
    expect(await page.locator('#post-41 .turn-activity-badge.is-error').innerText()).toBe('1 failed');
    expect(await header.getAttribute('aria-expanded')).toBe('false');
    expect(await page.locator('#post-41 .turn-activity-detail').isHidden()).toBe(true);
    // A reply whose activity is unavailable renders nothing.
    await page.locator('#post-404').scrollIntoViewIfNeeded();
    await page.waitForTimeout(200);
    expect(await page.locator('#post-404 .turn-activity-header').count()).toBe(0);

    // Keyboard opens the log; steps keep their order.
    await header.focus();
    await page.keyboard.press('Enter');
    expect(await header.getAttribute('aria-expanded')).toBe('true');
    const steps = page.locator('#post-41 .turn-activity-steps > li');
    expect(await steps.evaluateAll((nodes) => nodes.map((node) => node.className.split(' ')[1]))).toEqual([
      'turn-activity-thinking', 'turn-activity-text', 'turn-activity-tool', 'turn-activity-tool', 'turn-activity-input', 'turn-activity-tool']);
    expect(await page.locator('#post-41 .turn-activity-tool.is-error').count()).toBe(1);
    expect(await page.locator('#post-41 .turn-activity-text').innerText()).toContain('Running the');
    expect(await page.locator('#post-41 .turn-activity-text script').count()).toBe(0);

    // Clamped reasoning offers "Show more" and expands in place.
    const thinking = page.locator('#post-41 .turn-activity-thinking');
    await thinking.locator('.turn-activity-more').click();
    expect(await thinking.getAttribute('class')).toContain('is-expanded');
    expect(await thinking.innerText()).toContain('Fourth line hidden by the clamp.');

    // Tool card: opening fetches full arguments and output; previews may already be replaced.
    const bash = page.locator('#post-41 .turn-activity-tool').first();
    await bash.locator('.turn-activity-tool-header').click();
    expect(await bash.locator('.turn-activity-tool-header').getAttribute('aria-expanded')).toBe('true');
    // Input: Readable by default, Original on request; copy works.
    const inputRegion = bash.locator('.turn-activity-input-region');
    await inputRegion.locator('pre[data-view="readable"]').waitFor();
    expect((await inputRegion.locator('.turn-activity-section-label').innerText()).toLowerCase()).toBe('command');
    expect(await inputRegion.locator('pre').innerText()).toContain('&& bun test');
    await inputRegion.getByRole('button', { name: 'Original', exact: true }).click();
    expect(await inputRegion.locator('pre').innerText()).toBe('{"command":"cd /w && bun test"}');
    // Highlighted with the shared Lezer highlighter (token classes, escaped text).
    expect(await inputRegion.locator('pre code.hljs.language-json span[class*="tok-"]').count()).toBeGreaterThan(0);
    expect(await inputRegion.getByRole('button', { name: 'Original', exact: true }).getAttribute('aria-pressed')).toBe('true');
    await inputRegion.locator('.turn-activity-copy').click();
    await inputRegion.locator('.turn-activity-copy.is-success').waitFor();
    // Output: As emitted by default, As seen by model on request, which pages.
    const outputRegion = bash.locator('.turn-activity-output-region');
    expect(await outputRegion.locator('pre').innerText()).toBe(emittedPages[0]!);
    await outputRegion.getByRole('button', { name: 'Load more', exact: true }).click();
    await page.waitForFunction((text) => document.querySelector('#post-41 pre[data-view="emitted"]')?.textContent === text, emittedPages.join(''));
    expect(await outputRegion.getByText('Load more').count()).toBe(0);
    await outputRegion.getByRole('button', { name: 'As seen by model', exact: true }).click();
    for (let pageIndex = 0; pageIndex < 2; pageIndex++) {
      await bash.getByText('Load more').waitFor();
      await bash.getByText('Load more').click();
    }
    await page.waitForFunction(() => document.querySelector('#post-41 .turn-activity-output')?.textContent?.endsWith('line 30'));
    expect(await bash.getByText('Load more').count()).toBe(0);
    expect(requests.filter((query) => query.includes('step=tool%3Acall-a'))).toEqual(['?chat_jid=web%3Afixture&message_id=41&step=tool%3Acall-a', `?chat_jid=web%3Afixture&message_id=41&step=tool%3Acall-a&emitted_offset=${Buffer.byteLength(emittedPages[0]!)}`, '?chat_jid=web%3Afixture&message_id=41&step=tool%3Acall-a&offset=100', '?chat_jid=web%3Afixture&message_id=41&step=tool%3Acall-a&offset=200']);

    // Untrusted output and commentary stay inert text.
    const failed = page.locator('#post-41 .turn-activity-tool.is-error');
    await failed.locator('.turn-activity-tool-header').click();
    expect(await failed.locator('img').count()).toBe(0);
    expect(await failed.locator('.turn-activity-output').innerText()).toContain('<img src=x');
    expect(await page.evaluate(() => (window as any).__xss)).toBeUndefined();

    // Nested code-mode calls and returned images are summarised.
    const codemode = page.locator('#post-41 .turn-activity-tool').nth(2);
    expect(await codemode.locator('.turn-activity-badge').innerText()).toBe('2 calls');
    await codemode.locator('.turn-activity-tool-header').click();
    expect(await codemode.locator('.turn-activity-nested-call').count()).toBe(2);
    expect(await codemode.innerText()).toContain('2 images returned to the model');

    // Remounting reuses the cached summary; no further list request.
    const listRequests = requests.filter((query) => !query.includes('step=')).length;
    await page.evaluate(() => (window as any).turnActivityFixture.remount());
    await page.locator('#post-41 .turn-activity-header').waitFor();
    expect(requests.filter((query) => !query.includes('step=')).length).toBe(listRequests);

    // Narrow screens keep the log inside the post.
    await page.setViewportSize({ width: 390, height: 844 });
    await page.locator('#post-41 .turn-activity-header').click();
    const overflow = await page.locator('#post-41 .turn-activity').evaluate((node) => node.scrollWidth - node.clientWidth);
    expect(overflow).toBeLessThanOrEqual(1);
    expect(errors).toEqual([]);
  } finally {
    await page.close();
  }
}, 20000);

browserTest('live turn shows elapsed work and streamed text, discloses running tools and stops one tool only', async () => {
  requests.length = 0; aborts.length = 0;
  const page = await browser.newPage({ viewport: { width: 1000, height: 700 } }), errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  page.setDefaultTimeout(4000);
  const base = `http://127.0.0.1:${server.port}`;
  await page.route('**/*', (route) => new URL(route.request().url()).origin === base ? route.continue() : route.abort());
  try {
    await page.goto(base);
    await page.waitForFunction(() => Boolean((window as any).turnActivityFixture));
    const status = { type: 'tool_call', title: 'bash: long scan', tool_call_id: 'call-live', status: 'running', started_at: new Date(Date.now() - 5000).toISOString(), output_preview: 'scanning step 1\nscanning step 2' };
    await page.evaluate((value) => (window as any).turnActivityFixture.live(value), { status, draft: { text: 'Starting a **slow** scan.', fullText: 'Starting a **slow** scan.' }, thought: { text: '', fullText: '' }, turnId: 'turn-1' });
    const live = page.locator('.turn-activity-live');
    await live.scrollIntoViewIfNeeded();
    const header = live.locator('.turn-activity-header');
    expect(await header.innerText()).toMatch(/Working · [4-9](\.\d)?s/);
    expect(await header.innerText()).toContain('bash: long scan');
    expect(await header.getAttribute('aria-expanded')).toBe('false');
    expect(await live.locator('.turn-activity-live-draft').innerText()).toContain('scan.');
    await page.waitForTimeout(400);
    expect(requests.filter((query) => query.includes('live=1'))).toEqual([]);

    await header.click();
    const tool = live.locator('.turn-activity-tool', { hasText: 'bash: long scan' });
    await tool.waitFor();
    const optimiser = live.locator('.turn-activity-tool', { hasText: 'Optimiser · Learn from recent work' });
    await optimiser.locator('.turn-activity-tool-header').click();
    expect(await optimiser.locator('.turn-activity-output').innerText()).toBe('Running.');
    expect(await optimiser.locator('.turn-activity-stop').count()).toBe(0);
    expect(await optimiser.locator('.turn-activity-input-region').count()).toBe(0);
    expect(requests.some((query) => query.includes('live=1'))).toBe(true);
    await tool.locator('.turn-activity-tool-header').click();
    expect(await tool.locator('.turn-activity-output').innerText()).toContain('scanning step 2');

    // Keep running cancels; Stop tool only sends the call and the note.
    await tool.locator('.turn-activity-stop').click();
    await tool.getByRole('button', { name: 'Keep running' }).click();
    expect(await tool.locator('.turn-activity-stop-confirm').count()).toBe(0);
    await tool.locator('.turn-activity-stop').click();
    await tool.getByLabel('Note for the agent (optional)').fill('skip it');
    await tool.getByRole('button', { name: 'Stop tool only' }).click();
    await tool.getByText('Stopping…').waitFor();
    expect(aborts).toEqual([{ chat_jid: 'web:fixture', call_id: 'call-live', note: 'skip it' }]);

    // The block leaves the timeline when the turn ends.
    await page.evaluate(() => (window as any).turnActivityFixture.live({ status: { type: 'done' }, draft: { text: '', fullText: '' }, thought: { text: '', fullText: '' }, turnId: 'turn-1' }));
    await live.waitFor({ state: 'detached' });
    expect(errors).toEqual([]);
  } finally {
    await page.close();
  }
}, 20000);

browserTest('tool history uses the full live clock for calls with no result', async () => {
  const page = await browser.newPage({ viewport: { width: 390, height: 700 } });
  page.setDefaultTimeout(4000);
  const base = `http://127.0.0.1:${server.port}`;
  await page.route('**/*', route => {
    const url = new URL(route.request().url());
    if (url.origin !== base) return route.abort();
    if (url.pathname === '/agent/turn-activity' && url.searchParams.get('message_id') === '41') {
      const missing = { ...liveActivity.steps[1]!, id: 'tool:missing' };
      return route.fulfill({ json: { ...activity, steps: [...activity.steps, missing], tools: activity.tools + 1 } });
    }
    return route.continue();
  });
  try {
    await page.goto(base);
    await page.waitForFunction(() => Boolean((window as any).turnActivityFixture));
    const status = { type: 'tool_call', title: 'bash: long scan', tool_call_id: 'call-live', status: 'running', started_at: new Date(Date.now() - 15000).toISOString() };
    await page.evaluate(value => (window as any).turnActivityFixture.live(value), { status, turnId: 'clock', withStatusPane: true });
    const liveClock = page.locator('.agent-status-elapsed-row svg');
    await liveClock.waitFor();
    const history = page.locator('#post-41');
    await history.scrollIntoViewIfNeeded();
    await history.locator('.turn-activity-header').press('Enter');
    const historyClock = history.getByRole('img', { name: 'No result', exact: true }).locator('svg');
    await historyClock.waitFor();
    const shapes = (svg: Element) => [...svg.children].map(node => node.outerHTML);
    expect(await liveClock.locator('circle').count()).toBe(1);
    expect(await historyClock.evaluate(shapes)).toEqual(await liveClock.evaluate(shapes));
    expect(await history.getByRole('img', { name: 'Succeeded', exact: true }).first().locator('svg circle').count()).toBe(0);
  } finally { await page.close(); }
}, 20000);

browserTest('the reloading activity note stays inset inside the Working card', async () => {
  const page = await browser.newPage();
  page.setDefaultTimeout(5000);
  const base = `http://127.0.0.1:${server.port}`;
  const response = Promise.withResolvers<void>();
  await page.route('**/*', async (route) => {
    const url = new URL(route.request().url());
    if (url.origin !== base) return route.abort();
    if (url.pathname !== '/agent/turn-activity' || url.searchParams.get('live') !== '1') return route.continue();
    await response.promise;
    await route.fulfill({ json: liveActivity });
  });
  try {
    await page.goto(base);
    await page.waitForFunction(() => Boolean((window as any).turnActivityFixture));
    await page.evaluate(() => (window as any).turnActivityFixture.live({
      status: { type: 'tool_call', title: 'bash: long scan', tool_call_id: 'call-live', status: 'running' },
      turnId: 'restored-turn', withStatusPane: true,
    }));
    const card = page.locator('.turn-activity.is-live');
    const header = card.locator('.turn-activity-header');
    await header.waitFor();
    if (await header.getAttribute('aria-expanded') === 'false') await header.press('Enter');
    const note = card.getByText('Loading…', { exact: true });
    await note.waitFor();
    for (const width of [390, 1000]) {
      await page.setViewportSize({ width, height: 700 });
      const [loading, label, panel] = await Promise.all([
        note.boundingBox(), header.locator('.turn-activity-label').boundingBox(), card.boundingBox(),
      ]);
      expect(loading).not.toBeNull();
      expect(Math.abs(loading!.x - label!.x)).toBeLessThanOrEqual(1);
      expect(loading!.x + loading!.width).toBeLessThan(panel!.x + panel!.width);
      expect(loading!.y + loading!.height).toBeLessThan(panel!.y + panel!.height);
    }
    response.resolve();
    await card.locator('.turn-activity-tool-title', { hasText: 'bash: long scan' }).waitFor();
    expect(await note.count()).toBe(0);
  } finally {
    response.resolve();
    await page.close();
  }
}, 20000);

browserTest('long live activity opens and refreshes despite continuous status changes', async () => {
  const page = await browser.newPage();
  page.setDefaultTimeout(4000);
  const base = `http://127.0.0.1:${server.port}`;
  const first = Promise.withResolvers<void>(), second = Promise.withResolvers<void>();
  let reads = 0;
  await page.route('**/*', async route => {
    const url = new URL(route.request().url());
    if (url.origin !== base) return route.abort();
    if (url.pathname !== '/agent/turn-activity' || url.searchParams.get('live') !== '1') return route.continue();
    if (++reads === 1) {
      await first.promise;
      return route.fulfill({ json: liveActivity });
    }
    await second.promise;
    return route.fulfill({ json: { ...liveActivity, steps: [...liveActivity.steps,
      { id: 'text:23:0', kind: 'text', text: 'New committed step.', chars: 19 }] } });
  });
  try {
    await page.goto(base);
    await page.waitForFunction(() => Boolean((window as any).turnActivityFixture));
    await page.evaluate(() => {
      const fixture = (window as any).turnActivityFixture;
      const started = Date.now() - 22 * 60 * 1000;
      let entry = 20;
      const publish = () => fixture.live({ turnId: 'long-turn', withStatusPane: true, status: {
        type: 'tool_call', title: 'bash: long scan', tool_call_id: 'call-live', status: 'running',
        activity_entry: entry++, started_at: new Date(started).toISOString(),
      } });
      publish();
      fixture.stopActivityUpdates = () => clearInterval(timer);
      const timer = setInterval(publish, 30);
    });
    const card = page.locator('.turn-activity.is-live');
    const header = card.locator('.turn-activity-header');
    await header.waitFor();
    expect(await header.innerText()).toContain('Working · 22m');
    const requested = page.waitForRequest(req => new URL(req.url()).searchParams.get('live') === '1', { timeout: 2000 });
    if (await header.getAttribute('aria-expanded') === 'false') await header.press('Enter');
    await requested;
    // Status changes during a slow read should neither discard it nor start competing reads.
    await page.waitForTimeout(400);
    expect(reads).toBe(1);
    first.resolve();
    await card.locator('.turn-activity-tool-title', { hasText: 'bash: long scan' }).waitFor();
    await page.evaluate(() => (window as any).turnActivityFixture.stopActivityUpdates());
    second.resolve();
    await card.getByText('New committed step.').waitFor();
    await page.waitForTimeout(400);
    expect(reads).toBe(2);
    expect(await card.getByText('Loading…', { exact: true }).count()).toBe(0);
  } finally {
    first.resolve();
    second.resolve();
    await page.close();
  }
}, 20000);

browserTest('long live activity reports read failures and retries without a status update', async () => {
  const page = await browser.newPage();
  page.setDefaultTimeout(4000);
  const base = `http://127.0.0.1:${server.port}`;
  let fail = true;
  await page.route('**/*', route => {
    const url = new URL(route.request().url());
    if (url.origin !== base) return route.abort();
    if (url.pathname !== '/agent/turn-activity' || url.searchParams.get('live') !== '1') return route.continue();
    return fail ? route.fulfill({ status: 404, json: { error: 'Not found' } }) : route.fulfill({ json: liveActivity });
  });
  try {
    await page.goto(base);
    await page.waitForFunction(() => Boolean((window as any).turnActivityFixture));
    await page.evaluate(() => {
      const fixture = (window as any).turnActivityFixture;
      fixture.publishLongActivity = (entry: number) => fixture.live({ turnId: 'long-turn', withStatusPane: true, status: {
        type: 'tool_call', tool_call_id: 'call-live', status: 'running', activity_entry: entry,
      } });
      fixture.publishLongActivity(20);
    });
    const card = page.locator('.turn-activity.is-live');
    const header = card.locator('.turn-activity-header');
    await header.waitFor();
    if (await header.getAttribute('aria-expanded') === 'false') await header.press('Enter');
    const retry = card.getByRole('button', { name: 'Retry', exact: true });
    await retry.waitFor();
    expect(await card.getByText('Loading…', { exact: true }).count()).toBe(0);
    fail = false;
    await retry.click();
    const step = card.locator('.turn-activity-tool-title', { hasText: 'bash: long scan' });
    await step.waitFor();
    expect(await retry.count()).toBe(0);
    fail = true;
    await page.evaluate(() => (window as any).turnActivityFixture.publishLongActivity(21));
    await retry.waitFor();
    expect(await step.isVisible()).toBe(true);
  } finally {
    await page.close();
  }
}, 20000);

browserTest('committed reasoning and the current native preview each appear once in Working', async () => {
  using database = new Database(':memory:');
  database.exec(`CREATE TABLE piclaw_durable_bindings_v1(operation_id,source_id,chat_jid,conversation_id,submission_id);
    CREATE TABLE piclaw_durable_intent_bindings_v1(operation_id,chat_jid,conversation_id,submission_id);
    CREATE TABLE messages(id,chat_jid,thread_id);
    INSERT INTO messages VALUES('input','web:fixture',NULL);
    INSERT INTO piclaw_durable_bindings_v1 VALUES('op','input','web:fixture',2,3);`);
  let thought = '', draft = '', status: Record<string, unknown> = {};
  const render = createNativeTurnView(database, {
    broadcastEvent() {}, updateAgentStatus(_chat, value) { status = value; },
    updateThoughtBuffer(_turn, text) { thought = text; }, updateDraftBuffer(_turn, text) { draft = text; },
  }, 'web:fixture');
  // The committed SDK entry is also the first step returned by the live activity endpoint.
  render({ conversation: { id: 2 }, entries: [
    { id: 19, kind: 'host.accepted', data: { operationId: 'op' } },
    { id: 20, kind: 'pi.assistant', model: [{ role: 'assistant', content: [{ type: 'thinking', thinking: liveActivity.steps[0]!.text }] }] },
  ], docs: { 'pi.live': { run: { taskId: 4, inputs: [3] }, generation: { message: { content: [
    { type: 'thinking', thinking: 'Check the scan results next.' }, { type: 'text', text: 'Here is the draft reply.' },
  ] } } } } });
  const page = await browser.newPage({ viewport: { width: 1000, height: 700 } });
  const base = `http://127.0.0.1:${server.port}`;
  await page.route('**/*', route => new URL(route.request().url()).origin === base ? route.continue() : route.abort());
  try {
    await page.goto(base);
    await page.waitForFunction(() => Boolean((window as any).turnActivityFixture));
    await page.evaluate(value => (window as any).turnActivityFixture.live(value), {
      status: { ...status, phase: 'thinking' }, thought, draft, turnId: 'durable:1',
    });
    const live = page.locator('.turn-activity-live');
    const header = live.locator('.turn-activity-header');
    if (await header.getAttribute('aria-expanded') === 'false') await header.press('Enter');
    await live.locator('.turn-activity-tool', { hasText: 'bash: long scan' }).waitFor({ timeout: 5000 });
    expect(await live.getByText('Scan the workspace first.').count()).toBe(1);
    expect(await live.locator('.turn-activity-live-thinking').innerText()).toBe('Check the scan results next.');
    expect(await live.locator('.turn-activity-live-draft').innerText()).toBe('Here is the draft reply.');
  } finally { await page.close(); }
}, 20000);

browserTest('commentary moves from draft into ordered activity and survives reload without duplication', async () => {
  const page = await browser.newPage({ viewport: { width: 1000, height: 700 } });
  page.setDefaultTimeout(5000);
  const base = `http://127.0.0.1:${server.port}`;
  const round = (id: number, thinking: string, text: string, call: string) => ({
    id, kind: 'pi.assistant', model: [{ role: 'assistant', stopReason: 'toolUse', content: [
      { type: 'thinking', thinking }, { type: 'text', text }, { type: 'toolCall', id: call, name: 'read', arguments: { path: call } },
    ] }],
  });
  const first = round(20, 'First heading', 'Starting the scan.', 'first');
  const second = round(22, 'Second heading', 'Checking the result.', 'second');
  const answer = { id: 24, kind: 'pi.assistant', model: [{ role: 'assistant', stopReason: 'stop', content: [
    { type: 'text', text: 'Final answer 41' },
  ] }] };
  let entries: Array<typeof first | typeof answer> = [];
  await page.route('**/*', route => {
    const url = new URL(route.request().url());
    if (url.origin !== base) return route.abort();
    if (url.pathname !== '/agent/turn-activity') return route.continue();
    if (url.searchParams.get('live') === '1') {
      return route.fulfill({ json: projectTurnActivity({ entries, tasks: {}, truncated: false }, null) });
    }
    if (url.searchParams.get('message_id') === '41') {
      return route.fulfill({ json: projectTurnActivity({ entries, tasks: {}, truncated: false }, 24) });
    }
    return route.continue();
  });
  const showLive = (draft: string, activityEntry?: number) => page.evaluate(value => (window as any).turnActivityFixture.live(value), {
    status: { type: 'thinking', phase: 'thinking', activity_entry: activityEntry }, draft, thought: '', turnId: 'durable:1',
  });
  const live = page.locator('.turn-activity-live');
  const liveHeader = live.locator('.turn-activity-header');
  const openWorking = async () => {
    if (await liveHeader.getAttribute('aria-expanded') === 'false') await liveHeader.press('Enter');
    expect(await liveHeader.getAttribute('aria-expanded')).toBe('true');
  };
  const firstRows = ['First heading', 'Starting the scan.', 'read: first'];
  const bothRows = [...firstRows, 'Second heading', 'Checking the result.', 'read: second'];
  const textRows = (scope: typeof live) => scope.locator('.turn-activity-step').evaluateAll(rows => rows.map(row =>
    row.querySelector('.turn-activity-markdown, .turn-activity-tool-title')?.textContent?.trim()));
  try {
    await page.goto(base);
    await page.waitForFunction(() => Boolean((window as any).turnActivityFixture));
    await showLive('Starting the scan.');
    await openWorking();
    expect(await live.locator('.turn-activity-live-draft').innerText()).toBe('Starting the scan.');

    entries = [first];
    await showLive('Checking the result.', 20);
    await live.locator('.turn-activity-text').getByText('Starting the scan.').waitFor();
    expect(await textRows(live)).toEqual(firstRows);
    expect(await live.getByText('Starting the scan.', { exact: true }).count()).toBe(1);

    entries = [first, second];
    await showLive('Final answer 41', 22);
    await live.locator('.turn-activity-text').getByText('Checking the result.').waitFor();
    expect(await textRows(live)).toEqual(bothRows);
    expect(await live.getByText('Checking the result.', { exact: true }).count()).toBe(1);

    await page.reload();
    await page.waitForFunction(() => Boolean((window as any).turnActivityFixture));
    await showLive('Final answer 41', 22);
    await openWorking();
    await live.locator('.turn-activity-text').getByText('Checking the result.').waitFor();
    expect(await textRows(live)).toEqual(bothRows);
    expect(await live.locator('.turn-activity-live-draft').innerText()).toBe('Final answer 41');

    entries = [first, second, answer];
    await page.evaluate(() => (window as any).turnActivityFixture.live(null));
    await live.waitFor({ state: 'detached' });
    const settled = page.locator('#post-41');
    await settled.scrollIntoViewIfNeeded();
    await settled.locator('.turn-activity-header').press('Enter');
    await settled.getByText('Checking the result.', { exact: true }).waitFor();
    expect(await textRows(settled)).toEqual(bothRows);
    expect(await settled.getByText('Final answer 41', { exact: true }).count()).toBe(1);
  } finally { await page.close(); }
}, 20000);

browserTest('working age survives tab reload, component remount and phase changes using the turn start', async () => {
  const page=await browser.newPage({viewport:{width:1000,height:700}}),errors:string[]=[];
  page.on('pageerror',error=>errors.push(error.message));page.setDefaultTimeout(4000);
  const base=`http://127.0.0.1:${server.port}`;
  await page.route('**/*',route=>new URL(route.request().url()).origin===base?route.continue():route.abort());
  const startedAt=new Date(Date.now()-185000).toISOString();
  const restore=async(start:string|undefined,turn='restored-turn',camel=false)=>{
    await page.evaluate(({start,turn,camel})=>(window as any).turnActivityFixture.live({status:{type:'thinking',...(start?{[camel?'startedAt':'started_at']:start}:{})},draft:{text:''},thought:{text:''},turnId:turn}),{start,turn,camel});
  };
  const age=page.locator('.turn-activity-live .turn-activity-label');
  try{
    await page.goto(base);await page.waitForFunction(()=>Boolean((window as any).turnActivityFixture));
    await restore(startedAt);await page.waitForFunction(()=>document.querySelector('.turn-activity-live .turn-activity-label')?.textContent?.includes('3m'));
    expect(await age.innerText()).toMatch(/^Working · 3m \d+s$/);
    await page.evaluate(()=>(window as any).turnActivityFixture.remount());
    expect(await age.innerText()).toMatch(/^Working · 3m \d+s$/);
    await page.reload();await page.waitForFunction(()=>Boolean((window as any).turnActivityFixture));
    await restore(startedAt);await age.waitFor();expect(await age.innerText()).toMatch(/^Working · 3m \d+s$/);
    await page.evaluate(start=>(window as any).turnActivityFixture.live({status:{type:'tool_call',title:'read',started_at:start},turnId:'restored-turn'}),startedAt);
    expect(await age.innerText()).toMatch(/^Working · 3m \d+s$/);
    await restore(new Date(Date.now()-8000).toISOString(),'next-turn',true);
    await page.waitForFunction(()=>/^Working · [7-9](\.\d)?s$/.test(document.querySelector('.turn-activity-live .turn-activity-label')?.textContent||''));
    expect(await age.innerText()).not.toContain('3m');
    await restore(undefined,'unknown-turn');
    await page.waitForFunction(()=>document.querySelector('.turn-activity-live .turn-activity-label')?.textContent==='Working');
    expect(await age.innerText()).toBe('Working');expect(errors).toEqual([]);
  }finally{await page.close();}
},20000);

for (const width of [390, 1000]) {
  browserTest(`${width}px: a running tool's stop button stays at the end of its row`, async () => {
    const tool = liveActivity.steps[1]!.tool!, title = tool.title;
    tool.title = 'bash: for i in $(seq 1 15); do echo scanning step $i; sleep 1; done && bun run test:local --cwd runtime';
    const page = await browser.newPage({ viewport: { width, height: 700 } }), errors: string[] = [];
    page.on('pageerror', (error) => errors.push(error.message));
    page.setDefaultTimeout(4000);
    const base = `http://127.0.0.1:${server.port}`;
    await page.route('**/*', (route) => new URL(route.request().url()).origin === base ? route.continue() : route.abort());
    try {
      await page.goto(base);
      await page.waitForFunction(() => Boolean((window as any).turnActivityFixture));
      const status = { type: 'tool_call', title: tool.title, tool_call_id: 'call-live', status: 'running', started_at: new Date().toISOString() };
      await page.evaluate((value) => (window as any).turnActivityFixture.live(value), { status, draft: { text: '', fullText: '' }, thought: { text: '', fullText: '' }, turnId: 'turn-2' });
      const live = page.locator('.turn-activity-live');
      await live.locator('.turn-activity-header').press('Enter');
      const row = live.locator('.turn-activity-tool-row').filter({ has: page.locator('.turn-activity-stop') });
      await row.locator('.turn-activity-stop').waitFor();
      await row.locator('.turn-activity-tool-header').hover();
      const g = await row.evaluate((el) => {
        const r = (node: Element) => node.getBoundingClientRect();
        const box = r(el), head = r(el.querySelector('.turn-activity-tool-header')!), stop = r(el.querySelector('.turn-activity-stop')!);
        return { rowRight: Math.round(box.right - stop.right), sameLine: stop.top >= head.top && stop.bottom <= head.bottom, afterTitle: stop.left >= head.right - 1, rowBackground: getComputedStyle(el).backgroundColor };
      });
      // A long command must not push the button onto a line of its own, and the
      // hover highlight covers the button as part of the row.
      expect({ ...g, rowBackground: g.rowBackground === 'rgba(0, 0, 0, 0)' ? 'none' : 'highlighted' }).toEqual({ rowRight: 4, sameLine: true, afterTitle: true, rowBackground: 'highlighted' });
      expect(errors).toEqual([]);
    } finally {
      tool.title = title;
      await page.close();
    }
  }, 20000);
}

for (const width of [390, 1000]) {
  browserTest(`${width}px: the running tool card under the Working block has its own stop button`, async () => {
    aborts.length = 0;
    const page = await browser.newPage({ viewport: { width, height: 700 } }), errors: string[] = [];
    page.on('pageerror', (error) => errors.push(error.message));
    page.setDefaultTimeout(4000);
    const base = `http://127.0.0.1:${server.port}`;
    await page.route('**/*', (route) => new URL(route.request().url()).origin === base ? route.continue() : route.abort());
    try {
      await page.goto(base);
      await page.waitForFunction(() => Boolean((window as any).turnActivityFixture));
      const status = { type: 'tool_call', title: 'bash: for i in $(seq 1 15); do echo scanning step $i; sleep 1; done && bun run test', tool_call_id: 'call-live', status: 'running', started_at: new Date(Date.now() - 4000).toISOString() };
      await page.evaluate((value) => (window as any).turnActivityFixture.live(value), { status, draft: { text: '', fullText: '' }, thought: { text: '', fullText: '' }, turnId: 'turn-3', withStatusPane: true });
      const pane = page.locator('.turn-activity-live-status');
      const stop = pane.locator('.turn-activity-stop');
      await stop.waitFor();
      const g = await pane.evaluate((el) => {
        const card = el.querySelector('.agent-status')!.getBoundingClientRect(), stop = el.querySelector('.turn-activity-stop')!.getBoundingClientRect(), text = el.querySelector('.agent-status-text')!.getBoundingClientRect();
        return { insideRight: Math.round(card.right - stop.right), insideTop: stop.top >= card.top && stop.bottom <= card.bottom, clearOfText: text.right <= stop.left };
      });
      // Inside the card at its top-right corner, clear of the tool title.
      expect(g.insideRight).toBeGreaterThanOrEqual(4);
      expect(g.insideRight).toBeLessThanOrEqual(12);
      expect({ insideTop: g.insideTop, clearOfText: g.clearOfText }).toEqual({ insideTop: true, clearOfText: true });
      await stop.press('Enter');
      const form = pane.locator('.turn-activity-stop-confirm');
      const [formBox, cardBox] = await Promise.all([form.boundingBox(), pane.locator('.agent-status').boundingBox()]);
      expect(formBox!.y).toBeGreaterThanOrEqual(cardBox!.y + cardBox!.height - 1);
      expect(formBox!.x + formBox!.width).toBeLessThanOrEqual(width);
      await pane.getByLabel('Note for the agent (optional)').fill('enough');
      await pane.getByRole('button', { name: 'Stop tool only' }).click();
      await pane.getByText('Stopping…').waitFor();
      expect(aborts).toEqual([{ chat_jid: 'web:fixture', call_id: 'call-live', note: 'enough' }]);
      // Output updates arrive as tool_status events for the same call; the button stays.
      await page.evaluate((value) => (window as any).turnActivityFixture.live(value), { status: { ...status, type: 'tool_status', tool_call_id: 'call-next' }, draft: { text: '', fullText: '' }, thought: { text: '', fullText: '' }, turnId: 'turn-3', withStatusPane: true });
      await pane.locator('.turn-activity-stop').waitFor();
      // Nothing to stop while the agent is only thinking.
      await page.evaluate((value) => (window as any).turnActivityFixture.live(value), { status: { type: 'thinking', title: 'Thinking' }, draft: { text: '', fullText: '' }, thought: { text: 'hmm', fullText: 'hmm' }, turnId: 'turn-4', withStatusPane: true });
      await page.waitForTimeout(200);
      expect(await page.locator('.turn-activity-live-status .turn-activity-stop').count()).toBe(0);
      expect(errors).toEqual([]);
    } finally {
      await page.close();
    }
  }, 20000);
}

browserTest('tool image previews appear beside the title and in the open card, skipping unavailable ones', async () => {
  imageRequests.length = 0;
  const page = await browser.newPage({ viewport: { width: 1000, height: 700 } }), errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  page.setDefaultTimeout(4000);
  const base = `http://127.0.0.1:${server.port}`;
  await page.route('**/*', (route) => new URL(route.request().url()).origin === base ? route.continue() : route.abort());
  try {
    await page.goto(base);
    await page.waitForFunction(() => Boolean((window as any).turnActivityFixture));
    await page.locator('#post-41').scrollIntoViewIfNeeded();
    await page.locator('#post-41 .turn-activity-header').click();
    const codemode = page.locator('#post-41 .turn-activity-tool').last();
    // Beside the title: the available preview only, loaded at reduced size.
    const rowImage = codemode.locator('.turn-activity-tool-header .turn-activity-thumbs img');
    await page.waitForFunction(() => document.querySelectorAll('#post-41 .turn-activity-tool:last-child .turn-activity-thumbs img').length === 1);
    expect(await rowImage.getAttribute('alt')).toBe('');
    expect(await rowImage.evaluate(img => getComputedStyle(img).backgroundColor)).toBe('rgba(0, 0, 0, 0)');
    await page.waitForFunction(() => (document.querySelector('#post-41 .turn-activity-tool:last-child .turn-activity-thumbs img') as HTMLImageElement | null)?.naturalWidth === 320);
    const rowBox = await rowImage.boundingBox();
    expect(rowBox!.height).toBeLessThanOrEqual(20.5);
    // Tools without images show none.
    expect(await page.locator('#post-41 .turn-activity-tool').first().locator('.turn-activity-thumbs').count()).toBe(0);
    // Open card: a labelled, larger preview and the count note.
    await codemode.locator('.turn-activity-tool-header').click();
    const cardImage = codemode.locator('.turn-activity-images img');
    await page.waitForFunction(() => document.querySelectorAll('#post-41 .turn-activity-tool:last-child .turn-activity-images img').length === 1);
    expect(await cardImage.getAttribute('alt')).toBe('Image 1 returned by codemode (preview)');
    expect(await cardImage.evaluate(img => getComputedStyle(img).backgroundColor)).toBe('rgba(0, 0, 0, 0)');
    await page.waitForFunction(() => (document.querySelector('#post-41 .turn-activity-tool:last-child .turn-activity-images img') as HTMLImageElement | null)?.complete);
    const cardBox = await cardImage.boundingBox();
    expect(cardBox!.width).toBeLessThanOrEqual(240.5);
    expect(cardBox!.height).toBeGreaterThan(rowBox!.height);
    expect(await codemode.locator('.turn-activity-note').filter({ hasText: '2 images returned to the model' }).count()).toBe(1);
    const asked = imageRequests.map((search) => Object.fromEntries(new URLSearchParams(search)));
    expect(asked.every((params) => params.chat_jid === 'web:fixture' && params.message_id === '41' && params.step === 'tool:call-c')).toBe(true);
    expect([...new Set(asked.map((params) => params.image))].sort()).toEqual(['0', '1']);
    expect(errors).toEqual([]);
  } finally { await page.close(); }
});

browserTest('delegate entries show the task inline and a readable brief when opened', async () => {
  const page = await browser.newPage({ viewport: { width: 760, height: 900 } });
  try {
    await page.goto(server.url.href);
    const post = page.locator('#post-43');
    await post.scrollIntoViewIfNeeded();
    await post.locator('.turn-activity-header').click();
    const tool = post.locator('.turn-activity-tool').first();
    expect((await tool.locator('.turn-activity-tool-title').innerText()).trim()).toBe('delegate: Review the timeline scroll fix for regressions.');
    await tool.locator('.turn-activity-tool-header').click();
    const input = tool.locator('.turn-activity-input-region');
    // The card shows the argument preview until its full detail loads.
    await input.locator('.turn-activity-section-label', { hasText: 'Delegated task' }).waitFor();
    const text = await input.locator('pre').innerText();
    expect(text).toContain('Read the shell render module first, then its tests.');
    expect(text).toContain('Model: github-copilot/mai-code-1 · Category: analyze · Timeout: 300 s');
    expect(text).not.toContain('"prompt"');
    if (process.env.PICLAW_TEST_SCREENSHOT_DIR) await tool.screenshot({ path: join(process.env.PICLAW_TEST_SCREENSHOT_DIR, 'delegate-entry.png') });
  } finally { await page.close(); }
}, 20000);

browserTest('MCP App controls launch only an opaque pane reference and preserve the original result', async () => {
  const page = await browser.newPage();
  try {
    await page.goto(server.url.href);
    await page.locator('#post-41').scrollIntoViewIfNeeded();
    await page.locator('#post-41 .turn-activity-header').click();
    await page.evaluate(() => {
      document.addEventListener('pane:open-tab', event => {
        document.body.dataset.appTab = JSON.stringify((event as CustomEvent).detail);
      });
    });
    await page.getByRole('button', { name: /codemode/ }).click();
    const open = page.getByRole('button', { name: 'Open app 2', exact: true });
    await open.waitFor({ timeout: 5000 });
    expect(await page.getByText('Text fallback from Code Mode').count()).toBe(1);
    expect(await page.locator('iframe').count()).toBe(0);
    expect(await page.locator('body').getAttribute('data-app-tab')).toBeNull();
    await open.click();
    const raw = await page.locator('body').getAttribute('data-app-tab');
    expect(raw).toBeTruthy();
    const tab = JSON.parse(raw!);
    const reference = new URL(tab.path);
    expect(reference.protocol).toBe('piclaw:');
    expect(reference.hostname).toBe('mcp-app');
    expect(reference.searchParams.get('app')).toBe('40');
    expect(reference.searchParams.get('message_id')).toBe('41');
    expect(reference.searchParams.get('step')).toBe('tool:call-c');
    expect(raw).not.toContain('Text fallback');
  } finally { await page.close(); }
});


browserTest('MCP App controls open only the opaque live handle of the active Code Mode step', async () => {
  const page = await browser.newPage();
  page.setDefaultTimeout(4000);
  try {
    await fetch(new URL('/fixture/reference-app?on=1',server.url),{method:'POST'});
    await page.goto(server.url.href);
    await page.waitForFunction(() => Boolean((window as any).turnActivityFixture));
    await page.evaluate(() => {
      document.addEventListener('pane:open-tab', event => document.body.dataset.liveAppTab=(event as CustomEvent).detail.path);
      (window as any).turnActivityFixture.live({status:{type:'tool_call',title:'codemode',tool_call_id:'app-live',status:'running'},turnId:'ref-app'});
    });
    const live = page.locator('.turn-activity-live');
    await live.locator('.turn-activity-header[aria-expanded="false"]').click();
    const running = live.locator('.turn-activity-tool.is-running');
    await running.locator('.turn-activity-tool-header').filter({ hasText: 'codemode: running app' }).click();
    await running.getByRole('button', {name: 'Open app', exact: true}).click();
    const value = new URL((await page.locator('body').getAttribute('data-live-app-tab'))!);
    expect(value.origin).toBe('null');
    expect(value.hostname).toBe('mcp-app');
    expect(Object.fromEntries(value.searchParams)).toEqual({chat_jid:'web:fixture',step:'tool:app-live',live:'1',live_app:liveAppHandle});
  } finally { await fetch(new URL('/fixture/reference-app?on=0',server.url),{method:'POST'}); await page.close(); }
});
