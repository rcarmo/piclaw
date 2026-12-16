import './src/test-guard.js';
import { expect, spyOn } from 'bun:test';
import { existsSync, mkdirSync, readFileSync, readdirSync, renameSync, symlinkSync, truncateSync, unlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { Database } from 'bun:sqlite';
import { getCurrentTools } from '../../node_modules/@earendil-works/pi-ai';
import { handleMedia, handleMediaInfo, handleMediaUpload } from '../../runtime/src/channels/web/handlers/media.js';
import { handleAgentMessage } from '../../runtime/src/channels/web/handlers/agent.js';
import { attachMediaToMessageInDatabase } from '../../runtime/src/db/media.js';
import { storeMessageInDatabase } from '../../runtime/src/db/messages.js';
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

applicationTest('native Classic discovers, reads and explicitly exports an uploaded attachment from the current chat', async () => {
  const workspace = process.env.PICLAW_WORKSPACE!;
  const tmp = join(workspace, 'tmp');
  const vtt = 'WEBVTT\n\n00:00:00.000 --> 00:00:01.000\n' + 'A synthetic caption. '.repeat(24) + '\n';
  const { default: sharp } = await import('sharp');
  const png = await sharp({ create: { width: 2, height: 2, channels: 3, background: '#3479ab' } }).png().toBuffer();
  const upload = async (data: string | Buffer, name: string, type: string) => {
    const form = new FormData();
    form.append('file', new File([typeof data === 'string' ? data : new Uint8Array(data)], name, { type }));
    const result = await handleMediaUpload(response, new Request('https://fixture/media/upload', { method: 'POST', body: form }));
    expect(result.status).toBe(200);
    return (await result.json() as { id: number }).id;
  };
  const call = (id: string, name: string, args: Record<string, unknown>) => ({ type: 'toolCall', id, name, arguments: args });
  type Receipt = { toolCallId: string; isError: boolean; content: { type: string; text?: string; mimeType?: string }[]; details?: Record<string, any> };
  let originalRow: number, inbound: number, image: number, foreign: number, orphan: number, large: number;
  let discovered = 0;
  const receipts = new Map<string, Receipt>();
  const f = await nativeGoalFixture(false, false, (attempt, transcript) => {
    for (const entry of transcript.messages) if (entry.role === 'toolResult') receipts.set(entry.toolCallId, entry);
    if (attempt === 1) return [{ type: 'text', text: 'Upload acknowledged' }];
    if (attempt === 2) return [call('get', 'messages', { action: 'get', row_ids: [originalRow] }), call('list', 'list_tools', { query: 'attachment' })];
    if (attempt === 3) {
      discovered = Number(receipts.get('get')?.content[0]?.text?.match(/attachment:(\d+)/)?.[1]);
      return [call('read', 'read_attachment', { id: discovered }), call('short', 'read_attachment', { id: discovered, max_bytes: 12 }),
        call('image', 'read_attachment', { id: image, max_bytes: 1024 }), call('big', 'read_attachment', { id: large }),
        call('foreign-read', 'read_attachment', { id: foreign }), call('orphan', 'read_attachment', { id: orphan }),
        call('missing', 'read_attachment', { id: 88888 })];
    }
    if (attempt === 4) {
      expect(existsSync(tmp)).toBe(false); // Reading never creates a workspace copy.
      return [call('traversal', 'export_attachment', { id: discovered, filename: '../escaped.vtt' }),
        call('foreign-export', 'export_attachment', { id: foreign, filename: 'foreign.txt' }),
        call('export', 'export_attachment', { id: discovered, filename: 'captions.vtt' }),
        call('repeat', 'export_attachment', { id: discovered, filename: 'captions.vtt' })];
    }
    if (attempt === 5) {
      renameSync(tmp, join(workspace, 'old-tmp'));
      mkdirSync(join(workspace, 'symlink-target'));
      symlinkSync(join(workspace, 'symlink-target'), tmp, 'junction');
      return [call('linked', 'export_attachment', { id: discovered }), attach('outbound', { path: `old-tmp/${discovered}-captions.vtt` })];
    }
    return [{ type: 'text', text: 'Attachment processed' }];
  });
  try {
    inbound = await upload(vtt, 'fixture.vtt', 'text/vtt');
    image = await upload(png, 'fixture.png', 'image/png');
    orphan = await upload('Unlinked private fixture', 'unlinked.txt', 'text/plain');
    foreign = await upload('Foreign chat private fixture', 'foreign.txt', 'text/plain');
    expect(f.root.query("SELECT json_extract(metadata,'$.compressed') compression FROM media WHERE id=?").get(inbound)).toEqual({ compression: 'gzip' });
    const other = await f.pool.createRootChatSession('attachment-other-chat');
    const foreignRow = storeMessageInDatabase(f.root, { id: 'foreign-attachment', chat_jid: other.chat_jid, sender: 'user', sender_name: 'User',
      content: 'Other chat fixture', timestamp: new Date().toISOString(), is_from_me: false, is_bot_message: false });
    attachMediaToMessageInDatabase(f.root, foreignRow, [foreign], { index: false });
    const uploadTurn = await handleAgentMessage(f.channel, new Request('https://fixture/agent/default/message', { method: 'POST',
      headers: { 'content-type': 'application/json' }, body: JSON.stringify({ content: 'The upload', media_ids: [inbound, image] }) }),
    '/agent/default/message', chat, 'default');
    expect(uploadTurn.status).toBe(201);
    f.held.release();
    await f.until(() => f.root.query("SELECT 1 FROM messages WHERE content='Upload acknowledged'").get() !== null);
    originalRow = (f.root.query("SELECT rowid FROM messages WHERE chat_jid=? AND content='The upload'").get(chat) as { rowid: number }).rowid;
    // An imported attachment can exceed today's upload bound. Use a compact
    // stored fixture to exercise the actual decompressor output limit.
    const packed = Bun.gzipSync(Buffer.alloc(DATABASE_ATTACHMENT_MAX_BYTES + 1));
    large = Number(f.root.query("INSERT INTO media(filename,content_type,data,metadata) VALUES ('large.bin','application/octet-stream',?,?)")
      .run(packed, '{"compressed":"gzip"}').lastInsertRowid);
    attachMediaToMessageInDatabase(f.root, originalRow, [large], { index: false });
    await f.send('Read and export the earlier captions');
    const answer = () => f.root.query("SELECT rowid FROM messages WHERE is_terminal_agent_reply=1 AND content='Attachment processed'").get() as { rowid: number } | null;
    await f.until(() => answer() !== null);
    const output = (id: string) => receipts.get(id)?.content[0]?.text;
    expect(discovered).toBe(inbound);
    expect(receipts.get('list')?.details?.tools).toEqual(expect.arrayContaining([
      expect.objectContaining({ name: 'read_attachment', replay: 'safe' }), expect.objectContaining({ name: 'export_attachment', replay: 'unsafe' }),
    ]));
    expect(output('read')).toBe(vtt);
    expect(output('short')).toBe(vtt.slice(0, 12) + '\n\n[truncated to 12 bytes]');
    expect(receipts.get('image')).toMatchObject({ isError: false, details: { mode: 'image', content_type: 'image/png' },
      content: [{ type: 'text', text: 'fixture.png' }, { type: 'text', text: '(tool image omitted: model does not support images)' }] });
    expect(output('big')).toContain('32 MiB');
    for (const id of ['foreign-read', 'foreign-export', 'orphan', 'missing']) {
      expect(receipts.get(id)?.isError).toBe(true);
      expect(output(id)).toContain('No such attachment in this chat');
    }
    const exported = join(workspace, 'old-tmp', `${inbound}-captions.vtt`);
    expect(readFileSync(exported, 'utf8')).toBe(vtt);
    expect(readdirSync(join(workspace, 'old-tmp'))).toEqual([`${inbound}-captions.vtt`]);
    expect(readdirSync(join(workspace, 'symlink-target'))).toEqual([]);
    expect(existsSync(join(workspace, 'escaped.vtt'))).toBe(false);
    expect(receipts.get('export')?.details?.output_path).toBe(`tmp/${inbound}-captions.vtt`);
    for (const id of ['traversal', 'repeat', 'linked']) expect(receipts.get(id)?.isError).toBe(true);
    expect(receipts.get('outbound')?.isError).toBe(false);
    const delivered = await f.channel.handleThread(answer()!.rowid, chat).json() as { thread: { data: { media_ids: number[] } }[] };
    expect(await handleMedia(response, delivered.thread[0]!.data.media_ids[0]!, false).text()).toBe(vtt);
    unlinkSync(exported);
    unlinkSync(tmp);
    renameSync(join(workspace, 'old-tmp'), tmp);
    await f.reopen();
    expect(readdirSync(tmp)).toEqual([]);
    expect(f.calls()).toBe(6);
  } finally { await f.close(); }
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
