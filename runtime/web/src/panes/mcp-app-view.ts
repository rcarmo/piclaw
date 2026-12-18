const PROXY = 'ui/notifications/sandbox-';
const PROTOCOL = '2026-01-26';

type JsonObject = Record<string, unknown>;
const object = (value: unknown): value is JsonObject => value !== null && typeof value === 'object' && !Array.isArray(value);
const hasId = (id: unknown): id is string | number => typeof id === 'string' ? id.length <= 128 : Number.isSafeInteger(id);

/** Display-only host lifecycle. The caller supplies one authorised app payload,
 * never a transcript or credentials. No RPC from this view reaches MCP. */
export function mountMcpAppView(container: HTMLElement, options: {
  sandboxOrigin: string; html: string; arguments: JsonObject; result: JsonObject;
  onUnavailable?(): void;
}) {
  const win = container.ownerDocument.defaultView!;
  const sandbox = new URL(options.sandboxOrigin);
  if (!['http:', 'https:'].includes(sandbox.protocol) || sandbox.origin !== options.sandboxOrigin || sandbox.origin === win.location.origin)
    throw Error('A separate MCP Apps sandbox origin is required');
  const frame = container.ownerDocument.createElement('iframe');
  frame.title = 'MCP App';
  frame.sandbox.value = 'allow-scripts allow-same-origin';
  frame.referrerPolicy = 'no-referrer';
  frame.style.cssText = 'display:block;width:100%;height:100%;border:0';
  frame.src = new URL('/mcp-app-sandbox', sandbox).href;
  let phase: 'proxy' | 'initializing' | 'initialized' | 'displayed' | 'closing' | 'closed' = 'proxy';
  let timer: ReturnType<typeof setTimeout>;
  const send = (body: JsonObject) => frame.contentWindow?.postMessage({ jsonrpc: '2.0', ...body }, sandbox.origin);
  const notify = (method: string, params: JsonObject) => send({ method, params });
  const teardownId = `close-${crypto.randomUUID()}`;
  const remove = () => { phase = 'closed'; clearTimeout(timer); win.removeEventListener('message', receive); frame.remove(); };
  const close = () => {
    if (phase === 'closing' || phase === 'closed') return;
    if (phase !== 'displayed') { remove(); return; }
    phase = 'closing';
    timer = setTimeout(remove, 400);
    send({ id: teardownId, method: 'ui/resource-teardown', params: { reason: 'Pane closed' } });
  };
  function receive(event: MessageEvent) {
    if (event.source !== frame.contentWindow || event.origin !== sandbox.origin || !object(event.data) || event.data.jsonrpc !== '2.0') return;
    const { method, id, params } = event.data;
    if (phase === 'closing') { if (id === teardownId && ('result' in event.data || 'error' in event.data)) remove(); return; }
    if (phase === 'proxy' && method === `${PROXY}proxy-ready` && id === undefined) {
      phase = 'initializing';
      notify(`${PROXY}resource-ready`, { html: options.html });
      return;
    }
    if (phase === 'initializing' && method === 'ui/initialize' && hasId(id)) {
      if (!object(params) || params.protocolVersion !== PROTOCOL || !object(params.appCapabilities) ||
          !object(params.appInfo) || typeof params.appInfo.name !== 'string' || typeof params.appInfo.version !== 'string') {
        send({ id, error: { code: -32602, message: 'Unsupported MCP App initialization' } });
        return;
      }
      const modes = params.appCapabilities.availableDisplayModes;
      if (modes !== undefined && (!Array.isArray(modes) || !modes.includes('inline'))) {
        send({ id, error: { code: -32602, message: 'No shared MCP App display mode' } });
        return;
      }
      phase = 'initialized';
      send({ id, result: { protocolVersion: PROTOCOL, hostInfo: { name: 'PiClaw', version: '1' },
        hostCapabilities: {}, hostContext: { displayMode: 'inline', availableDisplayModes: ['inline'] } } });
      return;
    }
    if (phase === 'initialized' && method === 'ui/notifications/initialized' && id === undefined) {
      phase = 'displayed'; clearTimeout(timer);
      notify('ui/notifications/tool-input', { arguments: options.arguments });
      notify('ui/notifications/tool-result', options.result);
      return;
    }
    if (phase !== 'displayed' || !hasId(id) || typeof method !== 'string') return;
    if (method === 'ping') send({ id, result: {} });
    else if (method === 'ui/request-display-mode') send({ id, result: { mode: 'inline' } });
    else send({ id, error: { code: -32601, message: 'This MCP App pane is display-only' } });
  }
  win.addEventListener('message', receive);
  timer = setTimeout(() => { remove(); options.onUnavailable?.(); }, 10_000);
  container.append(frame);
  return { close };
}
