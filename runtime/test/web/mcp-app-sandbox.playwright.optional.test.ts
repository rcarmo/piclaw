import { expect, test } from 'bun:test';
import { chromium, webkit } from 'playwright';
import { createMcpAppSandboxHandler, createProxiedMcpAppSandboxHandler } from '../../src/channels/web/http/mcp-app-sandbox.js';

const run = process.env.PICLAW_RUN_OPTIONAL_BROWSER_TESTS === '1' ? test : test.skip;

test('MCP Apps sandbox refuses a same-origin mount', () => {
  expect(() => createMcpAppSandboxHandler({ hostOrigin: 'https://classic.example.test', sandboxOrigin: 'https://classic.example.test' })).toThrow('separate origin');
});

test('dedicated sandbox proxy serves only its configured host and refuses credentials', async () => {
  const hostOrigin = 'https://classic.example.test', sandboxOrigin = 'https://isolated.example.net';
  const handler = createProxiedMcpAppSandboxHandler({ hostOrigin, sandboxOrigin });
  const request = (path: string, headers: HeadersInit) => new Request(`http://127.0.0.1:8791${path}`, { headers });
  const accepted = handler(request('/mcp-app-sandbox', { Host: 'isolated.example.net' }));
  expect(accepted.status).toBe(200);
  expect(accepted.headers.get('content-security-policy')).toContain(`frame-ancestors ${hostOrigin}`);
  expect(accepted.headers.get('content-security-policy')).toContain("connect-src 'none'");
  expect(accepted.headers.get('content-security-policy')).not.toContain('unsafe-eval');
  expect(() => createProxiedMcpAppSandboxHandler({ hostOrigin, sandboxOrigin, allowLocalDynamicCode: true })).toThrow('loopback');
  for (const [path, headers] of [
    ['/mcp-app-sandbox', { Host: 'classic.example.test', 'X-Forwarded-Host': 'isolated.example.net' }],
    ['/mcp-app-sandbox', { Host: 'isolated.example.net', Cookie: 'fixture=1' }],
    ['/mcp-app-sandbox', { Host: 'isolated.example.net', Authorization: 'fixture' }],
    ['/agent/mcp-app/open', { Host: 'isolated.example.net' }],
    ['/mcp-app-sandbox?extra=1', { Host: 'isolated.example.net' }],
  ] as const) expect(handler(request(path, headers)).status).toBe(404);
});

for (const [name, engine] of Object.entries({ chromium, webkit })) for (const allowLocalDynamicCode of [false, true]) run(`${name}: sandbox denies undeclared network and effects (local dynamic code ${allowLocalDynamicCode})`, async () => {
  const build = await Bun.build({ entrypoints: [new URL('../../web/src/panes/mcp-app-pane.ts', import.meta.url).pathname], target: 'browser' });
  expect(build.success).toBe(true);
  const script = await build.outputs[0]!.text();
  let handleSandbox = (_req: Request) => new Response(null, { status: 503 });
  const sandbox = Bun.serve({ hostname: '127.0.0.1', port: 0, fetch: req => handleSandbox(req) });
  const resourceRequests: string[] = [];
  const endpoint = (label: string) => Bun.serve({ hostname: 'localhost', port: 0, fetch() {
    resourceRequests.push(label);
    return new Response(label, { headers: { 'Access-Control-Allow-Origin': '*', 'Cache-Control': 'no-store' } });
  } });
  const allowed = endpoint('allowed'), undeclared = endpoint('undeclared'), unapproved = endpoint('unapproved');
  const origins = [allowed, undeclared, unapproved].map(item => item.url.origin);
  let net = 0, opens = 0;
  let fixturePayload: unknown;
  const host = Bun.serve({ hostname: '127.0.0.1', port: 0, fetch(req) {
    const path = new URL(req.url).pathname;
    if (path === '/network-check') { net++; return new Response('network'); }
    if (path === '/agent/mcp-app/open') {
      expect(req.method).toBe('POST');
      expect(new URL(req.url).searchParams.get('app')).toBe('39');
      opens++;
      return Response.json(fixturePayload);
    }
    if (path === '/bridge.js') return new Response(script, { headers: { 'Content-Type': 'text/javascript' } });
    return new Response('<!doctype html><title>Host fixture</title><body>Classic host</body>', { headers: { 'Content-Type': 'text/html' } });
  } });
  handleSandbox = createProxiedMcpAppSandboxHandler({ hostOrigin: host.url.origin, sandboxOrigin: sandbox.url.origin, allowLocalDynamicCode, approvedDomains: { connectDomains: origins.slice(0, 2) } });
  let browser: Awaited<ReturnType<typeof engine.launch>> | undefined;
  try {
    browser = await engine.launch({ headless: true });
    const page = await browser.newPage();
    await page.goto(host.url.href);
    const html = await page.evaluate(({ network, origins }) => {
      // Independent, wire-only app fixture. It never imports PiClaw’s bridge.
      return `<!doctype html><title>Fixture app</title><body><script>
        const send = body => parent.postMessage({jsonrpc:'2.0',...body},'*');
        let parentReadable = false;
        let args;
        try { parentReadable = !!parent.document; } catch {}
        addEventListener('message', async event => {
          const rpc = event.data;
          if (rpc.id === 1 && rpc.result?.protocolVersion === '2026-01-26') {
            document.body.dataset.initialTheme = rpc.result.hostContext.theme;
            document.body.dataset.initialWidth = String(rpc.result.hostContext.containerDimensions.width);
            send({method:'ui/notifications/initialized'});
          }
          if (rpc.method === 'ui/notifications/host-context-changed') document.body.dataset.liveTheme = rpc.params.theme;
          if (rpc.method === 'ui/notifications/tool-input') args = rpc.params.arguments;
          if (rpc.method === 'ui/notifications/tool-result') {
            const reached = await fetch(${JSON.stringify(network)}).then(() => true, () => false);
            const external = await Promise.all(${JSON.stringify(origins)}.map(url => fetch(url, {credentials:'omit'}).then(r=>r.ok,()=>false)));
            let compiled = false;
            try { compiled = new Function('return 42')() === 42; } catch {}
            document.body.textContent = JSON.stringify({parentReadable,reached,external,compiled,args,reply:rpc.params.content[0].text});
            send({id:2,method:'tools/call',params:{name:'forbidden',arguments:{}}});
            send({id:'bad-params',method:'ping',params:[]});
            send({id:'oversized',method:'ping',params:{text:'x'.repeat(17 * 1024)}});
            const cyclic = {};
            cyclic.self = cyclic;
            send({id:'cyclic',method:'ping',params:cyclic});
            send({id:'bad-mode',method:'ui/request-display-mode',params:{mode:'other'}});
            send({id:'denied-mode',method:'ui/request-display-mode',params:{mode:'fullscreen'}});
            send({id:'link-policy',method:'ui/open-link',params:{url:'https://example.test'}});
            send({id:'message-policy',method:'ui/message',params:{role:'user',content:{type:'text',text:'private'}}});
            send({id:'context-policy',method:'ui/update-model-context',params:{content:[{type:'text',text:'private'}]}});
            for(let index=0;index<70;index++)send({method:'notifications/message',params:{level:'info',logger:'fixture',data:'private log payload'}});
            send({id:'ping-barrier',method:'ping'});
          }
          if (rpc.id === 2) document.body.dataset.effectDenied = String(rpc.error?.code === -32603);
          if (rpc.id === 'bad-mode') document.body.dataset.invalidMode = String(rpc.error?.code === -32602);
          if (rpc.id === 'denied-mode') document.body.dataset.resultingMode = rpc.result?.mode;
          if (rpc.id === 'link-policy') document.body.dataset.linkPolicy=String(rpc.error?.message==='Link opening is disabled by host policy');
          if (rpc.id === 'message-policy') document.body.dataset.messagePolicy=String(rpc.error?.message==='App message sending is disabled by host policy');
          if (rpc.id === 'context-policy') document.body.dataset.contextPolicy=String(rpc.error?.message==='App model-context updates are disabled by host policy');
          if (rpc.id === 'ping-barrier' && rpc.result) document.body.dataset.ping = 'ok';
          if (rpc.method === 'ui/resource-teardown') send({id:rpc.id,result:{}});
        });
        send({method:'ui/initialize',id:1,params:{protocolVersion:'2026-01-26',appInfo:{name:'fixture',version:'1'},appCapabilities:{}}});
      </script>`;
    }, { network: new URL('/network-check', host.url).href, origins });
    fixturePayload = { generation:'fixture', csp:{connectDomains:[origins[0],origins[2]]}, sandboxOrigin: sandbox.url.origin, html: html + '<!--' + 'x'.repeat(1_208_506) + '-->', arguments: { label: 'a' }, result: { content: [{ type: 'text', text: 'result a' }] } };
    await page.evaluate(async () => {
      const moduleUrl = new URL('/bridge.js', location.href).href;
      const { mcpAppTabPath, mcpAppPaneExtension } = await import(moduleUrl);
      document.documentElement.dataset.theme = 'light';
      const packets: string[] = [];
      window.addEventListener('message', ({ data }) => { if (typeof data?.id === 'string') packets.push(data.id); });
      (window as any).fixturePacketIds = packets;
      const view = mcpAppPaneExtension.mount(document.body, { path: mcpAppTabPath('web:fixture', 5, 'tool:fixture', 39), mode: 'view' });
      const button = document.createElement('button'); button.textContent = 'Close fixture'; button.onclick = view.dispose;
      document.body.append(button);
    });
    const app = page.frameLocator('iframe[title="MCP App"]').frameLocator('iframe[title="MCP App"]').locator('body[data-effect-denied=true][data-ping=ok]');
    await app.waitFor({ timeout: 8000 });
    expect(await page.evaluate(() => (window as any).fixturePacketIds)).toEqual(['bad-mode', 'denied-mode', 'link-policy', 'message-policy', 'context-policy', 'ping-barrier']);
    const logMetadata=page.locator('[data-mcp-log-count="64"]');
    await logMetadata.waitFor();
    expect(await logMetadata.getAttribute('data-mcp-log-level')).toBe('info');
    expect(await page.locator('body').textContent()).not.toContain('private log payload');
    expect(await page.locator('body').textContent()).not.toContain('private');
    expect(await app.getAttribute('data-link-policy')).toBe('true');
    expect(await app.getAttribute('data-message-policy')).toBe('true');
    expect(await app.getAttribute('data-context-policy')).toBe('true');
    expect(await app.getAttribute('data-invalid-mode')).toBe('true');
    expect(await app.getAttribute('data-resulting-mode')).toBe('inline');
    expect(await app.textContent()).toBe(JSON.stringify({ parentReadable: false, reached: false, external: [true, false, false], compiled: allowLocalDynamicCode, args: { label: 'a' }, reply: 'result a' }));
    expect(net).toBe(0);
    expect(resourceRequests).toEqual(['allowed']);
    expect(opens).toBe(1);
    expect(await app.getAttribute('data-initial-theme')).toBe('light');
    expect(Number(await app.getAttribute('data-initial-width'))).toBeGreaterThan(0);
    await page.evaluate(() => { document.documentElement.dataset.theme = 'dark'; });
    await app.and(page.frameLocator('iframe[title="MCP App"]').frameLocator('iframe[title="MCP App"]').locator('[data-live-theme=dark]')).waitFor({ timeout: 5000 });
    await page.getByRole('button', { name: 'Close fixture' }).click();
    await page.locator('iframe').waitFor({ state: 'detached', timeout: 2000 });
    await page.evaluate(async () => {
      const { mcpAppTabPath, mcpAppPaneExtension } = await import(new URL('/bridge.js', location.href).href);
      mcpAppPaneExtension.mount(document.body, { path: mcpAppTabPath('web:fixture', 5, 'tool:fixture', 39), mode: 'view' });
    });
    await app.waitFor({ timeout: 8000 });
    // Browser-side fixture replaces the same iframe, preserving its WindowProxy.
    // The replacement must not remain connected to the committed app payload.
    await page.frameLocator('iframe[title="MCP App"]').locator('iframe[title="MCP App"]').evaluate((frame: HTMLIFrameElement) => {
      frame.srcdoc = '<!doctype html><title>Unbound replacement</title>';
    });
    await page.getByText('MCP App unavailable. The original tool result is still available in the conversation.').waitFor({ timeout: 2000 });
    await page.locator('iframe').waitFor({ state: 'detached', timeout: 2000 });
  } finally { try { await browser?.close(); } finally { host.stop(true); sandbox.stop(true); allowed.stop(true); undeclared.stop(true); unapproved.stop(true); } }
}, 15_000);

for (const [name, engine] of Object.entries({ chromium, webkit })) run(`${name}: Classic opens a saved MCP App through its registered pane`, async () => {
  const webRoot = new URL('../../web/', import.meta.url);
  const chat = 'web:default', fallback = 'Saved Code Mode text fallback';
  const sandboxRequests: string[] = [], opens: string[] = [], checks: string[] = [], fileReads: string[] = [];
  let approved = true, acknowledgeTeardown = true, generation = 'first', supportFullscreen = true;
  let terminal = 'pending', actionOffers = 2;
  const actionPhases: string[] = [], actionChallenge = crypto.randomUUID();
  const runningHandle = crypto.randomUUID(), token = crypto.randomUUID();
  let liveOpens=0;
  let handleSandbox = (_req: Request) => new Response(null, { status: 503 });
  const sandbox = Bun.serve({ hostname: '127.0.0.1', port: 0, fetch: req => handleSandbox(req) });
  const host = Bun.serve({ hostname: '127.0.0.1', port: 0, fetch: async (req) => {
    const url = new URL(req.url);
    if (url.pathname === '/') return new Response(Bun.file(new URL('static/classic/index.html', webRoot)));
    if (url.pathname.startsWith('/static/')) return new Response(Bun.file(new URL(url.pathname.slice(1), webRoot)));
    if (url.pathname === '/editor-vendor/codemirror.js') return new Response(Bun.file(new URL('../extensions/viewers/editor/vendor/codemirror.js', webRoot)));
    if (url.pathname.startsWith('/workspace/') && url.searchParams.has('path')) fileReads.push(url.searchParams.get('path')!);
    if (url.pathname === '/timeline') return Response.json({ chat_jid: chat, has_more: false, posts: [{ id: 41, chat_jid: chat,
      timestamp: new Date().toISOString(), data: { type: 'agent_response', is_bot_message: true, turn_activity: true, content: 'Saved reply' } }] });
    if (url.pathname === '/agent/turn-activity') return Response.json(url.searchParams.has('step') ? {
      id: 'tool:saved', kind: 'tool', args: '{}', output: fallback, output_chars: fallback.length, truncated: false, mcp_apps: [{ entry_id: 39 }],
    } : { answer_entry_id: 42, duration_ms: 100, tools: 1, errors: 0, steps: [{ id: 'tool:saved', kind: 'tool', tool: {
      call_id: 'saved', name: 'codemode', title: 'codemode', status: 'ok', duration_ms: 60, output_preview: fallback,
      output_chars: fallback.length, output_lines: 1, args_preview: '{}', images: 0,
    } }] });
    if (url.pathname === '/agent/mcp-app/operation') {
      const input = await req.json() as {phase?:string;challenge?:string};
      actionPhases.push(input.phase ?? 'invalid');
      if(input.phase==='request') return Response.json({challenge:actionChallenge,connection:'fixture',operation:{method:'tools/call',name:'fixture',arguments:{label:'exact'}}});
      if(input.challenge!==actionChallenge) return new Response(null,{status:404});
      return input.phase==='approve' ? Response.json({content:[{type:'text',text:'Approved action result'}]}) : Response.json({discarded:true});
    }
    if (url.pathname === '/agent/mcp-app/open') {
      if (url.searchParams.get('live') === '1') {
        if (url.searchParams.get('live_view') === token) return Response.json(terminal==='result'
          ? {kind:'result',result:{content:[{type:'text',text:'Live result'}]}} : {kind:terminal});
        if (url.searchParams.get('live_app') !== runningHandle) return new Response(null,{status:404});
        liveOpens++;
        return Response.json({sandboxOrigin:sandbox.url.origin,generation,live_view:token,arguments:{},html:`<!doctype html><body><script>
          const send=body=>parent.postMessage({jsonrpc:'2.0',...body},'*');
          addEventListener('message',({data})=>{
            if(data.id===1&&data.result)send({method:'ui/notifications/initialized'});
            if(data.method==='ui/notifications/tool-input')document.body.textContent='Live input';
            if(data.method==='ui/notifications/tool-result')document.body.textContent=data.params.content[0].text;
            if(data.method==='ui/notifications/tool-cancelled')document.body.textContent='Live cancelled';
            if(data.method==='ui/resource-teardown')send({id:data.id,result:{}});
          });
          send({method:'ui/initialize',id:1,params:{protocolVersion:'2026-01-26',appInfo:{name:'live',version:'1'},appCapabilities:{}}});
        </script>`});
      }
      if (url.searchParams.has('check')) {
        checks.push(`${req.method} ${url.search}`);
        return approved ? Response.json({ sandboxOrigin: sandbox.url.origin, generation }) : new Response(null, { status: 404 });
      }
      opens.push(`${req.method} ${url.search}`);
      const requestAction = actionOffers > 0; actionOffers--;
      return Response.json({ sandboxOrigin: sandbox.url.origin, generation, arguments: {}, result: { content: [{ type: 'text', text: fallback }] }, html: `<!doctype html><body><script>
        const send = body => parent.postMessage({jsonrpc:'2.0',...body},'*');
        addEventListener('message', ({data}) => {
          if(data.id===1 && data.result) {
            const {displayMode, availableDisplayModes, containerDimensions} = data.result.hostContext;
            document.body.dataset.mode = displayMode;
            document.body.dataset.modes = availableDisplayModes.join(',');
            document.body.dataset.width = String(containerDimensions.width);
            send({method:'ui/notifications/initialized'});
          }
          if(data.id===2 && data.result) document.body.dataset.refused = data.result.mode;
          if(data.id===3 && data.result) document.body.dataset.pipFromInline = data.result.mode;
          if(data.id===4 && data.result) document.body.dataset.pipFromZen = data.result.mode;
          if(data.method==='ui/notifications/host-context-changed') {
            document.body.dataset.mode=data.params.displayMode;
            document.body.dataset.width=String(data.params.containerDimensions.width);
            if(data.params.displayMode==='fullscreen' && !document.body.dataset.pipFromZen)
              send({method:'ui/request-display-mode',id:4,params:{mode:'pip'}});
          }
          if(data.method==='ui/notifications/tool-result') {
            document.body.textContent='Mounted saved app: '+data.params.content[0].text;
            send({method:'ui/request-display-mode',id:2,params:{mode:'fullscreen'}});
            send({method:'ui/request-display-mode',id:3,params:{mode:'pip'}});
            if(${requestAction}) send({id:'approved-action',method:'tools/call',params:{name:'fixture',arguments:{label:'exact'}}});
          }
          if(data.id==='approved-action' && data.result) document.body.dataset.actionResult=data.result.content[0].text;
          if(data.id==='approved-action' && data.error) document.body.dataset.actionDenied='true';
          if(${acknowledgeTeardown} && data.method==='ui/resource-teardown') send({id:data.id,result:{}});
        });
        send({method:'ui/initialize',id:1,params:{protocolVersion:'2026-01-26',appInfo:{name:'saved',version:'1'},
          appCapabilities:{availableDisplayModes:${supportFullscreen ? "['inline','fullscreen','pip']" : "['inline']"}}}});
      </script>` });
    }
    if (url.pathname === '/agent/status' || url.pathname === '/agent/models') {
      const model = { current: 'fixture/main', available_model_count: 1, model_options: [{ id: 'fixture/main' }], oobe: { provider_ready_completed_instance: true } };
      return Response.json(url.pathname === '/agent/models' ? model : { status: { status: 'idle', state: 'idle' }, model });
    }
    if (url.pathname === '/sse') return new Response(`event: connected\ndata: {"chat_jid":"${chat}"}\n\n`, { headers: { 'Content-Type': 'text/event-stream' } });
    return Response.json({ chats: [], entries: [], items: [], accounts: [], mode: 'single-user' });
  } });
  const hostOrigin = host.url.origin, sandboxOrigin = sandbox.url.origin;
  const handle = createProxiedMcpAppSandboxHandler({ hostOrigin, sandboxOrigin });
  handleSandbox = req => { sandboxRequests.push(req.url); return handle(req); };
  let browser: Awaited<ReturnType<typeof engine.launch>> | undefined;
  try {
    browser = await engine.launch({ headless: true });
    const context = await browser.newContext({ viewport: { width: 1200, height: 750 }, serviceWorkers: 'block' });
    const page = await context.newPage();
    page.setDefaultTimeout(4_000);
    await page.goto(host.url.href);
    const reply = page.locator('#post-41');
    await reply.locator('.turn-activity-header').click();
    await reply.getByRole('button', { name: /codemode/ }).click();
    const button = reply.getByRole('button', { name: 'Open app', exact: true });
    await button.waitFor();
    expect(await reply.locator('.turn-activity-output').textContent()).toBe(fallback);
    expect(opens).toEqual([]);
    const open = async () => {
      await button.click();
      await page.getByRole('tab', { name: /MCP App/ }).waitFor();
      await page.frameLocator('iframe[title="MCP App"]').frameLocator('iframe[title="MCP App"]')
        .getByText(`Mounted saved app: ${fallback}`, { exact: true }).waitFor({ timeout: 5000 });
    };
    await open();
    const app = page.frameLocator('iframe[title="MCP App"]').frameLocator('iframe[title="MCP App"]');
    await app.locator('body[data-modes="inline,fullscreen"][data-mode="inline"][data-refused="inline"][data-pip-from-inline="inline"]').waitFor();
    const confirmation=page.getByRole('dialog',{name:'Allow MCP App action'});
    await confirmation.waitFor();
    expect(await confirmation.locator('p').textContent()).toContain('MCP server “fixture”');
    expect(await confirmation.locator('pre').textContent()).toContain('"label": "exact"');
    await confirmation.getByRole('button',{name:'Allow once',exact:true}).click();
    await app.locator('body[data-action-result="Approved action result"]').waitFor();
    expect(actionPhases).toEqual(['request','approve']);
    const zen = page.locator('button.tab-strip-zen-toggle');
    const zenShell = page.locator('.app-shell.zen-mode');
    await page.getByRole('button', {name:'Enter zen mode', exact:true}).click();
    await zenShell.waitFor();
    await app.locator('body[data-mode="fullscreen"][data-pip-from-zen="fullscreen"]').waitFor();
    expect(context.pages()).toEqual([page]);
    const width = () => app.locator('body').getAttribute('data-width').then(Number);
    expect(await width()).toBeGreaterThan(390);
    await page.setViewportSize({width:390,height:844});
    await expect.poll(async () => {
      const reported = await width();
      const outer = await page.locator('iframe[title="MCP App"]').boundingBox();
      return reported > 0 && reported <= 390 && reported === Math.round(outer?.width ?? 0);
    }, { timeout: 2000 }).toBe(true);
    await app.locator('body[data-mode="fullscreen"]').waitFor();
    await page.setViewportSize({width:1200,height:750});
    await expect.poll(width, { timeout: 2000 }).toBeGreaterThan(390);
    // Route Escape through the Classic control. The sandbox can own keyboard
    // focus, especially when clicking a button does not focus it on WebKit.
    await zen.press('Escape');
    await zenShell.waitFor({ state: 'detached' });
    await app.locator('body[data-mode="inline"]').waitFor();
    const frame = page.locator('iframe[title="MCP App"]');
    await page.evaluate(() => {
      document.body.dataset.mcpTeardownCount = '0';
      window.addEventListener('message', ({ data }) => {
        if (data?.jsonrpc === '2.0' && typeof data.id === 'string' && data.id.startsWith('close-') && data.result)
          document.body.dataset.mcpTeardownCount = String(Number(document.body.dataset.mcpTeardownCount) + 1);
      });
    });
    await page.getByRole('button', { name: 'Close MCP App', exact: true }).click();
    await frame.waitFor({ state: 'detached' });
    expect(await page.locator('body').getAttribute('data-mcp-teardown-count')).toBe('1');
    supportFullscreen = false;
    await open();
    await app.locator('body[data-modes="inline"][data-refused="inline"]').waitFor();
    await confirmation.waitFor();
    await confirmation.getByRole('button',{name:'Cancel',exact:true}).click();
    await app.locator('body[data-action-denied="true"]').waitFor();
    expect(actionPhases).toEqual(['request','approve','request','discard']);
    await page.getByRole('button', {name:'Enter zen mode', exact:true}).click();
    await page.locator('.app-shell.zen-mode').waitFor();
    expect(await app.locator('body').getAttribute('data-mode')).toBe('inline');
    // This is the incompatible-mode case, not a second Escape test. Use the
    // same user-visible pointer path as the Classic Zen toolbar.
    await page.locator('.zen-hover-zone').hover();
    await page.getByRole('button', {name:'Exit zen mode', exact:true}).click();
    await zenShell.waitFor({ state: 'detached' });
    // Route another registered Classic tab through the same tab-event bridge.
    await page.evaluate(() => document.dispatchEvent(new CustomEvent('pane:open-tab', {
      detail: { path: 'piclaw://plan', label: 'Plan' },
    })));
    await page.getByRole('tab', {name: /Plan/}).waitFor();
    await frame.waitFor({ state: 'detached' });
    expect(await page.locator('body').getAttribute('data-mcp-teardown-count')).toBe('2');
    await open();
    const recheck = async () => {
      const reply = page.waitForResponse(response => response.url().includes('&check=1'));
      await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
      return reply;
    };
    expect((await recheck()).status()).toBe(200);
    await page.frameLocator('iframe[title="MCP App"]').frameLocator('iframe[title="MCP App"]')
      .getByText(`Mounted saved app: ${fallback}`, { exact: true }).waitFor();
    generation = 'replacement';
    expect((await recheck()).status()).toBe(200);
    await page.getByText('MCP App unavailable. The original tool result is still available in the conversation.').waitFor();
    await page.locator('iframe[title="MCP App"]').waitFor({ state: 'detached' });
    expect(await page.locator('body').getAttribute('data-mcp-teardown-count')).toBe('3');
    await page.getByRole('button', { name: 'Close MCP App', exact: true }).click();
    acknowledgeTeardown = false;
    await open();
    approved = false;
    expect((await recheck()).status()).toBe(404);
    await frame.waitFor({ state: 'detached', timeout: 2000 });
    expect(await page.locator('body').getAttribute('data-mcp-teardown-count')).toBe('3');
    expect(await reply.locator('.turn-activity-output').textContent()).toBe(fallback);
    const savedQuery = '?chat_jid=web%3Adefault&message_id=41&step=tool%3Asaved&app=39';
    const expected = `POST ${savedQuery}`;
    expect(opens).toEqual(Array(4).fill(expected));
    expect(checks).toEqual(Array(3).fill(`${expected}&check=1`));
    expect(sandboxRequests).toEqual(Array(4).fill(`${sandboxOrigin}/mcp-app-sandbox`));
    expect(fileReads.filter(path => path.startsWith('piclaw:'))).toEqual([]);
    const livePath = `piclaw://mcp-app?chat_jid=web%3Adefault&step=tool%3Alive&live=1&live_app=${runningHandle}`;
    const liveTab = page.getByRole('tab', {name: /MCP App/}).and(page.getByTitle(livePath, {exact:true}));
    const savedTab = page.getByRole('tab', {name: /MCP App/}).and(page.getByTitle(`piclaw://mcp-app${savedQuery}`, {exact:true}));
    // Keep the saved App tab open but return to Plan on live close, so Classic
    // does not legitimately remount the saved App while we check live teardown.
    await page.getByRole('tab', {name: /Plan/}).click();
    for (const [kind, message] of [['result','Live result'],['cancelled','Live cancelled']]) {
      terminal = 'pending';
      await page.evaluate(path => document.dispatchEvent(new CustomEvent('pane:open-tab', {detail:{path,label:'MCP App'}})), livePath);
      await app.getByText('Live input',{exact:true}).waitFor({timeout:5000});
      terminal = kind;
      await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
      await app.getByText(message,{exact:true}).waitFor({timeout:5000});
      await liveTab.getByRole('button',{name:'Close MCP App',exact:true}).click();
      await liveTab.waitFor({state:'detached'});
      await frame.waitFor({state:'detached'});
      await savedTab.waitFor();
      await page.getByRole('tab', {name: /Plan/, selected: true}).waitFor();
    }
    expect(liveOpens).toBe(2);
    expect(opens).toEqual(Array(4).fill(expected));
  } finally { await browser?.close(); host.stop(true); sandbox.stop(true); }
}, 22_000);
