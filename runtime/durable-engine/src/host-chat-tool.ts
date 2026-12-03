import type { Database } from "bun:sqlite";
import { createHash } from "node:crypto";
import { defineTool, type ToolExecutionResult } from "@earendil-works/pi-durable";
import { Type } from "typebox";
import { readAccessConfig } from "../../src/core/config-access.js";
import { localChatAddressFromSelector, parseChatAddress } from "../../src/extensions/chat-address.js";
import { sendViaChatTransport } from "../../src/extensions/chat-transport-registry.js";
import type { HostConversationRuntime } from "./host-runtime.js";

export const nativeChatInstructions = `## Cross-session chat
When chat is offered, use it for text hand-offs to local web sessions. Prefer target_agent_name with @alias. Use mode='steer' for blocking coordination and 'queue' for non-urgent follow-ups. A queued receipt is not a reply. Do not retry an uncertain send or substitute a timeline-only post.`;

const schema = Type.Object({
  action: Type.Optional(Type.Union([Type.Literal("send"), Type.Literal("directory")])),
  target_agent_name: Type.Optional(Type.String({ maxLength: 512, description: "Preferred local @alias." })),
  target_address: Type.Optional(Type.String({ maxLength: 512, description: "Explicit local @alias; remote delivery belongs to remote_peer when offered." })),
  target_chat_jid: Type.Optional(Type.String({ maxLength: 512, description: "Exact local web chat JID when no alias is available." })),
  content: Type.Optional(Type.String({ maxLength: 16000, description: "Text to deliver. File relay is not supported by this native tool." })),
  mode: Type.Optional(Type.Union([Type.Literal("auto"), Type.Literal("queue"), Type.Literal("steer")])),
}, { additionalProperties: false });

const text = (value: string) => [{ type: "text" as const, text: value }];
const failure = (value: string) => ({ output: text(value), isError: true as const });

/** A local text hand-off through the existing accepted-source route. Never replay an unsafe call. */
export function createHostChatTool(options: {
  root: Database;
  assertOwner(): void;
  runtime(): Pick<HostConversationRuntime, "captureToolSource" | "assertCapturedSourceCurrent">;
}) {
  return defineTool<typeof schema>({
    name: "chat", description: "List local web sessions or send a text hand-off to another session. The sender is derived from the accepted turn.",
    parameters: schema, callers: ["model"], replay: "unsafe", executionMode: "sequential",
    async execute(args, api, context): Promise<ToolExecutionResult> {
      const checkAccess = () => {
        options.assertOwner(); context.abortSignal?.throwIfAborted();
        if (readAccessConfig().mode !== "single-user") throw Error("Native chat requires single-user authority");
      };
      checkAccess();
      const runtime = options.runtime();
      const captured = await runtime.captureToolSource(api.conversationId, api.taskId, api.callId);
      const primary = captured.inputs.find(input => input.sourceSeq === captured.operation.primarySourceSeq);
      const native = captured.native;
      const chat = captured.operation.chatJid;
      if (!primary || !native || captured.delegateModel || !chat.startsWith("web:") ||
          captured.inputs.some(input => input.chatJid !== chat || input.branchId !== primary.branchId))
        throw Error("Foreground web chat source required");
      const check = () => {
        checkAccess(); native.assertCurrent(); runtime.assertCapturedSourceCurrent(captured.inputs);
      };
      check();
      if (args.action === "directory") {
        const entries = options.root.query<{ address: string; chat_jid: string }, [string]>(`SELECT '@'||agent_name AS address, chat_jid FROM chat_branches
          WHERE chat_jid LIKE 'web:%' AND chat_jid<>? AND handle_owner_id='' AND archived_at IS NULL AND agent_name<>'' ORDER BY agent_name LIMIT 51`).all(chat);
        const truncated = entries.length > 50;
        if (truncated) entries.pop();
        check();
        return { output: text(entries.length ? entries.map(entry => `${entry.address} (${entry.chat_jid})`).join("\n") : "No other local web sessions found."), details: { entries, truncated } };
      }
      const targetAddress = args.target_address?.trim() || "";
      const targetChatJid = args.target_chat_jid?.trim() || "";
      const targetAgentName = args.target_agent_name?.trim().replace(/^@+/, "") || "";
      if (Number(!!targetAddress) + Number(!!targetChatJid) + Number(!!targetAgentName) !== 1)
        return failure("Provide exactly one target: target_agent_name, target_address, or target_chat_jid.");
      const content = args.content?.trim() || "";
      if (!content) return failure("Provide the text to send.");
      const address = targetAddress ? parseChatAddress(targetAddress) : localChatAddressFromSelector({ targetChatJid, targetAgentName });
      if (address.kind !== "local" || (address.targetKind === "chat" && !address.target.startsWith("web:")))
        return failure("Native chat only sends to local web sessions.");
      const invocation = createHash("sha256").update(JSON.stringify([primary.incarnation, api.conversationId, api.taskId, api.callId])).digest("hex");
      const result = await sendViaChatTransport({ source_chat_jid: chat, address, content, mode: args.mode || "steer",
        signal: context.abortSignal, assertSourceCurrent: check, nativeRelayId: `native-chat:${invocation}` }, { annotate: false });
      check();
      if (result.status === "placement_unconfirmed")
        return { ...failure("The target input was saved, but SDK placement is unconfirmed. Do not resend."), details: { accepted: true, thread_id: result.thread_id ?? null } };
      if (result.relayed !== true || !result.target_chat_jid || !Number.isSafeInteger(result.submission_id) || Number(result.submission_id) <= 0)
        return failure("Target placement could not be confirmed. Do not resend this hand-off automatically.");
      const target = result.target_agent_name ? `@${result.target_agent_name} (${result.target_chat_jid})` : result.target_chat_jid;
      return { output: text(result.queued === "followup" ? `Relayed to ${target} and queued as a follow-up.` : result.queued === "steer" ? `Relayed to ${target} as steering input.` : `Relayed to ${target}.`),
        details: { relayed: true, source_chat_jid: chat, target_chat_jid: result.target_chat_jid, submission_id: Number(result.submission_id), ...(result.queued ? { queued: result.queued } : {}) } };
    },
  });
}
