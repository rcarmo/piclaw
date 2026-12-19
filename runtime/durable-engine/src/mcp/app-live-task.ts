import { AssistantEntry, ToolTask, type ConversationId, type Harness, type TaskId, type ToolTaskInput, type Tx } from '@earendil-works/pi-durable';
import type { Context } from '@earendil-works/chord/context';
import type { McpAppInvocation } from './app-live-bindings.ts';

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
  return { task, input, parent };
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
