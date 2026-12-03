import type { ToolRegistration } from "@earendil-works/pi-durable";
import type { JsonValue } from "@earendil-works/chord/json";
import { WorkspaceSearchSchema } from "../../src/extensions/workspace-search.js";
import { searchWorkspace } from "../../src/workspace-search.js";
import { withWorkspaceIndexAuthority } from "../../src/core/workspace-index-access.js";
import type { HostConversationRuntime } from "./host-runtime.js";
import { readAccessConfig } from "../../src/core/config-access.js";
import { MessagesSchema, runMessagesTool } from "../../src/extensions/messages-crud.js";

/** Existing read operations, restricted to the exact accepted foreground chat. */
export function readForegroundMessages(options: {
  assertOwner(): void;
  runtime(): Pick<HostConversationRuntime, "captureToolSource" | "assertCapturedSourceCurrent">;
}): ToolRegistration<typeof MessagesSchema>["execute"] {
  return async (args, api, context) => {
    const check = () => {
      options.assertOwner(); context.abortSignal?.throwIfAborted();
      if (readAccessConfig().mode !== "single-user") throw Error("Foreground message access unavailable");
    };
    check();
    const runtime = options.runtime();
    const source = await runtime.captureToolSource(api.conversationId, api.taskId, api.callId);
    check(); runtime.assertCapturedSourceCurrent(source.inputs); source.native?.assertCurrent();
    const chat = source.operation.chatJid;
    if (!source.native || source.delegateModel || !chat.startsWith("web:") || !source.inputs.length || source.inputs.some(input => input.chatJid !== chat))
      throw Error("Foreground web source required");
    if (!["search", "get", "grep", "extract", "diff"].includes(args.action ?? "search") || (args.chat_jid !== undefined && args.chat_jid !== chat))
      return { isError: true, output: [{ type: "text", text: "Foreground messages supports read-only access to the current chat." }] };
    const result = runMessagesTool({ ...args, chat_jid: chat }, chat);
    check(); runtime.assertCapturedSourceCurrent(source.inputs); source.native.assertCurrent();
    return { output: result.content, details: result.details as JsonValue, isError: result.isError };
  };
}

/** Foreground pi-durable search; no Dream source is borrowed or assumed. */
export function searchForegroundWorkspace(options: {
  assertOwner(): void;
  runtime(): Pick<HostConversationRuntime, "captureToolSource" | "assertCapturedSourceCurrent">;
}): ToolRegistration<typeof WorkspaceSearchSchema>["execute"] {
  return async (args, api, context) => {
    const checkAccess = () => {
      options.assertOwner(); context.abortSignal?.throwIfAborted();
      if (readAccessConfig().mode !== "single-user") throw Error("Workspace search requires single-user access");
    };
    checkAccess();
    const runtime = options.runtime();
    const source = await runtime.captureToolSource(api.conversationId, api.taskId, api.callId);
    const native = source.native;
    if (!native || source.delegateModel || !source.inputs.length) throw Error("Foreground workspace search source required");
    const check = () => { checkAccess(); runtime.assertCapturedSourceCurrent(source.inputs); native.assertCurrent(); };
    check();
    if (args.refresh || args.max_kb !== undefined) return { output: [{ type: "text", text: "Foreground workspace search uses the configured index bounds and does not accept a forced refresh." }], isError: true };
    const result = await withWorkspaceIndexAuthority(check, () => searchWorkspace({
      query: args.query, scope: args.scope, limit: args.limit, offset: args.offset,
    }, { refreshStaleInline: true }));
    check();
    if (result.error) return { output: [{ type: "text", text: result.error }], details: { count: 0, results: [] }, isError: true };
    const lines = result.rows.map(row => `• ${row.path} — ${row.snippet}`);
    const text = lines.length ? `Found ${result.rows.length} file${result.rows.length === 1 ? "" : "s"} (limit ${result.limit}, offset ${result.offset}).\n${lines.join("\n")}` : "No matching workspace files found.";
    return { output: [{ type: "text", text }], details: { count: result.rows.length, results: result.rows } as JsonValue };
  };
}
