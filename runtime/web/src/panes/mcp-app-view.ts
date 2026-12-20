import { isMcpAppRpc } from '../../../src/channels/web/http/mcp-app-rpc.js';
import { createMcpAppToolLifecycle } from './mcp-app-tool-lifecycle.js';

const PROXY = 'ui/notifications/sandbox-';
const PROTOCOL = '2026-01-26';

type JsonObject = Record<string, unknown>;
const object = (value: unknown): value is JsonObject => value !== null && typeof value === 'object' && !Array.isArray(value);
const displayModes = new Set(['inline', 'fullscreen', 'pip']);
const validDisplayMode = (value: unknown): boolean => typeof value === 'string' && displayModes.has(value);
const logLevels = new Set(['debug', 'info', 'notice', 'warning', 'error', 'critical', 'alert', 'emergency']);
const MAX_APP_LOGS = 64;

/** Isolated host lifecycle. The caller supplies one authorised app payload,
 * never a transcript or credentials. Only explicit, host-confirmed operations
 * may leave the pane through the supplied callback. */
export function mountMcpAppView(container: HTMLElement, options: {
  sandboxOrigin: string; html: string; arguments: JsonObject; result?: JsonObject; csp?: unknown;
  onUnavailable?(): void;
  onOperation?(packet: JsonObject, signal: AbortSignal): Promise<unknown>;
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
  const doc = container.ownerDocument;
  const shell = container.closest('.app-shell:not(.pane-popout)');
  let canUseZen = false;
  // Only the existing Classic user controls can change Zen. An App request
  // reports the resulting mode without opening a window or altering layout.
  const displayMode = () => canUseZen && shell?.classList.contains('zen-mode') ? 'fullscreen' : 'inline';
  const themeMedia = win.matchMedia('(prefers-color-scheme: dark)');
  const styleKeys = {
    '--color-background-primary': '--bg-primary', '--color-background-secondary': '--bg-secondary',
    '--color-text-primary': '--text-primary', '--color-border-primary': '--border-color',
    '--font-sans': '--font-family',
  };
  const presentation = () => {
    const style = win.getComputedStyle(doc.documentElement);
    const rule = doc.documentElement.dataset.theme;
    const theme = rule === 'light' || rule === 'dark' ? rule : themeMedia.matches ? 'dark' : 'light';
    const box = container.getBoundingClientRect();
    return { theme, displayMode: displayMode(), containerDimensions: { width: Math.max(1, Math.round(box.width)), height: Math.max(1, Math.round(box.height)) },
      styles: { variables: Object.fromEntries(Object.entries(styleKeys).flatMap(([key, source]) => {
        const value = style.getPropertyValue(source).trim();
        return value && value.length <= 256 ? [[key, value]] : [];
      })) } };
  };
  let lastPresentation = '';
  const updatePresentation = () => {
    if (phase !== 'displayed') return;
    const value = presentation(), fingerprint = JSON.stringify(value);
    if (fingerprint !== lastPresentation) { lastPresentation = fingerprint; notify('ui/notifications/host-context-changed', value); }
  };
  const resize = new ResizeObserver(updatePresentation);
  const theme = new MutationObserver(updatePresentation);
  const send = (body: JsonObject) => frame.contentWindow?.postMessage({ jsonrpc: '2.0', ...body }, sandbox.origin);
  const notify = (method: string, params: JsonObject) => send({ method, params });
  const tool = createMcpAppToolLifecycle(options.arguments, notify, options.result === undefined ? undefined : { kind: 'result', result: options.result });
  const teardownId = `close-${crypto.randomUUID()}`;
  const operations = new AbortController();
  let activeOperations = 0;
  let appLogs = 0;
  let finishClose!: () => void;
  const closed = new Promise<void>(resolve => { finishClose = resolve; });
  const remove = () => {
    phase = 'closed'; tool.close(); operations.abort(); clearTimeout(timer); win.removeEventListener('message', receive);
    resize.disconnect(); theme.disconnect(); themeMedia.removeEventListener('change', updatePresentation); frame.remove();
    finishClose();
  };
  const close = () => {
    if (phase === 'closing' || phase === 'closed') return closed;
    if (phase !== 'displayed') { remove(); return closed; }
    phase = 'closing';
    tool.close();
    timer = setTimeout(remove, 400);
    send({ id: teardownId, method: 'ui/resource-teardown', params: { reason: 'Pane closed' } });
    return closed;
  };
  function receive(event: MessageEvent) {
    if (event.source !== frame.contentWindow || event.origin !== sandbox.origin || !isMcpAppRpc(event.data)) return;
    const { method, id, params } = event.data;
    if (method === `${PROXY}view-retired` && id === undefined) {
      const unavailable = phase !== 'closing';
      remove();
      if (unavailable) options.onUnavailable?.();
      return;
    }
    if (phase === 'closing') { if (id === teardownId && ('result' in event.data || 'error' in event.data)) remove(); return; }
    if (phase === 'displayed' && id === undefined && method === 'notifications/message' && object(params)) {
      const keys = Object.keys(params);
      if (keys.every(key => key === 'level' || key === 'logger' || key === 'data') &&
          logLevels.has(String(params.level)) && Object.hasOwn(params, 'data') &&
          (params.logger === undefined || typeof params.logger === 'string' && params.logger.length <= 128) && appLogs < MAX_APP_LOGS) {
        appLogs++;
        // Record bounded metadata only. A View log can contain secrets or tool
        // data, so never copy its payload to console, storage or model context.
        container.dataset.mcpLogCount = String(appLogs);
        container.dataset.mcpLogLevel = String(params.level);
      }
      return;
    }
    if (phase === 'proxy' && method === `${PROXY}proxy-ready` && id === undefined) {
      phase = 'initializing';
      notify(`${PROXY}resource-ready`, { html: options.html, ...(options.csp === undefined ? {} : { csp: options.csp }) });
      return;
    }
    if (phase === 'initializing' && method === 'ui/initialize' && id !== undefined) {
      if (!object(params) || params.protocolVersion !== PROTOCOL || !object(params.appCapabilities) ||
          !object(params.appInfo) || typeof params.appInfo.name !== 'string' || typeof params.appInfo.version !== 'string') {
        send({ id, error: { code: -32602, message: 'Unsupported MCP App initialization' } });
        return;
      }
      const modes = params.appCapabilities.availableDisplayModes;
      if (modes !== undefined && (!Array.isArray(modes) || !modes.every(validDisplayMode) || !modes.includes('inline'))) {
        send({ id, error: { code: -32602, message: 'No shared MCP App display mode' } });
        return;
      }
      canUseZen = !!shell?.querySelector('.tab-strip-zen-toggle') && Array.isArray(modes) && modes.includes('fullscreen');
      phase = 'initialized';
      const initial = presentation(); lastPresentation = JSON.stringify(initial);
      send({ id, result: { protocolVersion: PROTOCOL, hostInfo: { name: 'PiClaw', version: '1' },
        hostCapabilities: {}, hostContext: { ...initial, availableDisplayModes: canUseZen ? ['inline', 'fullscreen'] : ['inline'], platform: 'web' } } });
      return;
    }
    if (phase === 'initialized' && method === 'ui/notifications/initialized' && id === undefined) {
      phase = 'displayed'; clearTimeout(timer);
      tool.initialized();
      resize.observe(container);
      theme.observe(doc.documentElement, { attributes: true, attributeFilter: ['class', 'data-theme', 'style'] });
      if (canUseZen && shell) theme.observe(shell, { attributes: true, attributeFilter: ['class'] });
      themeMedia.addEventListener('change', updatePresentation);
      updatePresentation();
      return;
    }
    if (phase !== 'displayed' || id === undefined || method === undefined) return;
    if (method === 'ping') send({ id, result: {} });
    else if ((method === 'tools/call' || method === 'resources/read') && options.onOperation) {
      if (activeOperations >= 4) { send({ id, error: { code: -32000, message: 'Too many pending MCP App actions' } }); return; }
      activeOperations++;
      void options.onOperation(event.data as unknown as JsonObject, operations.signal)
        .then(result => { if (phase === 'displayed') send({ id, result }); })
        .catch(() => { if (phase === 'displayed') send({ id, error: { code: -32603, message: 'MCP App action was not allowed' } }); })
        .finally(() => { activeOperations--; });
    }
    else if (method === 'ui/request-display-mode') {
      if (!validDisplayMode(params?.mode)) send({ id, error: { code: -32602, message: 'Invalid MCP App display mode' } });
      else send({ id, result: { mode: displayMode() } });
    }
    else if (method === 'ui/open-link') send({ id, error: { code: -32000, message: 'Link opening is disabled by host policy' } });
    else if (method === 'ui/message') send({ id, error: { code: -32000, message: 'App message sending is disabled by host policy' } });
    else if (method === 'ui/update-model-context') send({ id, error: { code: -32000, message: 'App model-context updates are disabled by host policy' } });
    else send({ id, error: { code: -32601, message: 'This MCP App operation is unavailable' } });
  }
  win.addEventListener('message', receive);
  timer = setTimeout(() => { remove(); options.onUnavailable?.(); }, 10_000);
  container.append(frame);
  return { close, settle: tool.settle };
}
