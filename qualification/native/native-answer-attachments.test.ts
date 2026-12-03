import './src/test-guard.js';
import { expect, spyOn } from 'bun:test';
import { readFileSync, symlinkSync, truncateSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { Database } from 'bun:sqlite';
import { getCurrentTools } from '../../node_modules/@earendil-works/pi-ai';
import { handleMedia, handleMediaInfo } from '../../runtime/src/channels/web/handlers/media.js';
import { DATABASE_ATTACHMENT_MAX_BYTES } from '../../runtime/src/core/upload-limits.js';
import { isolatedApplicationTest } from './src/isolated-application-test.js';
import { nativeGoalFixture } from './src/native-goal-default-fixture.js';

const applicationTest = isolatedApplicationTest(import.meta.url);
const fixtureFile = (name: string) => new URL(`../../runtime/test/web/fixtures/${name}`, import.meta.url).pathname;
const chat = 'web:default';
const response = { json: (body: unknown, status = 200) => Response.json(body, { status }) };
const attach = (id: string, args: Record<string, unknown>) => ({ type: 'toolCall', id, name: 'attach_file', arguments: args });

async function visitClassicReply(f: Awaited<ReturnType<typeof nativeGoalFixture>>, rowId: number,
  verify: (page: import('playwright').Page, engine: string) => Promise<void>) {
  const { build } = await import('esbuild');
  const { chromium, webkit } = await import('playwright');
  const bundle = await build({ entryPoints: [fixtureFile('native-answer-attachments-fixture.ts')], bundle: true, write: false,
    format: 'esm', platform: 'browser', target: 'es2022', external: ['#editor-vendor/codemirror'] });
  const script = bundle.outputFiles[0]!.text;
  const editorVendor = Bun.file(new URL('../../runtime/extensions/viewers/editor/vendor/codemirror.js', import.meta.url));
  const server = Bun.serve({ hostname: '127.0.0.1', port: 0, fetch(req) {
    const path = new URL(req.url).pathname;
    if (path === '/fixture.js') return new Response(script, { headers: { 'Content-Type': 'text/javascript' } });
    if (path === '/editor-vendor/codemirror.js') return new Response(editorVendor, { headers: { 'Content-Type': 'text/javascript' } });
    if (path === '/fixture-timeline') return f.channel.handleThread(rowId, chat);
    const media = /^\/media\/(\d+)(\/info)?$/.exec(path);
    if (media) return media[2] ? handleMediaInfo(response, Number(media[1])) : handleMedia(response, Number(media[1]), false, req);
    if (path === '/') return new Response('<!doctype html><main id="app"></main><script type="importmap">{"imports":{"#editor-vendor/codemirror":"/editor-vendor/codemirror.js"}}</script><script type="module" src="/fixture.js"></script>',
      { headers: { 'Content-Type': 'text/html' } });
    return new Response(null, { status: 404 });
  } });
  try {
    for (const engine of [chromium, webkit]) {
      const browser = await engine.launch({ headless: true });
      try {
        const page = await browser.newPage({ acceptDownloads: true });
        const errors: string[] = [];
        page.on('pageerror', error => errors.push(error.message));
        await page.route('**/*', route => new URL(route.request().url()).origin === server.url.origin ? route.continue() : route.abort());
        await page.goto(server.url.href);
        await verify(page, engine.name());
        expect(errors).toEqual([]);
      } finally { await browser.close(); }
    }
  } finally { server.stop(true); }
}

async function verifyClassicDownloads(f: Awaited<ReturnType<typeof nativeGoalFixture>>, rowId: number, snapshot: Buffer) {
  await visitClassicReply(f, rowId, async (page, engine) => {
    const clip = page.locator('.attachment-pill').filter({ hasText: 'native-clip.mp4' });
    const note = page.locator('.attachment-pill').filter({ hasText: 'note.txt' });
    try {
      await clip.locator('.post-file-pill svg.file-pill-icon-video').waitFor();
      await note.getByRole('link', { name: 'note.txt', exact: true }).waitFor();
    } catch (cause) {
      throw Error(`${engine} did not render the reply pills`, { cause });
    }
    expect(await page.locator('.attachment-pill').count()).toBe(2);
    expect(await note.locator('.post-file-pill svg').count()).toBe(1);
    expect(await clip.getByRole('button', { name: 'Preview native-clip.mp4', exact: true }).count()).toBe(1);
    const download = page.waitForEvent('download');
    await clip.getByRole('link', { name: 'native-clip.mp4', exact: true }).click();
    const saved = await download;
    expect(await saved.failure()).toBeNull();
    expect(saved.suggestedFilename()).toBe('native-clip.mp4');
    expect(readFileSync((await saved.path())!).equals(snapshot)).toBe(true);
    console.log(`${engine}: exact SDK reply pill downloaded ${snapshot.length} original bytes`);
  });
}

for (const mode of ['publish', 'media-only', 'rollback', 'abort'] as const) applicationTest(`actual native attachments: ${mode}`, async () => {
  const workspace = process.env.PICLAW_WORKSPACE!;
  const snapshot = readFileSync(fixtureFile('native-answer-attachment.mp4'));
  const clip = join(workspace, 'clip.mp4');
  writeFileSync(clip, snapshot);
  writeFileSync(join(workspace, 'note.txt'), 'Original note');
  symlinkSync(clip, join(workspace, 'link.mp4'));
  writeFileSync(join(workspace, 'oversize.mp4'), '');
  truncateSync(join(workspace, 'oversize.mp4'), DATABASE_ATTACHMENT_MAX_BYTES + 1);
  const requests: string[][] = [], receipts: { toolCallId: string; toolName: string; isError: boolean; content: unknown }[] = [];
  const f = await nativeGoalFixture(false, true, (attempt, transcript) => {
    requests.push(getCurrentTools(transcript.messages).map(tool => tool.name));
    if (attempt === 1) return [
      attach('clip', { path: clip, name: 'native-clip.mp4' }),
      attach('note', { path: 'note.txt' }),
      attach('link', { path: 'link.mp4' }),
      attach('outside', { path: '../outside.txt' }),
      attach('huge', { path: 'oversize.mp4' }),
      attach('unsafe-name', { path: 'note.txt', name: '../note.txt' }),
      attach('existing-media', { path: 'note.txt', media_ids: [1] }),
    ];
    receipts.push(...transcript.messages.filter((entry: { role: string }) => entry.role === 'toolResult'));
    return [{ type: 'text', text: mode === 'media-only' ? '' : 'Files for this reply' }];
  });
  const staged = () => f.root.query('SELECT chat_jid,submission_id,filename FROM native_answer_attachments ORDER BY rowid').all();
  const reply = () => f.root.query<{ rowid: number; thread_id: number; content: string }, []>(
    'SELECT rowid,thread_id,content FROM messages WHERE is_terminal_agent_reply=1').get();
  let injected = false;
  const prepare = Database.prototype.prepare;
  const failBinding = function(this: Database, ...args: Parameters<typeof prepare>) {
    if (this === f.root && args[0].startsWith('INSERT OR IGNORE INTO message_media')) {
      injected = true;
      throw Error('Fixture failure after allocating media and reply');
    }
    return prepare.apply(this, args);
  } as typeof prepare;
  const failure = mode === 'rollback' ? spyOn(Database.prototype, 'prepare').mockImplementation(failBinding) : undefined;
  try {
    const accepted = await f.send('Attach the synthetic files');
    await f.entered.promise;
    f.held.release();
    await f.authEntered.promise;
    expect(requests[0]).toContain('attach_file');
    expect(staged()).toEqual(['native-clip.mp4', 'note.txt'].map(filename => ({ chat_jid: chat, submission_id: accepted.submission_id, filename })));
    expect(f.root.query('SELECT id FROM media').all()).toEqual([]);
    expect(handleMedia(response, 1, false).status).toBe(404);
    expect(reply()).toBeNull();
    // Snapshot bytes, not a path re-read during publication.
    writeFileSync(clip, 'Replaced after tool return');
    if (mode === 'abort') {
      const session = f.backend.sessionOptions.getDurableSession!(chat)!;
      const scope = await session.readAbortScope!();
      expect(scope).toBeTruthy();
      expect(await session.abort!(scope ?? undefined)).toBe(true);
      f.authReleased.release();
      await f.until(() => f.status(accepted.submission_id) === 'unanswered' && staged().length === 0);
      expect(reply()).toBeNull();
      expect(f.root.query('SELECT id FROM media').all()).toEqual([]);
      await f.reopen();
      expect(f.calls()).toBe(1);
      return;
    }
    f.authReleased.release();
    if (mode === 'rollback') {
      await f.until(() => injected);
      expect(f.status(accepted.submission_id)).toBe('done');
      expect(staged()).toHaveLength(2);
      expect(f.root.query('SELECT id FROM media').all()).toEqual([]);
      expect(reply()).toBeNull();
      failure!.mockRestore();
      await f.reopen();
    }
    await f.until(() => reply() !== null);
    const published = reply()!;
    expect(published).toMatchObject({ thread_id: accepted.thread_id, content: mode === 'media-only' ? '' : 'Files for this reply' });
    expect(staged()).toEqual([]);
    expect(receipts.map(entry => [entry.toolCallId, entry.isError])).toEqual([
      ['clip', false], ['note', false], ['link', true], ['outside', true], ['huge', true], ['unsafe-name', true], ['existing-media', true],
    ]);
    expect(JSON.stringify(receipts[0]!.content)).toContain('Staged native-clip.mp4');
    const delivered = await f.channel.handleThread(published.rowid, chat).json() as { thread: { data: { media_ids: number[]; content_blocks: unknown[] } }[] };
    const data = delivered.thread[0]!.data;
    expect(data.content_blocks).toEqual([
      { type: 'file', name: 'native-clip.mp4', filename: 'native-clip.mp4', mime_type: 'video/mp4', size: snapshot.length },
      { type: 'file', name: 'note.txt', filename: 'note.txt', mime_type: 'text/plain', size: 13 },
    ]);
    const [video, note] = data.media_ids;
    expect(await handleMedia(response, note!, false).text()).toBe('Original note');
    const partial = handleMedia(response, video!, false, new Request('http://fixture/', { headers: { Range: 'bytes=0-31' } }));
    expect(partial.status).toBe(206);
    expect(partial.headers.get('Content-Type')).toBe('video/mp4');
    expect(partial.headers.get('Content-Disposition')).toBe(`attachment; filename="native-clip.mp4"; filename*=UTF-8''native-clip.mp4`);
    expect(Buffer.from(await partial.arrayBuffer())).toEqual(snapshot.subarray(0, 32));
    expect(Buffer.from(await handleMedia(response, video!, false).arrayBuffer())).toEqual(snapshot);
    await f.reopen();
    expect(reply()).toEqual(published);
    expect(f.root.query('SELECT id FROM media ORDER BY id').all()).toEqual([{ id: video }, { id: note }]);
    expect(f.calls()).toBe(2);
    if (mode === 'publish' && process.env.PICLAW_RUN_OPTIONAL_BROWSER_TESTS === '1') await verifyClassicDownloads(f, published.rowid, snapshot);
  } finally { if (failure && !injected) failure.mockRestore(); await f.close(); }
}, 45_000);

applicationTest('native answer keeps fenced SVG source exact through storage, wire, and Classic copy', async () => {
  const source = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 40 20"><title>A &amp; B</title><rect width="40" height="20" fill="blue"/></svg>\n';
  const markdown = `Agent chart\n\n\`\`\`svg\n${source}\`\`\``;
  const f = await nativeGoalFixture(false, false, () => [{ type: 'text', text: markdown }]);
  try {
    await f.send('Draw a small chart');
    f.held.release();
    const answer = () => f.root.query<{ rowid: number; content: string }, []>(
      'SELECT rowid, content FROM messages WHERE is_terminal_agent_reply=1').get();
    await f.until(() => answer() !== null);
    expect(answer()?.content).toBe(markdown);
    const rowId = answer()!.rowid;
    const response = await f.channel.handleThread(rowId, chat);
    expect(response.status).toBe(200);
    const wire = await response.json() as { thread: { data: { content: string } }[] };
    expect(wire.thread[0]?.data.content).toBe(markdown);
    if (process.env.PICLAW_RUN_OPTIONAL_BROWSER_TESTS !== '1') return;
    await visitClassicReply(f, rowId, async (page, engine) => {
      const image = page.getByRole('img', { name: 'A & B', exact: true });
      await image.waitFor();
      expect(await image.getAttribute('src')).toMatch(/^data:image\/svg\+xml;base64,/);
      await page.getByText('SVG source', { exact: true }).click();
      expect(await page.locator('.model-svg-source code').textContent()).toBe(source);
      await page.evaluate(() => {
        document.execCommand = command => {
          if (command !== 'copy') return false;
          const clipboardData = new DataTransfer();
          document.dispatchEvent(new ClipboardEvent('copy', { clipboardData, bubbles: true, cancelable: true }));
          document.documentElement.dataset.fixtureClipboard = clipboardData.getData('text/plain');
          return true;
        };
      });
      await page.getByRole('button', { name: 'Copy message', exact: true }).click();
      await page.waitForFunction(() => document.documentElement.dataset.fixtureClipboard !== undefined);
      expect(await page.locator('html').getAttribute('data-fixture-clipboard')).toBe(markdown);
      console.log(`${engine}: exact native SVG source and complete Markdown copied`);
    });
  } finally { await f.close(); }
}, 30_000);
