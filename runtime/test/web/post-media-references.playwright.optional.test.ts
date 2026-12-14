import { afterAll, beforeAll, expect, test } from 'bun:test';
import { resolve } from 'node:path';
import { build } from 'esbuild';
import { chromium, webkit, type Browser } from 'playwright';
import { closeDatabase, createMedia, initDatabase } from '../../src/db.js';
import { handleMedia, handleMediaInfo } from '../../src/channels/web/handlers/media.js';
import { CLASSIC_CONTENT_SECURITY_POLICY, withSecurityHeaders } from '../../src/channels/web/http/security.js';

const enabled = process.env.PICLAW_RUN_OPTIONAL_BROWSER_TESTS === '1';
const browserTest = enabled ? test : test.skip;
const webRoot = resolve(import.meta.dir, '../../web');
const channel = { json: (body: unknown, status = 200) => Response.json(body, { status }) };
const requests: { id: number; info: boolean; status: number; range: string | null }[] = [];
const browsers = new Map<string, Browser>();
let server: ReturnType<typeof Bun.serve>;
const fixtures = new Map<number, Uint8Array>();

function silentWave() {
  const rate = 8000, bytes = new Uint8Array(44 + rate * 2), view = new DataView(bytes.buffer);
  for (const [offset, tag] of [[0, 'RIFF'], [8, 'WAVEfmt '], [36, 'data']] as const)
    bytes.set(new TextEncoder().encode(tag), offset);
  view.setUint32(4, bytes.length - 8, true);
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, rate, true);
  view.setUint32(28, rate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  view.setUint32(40, bytes.length - 44, true);
  return bytes;
}

beforeAll(async () => {
  if (!enabled) return;
  initDatabase();
  const insert = (name: string, type: string, bytes: Uint8Array) => createMedia(name, type, bytes, null, { size: bytes.length });
  fixtures.set(1, await Bun.file(resolve(import.meta.dir, 'fixtures/native-answer-attachment.mp4')).bytes());
  fixtures.set(2, silentWave());
  const ids = new Map([
    [1, insert('clip.mp4', 'video/mp4', fixtures.get(1)!)],
    [2, insert('voice.wav', 'audio/wav', fixtures.get(2)!)],
    [3, insert('photo.png', 'image/png', Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+j8v8AAAAASUVORK5CYII=', 'base64'))],
    [5, insert('notes.txt', 'text/plain', new TextEncoder().encode('notes'))],
    [6, insert('chart.svg', 'image/svg+xml', new TextEncoder().encode('<svg xmlns="http://www.w3.org/2000/svg" width="160" height="80"><style>rect{fill:#5796c9}</style><rect width="160" height="80"/><text x="8" y="30">Token chart</text></svg>'))],
    [7, insert('chart.svg', 'image/svg+xml', new TextEncoder().encode('<svg xmlns="http://www.w3.org/2000/svg" width="180" height="90"><rect width="180" height="90" fill="#459b87"/></svg>'))],
    [8, insert('report.csv', 'text/csv', new TextEncoder().encode('model,tokens\nexample,42\n'))],
  ]);
  const bundle = await build({ entryPoints: [resolve(import.meta.dir, 'fixtures/post-media-reference-fixture.ts')], bundle: true, write: false, format: 'esm', platform: 'browser', target: 'es2022', external: ['#editor-vendor/codemirror'] });
  server = Bun.serve({ hostname: '127.0.0.1', port: 0, fetch(req) {
    const path = new URL(req.url).pathname;
    if (path === '/fixture.js') return new Response(bundle.outputFiles[0]!.text, { headers: { 'Content-Type': 'text/javascript' } });
    if (path === '/editor-vendor/codemirror.js') return new Response(Bun.file(resolve(webRoot, '../extensions/viewers/editor/vendor/codemirror.js')), { headers: { 'Content-Type': 'text/javascript' } });
    if (path === '/static/common/js/marked.min.js' || path.startsWith('/static/classic/css/')) {
      const file = resolve(webRoot, path.slice(1));
      if (file.startsWith(`${webRoot}/static/`)) return new Response(Bun.file(file));
    }
    const media = /^\/media\/(\d+)(\/info)?$/.exec(path);
    if (media) {
      if (!req.headers.get('cookie')?.includes('fixture_media=allowed')) return new Response(null, { status: 401 });
      const id = Number(media[1]), info = Boolean(media[2]), storedId = ids.get(id);
      const result = storedId === undefined ? new Response(null, { status: 404 }) : info ? handleMediaInfo(channel, storedId) : handleMedia(channel, storedId, false, req);
      requests.push({ id, info, status: result.status, range: req.headers.get('range') });
      return withSecurityHeaders(result, false);
    }
    if (path === '/') return withSecurityHeaders(new Response(`<!doctype html><meta name="viewport" content="width=device-width"><link rel="stylesheet" href="/static/classic/css/styles.css"><script src="/static/common/js/marked.min.js"></script><script type="importmap">{"imports":{"#editor-vendor/codemirror":"/editor-vendor/codemirror.js"}}</script><main id="app"></main><script type="module" src="/fixture.js"></script>`, { headers: { 'Content-Type': 'text/html', 'Content-Security-Policy': CLASSIC_CONTENT_SECURITY_POLICY } }), false);
    return new Response(null, { status: 404 });
  } });
  browsers.set('chromium', await chromium.launch({ headless: true }));
  browsers.set('webkit', await webkit.launch({ headless: true }));
}, 30_000);

afterAll(async () => {
  for (const browser of browsers.values()) await browser.close();
  server?.stop(true);
  if (enabled) await closeDatabase();
});

for (const engine of ['chromium', 'webkit']) {
  browserTest(`${engine} Classic: filename attachments resolve before Markdown rendering`, async () => {
    const origin = server.url.origin;
    const context = await browsers.get(engine)!.newContext({ hasTouch: engine === 'webkit', viewport: { width: engine === 'webkit' ? 390 : 1120, height: 780 } });
    try {
      await context.addCookies([{ name: 'fixture_media', value: 'allowed', url: origin }]);
      const page = await context.newPage();
      const errors: string[] = [];
      page.on('pageerror', error => errors.push(error.message));
      await page.route('**/*', route => new URL(route.request().url()).origin === origin ? route.continue() : route.abort());
      page.setDefaultTimeout(7500);
      await page.goto(`${origin}/?filename-attachments`);
      const chart = page.locator('.post-content img[alt="Token chart"]');
      await chart.waitFor({ state: 'attached' });
      expect(errors).toEqual([]);
      expect(await chart.getAttribute('src')).toBe('/media/6');
      await page.waitForFunction(() => document.querySelector<HTMLImageElement>('.post-content img[alt="Token chart"]')?.naturalWidth === 160);
      expect(await page.locator('.post-content img[alt="Raster chart"]').getAttribute('src')).toBe('/media/3');
      expect(await page.locator('.post-content').getByRole('link', { name: 'CSV download' }).getAttribute('href')).toBe('/media/8');
      expect(await page.locator('.post-content svg').count()).toBe(0);
      const svg = await context.request.get(`${origin}/media/6`);
      expect(svg.status()).toBe(200);
      expect(svg.headers()['content-type']).toBe('image/svg+xml');
      expect(svg.headers()['content-disposition']).toStartWith('attachment;');
      for (const theme of ['light', 'dark']) {
        await page.emulateMedia({ colorScheme: theme });
        expect(await chart.evaluate((image: HTMLImageElement) => image.complete && image.naturalWidth === 160)).toBe(true);
      }
      // The visible Markdown stays identical while a replacement attachment
      // changes its media ID. The memoised image must follow the new ID.
      await page.getByRole('button', { name: 'Replace chart attachment' }).click();
      await page.waitForFunction(() => document.querySelector<HTMLImageElement>('.post-content img[alt="Token chart"]')?.naturalWidth === 180);
      expect(await chart.getAttribute('src')).toBe('/media/7');
      expect(errors).toEqual([]);
    } finally { await context.close(); }
  }, 20_000);

  browserTest(`${engine} Classic: local media references reuse attachment pills and only play in the modal`, async () => {
    const touch = engine === 'webkit';
    const origin = server.url.origin;
    const context = await browsers.get(engine)!.newContext({ acceptDownloads: true, hasTouch: touch, viewport: { width: touch ? 390 : 1120, height: 780 } });
    try {
      const page = await context.newPage();
      page.setDefaultTimeout(7500);
      const errors: string[] = [];
      page.on('pageerror', error => errors.push(error.message));
      await page.route('**/*', route => new URL(route.request().url()).origin === origin ? route.continue() : route.abort());
      expect((await context.request.get(`${origin}/media/1/info`)).status()).toBe(401);
      await context.addCookies([{ name: 'fixture_media', value: 'allowed', url: origin }]);
      const start = requests.length;
      // One slow metadata lookup must not block other pills or inline images.
      let releaseMissing!: () => void;
      const missing = new Promise<void>(resolve => { releaseMissing = resolve; });
      await page.route('**/media/4/info', async route => { await missing; await route.fallback(); }, { times: 1 });
      const missingResponse = page.waitForResponse(response => new URL(response.url()).pathname === '/media/4/info');
      await page.goto(origin);
      const body = page.locator('.post-content');
      const pill = (name: string) => page.locator('.attachment-pill').filter({ hasText: name });
      try {
        await pill('clip.mp4').waitFor();
        await pill('voice.wav').waitFor();
        await page.waitForFunction(() => document.querySelector<HTMLImageElement>('.post-content img[alt="Inline photo"]')?.naturalWidth === 1);
      } finally { releaseMissing(); }
      expect((await missingResponse).status()).toBe(404);
      expect(await page.locator('.attachment-pill').count()).toBe(2);
      expect(await body.locator('a[href="/media/1"], img[src="/media/1"], img[src="/media/2"], audio, video, source').count()).toBe(0);
      expect(await body.textContent()).toContain('Watch the clip');
      expect(await body.getByRole('link', { name: 'Missing file' }).getAttribute('href')).toBe('/media/4');
      expect(await body.getByRole('link', { name: 'Read the notes' }).getAttribute('href')).toBe('/media/5');
      expect(await body.getByRole('link', { name: 'External file' }).getAttribute('href')).toBe('https://example.invalid/media/71');
      expect(requests.slice(start).filter(row => row.info).map(row => row.id).sort()).toEqual([1, 2, 3, 4, 5]);
      expect(requests.slice(start).some(row => !row.info && (row.id === 1 || row.id === 2))).toBe(false);

      for (const [id, name, tag, type] of [[1, 'clip.mp4', 'video', 'video/mp4'], [2, 'voice.wav', 'audio', 'audio/wav']] as const) {
        const item = pill(name);
        expect(await item.locator(`.post-file-pill svg.file-pill-icon-${tag}[aria-hidden=true]`).count()).toBe(1);
        expect(await item.getByRole('link', { name, exact: true }).getAttribute('download')).toBe(name);
        expect(await item.getAttribute('title')).toContain(type);
        const preview = item.getByRole('button', { name: `Preview ${name}`, exact: true });
        expect(await preview.locator('svg').count()).toBe(1);
        if (touch) await preview.tap();
        else { await preview.focus(); await page.keyboard.press('Enter'); }
        const dialog = page.getByRole('dialog');
        const player = dialog.locator(`${tag}[controls]`);
        await player.waitFor();
        expect(await player.getAttribute('src')).toBe(`/media/${id}`);
        await player.evaluate(async (node: HTMLMediaElement) => { node.muted = true; await node.play(); });
        await page.waitForFunction(kind => (document.querySelector(kind) as HTMLMediaElement)?.currentTime > 0.05, tag);
        // WebKit can play small files with a full-body request; check actual
        // playback before separately exercising the HTTP seek contract.
        const playback = requests.slice(start).filter(row => !row.info && row.id === id);
        expect(playback.some(row => row.status === 200 || row.status === 206)).toBe(true);
        expect(playback.filter(row => row.range).every(row => row.status === 206)).toBe(true);
        const ranged = await context.request.get(`${origin}/media/${id}`, { headers: { Range: 'bytes=0-31' } });
        expect(ranged.status()).toBe(206);
        expect(ranged.headers()['content-type']).toBe(type);
        expect(ranged.headers()['content-range']).toBe(`bytes 0-31/${fixtures.get(id)!.length}`);
        expect(new Uint8Array(await ranged.body())).toEqual(fixtures.get(id)!.subarray(0, 32));
        const control = dialog.getByRole('link', { name: 'Download', exact: true });
        expect(await control.getAttribute('download')).toBe(name);
        const receiving = page.waitForEvent('download');
        await control.click();
        const download = await receiving;
        expect(download.suggestedFilename()).toBe(name);
        expect(await download.failure()).toBeNull();
        expect(await Bun.file((await download.path())!).bytes()).toEqual(fixtures.get(id)!);
        await dialog.getByRole('button', { name: 'Close', exact: true }).click();
        await player.waitFor({ state: 'detached' });
        console.log(`${engine}: ${name} played, returned exact range bytes and downloaded the original file.`);
      }

      await page.goto(`${origin}/?structured`);
      await pill('voice.wav').waitFor();
      expect(await pill('clip.mp4').count()).toBe(1);
      expect(await page.locator('.attachment-pill').count()).toBe(2);
      await page.goto(`${origin}/?structured-only`);
      await pill('clip.mp4').locator('.file-pill-icon-video').waitFor();
      expect(await pill('clip.mp4').getByRole('link', { name: 'clip.mp4' }).getAttribute('download')).toBe('clip.mp4');
      expect(await pill('clip.mp4').getByRole('button', { name: 'Preview clip.mp4' }).count()).toBe(1);
      expect(await page.locator('.attachment-pill').count()).toBe(1);
      const passiveStart = requests.length;
      await page.goto(`${origin}/?passive`);
      await body.getByRole('link', { name: 'Watch the clip' }).waitFor();
      expect(await pill('clip.mp4').count()).toBe(0);
      expect(requests.slice(passiveStart).filter(row => row.info)).toEqual([]);
      const boundedStart = requests.length;
      const lastLookup = page.waitForResponse(response => new URL(response.url()).pathname === '/media/87/info');
      await page.goto(`${origin}/?bounded`);
      await lastLookup;
      expect(await body.getByRole('link', { name: 'Item 12', exact: true }).getAttribute('href')).toBe('/media/91');
      expect(requests.slice(boundedStart).filter(row => row.info).map(row => row.id).sort()).toEqual([80, 81, 82, 83, 84, 85, 86, 87]);
      expect(errors).toEqual([]);
    } finally { await context.close(); }
  }, 35_000);
}
