import { AssistantEntry, ToolTask, type ConversationId, type EntryId, type Harness, type TaskId, type ToolTaskInput, type Tx } from '@earendil-works/pi-durable';
import type { Context } from '@earendil-works/chord/context';
import type { McpAppInvocation } from './app-live-bindings.ts';
import { readCommittedMcpApp, type AppBinding } from './app-receipt.ts';

/** Internal selection of a known nested invocation. The caller separately
 * proves the current browser/branch and that this registration owns the app. */
export type LiveMcpAppTask = {
  conversationId: ConversationId;
  parentTaskId: TaskId;
  parentCallId: string;
  taskId: TaskId;
  key: string;
  registeredTool: string;
};

async function exactTask(tx: Tx, target: LiveMcpAppTask) {
  const task = await tx.task(target.taskId);
  if (task?.kind !== ToolTask.definition.name || task.conversationId !== target.conversationId ||
      task.owner !== target.parentTaskId || task.background || task.restarts) return;
  const input = task.input as ToolTaskInput;
  if (input?.kind !== 'nested' || input.parent !== target.parentTaskId || input.parentCallId !== target.parentCallId ||
      input.key !== target.key || input.call?.name !== target.registeredTool) return;
  const parent = await tx.task(target.parentTaskId);
  if (parent?.kind !== ToolTask.definition.name || parent.conversationId !== target.conversationId || parent.background || parent.restarts) return;
  const parentInput = parent.input as ToolTaskInput;
  if (parentInput?.kind !== 'model' || parentInput.callId !== target.parentCallId || parentInput.unoffered) return;
  const entry = await tx.entry(AssistantEntry, parentInput.assistant);
  if (entry?.conversationId !== target.conversationId || !entry.model?.some(message => message.role === 'assistant' &&
    message.content.some(block => block.type === 'toolCall' && block.id === target.parentCallId && block.name === 'codemode'))) return;
  return { task, input, parent, assistantId: parentInput.assistant };
}

function isCurrent(matched: NonNullable<Awaited<ReturnType<typeof exactTask>>>) {
  const { task, parent } = matched;
  return !task.abortRequested && !parent.abortRequested && task.state.status === 'running' && parent.state.status === 'running';
}

/** Resolve an internal registry selection against the requested Code Mode step.
 * Public discovery never returns the identifiers in this resolved target. */
export async function resolveLiveMcpAppTarget(harness: Harness, identity: McpAppInvocation, parentCallId: string, context: Context, check: () => void) {
  check();
  const result = await harness.commit(async tx => {
    const task = await tx.task(identity.taskId);
    const input = task?.input as ToolTaskInput | undefined;
    if (input?.kind !== 'nested' || input.parentCallId !== parentCallId || input.call?.id !== identity.callId) return;
    const target = { ...identity, parentTaskId: input.parent, parentCallId, key: input.key };
    const matched = await exactTask(tx, target);
    if (matched && isCurrent(matched)) return target;
  }, context);
  check();
  return result;
}

/** Read the exact running SDK task and its parent on the same mutation line.
 * No task/doc creation, clocks, replay or cross-chat lookup. Never publish the
 * input as turn metadata; only the authorised view may receive it. */
export async function readRunningMcpAppTask(harness: Harness, target: LiveMcpAppTask, context: Context, check: () => void) {
  check();
  const result = await harness.commit(async tx => {
    const matched = await exactTask(tx, target);
    if (!matched || !isCurrent(matched)) return;
    const { call } = matched.input;
    if (Buffer.byteLength(JSON.stringify(call.arguments)) > 64 * 1024) return;
    return { callId: call.id, arguments: structuredClone(call.arguments) };
  }, context);
  check();
  return result;
}

/** Observe an already admitted attachment without starting or cancelling the
 * execution. Return only terminal status; the committed receipt owns output. */
export async function observeMcpAppTaskOutcome(harness: Harness, target: LiveMcpAppTask, context: Context, check: () => void) {
  const selected = { ...target };
  check();
  const exists = await harness.commit(async tx => !!await exactTask(tx, selected), context);
  check();
  if (!exists) return;
  await harness.waitForTask(selected.taskId, context);
  check();
  const outcome = await harness.commit(async tx => {
    const matched = await exactTask(tx, selected);
    if (matched?.task.state.status !== 'terminal') return;
    return matched.task.state.outcome.status;
  }, context);
  check();
  return outcome;
}

/** Poll an already admitted attachment. A running task's arguments are not
 * re-read and no resource is fetched. A successful terminal task is not enough
 * to release a result: its parent must commit the matching private receipt. */
export async function readLiveMcpAppOutcome(harness: Harness, target: LiveMcpAppTask, binding: AppBinding, context: Context, check: () => void) {
  check();
  const status = await harness.commit(async tx => {
    const matched = await exactTask(tx, target);
    if (!matched) return;
    const { task, parent, assistantId } = matched;
    if (task.state.status !== 'terminal') return { kind: 'pending' } as const;
    if (task.state.outcome.status === 'aborted') return { kind: 'cancelled' } as const;
    if (task.state.outcome.status !== 'completed') return;
    const entries = await tx.scanEntries({ conversationId: target.conversationId, minEntryId: assistantId, order: 'descending' }, 128);
    const entry = entries.items.find(item => {
      if (item.kind !== 'piclaw.mcp-app-receipt' || item.byTaskId !== target.parentTaskId) return false;
      const data = item.data as { key?: unknown; taskId?: unknown } | undefined;
      return data?.key === target.key && data.taskId === target.taskId;
    });
    if (entry) return { kind: 'committed', entryId: entry.id as EntryId } as const;
    if (parent.state.status === 'running' && !parent.abortRequested) return { kind: 'pending' } as const;
  }, context);
  check();
  if (!status || status.kind !== 'committed') return status;
  const receipt = await readCommittedMcpApp(harness, { ...target, binding, entryId: status.entryId }, context, check);
  if (receipt) return { kind: 'result', result: receipt.result } as const;
}
