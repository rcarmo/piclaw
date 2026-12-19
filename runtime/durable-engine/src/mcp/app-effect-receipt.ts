import { copyJson, type JsonValue } from '@earendil-works/chord/json';
import type { Context } from '@earendil-works/chord/context';
import { defineDoc, type ConversationId, type Harness } from '@earendil-works/pi-durable';
import type { McpAppWireOperation } from './app-wire-grant.ts';

const MAX_EFFECT_RECEIPTS = 64;
const Effect = defineDoc({
  kind: 'piclaw.mcp-app-effect', version: 1, scope: 'conversation',
  history: 'latest', fork: 'initial', checkpointWhen: () => true,
  initial: (): { recent: { approvalId: string; status: 'started' | 'completed' | 'uncertain' }[] } => ({ recent: [] }),
});
export const readMcpAppEffectReceipt = (harness: Harness, conversationId: ConversationId, context: Context) =>
  harness.snapshot(Effect, conversationId, context);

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
  const started = await harness.commit(async tx => {
    check();
    const receipt = await tx.doc(Effect, conversationId);
    check();
    if (receipt.recent.some(item => item.approvalId === approvalId)) return false;
    receipt.recent.push({ approvalId, status: 'started' });
    if (receipt.recent.length > MAX_EFFECT_RECEIPTS) receipt.recent.splice(0, receipt.recent.length - MAX_EFFECT_RECEIPTS);
    check();
    return true;
  }, context);
  if (!started) throw Error('MCP App approval has already been consumed');
  const settle = (status: 'completed' | 'uncertain') => harness.commit(async tx => {
    check();
    const receipt = await tx.doc(Effect, conversationId);
    const item = receipt.recent.find(candidate => candidate.approvalId === approvalId);
    if (!item || item.status !== 'started') throw Error('MCP App effect receipt changed');
    item.status = status;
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
