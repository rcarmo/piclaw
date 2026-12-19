import { mountMcpAppView } from './mcp-app-view.js';
import { confirmMcpAppOperation } from './mcp-app-operation-dialog.js';
import type { WebPaneExtension } from './pane-types.js';

const PATH = 'piclaw://mcp-app';
const OPEN = '/agent/mcp-app/open';
const CHECK_INTERVAL_MS = 10_000;
const CHECK_TIMEOUT_MS = 5_000;
const OPERATION_TIMEOUT_MS = 30_000;
const LIVE_INTERVAL_MS = 1_500;
const validHandle = (value: unknown): value is string => typeof value === 'string' && /^[0-9a-f-]{36}$/.test(value);
const object = (value: unknown): value is Record<string, unknown> => value !== null && typeof value === 'object' && !Array.isArray(value);
type McpAppOperation = { method: 'tools/call'; name: string; arguments: Record<string, unknown> } |
  { method: 'resources/read'; uri: string };
const operation = (value: unknown): value is McpAppOperation => object(value) &&
  (value.method === 'resources/read' && typeof value.uri === 'string' ||
   value.method === 'tools/call' && typeof value.name === 'string' && object(value.arguments));

export function mcpAppTabPath(chat: string, messageId: number, step: string, entryId: number): string {
  return `${PATH}?${new URLSearchParams({ chat_jid: chat, message_id: String(messageId), step, app: String(entryId) })}`;
}

export function runningMcpAppTabPath(chat: string, step: string, handle: string): string {
  return `${PATH}?${new URLSearchParams({ chat_jid: chat, step, live: '1', live_app: handle })}`;
}

export async function listRunningMcpAppHandles(chat: string, step: string, signal: AbortSignal): Promise<string[] | undefined> {
  const request = new URLSearchParams({ chat_jid: chat, step, live: '1' });
  const response = await fetch(`${OPEN}?${request}`, { method: 'POST', signal: AbortSignal.any([signal, AbortSignal.timeout(CHECK_TIMEOUT_MS)]), cache: 'no-store', credentials: 'same-origin' });
  // No configured pairing (or access) is not an error in the ordinary tool log.
  if (!response.ok) return;
  const data: unknown = await response.json();
  if (object(data) && Array.isArray(data.live_apps)) return data.live_apps.filter(validHandle).slice(0, 16);
}

/** Tab paths persist only an opaque reference. Do not retain, restore, or put
 * the private resource or tool data into a reusable Classic preview payload. */
export const mcpAppPaneExtension: WebPaneExtension = {
  id: 'mcp-app', label: 'MCP App', placement: 'tabs', capabilities: ['preview'],
  canHandle: context => context.path?.startsWith(`${PATH}?`) ? 9000 : false,
  mount(container, context) {
    const request = new AbortController();
    const root = container.ownerDocument.createElement('section');
    const status = container.ownerDocument.createElement('p');
    status.setAttribute('role', 'status');
    status.textContent = 'Opening MCP App…';
    root.append(status);
    root.tabIndex = -1;
    root.style.height = '100%';
    container.append(root);
    let view: ReturnType<typeof mountMcpAppView> | undefined;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const stopChecks = () => {
      clearTimeout(timer);
      container.ownerDocument.removeEventListener('visibilitychange', recheckWhenVisible);
    };
    const unavailable = () => {
      request.abort();
      stopChecks();
      view?.close();
      status.hidden = false;
      status.textContent = 'MCP App unavailable. The original tool result is still available in the conversation.';
    };
    let checkUrl: string | undefined;
    let operationUrl: string | undefined;
    let expectedSandbox: string | undefined;
    let expectedGeneration: string | undefined;
    const runOperation = async (packet: Record<string, unknown>, signal: AbortSignal) => {
      if (!operationUrl) throw Error('MCP App operation source unavailable');
      const post = async (body: Record<string, unknown>, current: AbortSignal) => {
        const response = await fetch(operationUrl!, { method: 'POST', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(body), signal: current, cache: 'no-store', credentials: 'same-origin' });
        if (!response.ok) throw Error('MCP App action unavailable');
        return response.json() as Promise<unknown>;
      };
      const bounded = () => AbortSignal.any([signal, request.signal, AbortSignal.timeout(OPERATION_TIMEOUT_MS)]);
      let challenge: string | undefined;
      try {
        const issued: unknown = await post({ phase: 'request', packet }, bounded());
        if (!object(issued) || !validHandle(issued.challenge) || typeof issued.connection !== 'string' || !issued.connection || issued.connection.length > 512 ||
            !operation(issued.operation)) throw Error('Invalid MCP App action');
        challenge = issued.challenge;
        if (!await confirmMcpAppOperation(container.ownerDocument, issued.connection, issued.operation, AbortSignal.any([signal, request.signal]))) {
          await post({ phase: 'discard', challenge }, AbortSignal.timeout(CHECK_TIMEOUT_MS));
          challenge = undefined;
          throw Error('MCP App action cancelled');
        }
        const result = await post({ phase: 'approve', challenge }, bounded());
        challenge = undefined;
        return result;
      } catch (error) {
        if (challenge) {
          try { await post({ phase: 'discard', challenge }, AbortSignal.timeout(CHECK_TIMEOUT_MS)); } catch {}
        }
        throw error;
      }
    };
    let checking = false;
    let live = false;
    let liveSettled = false;
    async function checkView() {
      if (!checkUrl || checking || request.signal.aborted) return;
      clearTimeout(timer);
      checking = true;
      try {
        const signal = AbortSignal.any([request.signal, AbortSignal.timeout(CHECK_TIMEOUT_MS)]);
        const response = await fetch(checkUrl, { method: 'POST', signal, cache: 'no-store', credentials: 'same-origin' });
        if (!response.ok) throw Error('MCP App unavailable');
        const value: unknown = await response.json();
        if (request.signal.aborted) return;
        if (!object(value)) throw Error('MCP App unavailable');
        if (live) {
          if (value.kind === 'cancelled') {
            view?.settle({ kind: 'cancelled' });
            liveSettled = true;
          } else if (value.kind === 'result' && object(value.result)) {
            view?.settle({ kind: 'result', result: value.result });
            liveSettled = true;
          } else if (value.kind !== 'pending' || liveSettled) throw Error('Invalid live MCP App outcome');
        } else if (value.sandboxOrigin !== expectedSandbox || value.generation !== expectedGeneration) throw Error('MCP App sandbox pairing changed');
        timer = setTimeout(checkView, live && !liveSettled ? LIVE_INTERVAL_MS : CHECK_INTERVAL_MS);
      } catch { if (!request.signal.aborted) unavailable(); }
      finally { checking = false; }
    }
    function recheckWhenVisible() {
      if (!container.ownerDocument.hidden) void checkView();
    }
    const open = async () => {
      try {
        const path = context.path;
        if (!path?.startsWith(`${PATH}?`)) throw Error('MCP App tab reference required');
        const params = new URLSearchParams(path.slice(PATH.length));
        live = params.get('live') === '1';
        const response = await fetch(`${OPEN}${path.slice(PATH.length)}`, { method: 'POST', signal: request.signal, cache: 'no-store', credentials: 'same-origin' });
        if (!response.ok) throw Error('MCP App unavailable');
        const data: unknown = await response.json();
        if (request.signal.aborted) return;
        if (!object(data) || typeof data.sandboxOrigin !== 'string' || typeof data.generation !== 'string' || typeof data.html !== 'string' ||
            !object(data.arguments)) throw Error('Invalid MCP App data');
        let result: Record<string, unknown> | undefined;
        if (live) {
          if (!validHandle(data.live_view) || 'result' in data) throw Error('Invalid live MCP App data');
          params.delete('live_app');
          params.set('live_view', data.live_view);
          checkUrl = `${OPEN}?${params}`;
          operationUrl = `/agent/mcp-app/operation?${params}`;
        } else {
          if (!object(data.result)) throw Error('Invalid MCP App result');
          result = data.result;
          checkUrl = `${OPEN}${path.slice(PATH.length)}&check=1`;
          operationUrl = `/agent/mcp-app/operation${path.slice(PATH.length)}`;
        }
        view = mountMcpAppView(root, { sandboxOrigin: data.sandboxOrigin, html: data.html,
          arguments: data.arguments, result, csp: data.csp, onUnavailable: unavailable, onOperation: runOperation });
        expectedSandbox = data.sandboxOrigin;
        expectedGeneration = data.generation;
        status.hidden = true;
        timer = setTimeout(checkView, live ? LIVE_INTERVAL_MS : CHECK_INTERVAL_MS);
        container.ownerDocument.addEventListener('visibilitychange', recheckWhenVisible);
      } catch { if (!request.signal.aborted) unavailable(); }
    };
    void open();
    return {
      getContent: () => undefined, isDirty: () => false, focus: () => root.focus(),
      dispose() {
        request.abort();
        stopChecks();
        if (!view) { root.remove(); return; }
        // Detach after the view's bounded teardown rather than destroying it
        // before its close notification can be delivered.
        return view.close().then(() => root.remove());
      },
    };
  },
};
