import type { JsonValue } from "@earendil-works/chord/json";
import { defineTool, type ToolRegistration } from "@earendil-works/pi-durable";
import { InternalToolsSchema } from "../../src/extensions/internal-tools.js";
import { getToolCapability, getToolsetsForTool } from "../../src/extensions/tool-capabilities.js";
import type { HostConversationRuntime } from "./host-runtime.js";

type Declaration = Pick<ToolRegistration, "name" | "description" | "parameters" | "replay">;

/** Discover the tools actually offered to the model by the SDK for this turn. */
export function createHostListToolsTool(options: {
  assertOwner(): void;
  runtime(): Pick<HostConversationRuntime, "captureToolSource" | "assertCapturedSourceCurrent">;
}) {
  return defineTool<typeof InternalToolsSchema>({
    name: "list_tools", description: "Discover the tools offered to the model in this turn, with capability summaries and optional schemas.",
    parameters: InternalToolsSchema, callers: ["model"], replay: "safe", executionMode: "sequential",
    async execute(args, api, context) {
      options.assertOwner(); context.abortSignal?.throwIfAborted();
      const runtime = options.runtime();
      const captured = await runtime.captureToolSource(api.conversationId, api.taskId, api.callId);
      const check = () => { options.assertOwner(); context.abortSignal?.throwIfAborted(); runtime.assertCapturedSourceCurrent(captured.inputs); };
      check();
      const agent = await api.agent(context);
      check();
      const query = args.query?.trim().toLowerCase() || "";
      const intent = args.intent?.trim().toLowerCase().split(/\s+/).filter(Boolean) ?? [];
      const limit = Math.max(1, Math.min(args.limit ?? 100, 100));
      const registrations = agent.tools.map((tool: Declaration) => {
        const searchable = `${tool.name} ${tool.description}`.toLowerCase();
        return { tool, matches: !query || searchable.includes(query), score: intent.filter(word => searchable.includes(word)).length };
      }).filter(entry => entry.matches && (!intent.length || entry.score > 0)).sort((a, b) => b.score - a.score).map(entry => entry.tool);
      const entries = registrations.slice(0, limit).map(tool => {
        const capability = getToolCapability(tool.name);
        return { name: tool.name, description: tool.description, kind: capability.kind, weight: capability.weight,
          toolsets: getToolsetsForTool(tool.name), replay: tool.replay ?? "unsafe",
          ...(args.include_parameters ? { parameters: tool.parameters as JsonValue } : {}) };
      });
      check();
      const lines = entries.map(tool => `• ${tool.name} — ${tool.description} [${tool.kind}, ${tool.weight}]${tool.toolsets.length ? ` {${tool.toolsets.join(", ")}}` : ""}`);
      return { output: [{ type: "text" as const, text: lines.length ? `Available tools: ${entries.length} of ${registrations.length}.\n${lines.join("\n")}` : "No tools found." }],
        details: { total: registrations.length, count: entries.length, ...(query ? { query: args.query!.trim() } : {}), ...(intent.length ? { intent: args.intent!.trim() } : {}), tools: entries } };
    },
  });
}
