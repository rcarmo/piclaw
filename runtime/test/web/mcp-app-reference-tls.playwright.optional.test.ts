import { createTempWorkspace } from '../helpers.js';
import { expect, test } from 'bun:test';
import { join } from 'node:path';
import { chromium, webkit } from 'playwright';
import { createProxiedMcpAppSandboxHandler } from '../../src/channels/web/http/mcp-app-sandbox.js';
import { CLASSIC_CONTENT_SECURITY_POLICY } from '../../src/channels/web/http/security.js';

const run = process.env.PICLAW_RUN_OPTIONAL_BROWSER_TESTS === '1' ? test : test.skip;
const path = '/mcp-app-sandbox';
const chat = 'web:default', time = '2026-01-26T12:34:56.000Z';
const webRoot = new URL('../../web/', import.meta.url);
const source = new URL('../fixtures/mcp-app-get-time/', import.meta.url);

for (const [name, engine] of Object.entries({ chromium, webkit })) run(`${name}: official Get Time opens from saved Classic history over separate TLS origins`, async () => {
  const ws = createTempWorkspace('mcp-app-reference-tls-');
  let sidecar: ReturnType<typeof Bun.serve> | undefined;
  let host: ReturnType<typeof Bun.serve> | undefined;
  let proxy: ReturnType<typeof Bun.serve> | undefined;
  let browser: Awaited<ReturnType<typeof engine.launch>> | undefined;
  let stage = 'TLS and reference setup';
  const trace: string[] = [];
  try {
    const key = join(ws.base, 'fixture.key'), cert = join(ws.base, 'fixture.crt');
    const certificate = Bun.spawnSync(['openssl', 'req', '-x509', '-newkey', 'rsa:2048', '-sha256', '-nodes', '-days', '1',
      '-subj', '/CN=localhost', '-addext', 'subjectAltName=DNS:localhost,IP:127.0.0.1', '-keyout', key, '-out', cert]);
    expect(certificate.exitCode, certificate.stderr.toString()).toBe(0);
    const tls = { key: Bun.file(key), cert: Bun.file(cert) };
    const bundle = await Bun.build({ entrypoints: [new URL('mcp-app.ts', source).pathname], target: 'browser' });
    expect(bundle.success).toBe(true);
    const script = await bundle.outputs[0]!.text();
    expect(script).not.toMatch(/<\/script/i);
    const html = (await Bun.file(new URL('mcp-app.html', source)).text()).replace(
      '<script type="module" src="/src/mcp-app.ts"></script>', () => `<script type="module">${script}</script>`,
    );
    let sandboxHandler = (_request: Request) => new Response(null, { status: 503 });
    sidecar = Bun.serve({ hostname: '127.0.0.1', port: 0, fetch: request => sandboxHandler(request) });
    const sidecarUrl = new URL(path, sidecar.url);
    const cookies: Array<string | null> = [];
    proxy = Bun.serve({ hostname: '127.0.0.1', port: 0, tls, fetch(request) {
      // The loopback proxy preserves the exact vhost and does not strip
      // credentials before the production handler decides whether to serve.
      const url = new URL(request.url);
      if (url.pathname !== path || url.search) return new Response(null, { status: 404 });
      cookies.push(request.headers.get('cookie'));
      return fetch(sidecarUrl, { method: request.method, headers: request.headers, redirect: 'error' });
    } });
    const sandboxOrigin = `https://localhost:${proxy.port}`;
    const requests: string[] = [], effects: string[] = [], actionPhases: string[] = [];
    const actionChallenge=crypto.randomUUID();
    let paired = true;
    host = Bun.serve({ hostname: '127.0.0.1', port: 0, tls, fetch: async (request) => {
      const url = new URL(request.url);
      if (url.pathname === '/') return new Response(Bun.file(new URL('static/classic/index.html', webRoot)), { headers: {
        'Set-Cookie': 'classic-fixture=1; Path=/; Secure; SameSite=Strict',
        'Content-Security-Policy': paired ? CLASSIC_CONTENT_SECURITY_POLICY.replace("frame-src 'self';", `frame-src 'self' ${sandboxOrigin};`) : CLASSIC_CONTENT_SECURITY_POLICY,
      } });
      if (url.pathname.startsWith('/static/')) return new Response(Bun.file(new URL(url.pathname.slice(1), webRoot)));
      if (url.pathname === '/editor-vendor/codemirror.js') return new Response(Bun.file(new URL('../extensions/viewers/editor/vendor/codemirror.js', webRoot)));
      if (trace.length < 45 && (url.pathname === '/timeline' || url.pathname.startsWith('/agent/turn-activity') || url.pathname.startsWith('/agent/mcp-app/'))) {
        trace.push(`${request.method} ${url.pathname}${url.search}`);
      }
      if (url.pathname === '/timeline') return Response.json({ chat_jid: chat, has_more: false, posts: [{ id: 41, chat_jid: chat,
        timestamp: new Date().toISOString(), data: { type: 'agent_response', is_bot_message: true, turn_activity: true, content: 'Saved reply' } }] });
      if (url.pathname === '/agent/turn-activity') return Response.json(url.searchParams.has('step') ? {
        id: 'tool:saved', kind: 'tool', args: '{}', output: time, output_chars: time.length, truncated: false,
        ...(paired ? { mcp_apps: [{ entry_id: 39 }] } : {}),
      } : { answer_entry_id: 42, duration_ms: 100, tools: 1, errors: 0, steps: [{ id: 'tool:saved', kind: 'tool', tool: {
        call_id: 'saved', name: 'codemode', title: 'codemode', status: 'ok', duration_ms: 60, output_preview: time,
        output_chars: time.length, output_lines: 1, args_preview: '{}', images: 0,
      } }] });
      if (url.pathname === '/agent/mcp-app/operation') {
        if (!paired || !request.headers.get('cookie')?.includes('classic-fixture=1')) return new Response(null, { status: 404 });
        const body=await request.json() as {phase?:string;challenge?:string};
        actionPhases.push(body.phase??'invalid');
        if(body.phase==='request')return Response.json({challenge:actionChallenge,connection:'fixture',operation:{method:'tools/call',name:'get-time',arguments:{}}});
        return body.challenge===actionChallenge ? Response.json({discarded:true}) : new Response(null,{status:404});
      }
      if (url.pathname === '/agent/mcp-app/open') {
        if (!paired || !request.headers.get('cookie')?.includes('classic-fixture=1')) return new Response(null, { status: 404 });
        if (url.searchParams.has('check')) return Response.json({ sandboxOrigin, generation: 'fixture' });
        requests.push(`${request.method} ${url.search}`);
        return Response.json({ sandboxOrigin, generation: 'fixture', html, arguments: {}, result: { content: [{ type: 'text', text: time }] } });
      }
      if (url.pathname === '/agent/status' || url.pathname === '/agent/models') {
        const model = { current: 'fixture/main', available_model_count: 1, model_options: [{ id: 'fixture/main' }], oobe: { provider_ready_completed_instance: true } };
        return Response.json(url.pathname === '/agent/models' ? model : { status: { status: 'idle', state: 'idle' }, model });
      }
      if (url.pathname === '/sse/stream') return new Response(`event: connected\ndata: {"chat_jid":"${chat}"}\n\n`, { headers: { 'Content-Type': 'text/event-stream' } });
      // Classic reports workspace visibility on its own. This is not an App
      // effect; frame-level accounting below still catches a View POST here.
      if (url.pathname === '/workspace/visibility') return Response.json({ visible: false, open: false });
      if (request.method === 'POST' && !['/agent/push/presence', '/agent/client-perf'].includes(url.pathname)) effects.push(url.pathname);
      return Response.json({ chats: [], entries: [], items: [], accounts: [], mode: 'single-user' });
    } });
    sandboxHandler = createProxiedMcpAppSandboxHandler({ hostOrigin: host.url.origin, sandboxOrigin });
    // Trust this test certificate for the independent HTTP check. Playwright
    // uses a disposable context for the same self-signed loopback listeners.
    const ca = await Bun.file(cert).text();
    stage = 'TLS sandbox probe';
    const probe = await fetch(sandboxOrigin + path, { tls: { ca }, signal: AbortSignal.timeout(3_000) });
    expect(probe.status).toBe(200);
    expect(probe.headers.get('content-security-policy')).not.toContain('unsafe-eval');
    expect(probe.headers.get('set-cookie')).toBeNull();
    await probe.body?.cancel();
    const deniedCredential = await fetch(sandboxOrigin + path, { tls: { ca }, signal: AbortSignal.timeout(3_000), headers: { Cookie: 'fixture=1' } });
    expect(deniedCredential.status).toBe(404);
    await deniedCredential.body?.cancel();
    stage = 'browser launch';
    browser = await engine.launch({ headless: true, timeout: 7_000 });
    const context = await browser.newContext({ ignoreHTTPSErrors: true, serviceWorkers: 'block' });
    const page = await context.newPage();
    const frameWrites: string[] = [];
    page.on('request', request => {
      if (request.method() === 'GET' || request.method() === 'HEAD') return;
      if (request.frame() !== page.mainFrame()) frameWrites.push(new URL(request.url()).pathname);
    });
    page.setDefaultTimeout(4_000);
    page.on('pageerror', error => { if (trace.length < 45) trace.push(`pageerror: ${error.message}`); });
    const showSaved = async () => {
      stage = paired ? 'navigate paired Classic' : 'navigate unpaired Classic';
      const navigation = await page.goto(host!.url.href, { waitUntil: 'domcontentloaded', timeout: 5_000 });
      expect(navigation?.status()).toBe(200);
      const post = page.locator('#post-41');
      stage = paired ? 'load paired saved tool detail' : 'load unpaired saved tool detail';
      await post.locator('.turn-activity-header').click();
      const detail = page.waitForResponse(response => {
        const url = new URL(response.url());
        return url.pathname === '/agent/turn-activity' && url.searchParams.get('step') === 'tool:saved';
      }, { timeout: 4_000 });
      const [response] = await Promise.all([detail, post.getByRole('button', { name: /codemode/ }).click()]);
      expect(response.status()).toBe(200);
      expect(await post.locator('.turn-activity-output').textContent()).toBe(time);
      return post.getByRole('button', { name: 'Open app', exact: true });
    };
    const button = await showSaved();
    for (let i = 0; i < 2; i++) {
      stage = `open and render view ${i + 1}`;
      await button.click();
      const app = page.frameLocator('iframe[title="MCP App"]').frameLocator('iframe[title="MCP App"]');
      await app.getByText(time, { exact: true }).waitFor({ timeout: 7_000 });
      if (i === 0) {
        stage = 'cancel an app action in the trusted Classic dialog';
        await app.getByRole('button', { name: 'Get Server Time' }).click();
        const confirmation=page.getByRole('dialog',{name:'Allow MCP App action'});
        await confirmation.waitFor();
        expect(await confirmation.locator('p').textContent()).toContain('MCP server “fixture”');
        const denied = page.waitForEvent('pageerror', { predicate: error => error.message.includes('action was not allowed'), timeout: 5_000 });
        await confirmation.getByRole('button',{name:'Cancel',exact:true}).click();
        await denied;
      }
      stage = `close view ${i + 1}`;
      await page.getByRole('button', { name: 'Close MCP App', exact: true }).click();
      await page.locator('iframe[title="MCP App"]').waitFor({ state: 'detached' });
    }
    stage = 'verify receipt opens, cookie separation and no effects';
    expect(requests).toEqual(Array(2).fill('POST ?chat_jid=web%3Adefault&message_id=41&step=tool%3Asaved&app=39'));
    expect(cookies).toEqual([null, 'fixture=1', null, null]);
    expect(actionPhases).toEqual(['request','discard']);
    expect(effects).toEqual([]);
    expect(frameWrites).toEqual([]);
    paired = false;
    expect(await (await showSaved()).count()).toBe(0);
  } catch (error) {
    throw new Error(`Get Time TLS fixture failed at ${stage}; trace: ${JSON.stringify(trace)}`, { cause: error });
  } finally {
    try { await browser?.close(); } finally { host?.stop(true); proxy?.stop(true); sidecar?.stop(true); ws.cleanup(); }
  }
}, 30_000);
