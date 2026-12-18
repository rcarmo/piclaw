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
  handleSandbox = createProxiedMcpAppSandboxHandler({ hostOrigin: host.url.origin, sandboxOrigin: sandbox.url.origin, allowLocalDynamicCode });
  let browser: Awaited<ReturnType<typeof engine.launch>> | undefined;
  try {
    browser = await engine.launch({ headless: true });
    const page = await browser.newPage();
    await page.goto(host.url.href);
    const html = await page.evaluate(({ network }) => {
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
            let compiled = false;
            try { compiled = new Function('return 42')() === 42; } catch {}
            document.body.textContent = JSON.stringify({parentReadable,reached,compiled,args,reply:rpc.params.content[0].text});
            send({id:2,method:'tools/call',params:{name:'forbidden',arguments:{}}});
          }
          if (rpc.id === 2) document.body.dataset.effectDenied = String(rpc.error?.code === -32601);
          if (rpc.method === 'ui/resource-teardown') send({id:rpc.id,result:{}});
        });
        send({method:'ui/initialize',id:1,params:{protocolVersion:'2026-01-26',appInfo:{name:'fixture',version:'1'},appCapabilities:{}}});
      </script>`;
    }, { network: new URL('/network-check', host.url).href });
    fixturePayload = { sandboxOrigin: sandbox.url.origin, html: html + '<!--' + 'x'.repeat(1_208_506) + '-->', arguments: { label: 'a' }, result: { content: [{ type: 'text', text: 'result a' }] } };
    await page.evaluate(async () => {
      const moduleUrl = new URL('/bridge.js', location.href).href;
      const { mcpAppTabPath, mcpAppPaneExtension } = await import(moduleUrl);
      document.documentElement.dataset.theme = 'light';
      const view = mcpAppPaneExtension.mount(document.body, { path: mcpAppTabPath('web:fixture', 5, 'tool:fixture', 39), mode: 'view' });
      const button = document.createElement('button'); button.textContent = 'Close fixture'; button.onclick = view.dispose;
      document.body.append(button);
    });
    const app = page.frameLocator('iframe[title="MCP App"]').frameLocator('iframe[title="MCP App"]').locator('body[data-effect-denied=true]');
    await app.waitFor({ timeout: 8000 });
    expect(await app.textContent()).toBe(JSON.stringify({ parentReadable: false, reached: false, compiled: allowLocalDynamicCode, args: { label: 'a' }, reply: 'result a' }));
    expect(net).toBe(0);
    expect(opens).toBe(1);
    expect(await app.getAttribute('data-initial-theme')).toBe('light');
    expect(Number(await app.getAttribute('data-initial-width'))).toBeGreaterThan(0);
    await page.evaluate(() => { document.documentElement.dataset.theme = 'dark'; });
    await app.and(page.frameLocator('iframe[title="MCP App"]').frameLocator('iframe[title="MCP App"]').locator('[data-live-theme=dark]')).waitFor({ timeout: 5000 });
    await page.getByRole('button', { name: 'Close fixture' }).click();
    await page.locator('iframe').waitFor({ state: 'detached', timeout: 2000 });
  } finally { await browser?.close(); host.stop(true); sandbox.stop(true); }
}, 15_000);
