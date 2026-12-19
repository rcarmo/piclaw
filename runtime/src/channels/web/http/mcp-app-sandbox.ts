// Served only by a dedicated sandbox origin, never through the Classic router.
// This first policy admits self-contained HTML and grants no network or device access.
import { parseMcpAppOrigins } from './mcp-app-origins.js';
import { MAX_MCP_APP_HTML_BYTES as MAX_HTML_BYTES } from './mcp-app-limits.js';
import { isMcpAppRpc } from './mcp-app-rpc.js';

type SandboxOptions = { hostOrigin: string; sandboxOrigin: string; allowLocalDynamicCode?: boolean };
const isLoopback = (origin: string) => ['localhost', '127.0.0.1', '[::1]'].includes(new URL(origin).hostname);

export function createMcpAppSandboxHandler(config: SandboxOptions) {
  const { hostOrigin: host, sandboxOrigin: sandbox } = parseMcpAppOrigins(config.hostOrigin, config.sandboxOrigin);
  if (config.allowLocalDynamicCode && (!isLoopback(host) || !isLoopback(sandbox)))
    throw Error('Dynamic code is permitted only in an explicitly opted-in loopback MCP Apps preview');
  const localCompilation = config.allowLocalDynamicCode ? " 'unsafe-eval'" : '';
  const page = `<!doctype html><meta charset="utf-8"><title>MCP App sandbox</title>
<style>html,body,iframe{width:100%;height:100%;margin:0;border:0;display:block}</style>
<body><script>
'use strict';
(() => {
  const host = ${JSON.stringify(host)};
  if (window.parent === window) return;
  let inner;
  const reserved = 'ui/notifications/sandbox-';
  const validViewRpc = (${isMcpAppRpc.toString()});
  window.addEventListener('message', event => {
    const rpc = event.data;
    if (!rpc || typeof rpc !== 'object' || Array.isArray(rpc) || rpc.jsonrpc !== '2.0') return;
    if (event.source === window.parent && event.origin === host) {
      if (rpc.method === reserved + 'resource-ready') {
        if (inner || typeof rpc.params?.html !== 'string' || rpc.params.html.length > ${MAX_HTML_BYTES}
            || new TextEncoder().encode(rpc.params.html).length > ${MAX_HTML_BYTES}) return;
        inner = document.createElement('iframe');
        inner.title = 'MCP App';
        inner.sandbox = 'allow-scripts';
        inner.referrerPolicy = 'no-referrer';
        inner.srcdoc = rpc.params.html;
        document.body.append(inner);
      } else if (inner && !String(rpc.method ?? '').startsWith(reserved)) {
        // The inner sandbox has an opaque origin; identify it by WindowProxy.
        inner.contentWindow.postMessage(rpc, '*');
      }
    } else if (inner && event.source === inner.contentWindow && event.origin === 'null' && validViewRpc(rpc) && !rpc.method?.startsWith(reserved)) {
      window.parent.postMessage(rpc, host);
    }
  });
  window.parent.postMessage({jsonrpc:'2.0',method:reserved+'proxy-ready',params:{}}, host);
})();
</script></body>`;
  const headers = {
    'Content-Type': 'text/html; charset=utf-8',
    'Cache-Control': 'no-store',
    'Referrer-Policy': 'no-referrer',
    'X-Content-Type-Options': 'nosniff',
    'Permissions-Policy': 'camera=(), microphone=(), geolocation=(), clipboard-write=()',
    'Content-Security-Policy': `default-src 'none'; script-src 'unsafe-inline'${localCompilation}; style-src 'unsafe-inline'; img-src data:; font-src data:; media-src data:; connect-src 'none'; frame-src 'none'; object-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors ${host}`,
  };
  return (req: Request): Response => {
    const url = new URL(req.url);
    if (url.origin !== sandbox || url.pathname !== '/mcp-app-sandbox' || url.search || req.headers.has('cookie') || req.headers.has('authorization'))
      return new Response('Not Found', { status: 404, headers: { 'Cache-Control': 'no-store' } });
    if (req.method !== 'GET' && req.method !== 'HEAD') return new Response('Method Not Allowed', { status: 405 });
    return new Response(req.method === 'HEAD' ? null : page, { headers });
  };
}

/** For the dedicated loopback listener behind the sandbox TLS vhost. Never
 * infer the public origin from untrusted forwarded headers. */
export function createProxiedMcpAppSandboxHandler(config: SandboxOptions) {
  const { host, origin } = new URL(config.sandboxOrigin);
  const handle = createMcpAppSandboxHandler(config);
  return (req: Request) => {
    const url = new URL(req.url);
    if (req.headers.get('host') !== host || url.pathname !== '/mcp-app-sandbox' || url.search) return new Response('Not found', { status: 404 });
    return handle(new Request(`${origin}/mcp-app-sandbox`, { method: req.method, headers: req.headers }));
  };
}
