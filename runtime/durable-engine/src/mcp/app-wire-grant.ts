import { isDeepStrictEqual } from 'node:util';
import { copyJson } from '@earendil-works/chord/json';
import type { JsonObject } from '@earendil-works/pi-durable';

/** The API admits no generic RPC. A caller must first prove current ownership
 * and approve the complete operation. This gate only enforces the physical send. */
export type McpAppWireOperation = { method: 'resources/read'; uri: string }
  | { method: 'tools/call'; name: string; arguments: JsonObject };

export function createMcpAppWireGrant(operation: McpAppWireOperation, assertCurrent: () => void) {
  const { method, ...params } = operation;
  const approved = copyJson(params);
  let active = true, cancelled = false;
  let requestId: string | number | undefined;
  const deny = () => { throw Error('MCP App wire request not authorised'); };
  const id = (value: unknown): value is string | number =>
    typeof value === 'string' ? value.length > 0 && value.length <= 128 : Number.isSafeInteger(value);
  return {
    close() { active = false; },
    assertSend(wireMethod: string | undefined, httpMethod: string, wireParams?: object, wireId?: unknown) {
      if (!active || httpMethod !== 'POST' || !wireParams) return deny();
      assertCurrent();
      // Only the SDK supplies top-level transport metadata. Do not omit any
      // nested field from the authorised arguments (even names like `token`).
      const { _meta: _transportMetadata, ...actual } = wireParams as Record<string, unknown>;
      if (wireMethod === 'notifications/cancelled' && wireId === undefined && requestId !== undefined && !cancelled &&
          actual.requestId === requestId && Object.keys(actual).every(key => key === 'requestId' || key === 'reason')) {
        cancelled = true;
        return;
      }
      if (wireMethod !== method || requestId !== undefined || !id(wireId) || !isDeepStrictEqual(actual, approved)) return deny();
      // Consume before transport I/O. A failed send is uncertain, not a retry permit.
      requestId = wireId;
    },
  };
}
