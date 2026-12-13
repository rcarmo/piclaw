import type Database from "bun:sqlite";
import { readNativeDelegateProgress, formatNativeDelegateProgress } from "../../../agent-pool/delegate-progress.js";
import { createToolTitleTracker } from "./agent-utils.js";
import type { ToolCallSummaryResolver } from "../../../tool-call-summary.js";
import { optimizerFactContextKind, optimizerOperationKind } from "./optimizer-activity.js";

/** Count LF-delimited lines without allocating every substring in the output. */
function countOutputLines(text: string): number {
  let lines = 1;
  for (let at = text.indexOf("\n"); at !== -1; at = text.indexOf("\n", at + 1)) lines++;
  return lines;
}

/** Projection of the public pi-durable conversation watch onto existing web events. */
export interface NativeTurnViewChannel {
  publishInput?(sourceId:string):void;
  broadcastEvent(event: string, data: Record<string, unknown>): void;
  updateAgentStatus?(chat: string, data: Record<string, unknown>): void;
  updateThoughtBuffer?(turn: string, text: string, lines: number): void;
  updateDraftBuffer?(turn: string, text: string, lines: number): void;
}
export function createNativeTurnView(database: Database, channel: NativeTurnViewChannel, chat: string) {
  let runId: number | undefined, base: Record<string, unknown> | undefined;
  let thought = "", draft = "";
  let operationId = "", lastTool: Record<string, unknown> | undefined;
  const tools = new Map<string, { signature: string; output: string; payload: Record<string, unknown> }>();
  const delegates = new Map<string, ReturnType<typeof readNativeDelegateProgress>>();
  const titles = createToolTitleTracker();
  let queuedIds=new Set<number>();
  let lastStatus = "", queued = 0, entryFrontier: number | undefined, lastPrimary="";
  let activityFrontier = 0, optimizerFrontier = 0;
  const status = (data: Record<string, unknown>) => {
    const payload = { chat_jid: chat, source: "durable_runtime", sdk_observation: true, queued_count: queued,
      state: "active", ...base, ...data, ...(activityFrontier ? { activity_entry: activityFrontier } : {}),
      ...(optimizerFrontier ? { optimizer_activity_entry: optimizerFrontier } : {}) };
    const signature = JSON.stringify(payload);
    if (signature === lastStatus) return;
    lastStatus = signature;
    channel.updateAgentStatus?.(chat, payload);
    channel.broadcastEvent("agent_status", payload);
  };
  function panel(kind: "thought" | "draft", text: string) {
    const previous = kind === "thought" ? thought : draft;
    if (text === previous || !base) return;
    const lines = text ? countOutputLines(text) : 0;
    const turn = base.turn_id as string;
    if (kind === "thought") { thought = text; channel.updateThoughtBuffer?.(turn, text, lines); }
    else { draft = text; channel.updateDraftBuffer?.(turn, text, lines); }
    const preview = text.split(/\r\n?|\n/, 8).join("\n");
    channel.broadcastEvent(`agent_${kind}`, { ...base, text: preview, total_lines: lines, ...(kind === "draft" ? { kind: "draft", mode: "replace" } : {}) });
    const append = previous.length > 0 && text.startsWith(previous);
    channel.broadcastEvent(`agent_${kind}_delta`, { ...base, delta: append ? text.slice(previous.length) : text, reset: !append, ...(!append ? { text } : {}) });
  }
  return (view: any, startedAt?: number, summaries?: ToolCallSummaryResolver) => {
    const entries=view.entries??[];
    for(const entry of entries){
      if(entryFrontier!==undefined&&entry.id>entryFrontier&&entry.kind==="host.accepted"&&entry.conversationId===view.conversation?.id&&entry.data?.chatJid===chat&&typeof entry.data.sourceId==="string")channel.publishInput?.(entry.data.sourceId);
    }
    entryFrontier=entries.reduce((latest:number,entry:any)=>Math.max(latest,entry.id),entryFrontier??0);
    const live = view.docs["pi.live"] ?? {};
    const inbox=(view.docs["pi.inbox"]?.items??[]).filter((item:any)=>item.mode!=="write");
    const nextQueuedIds=new Set<number>(inbox.map((item:any)=>item.id));
    for (const item of inbox) {
      const source = item.entry?.data;
      if (queuedIds.has(item.id) || item.entry?.kind !== 'host.accepted' || source?.chatJid !== chat
        || source.conversationId !== view.conversation?.id || typeof source.sourceId !== 'string') continue;
      // Inbox text is the model input and can include private renderer metadata.
      // Use only the committed user text. The watch does not acknowledge the HTTP handoff.
      const row = database.query('SELECT rowid,content FROM messages WHERE chat_jid=? AND id=? AND is_bot_message=0')
        .get(chat, source.sourceId) as { rowid: number; content: string | null } | null;
      if (row && typeof row.content === 'string') channel.broadcastEvent('agent_followup_queued', {
        chat_jid: chat, row_id: item.id, source_row_id: row.rowid, mode: item.mode, content: row.content, source: 'native_sdk',
      });
    }
    for(const id of queuedIds)if(!nextQueuedIds.has(id))channel.broadcastEvent("agent_followup_consumed",{chat_jid:chat,row_id:id});
    queuedIds=nextQueuedIds;queued=inbox.length;
    if (!live.run) {
      runId = undefined; operationId = ""; activityFrontier = optimizerFrontier = 0; titles.clear();
      // The buffer store owns expand/readback. This projection has no further
      // use for the previous turn's full strings, signatures or tool payloads.
      thought = draft = "";
      lastTool = undefined; tools.clear(); delegates.clear();
      if (live.compactions?.length) {
        base = undefined;
        status({ type: "intent", state: "active", title: "Compacting context", phase: "compaction", intent_key: "compaction",
          task_id: live.compactions[0].taskId, active_tools: [], active_tool_count: 0 });
      } else status({ type: "done", state: "idle", title: "Idle", active_tools: [], active_tool_count: 0 });
      return;
    }
    if (runId !== live.run.taskId) {
      const input = database.query(`SELECT b.operation_id,b.source_id,m.rowid,m.thread_id FROM piclaw_durable_bindings_v1 b
        LEFT JOIN messages m ON m.id=b.source_id AND m.chat_jid=b.chat_jid
        WHERE b.chat_jid=? AND b.conversation_id=? AND
          (b.submission_id IN (SELECT value FROM json_each(?)) OR EXISTS (
            SELECT 1 FROM piclaw_durable_intent_bindings_v1 i WHERE i.operation_id=b.operation_id
              AND i.chat_jid=b.chat_jid AND i.conversation_id=b.conversation_id
              AND i.submission_id IN (SELECT value FROM json_each(?)))) LIMIT 1`)
        .get(chat, view.conversation.id, JSON.stringify(live.run.inputs), JSON.stringify(live.run.inputs)) as { operation_id: string; source_id:string; rowid: number | null; thread_id: number | null } | null;
      if (!input) return;
      if(lastPrimary!==input.source_id){channel.publishInput?.(input.source_id);lastPrimary=input.source_id;}
      runId = live.run.taskId;
      // The SDK hands off the task id between tool rounds, even if the watch
      // skips straight from the old partial to the next task. Retain the prior
      // buffers on that hand-off so panel() can replace or explicitly clear them.
      if (operationId !== input.operation_id) {
        thought = draft = "";
        activityFrontier = optimizerFrontier = 0;
      }
      operationId = input.operation_id; lastTool = undefined;
      base = { chat_jid: chat, agent_id: "default", task_id: live.run.taskId, turn_id: input.rowid ? `durable:${input.rowid}` : `durable-operation:${input.operation_id}`,
        thread_id: input.thread_id ?? input.rowid,
        operation_id: input.operation_id.startsWith("native-message:") ? `sdk-run:${view.conversation.id}:${live.run.inputs[0]}` : input.operation_id,
        source: "durable_runtime", ...(startedAt !== undefined ? { started_at: new Date(startedAt).toISOString() } : {}) };
      lastStatus = ""; tools.clear(); delegates.clear(); titles.clear();
      status({ type: "thinking", title: "Thinking...", phase: "thinking" });
    }
    const message = live.generation?.message;
    const model = view.docs["pi.agent"]?.model;
    if (base && (model || message)) base = { ...base, provider: message?.provider ?? model?.provider, model: message?.model ?? model?.modelId };
    // A watch can coalesce a whole generation or tool round. Committed public
    // entries are authoritative for completed text/results; partials are not a ledger.
    const first = view.entries.findIndex((entry: any) => entry.kind === "host.accepted" && entry.data?.operationId === operationId);
    const runEntries = first >= 0 ? view.entries.slice(first) : view.entries.filter((entry: any) => entry.byTaskId >= live.run.taskId);
    const previousActivityFrontier = activityFrontier, previousOptimizerFrontier = optimizerFrontier;
    for (const entry of runEntries) {
      if ((entry.kind === "pi.assistant" || entry.kind === "pi.tool-result") && Number.isSafeInteger(entry.id)) {
        activityFrontier = Math.max(activityFrontier, entry.id);
      }
      if (entry.kind === optimizerOperationKind || entry.kind === optimizerFactContextKind) optimizerFrontier = Math.max(optimizerFrontier, entry.id);
    }
    const messages = runEntries.flatMap((entry: any) => entry.model ?? []);
    const textFor = (item: any, kind: string) => (item?.content ?? []).filter((block: any) => block.type === kind).map((block: any) => block[kind === "thinking" ? "thinking" : "text"] ?? "").join(kind === "thinking" ? "\n" : "");
    const partialDraft = textFor(message, "text");
    // Working owns committed thinking and commentary in entry order. The
    // live buffers own only the current generation; reset them on commit or retry.
    panel("thought", textFor(message, "thinking"));
    panel("draft", partialDraft);
    const calls = new Map(messages.flatMap((item: any) => item.content ?? []).filter((block: any) => block.type === "toolCall").map((block: any) => [block.id, block]));
    const results = messages.filter((item: any) => item.role === "toolResult");
    const resultText = (result: any) => (result?.content ?? []).filter((block: any) => block.type === "text").map((block: any) => block.text).join("\n");
    // Historical completions precede current slots. Appending old results after
    // live tools can replace a new running notification with the first result.
    const byCallId = new Map<string, any>();
    for (const result of results) byCallId.set(result.toolCallId, { callId: result.toolCallId, name: result.toolName, status: "done", output: resultText(result) });
    for (const slot of [...(live.tools ?? []), ...(live.nestedTools ?? [])]) byCallId.set(slot.callId, slot);
    const slots = [...byCallId.values()].sort((a, b) => Number(a.status !== "done") - Number(b.status !== "done"));
    const delegateIds = [...calls.values()].filter((call: any) => call.name === "delegate").map((call: any) => call.id);
    for (const slot of slots) {
      if (slot.name !== "delegate") continue;
      const result = results.find((item: any) => item.toolCallId === slot.callId);
      // Result details survive coalesced watches/reconnect; the per-turn cache
      // retains completed siblings when their live slot disappears.
      const progress = readNativeDelegateProgress(slot.details ?? result?.details) ?? delegates.get(slot.callId);
      if (!progress || (!delegates.has(slot.callId) && delegates.size >= 32)) continue;
      delegates.set(slot.callId, { ...progress,
        ...(slot.status === "done" ? { phase: result?.isError ? "failed" as const : "done" as const } : {}) });
    }
    for (const id of delegates.keys()) if (!delegateIds.includes(id)) delegateIds.push(id);
    const delegateProgress = [...delegates].flatMap(([id, progress]) => progress ? [{ tool_call_id: id, ...progress }] : [])
      .sort((a, b) => delegateIds.indexOf(a.tool_call_id) - delegateIds.indexOf(b.tool_call_id));
    const delegatesActive = slots.some((slot: any) => slot.name === "delegate" && slot.status !== "done");
    const delegateOutput = delegateProgress.map(progress => formatNativeDelegateProgress(progress, delegateIds.indexOf(progress.tool_call_id) + 1, delegateIds.length)).join("\n\n");
    const activeTools = slots.filter((slot: any) => slot.status !== "done").map((slot: any) => ({
      tool_call_id: slot.callId, tool_name: slot.name, title: titles.remember(slot.callId, slot.name, slot.arguments ?? (calls.get(slot.callId) as any)?.arguments, summaries), status: slot.status,
      ...(slot.arguments ? { tool_args: slot.arguments } : {}),
      ...(slot.output ? { output_preview: slot.output.slice(-4000), output_preview_lines: countOutputLines(slot.output) } : {}),
    }));
    let currentTool: Record<string, unknown> | undefined;
    for (const slot of slots) {
      const result = results.find((item: any) => item.toolCallId === slot.callId);
      // Progress is display-only. Preserve real tool output and expose each
      // independent child in the existing expandable Output pane, not Draft.
      const output = [slot.output || resultText(result), slot.name === "delegate" || delegatesActive ? delegateOutput : ""].filter(Boolean).join("\n\n");
      const call: any = calls.get(slot.callId);
      const args = slot.arguments ?? call?.arguments;
      // Diagnostics and live/committed slot shape changes are not UI activity.
      const signature = JSON.stringify([slot.name, slot.status, args]);
      const previous = tools.get(slot.callId);
      // Compare the actual string; serialising the entire output on each frame
      // allocates another full copy even when the displayed tail did not move.
      if (previous?.signature === signature && previous.output === output) { currentTool = previous.payload; continue; }
      currentTool = { type: output || slot.status === "done" ? "tool_status" : "tool_call", title: titles.remember(slot.callId, slot.name, args, summaries), tool_call_id: slot.callId, tool_name: slot.name,
        tool_args: args, status: slot.status, active_tools: activeTools, active_tool_count: activeTools.length, last_event_at: new Date().toISOString(),
        ...(delegateProgress.length ? { delegate_progress: delegateProgress } : {}),
        ...(output ? { output_preview: output.slice(-16000), output_preview_lines: countOutputLines(output) } : {}) };
      tools.set(slot.callId, { signature, output, payload: currentTool });
      status(currentTool);
    }
    if (currentTool) lastTool = { ...currentTool, active_tools: activeTools, active_tool_count: activeTools.length };
    const retry = live.generation?.retry;
    if (retry) {
      const at = typeof retry.at === "number" && Number.isFinite(retry.at) && Math.abs(retry.at) <= 8.64e15 ? new Date(retry.at).toISOString() : undefined;
      const attempt = Number.isSafeInteger(live.generation.attempt) && live.generation.attempt > 0 ? live.generation.attempt : undefined;
      // Use the existing intent/countdown panel, preserving the last tool's
      // Output data. Never forward the SDK's free-form provider error here.
      status({ ...lastTool, type: "intent", title: "Retrying model request" + (attempt ? " (retry " + attempt + ")" : ""), phase: "retry",
        ...(at ? { retry_at: at } : {}), active_tools: activeTools, active_tool_count: activeTools.length });
    } else if (activeTools.length && lastTool) status(lastTool);
    else if (!activeTools.length && live.generation) {
      // Retain the last tool and its output while the model resumes. A phase
      // update must not erase the Output pane or a fast tool's feedback.
      status(lastTool ? { ...lastTool, active_tools: [], active_tool_count: 0, last_activity: true, phase: partialDraft ? "drafting" : "thinking" }
        : { type: "thinking", title: partialDraft ? "Writing response..." : "Thinking...", phase: partialDraft ? "drafting" : "thinking", active_tools: [], active_tool_count: 0 });
    } else if (currentTool && lastTool) status(lastTool);
    else if (activityFrontier !== previousActivityFrontier || optimizerFrontier !== previousOptimizerFrontier) status({ type: 'thinking', title: 'Thinking...', phase: 'thinking', active_tools: [], active_tool_count: 0 });
  };
}
