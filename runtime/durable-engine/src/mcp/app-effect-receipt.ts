import { copyJson, type JsonValue } from '@earendil-works/chord/json';
import type { Context } from '@earendil-works/chord/context';
import { defineDocFamily, defineEntry, type ConversationId, type EntryId, type Harness } from '@earendil-works/pi-durable';
import type { McpAppWireOperation } from './app-wire-grant.ts';

const Effect = defineDocFamily({
  kind: 'piclaw.mcp-app-effect', version: 1, scope: 'conversation', family: true,
  history: 'latest', fork: 'initial', checkpointWhen: () => true,
  initial: (_seed: null): { started: boolean } => ({ started: false }),
});
const EffectStarted = defineEntry<{ operation: McpAppWireOperation['method'] }>('piclaw.mcp-app-effect-started');
const EffectSettled = defineEntry<{ start: EntryId; status: 'completed' | 'uncertain' }>('piclaw.mcp-app-effect-settled');

/** Internal primitive: the trusted confirmation handler supplies its current
 * consent fence and a one-shot SDK transport grant. A persisted start without
 * a settlement is uncertain: it never authorises another send. Raw operation
 * data and results stay outside transcript and receipt documents. */
export async function runConfirmedMcpAppEffect(options: {
  harness: Harness;
  conversationId: ConversationId;
  approvalId: string;
  operation: McpAppWireOperation;
  context: Context;
  assertCurrent(): void;
  send(operation: McpAppWireOperation, check: () => void): Promise<JsonValue>;
}) {
  const { harness, conversationId, approvalId, context } = options;
  if (!/^[0-9a-f-]{36}$/.test(approvalId)) throw Error('Invalid MCP App approval identity');
  const limit = 64 * 1024;
  const operation = copyJson(options.operation) as McpAppWireOperation;
  if (Buffer.byteLength(JSON.stringify(operation)) > limit) throw Error('MCP App operation too large');
  const check = () => { context.abortSignal?.throwIfAborted(); options.assertCurrent(); };
  check();
  const start = await harness.commit(async tx => {
    check();
    const receipt = await tx.doc(Effect, conversationId, approvalId, null);
    check();
    if (receipt.started) return;
    receipt.started = true;
    const entry = await tx.appendEntry(EffectStarted, conversationId, { data: { operation: operation.method } });
    check();
    return entry.id;
  }, context);
  if (start === undefined) throw Error('MCP App approval has already been consumed');
  const settle = (status: 'completed' | 'uncertain') => harness.commit(async tx => {
    check();
    await tx.appendEntry(EffectSettled, conversationId, { data: { start, status } });
    check();
  }, context);
  let result: JsonValue;
  try {
    check();
    result = copyJson(await options.send(operation, check));
    check();
    if (Buffer.byteLength(JSON.stringify(result)) > limit) throw Error('MCP App result too large');
  } catch {
    await settle('uncertain');
    throw Error('MCP App effect outcome uncertain; it was not retried');
  }
  await settle('completed');
  check();
  return result;
}
