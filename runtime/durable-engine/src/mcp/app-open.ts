import { withAbortSignal, type Context } from '@earendil-works/chord/context';
import type { ConversationId, Harness } from '@earendil-works/pi-durable';
import { readCommittedMcpApp, type AppReceiptSource } from './app-receipt.ts';
import type { createMcpRuntime } from './runtime.ts';
import { readRunningMcpAppTask, resolveLiveMcpAppTarget, type LiveMcpAppTask } from './app-live-task.ts';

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

/** Internal live-view fetch. Resolve the binding from the active invocation,
 * not an alias that might now name a tool under a different publication. */
export async function openRunningMcpApp(options: Omit<AppAuthority, 'source'> & {
  target: LiveMcpAppTask;
  captureRunningApp: ReturnType<typeof createMcpRuntime>['captureRunningApp'];
  readApp: ReturnType<typeof createMcpRuntime>['readApp'];
}) {
  const { harness, signal, assertSource, captureRunningApp, readApp } = options;
  const target = { ...options.target };
  const check = () => { signal.throwIfAborted(); assertSource(); };
  const context = withAbortSignal(signal, options.context);
  const call = await readRunningMcpAppTask(harness, target, context, check);
  if (!call) return;
  const invocation = captureRunningApp({ ...target, callId: call.callId });
  if (!invocation) return;
  const current = () => { check(); invocation.assertCurrent(); };
  const { resource, assertCurrent, generation } = await readApp(invocation.binding, signal, current);
  const confirmed = await readRunningMcpAppTask(harness, target, context, assertCurrent);
  if (!confirmed || confirmed.callId !== call.callId) return;
  return { resource, generation, arguments: confirmed.arguments, attachment: {target,binding:invocation.binding,generation} };
}

/** Enumerate opaque handles for one already-authorised Code Mode step. */
export async function listRunningMcpApps(options: Omit<AppAuthority, 'source'> & {
  conversationId: ConversationId;
  parentCallId: string;
  authoriseParent(target: LiveMcpAppTask): Promise<() => void>;
  listRunningApps: ReturnType<typeof createMcpRuntime>['listRunningApps'];
  captureRunningApp: ReturnType<typeof createMcpRuntime>['captureRunningApp'];
}) {
  const { harness, signal, conversationId, parentCallId, assertSource, listRunningApps, captureRunningApp } = options;
  const context = withAbortSignal(signal, options.context);
  const check = () => { signal.throwIfAborted(); assertSource(); };
  const selections: string[] = [];
  check();
  for (const { handle, identity } of listRunningApps(conversationId)) {
    if (selections.length === 16) break;
    const target = await resolveLiveMcpAppTarget(harness, identity, parentCallId, context, check);
    if (!target) continue;
    const parent = await options.authoriseParent(target);
    check();parent();
    if (captureRunningApp(identity)) selections.push(handle);
  }
  check();
  return selections;
}

/** Open only an opaque, current selection belonging to the requested step. */
export async function openSelectedRunningMcpApp(options: Omit<AppAuthority, 'source'> & {
  conversationId: ConversationId;
  parentCallId: string;
  authoriseParent(target: LiveMcpAppTask): Promise<() => void>;
  handle: string;
  selectRunningApp: ReturnType<typeof createMcpRuntime>['selectRunningApp'];
  captureRunningApp: ReturnType<typeof createMcpRuntime>['captureRunningApp'];
  readApp: ReturnType<typeof createMcpRuntime>['readApp'];
}) {
  const { harness, signal, conversationId, parentCallId, handle, selectRunningApp, assertSource } = options;
  const context = withAbortSignal(signal, options.context);
  const check = () => { signal.throwIfAborted(); assertSource(); };
  check();
  const identity = selectRunningApp(conversationId, handle);
  if (!identity) return;
  const target = await resolveLiveMcpAppTarget(harness, identity, parentCallId, context, check);
  if (!target) return;
  const parent = await options.authoriseParent(target);
  return openRunningMcpApp({ ...options, target, assertSource() { check(); parent(); } });
}
