import { defineDocFamily, defineEntry, NestedCallDoc, ToolTask, type ConversationId, type EntryId, type Harness, type JsonObject, type NestedToolExecutionResult, type TaskId, type ToolExecutionApi } from '@earendil-works/pi-durable';
import type { Context } from '@earendil-works/chord/context';
import { optionalMcpReceipt } from './codemode.ts';
import { isMcpAppResourceUri } from './app-declaration.ts';

const MAX_APP_PAYLOAD_BYTES = 64 * 1024;
type AppBinding = { connectionId: string; revision: number; accessEpoch: string; tool: string; uri: string };
type AppPayload = { binding: AppBinding; args: JsonObject; result: JsonObject; taskId: TaskId; callId: string };
const StagedApp = defineDocFamily({
  kind: 'piclaw.mcp-app-stage', version: 1, scope: 'task', family: true, checkpointWhen: () => false,
  initial: (_seed: null): { payload: AppPayload | null; entryId: EntryId | null } => ({ payload: null, entryId: null }),
});
const AppPayloads = defineDocFamily({
  kind: 'piclaw.mcp-app-private', version: 1, scope: 'conversation', family: true,
  history: 'latest', fork: 'initial', checkpointWhen: () => false,
  initial: (_seed: null): { payload: AppPayload | null } => ({ payload: null }),
});
const AppReceipt = defineEntry<{ key: string; taskId: TaskId }>('piclaw.mcp-app-receipt');

/** A child stages private data under its parent's exact call key. The parent
 * may publish it only after the SDK commits a successful nested result. */
export async function stageMcpAppPayload(api: ToolExecutionApi, context: Context, binding: AppBinding, args: JsonObject, result: JsonObject) {
  if (!isMcpAppResourceUri(binding.uri)) return;
  const payload = { binding, args, result, taskId: api.taskId, callId: api.callId };
  if (Buffer.byteLength(JSON.stringify(payload)) > MAX_APP_PAYLOAD_BYTES) return;
  return optionalMcpReceipt(context, () => api.commit(async tx => {
    const task = await tx.task(api.taskId);
    if (task?.kind !== ToolTask.definition.name || task.conversationId !== api.conversationId ||
        !task.input || typeof task.input !== 'object' || Array.isArray(task.input) || task.input.kind !== 'nested' ||
        typeof task.input.parent !== 'number' || typeof task.input.key !== 'string') return;
    const slot = await tx.doc(StagedApp, task.input.parent as TaskId, task.input.key, null);
    if (slot.payload !== null) throw Error('MCP App payload already staged');
    slot.payload = payload;
    return api.taskId;
  }, context));
}

/** Never convert a staged payload, error, or synthetic tool result into an
 * app reference. The SDK's committed nested slot is the execution proof. */
export async function publishMcpAppReceipt(api: ToolExecutionApi, key: string, result: NestedToolExecutionResult, context: Context) {
  const details = result.details;
  if (result.isError || !details || typeof details !== 'object' || Array.isArray(details) || details.mcpAppTaskId !== result.taskId) return;
  return optionalMcpReceipt(context, () => api.commit(async tx => {
    const nested = await tx.doc(NestedCallDoc, api.taskId, key, null);
    const committed = nested.result?.details;
    if (nested.taskId !== result.taskId || !nested.result || nested.result.isError ||
        !committed || typeof committed !== 'object' || Array.isArray(committed) || committed.mcpAppTaskId !== result.taskId) return;
    const stage = await tx.doc(StagedApp, api.taskId, key, null);
    if (stage.entryId !== null) return stage.entryId;
    if (stage.payload?.taskId !== result.taskId) return;
    const data = await tx.doc(AppPayloads, api.conversationId, String(result.taskId), null);
    data.payload = stage.payload;
    const entry = await tx.appendEntry(AppReceipt, api.conversationId, { data: { key, taskId: result.taskId } });
    stage.entryId = entry.id;
    stage.payload = null;
    return entry.id;
  }, context));
}

/** Internal reader, not an HTTP endpoint. The caller must additionally prove
 * current browser/chat/branch ownership and revalidate the server and credentials. */
export async function readCommittedMcpApp(harness: Harness, request: {
  conversationId: ConversationId; parentTaskId: TaskId; key: string; taskId: TaskId; entryId: EntryId; binding: AppBinding;
}, context: Context, assertCurrent: () => void) {
  assertCurrent();
  const entry = await harness.commit(tx => tx.entry(AppReceipt, request.entryId), context);
  assertCurrent();
  if (!entry || entry.conversationId !== request.conversationId || entry.byTaskId !== request.parentTaskId ||
      entry.data.key !== request.key || entry.data.taskId !== request.taskId) return;
  const staged = (await harness.snapshot(AppPayloads, request.conversationId, String(request.taskId), context))?.payload;
  assertCurrent();
  if (!staged || staged.taskId !== request.taskId || staged.binding.connectionId !== request.binding.connectionId || staged.binding.revision !== request.binding.revision ||
      staged.binding.accessEpoch !== request.binding.accessEpoch || staged.binding.tool !== request.binding.tool || staged.binding.uri !== request.binding.uri) return;
  return staged;
}
