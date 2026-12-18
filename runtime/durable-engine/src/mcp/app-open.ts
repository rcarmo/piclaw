import { withAbortSignal, type Context } from '@earendil-works/chord/context';
import type { Harness } from '@earendil-works/pi-durable';
import { readCommittedMcpApp, type AppReceiptSource } from './app-receipt.ts';
import type { createMcpRuntime } from './runtime.ts';

/** Internal composition port. The future authenticated Classic route must
 * supply the current chat/branch/request fence; it cannot ask for a URL or tool. */
export async function openCommittedMcpApp(options: {
  harness: Harness;
  readApp: ReturnType<typeof createMcpRuntime>['readApp'];
  source: AppReceiptSource;
  context: Context;
  signal: AbortSignal;
  assertSource(): void;
}) {
  const { harness, readApp, source, signal, assertSource } = options;
  const check = () => { signal.throwIfAborted(); assertSource(); };
  const context = withAbortSignal(signal, options.context);
  const payload = await readCommittedMcpApp(harness, source, context, check);
  if (!payload) return;
  const { resource, assertCurrent } = await readApp(payload.binding, signal, check);
  // Read the current retained receipt again before returning any HTML or
  // private view data. The entry and exact nested result are immutable.
  const current = await readCommittedMcpApp(harness, { ...source, binding: payload.binding }, context, assertCurrent);
  if (!current) return;
  return { resource, arguments: current.args, result: current.result };
}
