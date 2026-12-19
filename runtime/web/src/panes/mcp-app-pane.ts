import { mountMcpAppView } from './mcp-app-view.js';
import type { WebPaneExtension } from './pane-types.js';

const PATH = 'piclaw://mcp-app';
const OPEN = '/agent/mcp-app/open';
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
    const unavailable = () => {
      status.hidden = false;
      status.textContent = 'MCP App unavailable. The original tool result is still available in the conversation.';
    };
    const open = async () => {
      try {
        const path = context.path;
        if (!path?.startsWith(`${PATH}?`)) throw Error('MCP App tab reference required');
        const response = await fetch(`${OPEN}${path.slice(PATH.length)}`, { method: 'POST', signal: request.signal, cache: 'no-store', credentials: 'same-origin' });
        if (!response.ok) throw Error('MCP App unavailable');
        const data: unknown = await response.json();
        if (request.signal.aborted) return;
        if (!object(data) || typeof data.sandboxOrigin !== 'string' || typeof data.html !== 'string' ||
            !object(data.arguments) || !object(data.result)) throw Error('Invalid MCP App data');
        view = mountMcpAppView(root, { sandboxOrigin: data.sandboxOrigin, html: data.html,
          arguments: data.arguments, result: data.result, onUnavailable: unavailable });
        status.hidden = true;
      } catch { if (!request.signal.aborted) unavailable(); }
    };
    void open();
    return {
      getContent: () => undefined, isDirty: () => false, focus: () => root.focus(),
      dispose() {
        request.abort();
        if (!view) { root.remove(); return; }
        // Detach after the view's bounded teardown rather than destroying it
        // before its close notification can be delivered.
        view.close();
        setTimeout(() => root.remove(), 450);
      },
    };
  },
};
