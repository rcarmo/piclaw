import { ToolTask, type ConversationId, type Harness, type TaskId, type ToolTaskInput } from '@earendil-works/pi-durable';
import type { Context } from '@earendil-works/chord/context';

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

/** Read the exact running SDK task and its parent on the same mutation line.
 * No task/doc creation, clocks, replay or cross-chat lookup. Never publish the
 * input as turn metadata; only the authorised view may receive it. */
export async function readRunningMcpAppTask(harness: Harness, target: LiveMcpAppTask, context: Context, check: () => void) {
  check();
  const result = await harness.commit(async tx => {
    const task = await tx.task(target.taskId);
    if (task?.kind !== ToolTask.definition.name || task.conversationId !== target.conversationId ||
      task.owner !== target.parentTaskId || task.background || task.abortRequested || task.restarts || task.state.status !== 'running') return;
    const input = task.input as ToolTaskInput;
    if (input?.kind !== 'nested' || input.parent !== target.parentTaskId || input.parentCallId !== target.parentCallId ||
      input.key !== target.key || input.call?.name !== target.registeredTool) return;
    const parent = await tx.task(target.parentTaskId);
    if (parent?.kind !== ToolTask.definition.name || parent.conversationId !== target.conversationId || parent.background ||
      parent.abortRequested || parent.restarts || parent.state.status !== 'running') return;
    const parentInput = parent.input as ToolTaskInput;
    if (parentInput?.kind !== 'model' || parentInput.callId !== target.parentCallId || parentInput.unoffered) return;
    return { callId: input.call.id, arguments: structuredClone(input.call.arguments) };
  }, context);
  check();
  return result;
}
