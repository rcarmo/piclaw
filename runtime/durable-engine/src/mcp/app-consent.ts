import { copyJson } from '@earendil-works/chord/json';
import { isDeepStrictEqual } from 'node:util';
import type { JsonObject } from '@earendil-works/pi-durable';
import { isMcpAppRpc } from '../../../src/channels/web/http/mcp-app-rpc.js';
import type { McpAppWireOperation } from './app-wire-grant.ts';

/** Exact same-server operation shape. The destination is never in the packet.
 * This validates data, not authority: catalogue, source and operator policy
 * still have to admit it before a confirmation can even be presented. */
export function parseMcpAppOperation(value: unknown): McpAppWireOperation | undefined {
  if (!isMcpAppRpc(value) || value.id === undefined || !value.params) return;
  const { method, params } = value;
  if (method === 'tools/call') {
    if (Object.keys(params).some(key => key !== 'name' && key !== 'arguments' && key !== '_meta') ||
      typeof params.name !== 'string' || !/^[A-Za-z0-9_.-]{1,128}$/.test(params.name) ||
      '_meta' in params && (params._meta === null || typeof params._meta !== 'object' || Array.isArray(params._meta))) return;
    const args = params.arguments;
    if ('arguments' in params && (args === null || typeof args !== 'object' || Array.isArray(args))) return;
    return { method, name: params.name, arguments: copyJson(args ?? {}) as JsonObject };
  }
  if (method === 'resources/read' && Object.keys(params).length === 1 && typeof params.uri === 'string' &&
      params.uri.length <= 2048 && /^[A-Za-z][A-Za-z0-9+.-]*:[^\s\\\x00-\x1f\x7f]+$/.test(params.uri)) {
    return { method, uri: params.uri };
  }
}

export type McpAppConsentScope = Readonly<{
  owner: string;
  workspace: string;
  chat: string;
  branch: string;
  scopeEpoch: string;
  origin: string;
  sandbox: string;
  attachment: string;
  document: string;
  connection: string;
  generation: string;
}>;
const LIFETIME_MS = 60_000;
const MAX_PENDING = 64;

/** A bounded challenge for the trusted Classic confirmation surface. A
 * browser effect route must derive the complete scope from the authorised
 * host attachment, revalidate it at use time and commit a Durable receipt
 * before sending. Issuing a challenge grants no execution authority. */
export function createMcpAppConsentChallenges(now = Date.now) {
  const pending = new Map<string, { scope: McpAppConsentScope; operation: McpAppWireOperation; expires: number }>();
  return {
    issue(scope: McpAppConsentScope, operation: McpAppWireOperation): string | undefined {
      const at = now();
      for (const [token, entry] of pending) if (entry.expires <= at) pending.delete(token);
      if (pending.size >= MAX_PENDING || [...pending.values()].some(entry => isDeepStrictEqual(entry.scope, scope))) return;
      const token = crypto.randomUUID();
      pending.set(token, { scope: { ...scope }, operation: structuredClone(operation), expires: at + LIFETIME_MS });
      return token;
    },
    /** Copy the exact stored operation only for the trusted host confirmation
     * route. The App never chooses an operation on the approval request. */
    read(token: string, scope: McpAppConsentScope): McpAppWireOperation | undefined {
      const entry = pending.get(token);
      if (!entry) return;
      if (entry.expires <= now()) { pending.delete(token); return; }
      return isDeepStrictEqual(entry.scope, scope) ? structuredClone(entry.operation) : undefined;
    },
    /** Invoke only from the trusted confirmation handler, never the app RPC relay. */
    consume(token: string, scope: McpAppConsentScope, operation: McpAppWireOperation, check: () => void): McpAppWireOperation | undefined {
      const entry = pending.get(token);
      if (!entry) return;
      if (entry.expires <= now()) { pending.delete(token); return; }
      if (!isDeepStrictEqual(entry.scope, scope) || !isDeepStrictEqual(entry.operation, operation)) return;
      pending.delete(token);
      check();
      return entry.operation;
    },
    discard(token: string, scope: McpAppConsentScope) {
      if (isDeepStrictEqual(pending.get(token)?.scope, scope)) pending.delete(token);
    },
    revokeScope(scope: McpAppConsentScope) {
      for (const [token, entry] of pending) if (isDeepStrictEqual(entry.scope, scope)) pending.delete(token);
    },
  };
}
