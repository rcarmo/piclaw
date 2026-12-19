// Served only by a dedicated sandbox origin, never through the Classic router.
// Defaults to self-contained HTML and denies all device access.
import { parseMcpAppOrigins } from './mcp-app-origins.js';
import { MAX_MCP_APP_HTML_BYTES as MAX_HTML_BYTES } from './mcp-app-limits.js';
import { isMcpAppRpc } from './mcp-app-rpc.js';
import { formatExactMcpAppCsp, mcpAppContentPolicy } from './mcp-app-csp-header.js';

import { MCP_APP_CSP_KEYS, parseMcpAppCspDomains, restrictMcpAppDomains } from './mcp-app-csp-policy.js';

type SandboxOptions = { hostOrigin: string; sandboxOrigin: string; allowLocalDynamicCode?: boolean; approvedDomains?: unknown };
const isLoopback = (origin: string) => ['localhost', '127.0.0.1', '[::1]'].includes(new URL(origin).hostname);

export function createMcpAppSandboxHandler(config: SandboxOptions) {
  const { hostOrigin: host, sandboxOrigin: sandbox } = parseMcpAppOrigins(config.hostOrigin, config.sandboxOrigin);
  if (config.allowLocalDynamicCode && (!isLoopback(host) || !isLoopback(sandbox)))
    throw Error('Dynamic code is permitted only in an explicitly opted-in loopback MCP Apps preview');
  const approved = parseMcpAppCspDomains(config.approvedDomains, false);
  const excluded = [host, sandbox];
  const ceiling = restrictMcpAppDomains(approved, approved, excluded);
  const page = `<!doctype html><meta charset="utf-8"><title>MCP App sandbox</title>
<style>html,body,iframe{width:100%;height:100%;margin:0;border:0;display:block}</style>
<body><script>
'use strict';
(() => {
  const host = ${JSON.stringify(host)};
  if (window.parent === window) return;
  let inner, port, bootstrap, retired = false;
  const reserved = 'ui/notifications/sandbox-';
  const validViewRpc = (${isMcpAppRpc.toString()});
  const MCP_APP_CSP_KEYS = ${JSON.stringify(MCP_APP_CSP_KEYS)};
  const parseMcpAppCspDomains = (${parseMcpAppCspDomains.toString()});
  const restrictDomains = (${restrictMcpAppDomains.toString()});
  const formatCsp = (${formatExactMcpAppCsp.toString()});
  const approved = ${JSON.stringify(ceiling)};
  const localCompilation = ${config.allowLocalDynamicCode === true};
  const retire = () => {
    if (retired) return;
    retired = true;
    port?.close();
    inner?.remove();
    window.parent.postMessage({jsonrpc:'2.0',method:reserved+'view-retired'}, host);
  };
  function bindInitialDocument(token, proxyOrigin) {
    const channel = new MessageChannel();
    const peer = window.parent;
    const redispatch = window.dispatchEvent.bind(window);
    const Event = MessageEvent;
    channel.port1.onmessage = ({data}) => redispatch(new Event('message',{data,source:peer,origin:proxyOrigin}));
    window.addEventListener('pagehide', () => {
      channel.port1.postMessage({retired:true});
      channel.port1.close();
    }, {once:true});
    peer.postMessage({jsonrpc:'2.0',method:'ui/notifications/sandbox-bind-view',token},proxyOrigin,[channel.port2]);
  }
  window.addEventListener('message', event => {
    const rpc = event.data;
    if (!rpc || typeof rpc !== 'object' || Array.isArray(rpc) || rpc.jsonrpc !== '2.0') return;
    if (event.source === window.parent && event.origin === host) {
      if (rpc.method === reserved + 'resource-ready') {
        if (retired || inner || typeof rpc.params?.html !== 'string' || rpc.params.html.length > ${MAX_HTML_BYTES}
            || new TextEncoder().encode(rpc.params.html).length > ${MAX_HTML_BYTES}) return;
        let policy;
        try { policy = formatCsp(restrictDomains(rpc.params.csp, approved), localCompilation); }
        catch { retire(); return; }
        inner = document.createElement('iframe');
        inner.title = 'MCP App';
        inner.sandbox = 'allow-scripts';
        inner.referrerPolicy = 'no-referrer';
        bootstrap = crypto.randomUUID();
        inner.srcdoc = '<!doctype html><meta http-equiv="Content-Security-Policy" content="' + policy + '"><script>(' + bindInitialDocument.toString() + ')(' +
          JSON.stringify(bootstrap) + ',' + JSON.stringify(location.origin) + ');<\\/script>' + rpc.params.html;
        let loaded = false;
        inner.addEventListener('load', () => { if (loaded) retire(); loaded = true; });
        document.body.append(inner);
      } else if (port && !retired && !String(rpc.method ?? '').startsWith(reserved)) {
        // A WindowProxy survives navigation. The private port belongs only to
        // the initial document, so a replacement cannot receive host data.
        port.postMessage(rpc);
      }
    } else if (!retired && inner && event.source === inner.contentWindow && event.origin === 'null') {
      if (!port && rpc.method === reserved+'bind-view' && rpc.token === bootstrap && event.ports.length === 1) {
        port = event.ports[0]; bootstrap = undefined;
        port.onmessage = ({data}) => { if (data?.retired === true) retire(); };
      } else if (port && validViewRpc(rpc) && !rpc.method?.startsWith(reserved)) {
        // Existing Apps send standard window messages. These display-only
        // messages do not grant authority to perform a server-side effect.
        window.parent.postMessage(rpc, host);
      }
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
    'Content-Security-Policy': `${mcpAppContentPolicy(ceiling, config.allowLocalDynamicCode)}; frame-ancestors ${host}`,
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
