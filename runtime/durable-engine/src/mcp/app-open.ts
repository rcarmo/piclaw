import { withAbortSignal, type Context } from '@earendil-works/chord/context';
import type { Harness } from '@earendil-works/pi-durable';
import { readCommittedMcpApp, type AppReceiptSource } from './app-receipt.ts';
import type { createMcpRuntime } from './runtime.ts';

/** Internal composition port. The authenticated Classic route must
 * supply the current chat/branch/request fence; it cannot ask for a URL or tool. */
type AppAuthority = {
  harness: Harness;
  source: AppReceiptSource;
  context: Context;
  signal: AbortSignal;
  assertSource(): void;
};

/** Revalidate a mounted view without fetching HTML, repeating its tool, or renewing the receipt. */
export async function checkCommittedMcpApp(options: AppAuthority & {
  checkApp: ReturnType<typeof createMcpRuntime>['checkApp'];
}): Promise<string | undefined> {
  const { harness, source, signal, assertSource, checkApp } = options;
  const check = () => { signal.throwIfAborted(); assertSource(); };
  const payload = await readCommittedMcpApp(harness, source, withAbortSignal(signal, options.context), check);
  if (!payload) return;
  return checkApp(payload.binding, signal, check);
}

export async function openCommittedMcpApp(options: AppAuthority & {
  readApp: ReturnType<typeof createMcpRuntime>['readApp'];
}) {
  const { harness, readApp, source, signal, assertSource } = options;
  const check = () => { signal.throwIfAborted(); assertSource(); };
  const context = withAbortSignal(signal, options.context);
  const payload = await readCommittedMcpApp(harness, source, context, check);
  if (!payload) return;
  const { resource, assertCurrent, generation } = await readApp(payload.binding, signal, check);
  // Read the current retained receipt again before returning any HTML or
  // private view data. The entry and exact nested result are immutable.
  const current = await readCommittedMcpApp(harness, { ...source, binding: payload.binding }, context, assertCurrent);
  if (!current) return;
  return { resource, generation, arguments: current.args, result: current.result };
}
