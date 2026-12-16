/**
 * model-control – registers model and thinking level management tools
 * and appends tool-usage hints to the system prompt.
 *
 * Tools: list_models, set_model
 */
import type { ExtensionAPI, ExtensionContext, ExtensionFactory } from "@earendil-works/pi-coding-agent";
import type { Api, Model } from "@earendil-works/pi-ai";
import { MODEL_THINKING_LEVELS } from "@earendil-works/pi-ai/providers/model-schema";
import type { ThinkingLevel } from "@earendil-works/pi-agent-core";
import { Type } from "typebox";
import { findModel, parseModelInput } from "../utils/model-utils.js";
import { getScopedModelsOnly } from "../core/config.js";
import { getChatContext } from "../core/chat-context.js";
import { filterModelPickerModels } from "../utils/model-picker-scope.js";
import {
  formatThinkingLevelForDisplay,
  getAvailableThinkingLevelsForModel,
  resolveThinkingAlias,
} from "../agent-control/agent-control-helpers.js";
import { updateSessionModel } from "./session-status.js";

// ---------------------------------------------------------------------------
// Constants
// ---------------------------------------------------------------------------

const THINKING_LEVELS: readonly string[] = MODEL_THINKING_LEVELS;

const TOOL_HINT = [
  "You can manage your own model and thinking level.",
  "Use list_models to discover available models when needed.",
  'Use set_model({model:"provider/modelId", thinking_level:"high"}) to set either or both; omit both to inspect valid thinking levels.',
  "Do not ask the user to run /model or /thinking when you can switch yourself.",
].join("\n");

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function modelLabel(model: Model<Api> | null | undefined): string | null {
  if (!model?.provider || !model?.id) return null;
  return `${model.provider}/${model.id}`;
}

function getAvailableLevels(model: Model<Api> | undefined): ThinkingLevel[] {
  if (!model) return ["off"];
  return Array.from(new Set(
    getAvailableThinkingLevelsForModel(model)
      .map((level) => formatThinkingLevelForDisplay(level, model) as ThinkingLevel),
  ));
}

// Use the public session scope, intersected with freshly authenticated canonical models.
function resolveContextModelScope(ctx: ExtensionContext) {
  const patterns = ctx.scopedModels.map(entry => `${entry.model.provider}/${entry.model.id}`);
  const scopedModelsOnly = getScopedModelsOnly();
  const scoped = scopedModelsOnly && patterns.length > 0;
  const keys = new Set(patterns);
  const available = ctx.modelRegistry.getAvailable();
  return { models: scoped ? available.filter(model => keys.has(`${model.provider}/${model.id}`)) : available,
    scopedModelsOnly, scoped, patterns };
}

function clamp(value: number | undefined, fallback: number, min: number, max: number): number {
  const n = Number(value);
  return Number.isFinite(n) ? Math.min(Math.max(n, min), max) : fallback;
}


// ---------------------------------------------------------------------------
// Extension factory
// ---------------------------------------------------------------------------

/** Extension factory that registers model control tools (list/set). */
export const modelControl: ExtensionFactory = (pi: ExtensionAPI) => {
  pi.on("model_select", (event) => {
    const chat = getChatContext();
    if (!chat) return;
    updateSessionModel(chat.chatJid, modelLabel(event.model), pi.getThinkingLevel());
  });

  pi.on("thinking_level_select", (event, ctx) => {
    const chat = getChatContext();
    if (!chat) return;
    updateSessionModel(chat.chatJid, modelLabel(ctx.model), event.level);
  });

  // Inject tool-usage hint into system prompt
  pi.on("before_agent_start", async (event) => {
    return { systemPrompt: `${event.systemPrompt}\n\n${TOOL_HINT}` };
  });

  // -- list_models -----------------------------------------------------------
  pi.registerTool({
    name: "list_models",
    label: "list_models",
    description: "List available models in the registry.",
    promptSnippet: "list_models: discover available provider/model options before switching.",
    parameters: Type.Object({
      query: Type.Optional(Type.String({ description: "Filter by provider/modelId substring (case-insensitive)." })),
      limit: Type.Optional(Type.Integer({ description: "Max results (1-200).", minimum: 1, maximum: 200 })),
      offset: Type.Optional(Type.Integer({ description: "Offset for pagination.", minimum: 0 })),
    }),
    async execute(_id, params, _signal, _update, ctx) {
      let refreshError: string | null = null;
      try {
        await ctx.modelRegistry.refresh();
      } catch (error) {
        refreshError = error instanceof Error ? error.message : String(error);
      }
      const scopedModels = resolveContextModelScope(ctx);
      const seen = new Map<string, Model<Api>>();
      for (const m of filterModelPickerModels(scopedModels.models)) {
        if (!m?.provider || !m?.id) continue;
        const key = `${m.provider}/${m.id}`;
        if (!seen.has(key)) seen.set(key, m);
      }

      const query = params.query?.trim().toLowerCase();
      let entries = Array.from(seen.values()).map((m) => {
        const rateLimits = (m as { rateLimits?: { rpm?: number; tpm?: number } }).rateLimits;
        return {
          id: m.id,
          provider: m.provider,
          label: `${m.provider}/${m.id}`,
          reasoning: m.reasoning || undefined,
          context_window: m.contextWindow || undefined,
          rate_limits: rateLimits,
          available_thinking_levels: getAvailableLevels(m),
        };
      });
      if (query) entries = entries.filter((e) => e.label.toLowerCase().includes(query));
      entries.sort((a, b) => a.label.localeCompare(b.label));

      const limit = clamp(params.limit, 100, 1, 200);
      const offset = clamp(params.offset, 0, 0, Math.max(entries.length, 0));
      const page = entries.slice(offset, offset + limit);
      const current = modelLabel(ctx.model);

      if (page.length === 0) {
        const msg = query ? `No models found matching "${params.query}".` : "No available models found.";
        const refreshNote = refreshError ? ` Catalog refresh failed: ${refreshError}` : "";
        return { content: [{ type: "text", text: `${msg}${refreshNote}` }], details: { total: entries.length, count: 0, offset, limit, current_model: current, refresh_error: refreshError, scoped_models_only: scopedModels.scopedModelsOnly, scoped_model_filter_active: scopedModels.scoped, enabled_model_patterns: scopedModels.patterns, models: [] } };
      }

      const header = query
        ? `Available models (filtered): ${page.length} of ${entries.length}.`
        : `Available models: ${page.length} of ${entries.length}.`;
      const refreshNote = refreshError ? ` Catalog refresh failed; showing cached models: ${refreshError}` : "";
      const lines = page.map((e) => {
        const currentSuffix = e.label === current ? " (current)" : "";
        const rpm = e.rate_limits?.rpm;
        const tpm = e.rate_limits?.tpm;
        const rateNote = rpm || tpm ? ` (RPM ${rpm ?? "?"}, TPM ${tpm ?? "?"})` : "";
        return `• ${e.label}${currentSuffix}${rateNote} (thinking: ${e.available_thinking_levels.join(", ")})`;
      });

      return {
        content: [{ type: "text", text: `${header}${refreshNote}\n${lines.join("\n")}` }],
        details: { total: entries.length, count: page.length, offset, limit, current_model: current, refresh_error: refreshError, scoped_models_only: scopedModels.scopedModelsOnly, scoped_model_filter_active: scopedModels.scoped, enabled_model_patterns: scopedModels.patterns, models: page },
      };
    },
  });

  // Validate both choices before making any session change.
  pi.registerTool({
    name: "set_model",
    label: "set_model",
    description: "Set the current model, thinking level, or both. Omit both to inspect state and valid levels. Examples: {thinking_level:'high'} or {model:'provider/modelId',thinking_level:'medium'}.",
    promptSnippet: "set_model: set model and/or thinking_level; {} shows current state and supported thinking levels.",
    parameters: Type.Object({
      model: Type.Optional(Type.String({ description: "Provider/modelId or unambiguous modelId; omit to keep current." })),
      thinking_level: Type.Optional(Type.Union(THINKING_LEVELS.map((level) => Type.Literal(level)), { description: "Reasoning effort. Omit to keep current (a new model may clamp it); {} lists valid levels." })),
    }),
    async execute(_id, params, _signal, _update, ctx) {
      let selected = ctx.model;
      const previousModel = modelLabel(selected);
      const previousThinking = formatThinkingLevelForDisplay(pi.getThinkingLevel(), selected);
      const failure = (message: string) => ({
        content: [{ type: "text" as const, text: message }],
        details: { ok: false, current_model: previousModel, thinking_level: previousThinking, available_thinking_levels: getAvailableLevels(ctx.model) },
      });
      if (params.model !== undefined) {
        const { provider, modelId } = parseModelInput(params.model);
        if (!modelId) return failure("Provide a non-empty model identifier from list_models.");
        try { await ctx.modelRegistry.refresh(); }
        catch { return failure("Model catalog refresh failed. No settings changed; retry or use list_models to inspect the cached catalog."); }
        const candidates = filterModelPickerModels(resolveContextModelScope(ctx).models);
        const found = findModel([...candidates], provider, modelId);
        if (found.error || !found.model) return failure(found.error ?? "Model not found; use list_models.");
        selected = found.model;
      }
      if (!selected) return failure("No model selected. Supply a model from list_models.");
      const available = getAvailableLevels(selected);
      const requested = params.thinking_level;
      const resolved = requested === undefined ? undefined : resolveThinkingAlias(requested, selected) as ThinkingLevel;
      if (requested !== undefined && (!THINKING_LEVELS.includes(requested) || (!selected.reasoning && requested !== "off") || !available.includes(formatThinkingLevelForDisplay(resolved!, selected) as ThinkingLevel))) {
        return failure(`Unsupported thinking level ${requested} for ${modelLabel(selected)}. Available: ${available.join(", ")}. No settings changed.`);
      }
      if (params.model !== undefined && !(await pi.setModel(selected))) {
        return failure("Model is not authenticated/configured. No thinking change applied; choose an available model from list_models.");
      }
      if (resolved !== undefined) pi.setThinkingLevel(resolved);
      const applied = formatThinkingLevelForDisplay(pi.getThinkingLevel(), selected);
      return {
        content: [{ type: "text" as const, text: `Current model: ${modelLabel(selected)}. Thinking level: ${applied}. Available thinking levels: ${available.join(", ")}.` }],
        details: { ok: true, previous_model: previousModel, current_model: modelLabel(selected), thinking_level: applied, requested_thinking_level: requested ?? null, available_thinking_levels: available },
      };
    },
  });

};
