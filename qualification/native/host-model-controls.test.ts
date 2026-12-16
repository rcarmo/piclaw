import "./src/test-guard.js";
import { test, expect } from "bun:test";
import { projectModelContext } from "../../runtime/durable-engine/src/host-model-context.ts";
import { createHostModelTools, hostModelToolNames, nativeToolInstructions } from "../../runtime/durable-engine/src/host-model-controls.js";
import { BACKGROUND_CONTEXT as context, withAbortSignal, awaitWithContext } from "../../runtime/durable-engine/qualification/context.ts";
import type { ConversationId, TaskId } from "../../runtime/durable-engine/qualification/durable.ts";
import { outputPreview } from './src/output-preview.ts';

const conversationId = 7 as ConversationId, taskId = 9 as TaskId;

function fixture(sections: any[] = [], messages: any[] = [], prepareContext?: Parameters<typeof createHostModelTools>[0]["prepareContext"]) {
  const model = (provider: string, id: string, contextWindow = 200000) => ({ provider, id, name: id, api: "openai-responses", reasoning: true,
    input: ["text"], contextWindow, maxTokens: 1000, cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 } });
  const catalog = [model("first", "one"), model("second", "two"), model("second", "tiny", 100)];
  let state: any = { model: { provider: "first", modelId: "one" }, thinkingLevel: "off", tools: ["bash"] };
  let valid = true, available = true, guards = 0, reads = 0, duringDoc: ((current: any) => void) | undefined;
  let refreshes = 0, onRefresh: ((signal?: AbortSignal) => Promise<void>) | undefined;
  const tools = createHostModelTools({ assertCurrent() { if (!valid) throw Error("revoked"); }, available: () => catalog as any,
    assertModel(choice) { if (!available || !catalog.some(m => m.provider === choice.provider && m.id === choice.modelId)) throw Error("unavailable"); },
    async refresh(signal) { refreshes++; await onRefresh?.(signal); },
    prepareContext: prepareContext ?? (async (call, model, thinkingLevel) => {
      expect(call.conversationId).toBe(conversationId); reads++;
      const projected = await projectModelContext({ messages, entries: [], contributions: [] } as any,
        { conversationId, agent: { ...state, model, thinkingLevel, sections, tools: [] }, env: undefined, read: api }, context);
      const target = catalog.find(candidate => candidate.provider === model.provider && candidate.id === model.modelId)!;
      const output = await outputPreview(projected, target, 'openai-responses');
      return { messages: projected, output, assertScopeCurrent() {}, async assertCurrent() {} };
    }),
    async captureSourceGuard(call) { expect(call).toEqual({ conversationId, taskId, toolCallId: "owned" }); return () => { guards++; if (!valid) throw Error("revoked"); }; },
  });
  const api: any = { conversationId, taskId, callId: "owned", registry: { tools: () => [], sections: () => sections },
    async agent() { return { ...state, sections }; },
    async commit(body: any) { const copy = structuredClone(state); const result = await body({ async doc() { duringDoc?.(copy); return copy; } }); state = copy; return result; } };
  const run = async (name: string, args: any = {}, ctx = context) => {
    const tool = tools.find(t => t.name === name)!;
    const result: any = await tool.execute(args, api, ctx); return JSON.parse(result.output[0].text);
  };
  return { tools, run, state: () => state, revoke() { valid = false; }, unapprove() { available = false; },
    duringDoc(fn: (current: any) => void) { duringDoc = fn; }, stats: () => ({ guards, reads, refreshes }),
    onRefresh(fn: (signal?: AbortSignal) => Promise<void>) { onRefresh = fn; },
    publish(provider: string, id: string) { const next = model(provider, id); catalog.push(next); return next; },
    catalog };
}
test("native model controls are registered, model-only and nonreplayable, with native discovery guidance", () => {
  const f = fixture(); expect(f.tools.map(t => t.name)).toEqual(["list_models", "set_model"]); expect(hostModelToolNames).toEqual(["list_models", "set_model"]);
  for (const tool of f.tools) { expect(tool.callers).toEqual(["model"]); expect(tool.replay).toBe("unsafe"); }
  expect(nativeToolInstructions).toContain("searchTools"); expect(nativeToolInstructions).toContain("describeTool"); expect(nativeToolInstructions).toContain("bash");
});
test("list and empty controls inspect current persisted state without changing it", async () => {
  const f = fixture(), before = structuredClone(f.state());
  expect((await f.run("list_models", { query: "second", limit: 1, offset: 1 })).models[0].id).toBe("tiny");
  { const result = await f.run("set_model"); expect(result.model).toBe("first/one"); expect(result.thinking_level).toBe("off"); expect(result.changed).toBe(false); }
  expect(f.state()).toEqual(before); expect(f.stats().reads).toBe(0);
});
test("owned model and thinking selection persists only the conversation and preserves explicit off", async () => {
  const f = fixture(); const changed = await f.run("set_model", { model: "second/two", thinking_level: "off" });
  expect(changed.model).toBe("second/two"); expect(changed.applies_to).toBe("next model request");
  expect(f.state()).toEqual({ model: { provider: "second", modelId: "two" }, thinkingLevel: "off", tools: ["bash"] });
  await f.run("set_model", { model: "one" }); expect(f.state().model.provider).toBe("first");
  await f.run("set_model", { thinking_level: "medium" }); expect(f.state().thinkingLevel).toBe("medium");
  expect(f.stats().reads).toBe(2);
});
test("invalid model/thinking leaves state unchanged and small-context targets retain the producer admission bound", async () => {
  const f = fixture(), before = structuredClone(f.state());
  expect((await f.run("set_model", { model: "missing/model" })).error).toContain("not available");
  expect((await f.run("set_model", { model: "second/two", thinking_level: "invalid" })).error).toContain("Unsupported");
  await expect(f.run("set_model", { model: "second/tiny" })).rejects.toThrow("compact first");
  expect(f.state()).toEqual(before);
});
for (const phase of ["before", "after-await", "policy"] as const) test(`model controls fail closed on ${phase} revocation`, async () => {
  const f = fixture(), before = structuredClone(f.state());
  if (phase === "before") f.revoke();
  if (phase === "after-await") f.duringDoc(() => f.revoke());
  if (phase === "policy") f.duringDoc(() => f.unapprove());
  await expect(f.run("set_model", { model: "second/two" })).rejects.toThrow(phase === "policy" ? "unavailable" : "revoked");
  expect(f.state()).toEqual(before);
});
for (const phase of ["before", "after-await"] as const) test(`model controls preserve state on ${phase} cancellation`, async () => {
  const f = fixture(), before = structuredClone(f.state()), controller = new AbortController();
  const reason = new Error(`MODEL_CONTROL_ABORT_${phase}`);
  const ctx = withAbortSignal(controller.signal, context);
  expect(ctx.abortSignal).toBe(controller.signal);
  if (phase === "before") controller.abort(reason);
  else f.duringDoc(() => controller.abort(reason));
  await expect(f.run("set_model", { model: "second/two" }, ctx)).rejects.toBe(reason);
  expect(controller.signal.aborted).toBe(true);
  expect(f.state()).toEqual(before);
  expect(f.stats().reads).toBe(phase === "before" ? 0 : 1);
  // A fresh context still permits the same operation: cancellation, not a
  // malformed context or a broken fixture, was the reason for refusal.
  f.duringDoc(() => {});
  expect((await f.run("set_model", { model: "second/two" })).model).toBe("second/two");
  expect(f.state().model).toEqual({ provider: "second", modelId: "two" });
});

test('owned model control forwards cancellation to a pending producer preview without committing', async () => {
  const controller = new AbortController();
  let entered!: () => void;
  const started = new Promise<void>(resolve => { entered = resolve; });
  const f = fixture([], [], async (_call, _model, _level, signal) => {
    expect(signal).toBe(controller.signal);
    entered();
    await awaitWithContext(new Promise<void>(() => {}), withAbortSignal(signal!, context));
    throw Error('unreachable producer result');
  });
  const before = structuredClone(f.state());
  const pending = f.run('set_model', { model: 'second/two' }, withAbortSignal(controller.signal, context));
  const reason = Error('cancel pending model preview');
  await started;
  controller.abort(reason);
  await expect(pending).rejects.toBe(reason);
  expect(f.state()).toEqual(before);
});

test("registered prompt sections are measured before configuration; empty optional section does not disable model controls", async () => {
  let renders = 0;
  const f = fixture([{ key: "late-night-regrets", async render(input: any) { renders++; expect(input.agent.model).toEqual({provider:"second",modelId:"two"}); return undefined; } }]);
  expect((await f.run("set_model", {model:"second/two",thinking_level:"off"})).model).toBe("second/two");
  expect(renders).toBe(1);
});
for (const failure of ["oversize", "render-error", "revoked"] as const) test(`dynamic prompt ${failure} denies model change without writes`, async () => {
  const f = fixture([{key:"dynamic", async render() { if(failure==="render-error") throw Error("unreadable prompt"); if(failure==="revoked") f.revoke(); return "界".repeat(failure==="oversize" ? 1000000 : 1); }}]);
  const before = structuredClone(f.state());
  await expect(f.run("set_model", {model:"second/two"})).rejects.toThrow();
  expect(f.state()).toEqual(before);
});

for (const sameModel of [false, true]) test(`thinking-only controls skip model-fit work with explicit same model=${sameModel}`, async () => {
  const f = fixture([{ key: "not-needed", async render() { throw Error("must not render for thinking-only"); } }],
    [{ role: "user", content: "x".repeat(2100000), timestamp: 0 }]);
  const result = await f.run("set_model", { ...(sameModel ? { model: "first/one" } : {}), thinking_level: "high" });
  expect(result.thinking_level).toBe("high"); expect(f.state().model).toEqual({ provider: "first", modelId: "one" });
  expect(f.stats().reads).toBe(0);
  await f.run("set_model", { thinking_level: "off" }); expect(f.state().thinkingLevel).toBe("off");
  expect((await f.run("set_model", {thinking_level:"invalid"})).error).toContain("Unsupported");
  expect(f.state().thinkingLevel).toBe("off");
  await expect(f.run("set_model", {model:"second/two"})).rejects.toThrow("must not render");
  expect(f.state().model).toEqual({ provider: "first", modelId: "one" });
});
test("large existing context permits a thinking-only change but still rejects a different-model fit", async () => {
  const f = fixture([], [{role:"user", content:"x".repeat(2100000),timestamp:0}]);
  expect((await f.run("set_model",{thinking_level:"high"})).thinking_level).toBe("high");
  expect(f.stats().reads).toBe(0);
  await expect(f.run("set_model",{model:"second/two"})).rejects.toThrow("compact first");
  expect(f.state().model).toEqual({provider:"first",modelId:"one"});
  expect(f.state().thinkingLevel).toBe("high");
});
test("same-model optimisation fails closed if the persisted model changes during preparation", async () => {
  const f=fixture(); const before=structuredClone(f.state());
  f.duringDoc(current=>{current.model={provider:"second",modelId:"two"};});
  await expect(f.run("set_model",{model:"first/one",thinking_level:"high"})).rejects.toThrow("Model selection changed");
  expect(f.state()).toEqual(before);
});

for (const reject of [false, true]) test(`owned model selection uses prepared selected schemas and final commit fence; reject=${reject}`, async () => {
  let preparations = 0, checks = 0;
  const f = fixture([{ key: "phase-must-not-render", render() { throw Error("stale phase prompt must not render"); } }], [], async (call, model) => {
    preparations++; expect(call).toEqual({ conversationId, taskId, toolCallId: "owned" });
    expect(model).toEqual({ provider: "second", modelId: "two" });
    return { messages: [], assertScopeCurrent() {}, async assertCurrent(_tx, current) {
      checks++; expect((current as any).model).toEqual({ provider: "first", modelId: "one" });
      if (reject) throw Error("Model context history changed; retry the command.");
    } };
  });
  const before = structuredClone(f.state());
  if (reject) {
    await expect(f.run("set_model", { model: "second/two" })).rejects.toThrow("history changed");
    expect(f.state()).toEqual(before);
  } else {
    expect((await f.run("set_model", { model: "second/two" })).model).toBe("second/two");
  }
  expect(preparations).toBe(1); expect(checks).toBe(1); expect(f.stats().reads).toBe(0);
});
test("set_model succeeds after viewed images and persists only the requested model", async () => {
  // Reproduces "Non-text context overhead unavailable" after view_image results.
  const usage = (input: number) => ({ input, output: 10, cacheRead: 0, cacheWrite: 0, totalTokens: input + 10, cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 } });
  const messages = [
    { role: "user", content: "show the screenshot", timestamp: 1 },
    { role: "assistant", api: "openai-responses", provider: "first", model: "one", stopReason: "toolUse", timestamp: 2, usage: usage(500),
      content: [{ type: "toolCall", id: "view", name: "view_image", arguments: { path: "shot.png" } }] },
    { role: "toolResult", toolCallId: "view", toolName: "view_image", isError: false, timestamp: 3,
      content: [{ type: "text", text: "(see attached image)" }, { type: "image", mimeType: "image/png", data: "A".repeat(200000) }] },
    { role: "assistant", api: "openai-responses", provider: "first", model: "one", stopReason: "stop", timestamp: 4, usage: usage(2100),
      content: [{ type: "text", text: "Looks fine." }] },
  ];
  const f = fixture([], messages);
  const changed = await f.run("set_model", { model: "second/two", thinking_level: "high" });
  expect(changed.error).toBeUndefined();
  expect(changed.model).toBe("second/two");
  expect(f.state()).toEqual({ model: { provider: "second", modelId: "two" }, thinkingLevel: "high", tools: ["bash"] });
  // A target that cannot hold the measured context is still refused unchanged.
  const before = structuredClone(f.state());
  await expect(f.run("set_model", { model: "second/tiny" })).rejects.toThrow("compact first");
  expect(f.state()).toEqual(before);
});

test(`set_model refreshes and selects a newly published authenticated model in the same owned call`, async () => {
  const f = fixture();
  f.onRefresh(async () => { f.publish("second", "new-sol"); });
  expect((await f.run("set_model", { model: "second/new-sol" })).model).toBe("second/new-sol");
  expect(f.state().model).toEqual({ provider: "second", modelId: "new-sol" });
  expect(f.stats().refreshes).toBe(1);
  expect(f.stats().reads).toBe(1);
  expect((await f.run("list_models", { query: "new-sol" })).total).toBe(1);
  expect(f.stats().refreshes).toBe(1);
});

test("list_models explicit refresh uses the same live catalogue without changing the conversation", async () => {
  const f = fixture(), before = structuredClone(f.state());
  f.onRefresh(async () => { f.publish("second", "new-sol"); });
  expect((await f.run("list_models", { refresh: true, query: "new-sol" })).total).toBe(1);
  expect(f.stats().refreshes).toBe(1);
  expect(f.state()).toEqual(before);
});

for (const phase of ["cancel", "revoke", "fail"]) test(`catalogue refresh ${phase} cannot commit a model change`, async () => {
  const f = fixture(), before = structuredClone(f.state()), controller = new AbortController();
  f.onRefresh(async signal => {
    expect(signal).toBe(controller.signal);
    f.publish("second", "new-sol");
    if (phase === "cancel") controller.abort(Error("cancel refresh"));
    if (phase === "revoke") f.revoke();
    if (phase === "fail") throw Error("refresh failed");
  });
  await expect(f.run("set_model", { model: "second/new-sol" }, withAbortSignal(controller.signal, context))).rejects.toThrow();
  expect(f.state()).toEqual(before);
});

test("model capability changes during context admission reject stale tool selection", async () => {
  const f = fixture(), before = structuredClone(f.state());
  f.duringDoc(() => { f.catalog.find(m => m.id === "two")!.contextWindow = 200; });
  await expect(f.run("set_model", { model: "second/two" })).rejects.toThrow("catalogue changed");
  expect(f.state()).toEqual(before);
});

// Exercise the real durable settings source; no alternate tool-only whitelist.
import { initDatabase, closeDatabase, getDb } from '../../runtime/src/db/connection.js';
import { extensionKvSet } from '../../runtime/src/db/extension-kv.js';

async function withPicker(body: (save: (enabled: boolean, ids: string[]) => void) => Promise<void>) {
  initDatabase();
  const save = (enabled: boolean, model_ids: string[]) => getDb().transaction(() =>
    extensionKvSet('piclaw-ui', 'model-picker', { revision: 1, enabled, model_ids }, 'global')).immediate();
  try { await body(save); } finally { await closeDatabase(); }
}

test('native model discovery and selection intersect the instance enabled-model list; inspection preserves an excluded current model', async () => {
  await withPicker(async save => {
    const f = fixture(), before = structuredClone(f.state());
    save(true, ['second/two', 'missing/model']);
    expect((await f.run('list_models')).models.map((m: any) => m.id)).toEqual(['two']);
    for (const model of ['first/one', 'one', 'second/tiny', 'tiny', 'second', 'missing/model']) {
      expect((await f.run('set_model', { model, thinking_level: 'high' })).error).toContain('not available');
      expect(f.state()).toEqual(before);
    }
    expect((await f.run('set_model')).model).toBe('first/one');
    expect((await f.run('set_model', { thinking_level: 'high' })).thinking_level).toBe('high');
    expect((await f.run('set_model', { model: 'two' })).model).toBe('second/two');
    save(false, []);
    expect((await f.run('list_models')).total).toBe(3);
    expect((await f.run('set_model', { model: 'one' })).model).toBe('first/one');
    for (const ids of [[], ['missing/model']]) {
      save(true, ids);
      expect((await f.run('list_models')).total).toBe(0);
      expect((await f.run('set_model', { model: 'two' })).error).toContain('not available');
    }
  });
});

test('enabled-model revocation during admission cannot commit model or effort changes', async () => {
  await withPicker(async save => {
    save(true, ['second/two']);
    const f = fixture(), before = structuredClone(f.state());
    f.duringDoc(() => save(true, ['first/one']));
    await expect(f.run('set_model', { model: 'second/two', thinking_level: 'high' })).rejects.toThrow('catalogue changed');
    expect(f.state()).toEqual(before);
  });
});

test('refresh never promotes an authenticated model omitted from enabled models', async () => {
  await withPicker(async save => {
    save(true, ['first/one']);
    const f = fixture(), before = structuredClone(f.state());
    f.onRefresh(async () => { f.publish('new', 'fresh'); });
    expect((await f.run('set_model', { model: 'new/fresh' })).error).toContain('not available');
    expect((await f.run('list_models')).models.map((m: any) => m.id)).toEqual(['one']);
    expect(f.state()).toEqual(before);
  });
});
