import type { Context } from '@earendil-works/chord/context';
import type { ConversationId, Harness } from '@earendil-works/pi-durable';
import { createMcpAppConsentChallenges, parseMcpAppOperation, type McpAppConsentScope } from './app-consent.ts';
import { runConfirmedMcpAppEffect } from './app-effect-receipt.ts';
import type { McpAppWireOperation } from './app-wire-grant.ts';
import type { createMcpRuntime } from './runtime.ts';

type CapturedOperation = Awaited<ReturnType<ReturnType<typeof createMcpRuntime>['appOperation']>>;

type Common = {
  harness: Harness;
  conversationId: ConversationId;
  context: Context;
  scope: McpAppConsentScope;
  consent: ReturnType<typeof createMcpAppConsentChallenges>;
  capture(operation: McpAppWireOperation): Promise<CapturedOperation>;
};

/** First host-side phase. The outer Classic frame supplies a raw App packet;
 * the trusted route validates and captures it, then presents the returned
 * operation to the operator. No receipt exists and no transport call runs. */
export async function issueMcpAppOperation(options: Common & { packet: unknown }) {
  const operation = parseMcpAppOperation(options.packet);
  if (!operation) throw Error('Invalid MCP App operation');
  const capture = await options.capture(operation);
  await capture.assertCurrent();
  const challenge = options.consent.issue(options.scope, operation);
  if (!challenge) throw Error('MCP App consent is already pending');
  return { challenge, operation, connection: options.scope.connection };
}

/** Discard an untrusted App's one pending action without changing Durable. */
export function discardMcpAppOperation(options: Pick<Common, 'scope' | 'consent'> & { challenge: string }) {
  options.consent.discard(options.challenge, options.scope);
}

/** Second host-side phase. The approval request names only the opaque
 * challenge; the exact operation comes from server memory. A second async
 * publication check precedes one-use consent consumption and the Durable send. */
export async function approveMcpAppOperation(options: Common & { challenge: string }) {
  const operation = options.consent.read(options.challenge, options.scope);
  if (!operation) return;
  const capture = await options.capture(operation);
  await capture.assertCurrent();
  const approved = options.consent.consume(options.challenge, options.scope, operation, capture.checkCurrent);
  if (!approved) return;
  return runConfirmedMcpAppEffect({
    harness: options.harness, conversationId: options.conversationId, approvalId: options.challenge,
    operation: approved, context: options.context, assertCurrent: capture.checkCurrent,
    send: (effect, check) => capture.send(effect, check),
  });
}
