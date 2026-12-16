/**
 * test/extensions/extensions-model-control.test.ts – Tests for the model-control extension.
 *
 * Verifies list_models and set_model
 * tools against mock sessions and model registries.
 */

import { describe, expect, test, beforeEach } from "bun:test";
import "../helpers.js";
import type { ExtensionAPI, ExtensionContext } from "@earendil-works/pi-coding-agent";
import type { Model } from "@earendil-works/pi-ai";
import { modelControl } from "../../src/extensions/model-control.js";

// ---------------------------------------------------------------------------
// Helpers – fake ExtensionAPI and ExtensionContext
// ---------------------------------------------------------------------------

function makeModel(overrides: Partial<Model<any>> = {}): Model<any> {
  return {
    provider: "test-provider",
    id: "test-model",
    name: "Test Model",
    reasoning: false,
    input: ["text"],
    api: "openai-responses" as any,
    contextWindow: 128000,
    maxTokens: 4096,
    cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
    ...overrides,
  };
}

function makeReasoningModel(overrides: Partial<Model<any>> = {}): Model<any> {
  return makeModel({ reasoning: true, id: "reasoning-model", ...overrides });
}

function makeOpus46Model(overrides: Partial<Model<any>> = {}): Model<any> {
  return makeReasoningModel({
    provider: "github-copilot",
    id: "claude-opus-4.6-1m",
    name: "Claude Opus 4.6 (1M)",
    thinkingLevelMap: { max: "max" },
    ...overrides,
  });
}

function makeLegacyMaxModel(overrides: Partial<Model<any>> = {}): Model<any> {
  return makeReasoningModel({
    provider: "anthropic",
    id: "claude-legacy",
    name: "Claude Legacy",
    thinkingLevelMap: { xhigh: "max" },
    ...overrides,
  });
}

type ToolDef = { name: string; execute: (...args: any[]) => Promise<any> };
type HandlerEntry = { event: string; handler: (...args: any[]) => any };

function createFakeApi() {
  const tools = new Map<string, ToolDef>();
  const handlers: HandlerEntry[] = [];
  let thinkingLevel = "medium";
  let currentModel: Model<any> | undefined;
  let setModelResult = true;
  const modelChanges: string[] = [];

  const api: ExtensionAPI = {
    on(event: string, handler: any) { handlers.push({ event, handler }); },
    registerTool(tool: any) { tools.set(tool.name, tool); },
    registerCommand() {},
    registerShortcut() {},
    registerFlag() {},
    getFlag() { return undefined; },
    registerMessageRenderer() {},
    sendMessage() {},
    sendUserMessage() {},
    appendEntry() {},
    setSessionName() {},
    getSessionName() { return undefined; },
    setLabel() {},
    exec: async () => ({ exitCode: 0, stdout: "", stderr: "" }),
    getActiveTools: () => [],
    getAllTools: () => [],
    setActiveTools() {},
    getCommands: () => [],
    setModel: async (model: any) => { modelChanges.push(`${model.provider}/${model.id}`); if (setModelResult) currentModel = model; return setModelResult; },
    getThinkingLevel: () => thinkingLevel as any,
    setThinkingLevel: (level: any) => { thinkingLevel = level; },
    registerProvider() {},
    unregisterProvider() {},
  } as unknown as ExtensionAPI;

  function makeCtx(overrides: Partial<ExtensionContext> = {}): ExtensionContext {
    const models = [
      makeModel(),
      makeReasoningModel(),
      makeModel({ provider: "other", id: "other-model" }),
      makeModel({ provider: "dup", id: "shared-id" }),
      makeModel({ provider: "dup2", id: "shared-id" }),
    ];

    return {
      model: currentModel,
      scopedModels: models.map((model) => ({ model })),
      hasUI: false,
      cwd: "/tmp",
      isIdle: () => true,
      abort: () => {},
      hasPendingMessages: () => false,
      shutdown: () => {},
      getSystemPrompt: () => "",
      getContextUsage: () => ({ tokens: 5000, contextWindow: 128000, percent: 3.9 }),
      sessionManager: {} as any,
      modelRegistry: {
        refresh: () => {},
        getAvailable: () => models,
        getAll: () => models,
        getApiKeyAndHeaders: async () => ({ ok: true, apiKey: "key" }),
        getApiKeyForProvider: async () => "key",
      } as any,
      compact: () => {},
      ui: {} as any,
      ...overrides,
    } as unknown as ExtensionContext;
  }

  return {
    api,
    tools,
    handlers,
    modelChanges,
    makeCtx,
    setCurrentModel(m: Model<any> | undefined) { currentModel = m; },
    getThinkingLevel() { return thinkingLevel; },
    setThinkingLevel(l: string) { thinkingLevel = l; },
    setSetModelResult(r: boolean) { setModelResult = r; },
  };
}

async function callTool(
  tools: Map<string, ToolDef>,
  name: string,
  params: any,
  ctx: ExtensionContext,
) {
  const tool = tools.get(name);
  if (!tool) throw new Error(`Tool ${name} not registered`);
  return tool.execute("call-1", params, undefined, undefined, ctx);
}

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe("model-control extension", () => {
  let fake: ReturnType<typeof createFakeApi>;

  beforeEach(() => {
    fake = createFakeApi();
    modelControl(fake.api);
  });

  test("registers all tools and before_agent_start handler", () => {
    expect([...fake.tools.keys()]).toEqual(["list_models", "set_model"]);
    expect(fake.tools.has("list_models")).toBe(true);
    expect(fake.handlers.some((h) => h.event === "before_agent_start")).toBe(true);
  });

  test("before_agent_start appends tool hint", async () => {
    const handler = fake.handlers.find((h) => h.event === "before_agent_start")!;
    const result = await handler.handler({ systemPrompt: "base prompt" }, {} as any);
    expect(result.systemPrompt).toContain("base prompt");
    expect(result.systemPrompt).toContain("set_model");
    expect(result.systemPrompt).not.toContain("switch_model");
  });

  // -- list_models -----------------------------------------------------------

  test("list_models awaits refresh before reading the catalog", async () => {
    const events: string[] = [];
    const fresh = makeModel({ provider: "fresh", id: "fresh-model" });
    let models: Model<any>[] = [];
    const ctx = fake.makeCtx({
      modelRegistry: {
        refresh: async () => {
          events.push("refresh-start");
          await Bun.sleep(1);
          models = [fresh];
          events.push("refresh-done");
        },
        getAvailable: () => {
          events.push("read");
          return models;
        },
        getAll: () => models,
      } as any,
    } as any);

    const result = await callTool(fake.tools, "list_models", {}, ctx);
    expect(events).toEqual(["refresh-start", "refresh-done", "read"]);
    expect(result.details.models.map((entry: any) => entry.label)).toEqual(["fresh/fresh-model"]);
  });

  test("list_models serves cached models with a concise refresh error", async () => {
    const cached = makeModel({ provider: "cached", id: "cached-model" });
    const ctx = fake.makeCtx({
      modelRegistry: {
        refresh: async () => { throw new Error("catalog unavailable"); },
        getAvailable: () => [cached],
        getAll: () => [cached],
      } as any,
    } as any);

    const result = await callTool(fake.tools, "list_models", {}, ctx);
    expect(result.content[0].text).toContain("showing cached models: catalog unavailable");
    expect(result.details.refresh_error).toBe("catalog unavailable");
    expect(result.details.models[0].label).toBe("cached/cached-model");
  });

  test("list_models shows all available", async () => {
    fake.setCurrentModel(makeModel());
    const ctx = fake.makeCtx();
    const result = await callTool(fake.tools, "list_models", {}, ctx);
    expect(result.content[0].text).toContain("Available models:");
    expect(result.details.total).toBeGreaterThan(0);
    expect(result.details.models.length).toBeGreaterThan(0);
  });

  test("list_models skips malformed entries", async () => {
    const badModel = makeModel({ provider: "", id: "" });
    const ctx = fake.makeCtx({
      modelRegistry: {
        refresh: () => {},
        getAvailable: () => [makeModel(), badModel],
        getAll: () => [makeModel(), badModel],
        getApiKeyAndHeaders: async () => ({ ok: true, apiKey: "key" }),
        getApiKeyForProvider: async () => "key",
      } as any,
    } as any);

    const result = await callTool(fake.tools, "list_models", {}, ctx);
    expect(result.details.models.length).toBe(1);
    expect(result.details.models[0].label).toBe("test-provider/test-model");
  });

  test("list_models filters by query", async () => {
    const ctx = fake.makeCtx();
    const result = await callTool(fake.tools, "list_models", { query: "other" }, ctx);
    expect(result.details.models.every((m: any) => m.label.includes("other"))).toBe(true);
  });

  test("extension context mock exposes the upstream resolved scopedModels snapshot", () => {
    const ctx = fake.makeCtx();
    expect(ctx.scopedModels.map((entry) => `${entry.model.provider}/${entry.model.id}`)).toEqual([
      "test-provider/test-model",
      "test-provider/reasoning-model",
      "other/other-model",
      "dup/shared-id",
      "dup2/shared-id",
    ]);
  });

  test("list_models respects the public scopedModels snapshot", async () => {
    const previous = process.env.PICLAW_SCOPED_MODELS_ONLY;
    process.env.PICLAW_SCOPED_MODELS_ONLY = "1";
    try {
      const ctx = fake.makeCtx({
        scopedModels: [
          { model: makeModel({ provider: "other", id: "other-model" }) },
          { model: makeReasoningModel() },
        ],
      } as any);
      const result = await callTool(fake.tools, "list_models", {}, ctx);
      expect(result.details.scoped_models_only).toBe(true);
      expect(result.details.scoped_model_filter_active).toBe(true);
      expect(result.details.enabled_model_patterns).toEqual(["other/other-model", "test-provider/reasoning-model"]);
      expect(result.details.models.map((m: any) => m.label)).toEqual([
        "other/other-model",
        "test-provider/reasoning-model",
      ]);
    } finally {
      if (previous === undefined) delete process.env.PICLAW_SCOPED_MODELS_ONLY;
      else process.env.PICLAW_SCOPED_MODELS_ONLY = previous;
    }
  });

  test("list_models returns empty for no-match query", async () => {
    const ctx = fake.makeCtx();
    const result = await callTool(fake.tools, "list_models", { query: "nonexistent-xyz" }, ctx);
    expect(result.content[0].text).toContain("No models found");
    expect(result.details.count).toBe(0);
  });

  test("list_models respects limit and offset", async () => {
    const ctx = fake.makeCtx();
    const result = await callTool(fake.tools, "list_models", { limit: 2, offset: 0 }, ctx);
    expect(result.details.count).toBeLessThanOrEqual(2);
    expect(result.details.limit).toBe(2);
    expect(result.details.offset).toBe(0);
  });

  test("list_models marks current model", async () => {
    fake.setCurrentModel(makeModel());
    const ctx = fake.makeCtx();
    const result = await callTool(fake.tools, "list_models", {}, ctx);
    expect(result.content[0].text).toContain("(current)");
    expect(result.details.current_model).toBe("test-provider/test-model");
  });

  test("list_models no current model", async () => {
    fake.setCurrentModel(undefined);
    const ctx = fake.makeCtx();
    const result = await callTool(fake.tools, "list_models", {}, ctx);
    expect(result.details.current_model).toBeNull();
  });

  // -- set_model -------------------------------------------------------------
  test("set_model reports current state and supported choices without mutation", async () => {
    fake.setCurrentModel(makeReasoningModel());
    const result = await callTool(fake.tools, "set_model", {}, fake.makeCtx());
    expect(result.details.ok).toBe(true);
    expect(result.content[0].text).toContain("Available thinking levels");
    expect(result.details.thinking_level).toBe("medium");
  });

  test("set_model accepts thinking-only and combined changes", async () => {
    fake.setCurrentModel(makeReasoningModel());
    const result = await callTool(fake.tools, "set_model", { thinking_level: "high" }, fake.makeCtx());
    expect(result.details.thinking_level).toBe("high");
    const combined = await callTool(fake.tools, "set_model", { model: "test-provider/reasoning-model", thinking_level: "low" }, fake.makeCtx());
    expect(combined.details.current_model).toBe("test-provider/reasoning-model");
    expect(combined.details.thinking_level).toBe("low");
  });

  test("set_model validates thinking before switching and rejects unknown levels", async () => {
    fake.setCurrentModel(makeReasoningModel());
    const bad = await callTool(fake.tools, "set_model", { model: "test-provider/test-model", thinking_level: "high" }, fake.makeCtx());
    expect(bad.details.ok).toBe(false);
    expect(bad.content[0].text).toContain("No settings changed");
    expect(fake.getThinkingLevel()).toBe("medium");
    expect(fake.modelChanges).toEqual([]);
    const unknown = await callTool(fake.tools, "set_model", { thinking_level: "bogus" }, fake.makeCtx());
    expect(unknown.details.ok).toBe(false);
  });

  test("set_model does not apply thinking when model authentication fails", async () => {
    fake.setCurrentModel(makeReasoningModel());
    fake.setSetModelResult(false);
    const result = await callTool(fake.tools, "set_model", { model: "test-provider/reasoning-model", thinking_level: "high" }, fake.makeCtx());
    expect(result.details.ok).toBe(false);
    expect(fake.getThinkingLevel()).toBe("medium");
  });

  test("set_model supports native and legacy max metadata", async () => {
    fake.setCurrentModel(makeOpus46Model());
    expect((await callTool(fake.tools, "set_model", { thinking_level: "max" }, fake.makeCtx())).details.thinking_level).toBe("max");
    fake.setCurrentModel(makeLegacyMaxModel());
    expect((await callTool(fake.tools, "set_model", { thinking_level: "max" }, fake.makeCtx())).details.thinking_level).toBe("max");
    expect(fake.getThinkingLevel()).toBe("xhigh");
  });

  test("set_model rejects empty, ambiguous and missing models without thinking mutation", async () => {
    fake.setCurrentModel(makeReasoningModel());
    for (const model of ["", "shared-id", "missing/model"]) {
      const result = await callTool(fake.tools, "set_model", { model, thinking_level: "high" }, fake.makeCtx());
      expect(result.details.ok).toBe(false);
      expect(fake.getThinkingLevel()).toBe("medium");
    }
    fake.setCurrentModel(undefined);
    expect((await callTool(fake.tools, "set_model", { thinking_level: "high" }, fake.makeCtx())).details.ok).toBe(false);
  });

  test("set_model refuses failed catalog refresh without changing state", async () => {
    fake.setCurrentModel(makeReasoningModel());
    const ctx = fake.makeCtx({ modelRegistry: { refresh: async () => { throw new Error("secret auth content"); } } as any });
    const result = await callTool(fake.tools, "set_model", { model: "test-provider/reasoning-model", thinking_level: "high" }, ctx);
    expect(result.details.ok).toBe(false);
    expect(JSON.stringify(result)).not.toContain("secret auth content");
    expect(fake.modelChanges).toEqual([]);
    expect(fake.getThinkingLevel()).toBe("medium");
  });

  test("set_model validates reasoning-only on a nonreasoning model and accepts off", async () => {
    fake.setCurrentModel(makeModel());
    expect((await callTool(fake.tools, "set_model", { thinking_level: "high" }, fake.makeCtx())).details.ok).toBe(false);
    expect((await callTool(fake.tools, "set_model", { thinking_level: "off" }, fake.makeCtx())).details.thinking_level).toBe("off");
  });

  test("set_model honours the enabled model scope", async () => {
    const previous = process.env.PICLAW_SCOPED_MODELS_ONLY;
    process.env.PICLAW_SCOPED_MODELS_ONLY = "1";
    try {
      fake.setCurrentModel(makeReasoningModel());
      const ctx = fake.makeCtx({ scopedModels: [{ model: makeModel({ provider: "other", id: "other-model" }) }] });
      const result = await callTool(fake.tools, "set_model", { model: "test-provider/reasoning-model", thinking_level: "high" }, ctx);
      expect(result.details.ok).toBe(false);
      expect(fake.modelChanges).toEqual([]);
      expect(fake.getThinkingLevel()).toBe("medium");
    } finally { if (previous === undefined) delete process.env.PICLAW_SCOPED_MODELS_ONLY; else process.env.PICLAW_SCOPED_MODELS_ONLY = previous; }
  });

});

import { initDatabase, closeDatabase, getDb } from '../../src/db/connection.js';
import { extensionKvSet } from '../../src/db/extension-kv.js';

test('extension model controls use the saved enabled-model selection and cannot promote an unavailable model', async () => {
  initDatabase();
  const fake = createFakeApi(); modelControl(fake.api); fake.setCurrentModel(makeReasoningModel());
  const save = (enabled: boolean, model_ids: string[]) => getDb().transaction(() =>
    extensionKvSet('piclaw-ui', 'model-picker', { revision: 1, enabled, model_ids }, 'global')).immediate();
  try {
    save(true, ['other/other-model', 'missing/model']);
    expect((await callTool(fake.tools, 'list_models', {}, fake.makeCtx())).details.models.map((m: any) => m.label)).toEqual(['other/other-model']);
    for (const model of ['test-provider/reasoning-model', 'reasoning-model', 'missing/model']) {
      expect((await callTool(fake.tools, 'set_model', { model, thinking_level: 'high' }, fake.makeCtx())).details.ok).toBe(false);
      expect(fake.modelChanges).toEqual([]); expect(fake.getThinkingLevel()).toBe('medium');
    }
    expect((await callTool(fake.tools, 'set_model', {}, fake.makeCtx())).details.current_model).toBe('test-provider/reasoning-model');
    expect((await callTool(fake.tools, 'set_model', { thinking_level: 'high' }, fake.makeCtx())).details.ok).toBe(true);
    expect((await callTool(fake.tools, 'set_model', { model: 'other-model' }, fake.makeCtx())).details.ok).toBe(true);
    save(false, []);
    expect((await callTool(fake.tools, 'list_models', {}, fake.makeCtx())).details.total).toBe(5);
  } finally { await closeDatabase(); }
});

for (const scopedOnly of [false, true]) for (const emptyScope of [false, true]) {
  test('model tools intersect saved IDs with authenticated/public Pi scope (scopedOnly=' + scopedOnly + ', emptyScope=' + emptyScope + ')', async () => {
    const previous = process.env.PICLAW_SCOPED_MODELS_ONLY;
    process.env.PICLAW_SCOPED_MODELS_ONLY = scopedOnly ? '1' : '0';
    initDatabase();
    const fake = createFakeApi(); modelControl(fake.api);
    const ctx = fake.makeCtx({ scopedModels: emptyScope ? [] : [{ model: makeModel() }] });
    try {
      getDb().transaction(() => extensionKvSet('piclaw-ui', 'model-picker', {
        revision: 1, enabled: true, model_ids: ['other/other-model', 'missing/model'],
      }, 'global')).immediate();
      const permitted = !scopedOnly || emptyScope;
      expect((await callTool(fake.tools, 'list_models', {}, ctx)).details.total).toBe(permitted ? 1 : 0);
      expect((await callTool(fake.tools, 'set_model', { model: 'other-model' }, ctx)).details.ok).toBe(permitted);
      expect((await callTool(fake.tools, 'set_model', { model: 'missing/model' }, ctx)).details.ok).toBe(false);
    } finally {
      await closeDatabase();
      if (previous === undefined) delete process.env.PICLAW_SCOPED_MODELS_ONLY; else process.env.PICLAW_SCOPED_MODELS_ONLY = previous;
    }
  });
}
