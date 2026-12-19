import { addonLocalContextApi, withAddonLocalRequest } from '../../../addons/local-context.js';
import type { DurableTurnEntries } from '../../../agent-pool/durable-runtime-adapter.js';
import { getAgentMessageIdByRowId } from '../../../db/messages.js';
import { mcpAppReferencesForTool } from '../agent/turn-activity.js';

const path = '/agent/mcp-app/open';
const json = (body: unknown, status: number) => Response.json(body, { status, headers: { 'Cache-Control': 'private, no-store', Vary: 'Cookie' } });
const unavailable = () => json({ error: 'MCP App unavailable. The original tool result is still available.' }, 404);
const id = (value: string | null) => value && /^\d{1,16}$/.test(value) && Number.isSafeInteger(Number(value)) && Number(value) > 0 ? Number(value) : null;

export interface McpAppOpenReference { entryId: number; parentTaskId: number; key: string; taskId: number }
export interface McpAppOpenTarget { chatJid: string; branchId: string; conversationId: number; incarnation: string }

/** A browser can name a saved reply and an opaque receipt from its own tool
 * history, or an opaque live-view handle. Neither accepts a connection,
 * resource URI, SDK task or credential. */
export function createMcpAppOpenHandler(options: {
  workspaceId: string;
  assertOwner(): void;
  resolveActiveTarget(chatJid: string): McpAppOpenTarget | undefined;
  live?(target: McpAppOpenTarget, callId: string, handle: string | null, request: Request, check: () => void, view: string | null, ownerId: string): Promise<unknown>;
  readTurn(target: McpAppOpenTarget, answerId: number): Promise<DurableTurnEntries | null>;
  open(target: McpAppOpenTarget, ref: McpAppOpenReference, signal: AbortSignal, check: () => void, request: Request, validateOnly: boolean): Promise<unknown>;
}) {
  return async (request: Request, pathname: string): Promise<Response | null> => {
    if (pathname !== path) return null;
    if (request.method !== 'POST') return json({ error: 'Method not allowed' }, 405);
    return withAddonLocalRequest(request, async principal => {
      if (principal?.kind !== 'operator' || principal.workspaceId !== options.workspaceId || request.headers.get('sec-fetch-site') === 'cross-site') return unavailable();
      try {
        const params = new URL(request.url).searchParams;
        const mode = params.get('check');
        if (mode !== null && mode !== '1') return unavailable();
        const chat = params.get('chat_jid'), step = params.get('step');
        const live = params.get('live'), handle = params.get('live_app'), view = params.get('live_view');
        if (!chat?.startsWith('web:') || chat.length > 512 || !step?.startsWith('tool:') || step.length <= 5 || step.length > 512) return unavailable();
        if ((live !== null && live !== '1') || ((handle !== null || view !== null) && live !== '1')) return unavailable();
        if (live === '1' && (!options.live || [...params.keys()].some(key => !['chat_jid', 'step', 'live', 'live_app', 'live_view'].includes(key) || params.getAll(key).length !== 1) ||
          (handle !== null && !/^[0-9a-f-]{36}$/.test(handle)) || (view !== null && (handle !== null || !/^[0-9a-f-]{36}$/.test(view))))) return unavailable();
        const target = options.resolveActiveTarget(chat);
        if (!target || target.chatJid !== chat) return unavailable();
        const { branchId, conversationId, incarnation } = target;
        const check = () => {
          request.signal.throwIfAborted(); options.assertOwner();
          const current = addonLocalContextApi.getRequestContext(request);
          const active = options.resolveActiveTarget(chat);
          if (current?.ownerId !== principal.ownerId || current.workspaceId !== principal.workspaceId ||
              active?.chatJid !== chat || active.branchId !== branchId || active.conversationId !== conversationId || active.incarnation !== incarnation)
            throw Error('MCP App request no longer owns its chat');
        };
        check();
        if (live === '1') {
          const value = await options.live!(target, step.slice(5), handle, request, check, view, principal.ownerId);
          check();
          return value === undefined ? unavailable() : json(value, 200);
        }
        const row = id(params.get('message_id')), entry = id(params.get('app'));
        if (row === null || entry === null) return unavailable();
        const stored = getAgentMessageIdByRowId(chat, row);
        const answer = stored && /^native-answer:([^:]+):(\d+):(\d+)$/.exec(stored);
        const answerId = answer && id(answer[3]!);
        if (!answer || answer[1] !== incarnation || Number(answer[2]) !== conversationId || !answerId) return unavailable();
        const turn = await options.readTurn(target, answerId);
        check();
        const reference = turn && mcpAppReferencesForTool(turn, step.slice(5)).find(item => item.entryId === entry);
        if (!reference) return unavailable();
        const value = await options.open(target, reference, request.signal, check, request, mode === '1');
        check();
        // Missing and denied receipts are deliberately indistinguishable.
        return value === undefined ? unavailable() : json(value, 200);
      } catch { return unavailable(); }
    });
  };
}
