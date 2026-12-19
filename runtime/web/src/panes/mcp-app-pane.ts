import { mountMcpAppView } from './mcp-app-view.js';
import type { WebPaneExtension } from './pane-types.js';

const PATH = 'piclaw://mcp-app';
const OPEN = '/agent/mcp-app/open';
const CHECK_INTERVAL_MS = 10_000;
const CHECK_TIMEOUT_MS = 5_000;
const object = (value: unknown): value is Record<string, unknown> => value !== null && typeof value === 'object' && !Array.isArray(value);

export function mcpAppTabPath(chat: string, messageId: number, step: string, entryId: number): string {
  return `${PATH}?${new URLSearchParams({ chat_jid: chat, message_id: String(messageId), step, app: String(entryId) })}`;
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
    let expectedSandbox: string | undefined;
    let expectedGeneration: string | undefined;
    let checking = false;
    async function checkView() {
      if (!checkUrl || checking || request.signal.aborted) return;
      clearTimeout(timer);
      checking = true;
      try {
        const signal = AbortSignal.any([request.signal, AbortSignal.timeout(CHECK_TIMEOUT_MS)]);
        const response = await fetch(checkUrl, { method: 'POST', signal, cache: 'no-store', credentials: 'same-origin' });
        if (!response.ok) throw Error('MCP App unavailable');
        const value: unknown = await response.json();
        if (!object(value) || value.sandboxOrigin !== expectedSandbox || value.generation !== expectedGeneration) throw Error('MCP App sandbox pairing changed');
        if (!request.signal.aborted) timer = setTimeout(checkView, CHECK_INTERVAL_MS);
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
        const response = await fetch(`${OPEN}${path.slice(PATH.length)}`, { method: 'POST', signal: request.signal, cache: 'no-store', credentials: 'same-origin' });
        if (!response.ok) throw Error('MCP App unavailable');
        const data: unknown = await response.json();
        if (request.signal.aborted) return;
        if (!object(data) || typeof data.sandboxOrigin !== 'string' || typeof data.generation !== 'string' || typeof data.html !== 'string' ||
            !object(data.arguments) || !object(data.result)) throw Error('Invalid MCP App data');
        view = mountMcpAppView(root, { sandboxOrigin: data.sandboxOrigin, html: data.html,
          arguments: data.arguments, result: data.result, csp: data.csp, onUnavailable: unavailable });
        expectedSandbox = data.sandboxOrigin;
        expectedGeneration = data.generation;
        checkUrl = `${OPEN}${path.slice(PATH.length)}&check=1`;
        status.hidden = true;
        timer = setTimeout(checkView, CHECK_INTERVAL_MS);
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
