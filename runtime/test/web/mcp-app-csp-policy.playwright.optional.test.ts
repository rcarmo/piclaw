import { expect, test } from 'bun:test';
import { chromium, webkit } from 'playwright';
import { mcpAppContentPolicy } from '../../src/channels/web/http/mcp-app-csp-header.js';
import { restrictMcpAppDomains } from '../../src/channels/web/http/mcp-app-csp-policy.js';

const run = process.env.PICLAW_RUN_OPTIONAL_BROWSER_TESTS === '1' ? test : test.skip;

// This fixture qualifies the browser's inherited header and inner CSP. The
// production sandbox does not yet receive or apply a per-view origin grant.
for (const [name, engine] of Object.entries({ chromium, webkit })) run(`${name}: MCP App inner CSP narrows the operator ceiling by directive`, async () => {
  const requests: string[] = [];
  const endpoint = (label: string) => Bun.serve({ hostname: '127.0.0.1', port: 0, fetch(request) {
    const path = new URL(request.url).pathname;
    requests.push(`${label}:${path}`);
    const headers = { 'Access-Control-Allow-Origin': '*', 'Cache-Control': 'no-store' };
    if (path === '/image.svg') return new Response('<svg xmlns="http://www.w3.org/2000/svg" width="1" height="1"></svg>', {
      headers: { ...headers, 'Content-Type': 'image/svg+xml' },
    });
    return new Response('fixture', { headers });
  } });
  const permitted = endpoint('permitted');
  const ceilingOnly = endpoint('ceiling-only');
  const resourceOnly = endpoint('resource-only');
  const allowed = permitted.url.origin, undeclared = ceilingOnly.url.origin, unapproved = resourceOnly.url.origin;
  const policy = {
    connectDomains: [allowed, undeclared], resourceDomains: [allowed, undeclared],
    frameDomains: [allowed, undeclared], baseUriDomains: [allowed, undeclared],
  };
  const declared = {
    connectDomains: [allowed, unapproved], resourceDomains: [allowed, unapproved],
    frameDomains: [allowed, unapproved], baseUriDomains: [allowed, unapproved],
  };
  const inner = mcpAppContentPolicy(restrictMcpAppDomains(declared, policy));
  const host = Bun.serve({ hostname: '127.0.0.1', port: 0, fetch() {
    return new Response('<!doctype html><title>Sandbox policy fixture</title><body></body>', {
      headers: { 'Content-Type': 'text/html', 'Content-Security-Policy': mcpAppContentPolicy(policy) },
    });
  } });
  let browser: Awaited<ReturnType<typeof engine.launch>> | undefined;
  try {
    browser = await engine.launch({ headless: true });
    const page = await browser.newPage();
    await page.goto(host.url.href);
    await page.evaluate(({ inner, allowed, denied }) => {
      const view = document.createElement('iframe');
      view.title = 'Policy fixture';
      view.sandbox.value = 'allow-scripts';
      view.srcdoc = `<!doctype html><meta http-equiv="Content-Security-Policy" content="${inner}"><body><script>
        (async () => {
          const allowed = ${JSON.stringify(allowed)};
          const denied = ${JSON.stringify(denied)};
          const request = (origin, path) => fetch(origin+path, {credentials:'omit'}).then(r=>r.ok,()=>false);
          const image = origin => new Promise(resolve => {
            const img = document.createElement('img');
            img.onload=()=>resolve(true); img.onerror=()=>resolve(false); img.src=origin+'/image.svg'; document.body.append(img);
          });
          const result = { fetch: await Promise.all([allowed,...denied].map(origin=>request(origin,'/connect'))),
            image: await Promise.all([allowed,...denied].map(image)) };
          for (const origin of [allowed,...denied]) {
            const frame = document.createElement('iframe');
            frame.src=origin+'/frame'; document.body.append(frame);
          }
          const base = document.createElement('base');
          base.href=denied[0]+'/blocked/'; document.head.append(base);
          result.rejectedBase = document.baseURI !== base.href;
          base.remove();
          const approvedBase = document.createElement('base');
          approvedBase.href=allowed+'/approved/'; document.head.append(approvedBase);
          result.acceptedBase = document.baseURI === approvedBase.href;
          document.body.dataset.result=JSON.stringify(result);
        })().catch(error=>{document.body.dataset.result=JSON.stringify({error:String(error)});});
      </script>`;
      document.body.append(view);
    }, { inner, allowed, denied: [undeclared, unapproved] });
    const view = page.frameLocator('iframe[title="Policy fixture"]');
    const report = view.locator('body[data-result]');
    await report.waitFor({ timeout: 7_000 });
    expect(JSON.parse((await report.getAttribute('data-result'))!)).toEqual({
      fetch: [true, false, false], image: [true, false, false], rejectedBase: true, acceptedBase: true,
    });
    await view.frameLocator('iframe').first().getByText('fixture', { exact: true }).waitFor({ timeout: 5_000 });
    expect(requests.toSorted()).toEqual(['permitted:/connect', 'permitted:/frame', 'permitted:/image.svg']);
  } finally {
    try { await browser?.close(); } finally {
      host.stop(true); permitted.stop(true); ceilingOnly.stop(true); resourceOnly.stop(true);
    }
  }
}, 20_000);
