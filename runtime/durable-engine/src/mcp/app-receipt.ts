import { defineDoc, defineDocFamily, defineEntry, NestedCallDoc, ToolTask, type ConversationId, type EntryId, type Harness, type JsonObject, type NestedToolExecutionResult, type TaskId, type ToolExecutionApi } from '@earendil-works/pi-durable';
import type { Context } from '@earendil-works/chord/context';
import { optionalMcpReceipt } from './receipt-commit.ts';
import { isMcpAppResourceUri } from './app-declaration.ts';

const MAX_APP_PAYLOAD_BYTES = 64 * 1024;
const MAX_APP_RECEIPTS = 16;
const MAX_APP_AGE_MS = 60 * 60 * 1000;
export type AppBinding = { connectionId: string; revision: number; accessEpoch: string; tool: string; uri: string };
type AppPayload = { binding: AppBinding; args: JsonObject; result: JsonObject; taskId: TaskId; callId: string };
const StagedApp = defineDocFamily({
  kind: 'piclaw.mcp-app-stage', version: 1, scope: 'task', family: true, checkpointWhen: () => false,
  initial: (_seed: null): { payload: AppPayload | null; entryId: EntryId | null } => ({ payload: null, entryId: null }),
});
const AppPayloads = defineDoc({
  kind: 'piclaw.mcp-app-private', version: 1, scope: 'conversation',
  history: 'latest', fork: 'initial', checkpointWhen: () => true,
  initial: (): { items: { expiresAt: number; payload: AppPayload }[] } => ({ items: [] }),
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
    const data = await tx.doc(AppPayloads, api.conversationId);
    const now = api.now();
    const retained = data.items.filter(item => item.expiresAt > now).slice(-(MAX_APP_RECEIPTS - 1));
    data.items = [...retained, { expiresAt: now + MAX_APP_AGE_MS, payload: stage.payload }];
    const entry = await tx.appendEntry(AppReceipt, api.conversationId, { data: { key, taskId: result.taskId } });
    stage.entryId = entry.id;
    stage.payload = null;
    return entry.id;
  }, context));
}

/** Internal reader, not an HTTP endpoint. The caller must additionally prove
 * current browser/chat/branch ownership and revalidate the server and credentials. */
export type AppReceiptSource = {
  conversationId: ConversationId; parentTaskId: TaskId; key: string; taskId: TaskId; entryId: EntryId;
};

export async function readCommittedMcpApp(harness: Harness, request: AppReceiptSource & { binding?: AppBinding },
  context: Context, assertCurrent: () => void, now = Date.now) {
  assertCurrent();
  const entry = await harness.commit(tx => tx.entry(AppReceipt, request.entryId), context);
  assertCurrent();
  if (!entry || entry.conversationId !== request.conversationId || entry.byTaskId !== request.parentTaskId ||
      entry.data.key !== request.key || entry.data.taskId !== request.taskId) return;
  const stored = await harness.snapshot(AppPayloads, request.conversationId, context);
  assertCurrent();
  const staged = stored?.items.find(item => item.expiresAt > now() && item.payload.taskId === request.taskId)?.payload;
  if (!staged || staged.taskId !== request.taskId) return;
  const { binding } = request;
  if (binding && (staged.binding.connectionId !== binding.connectionId || staged.binding.revision !== binding.revision ||
      staged.binding.accessEpoch !== binding.accessEpoch || staged.binding.tool !== binding.tool || staged.binding.uri !== binding.uri)) return;
  return staged;
}
