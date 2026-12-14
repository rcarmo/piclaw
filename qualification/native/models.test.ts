import {withTaskModelRequestScope} from "../../runtime/durable-engine/src/task-model-boundary-shim.js";
import "./src/test-guard.js";
import { expect, test } from "bun:test";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { Harness, MemoryStorage, createRegistry, defineExtension, defineTool, type ContextView, type EntryRecord } from "../../runtime/durable-engine/qualification/durable.ts";
import { SqliteStorage } from "../../runtime/durable-engine/qualification/sqlite.ts";
import { BunSqliteDatabase } from "../../runtime/durable-engine/src/index.js";
import { context as durableContext } from "./src/fixture.js";
import { createHash } from "node:crypto";
import { createRuntimeCredentialStore } from "../../runtime/src/agent-pool/runtime-credential-store.js";
import type { ModelRuntime as HostRuntime } from "../../node_modules/@earendil-works/pi-coding-agent";
import type { Credential, CredentialStore, Model, TranscriptContext as HostTranscript, AssistantMessage } from "../../node_modules/@earendil-works/pi-ai";
import type { Models, ImageModel, ClassifierModel, Api, ImageApi, ClassifierApi, SimpleStreamOptions } from "../../runtime/durable-engine/qualification/ai.ts";
import { createHostModels, type HostModelPolicy } from "../../runtime/durable-engine/src/index.js";
import { modelFailureDetail, modelFailureNotice, parseModelFailure } from "../../runtime/durable-engine/src/host-model-failure.js";
import { modelFailureUpstreamMessage } from "../../runtime/durable-engine/src/host-model-failure-evidence.js";
import type { HostModelEventObserver } from "../../runtime/durable-engine/src/host-models.js";
import { HostCodexModelServices } from '../../runtime/durable-engine/src/host-codex-model-services.js';
import { addLogSink, removeLogSink, type LogRecord } from "../../runtime/src/utils/logger.js";
import { createHostBuiltinTools } from "../../runtime/durable-engine/src/host-builtins.js";
import { projectA2uiContext } from "../../runtime/durable-engine/src/host-a2ui-context.js";
import { projectModelContext } from "../../runtime/durable-engine/src/host-model-context.js";
import { A2UI_METADATA_HEADING } from "../../runtime/src/channels/web/a2ui/transport-metadata.js";

// These ESM-only public exports have no require condition; resolve from root.
const root = new URL("../../package.json", import.meta.url).href;
const { ModelRuntime }: typeof import("../../node_modules/@earendil-works/pi-coding-agent") =
  await import(import.meta.resolve("@earendil-works/pi-coding-agent", root));
const { createAssistantMessageEventStream }: typeof import("../../node_modules/@earendil-works/pi-ai") =
  await import(import.meta.resolve("@earendil-works/pi-ai", root));
const { streamSimple: streamOpenAI }: typeof import("@earendil-works/pi-ai/api/openai-completions") =
  await import(import.meta.resolve("@earendil-works/pi-ai/api/openai-completions", root));
import { Type, normalizeContext } from "../../runtime/durable-engine/qualification/ai.ts";
const ref = { provider: "qualification-provider", id: "qualification-model" };
const token = "SYNTHETIC-HOST-ONLY-TOKEN";
const model: Model<"openai-completions"> = { ...ref, name: "Qualification", api: "openai-completions",
  baseUrl: "https://fixture.invalid", input: ["text"], reasoning: true,
  contextWindow: 10000, maxTokens: 1000, cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 } };
function barrier() {
  let release!: () => void;
  const promise = new Promise<void>((resolve) => { release = resolve; });
  return { promise, release };
}
async function bounded<T>(promise: Promise<T>) {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([promise, new Promise<never>((_resolve, reject) => {
      timer = setTimeout(() => reject(new Error("Fixture barrier not reached within 1500ms")), 1500);
    })]);
  } finally { clearTimeout(timer); }
}
async function fixture(multimodal = false, keyless = false, deferred = false, imageInput = false, terminalError: boolean | "invalid-usage" | "wrong-owner" | "wrong-response" | "retry-once" | "retry-always" = false, errorText = token) {
  const physical = { ...model, input: imageInput ? ["text", "image"] as Model<Api>["input"] : ["text"] as Model<Api>["input"] };
  let stored: Credential | undefined = { type: "api_key", key: token };
  const requested: string[] = [];
  let diskFull = false;
  const credentials: CredentialStore = {
    read: async (id) => {
      // Fail before any built-in provider can consult ambient credentials.
      if (id !== ref.provider) throw new Error("Non-fixture auth forbidden");
      requested.push(id);
      if (diskFull) throw Object.assign(new Error(`mkdir ${token}`), { code: "ENOSPC", path: token });
      return stored;
    },
    list: async () => stored ? [{ providerId: ref.provider, type: stored.type }] : [],
    modify: async (_id, fn) => { stored = await fn(stored); return stored; },
    delete: async () => { stored = undefined; },
  };
  const runtime: HostRuntime = await ModelRuntime.create({ credentials: createRuntimeCredentialStore(credentials), modelsPath: null,
    modelsStore: { read: async () => undefined, write: async () => {}, delete: async () => {} },
    allowModelNetwork: false, refreshOnCreate: false });
  const entered = barrier();
  const held = barrier(), providerClosed = barrier();
  let hold = false;
  let fail = false;
  let calls = 0;
  let finalDelta = false, resultOnly = false, heldProvider = false;
  let approved = true;
  let captured: any;
  let checks = 0;
  const admissions: string[] = [];
  let onFence = () => {};
  const generation = new AbortController();
  let eventObserver: HostModelEventObserver["onEvent"] | undefined, eventGuard = () => {};
  const check = () => { if (!approved) throw new Error("Policy denied"); };
  const policy: HostModelPolicy = { signal: generation.signal,
    captureEventObserver: () => eventObserver ? { assertCurrent() { return eventGuard(); }, onEvent(event) { return eventObserver!(event); } } : undefined,
    authorize: async (owner, kind) => { admissions.push(`${owner.provider}/${owner.id}/${kind}`); check(); }, assertCurrent: () => { check(); if (++checks === 2) onFence(); } };
  const message: AssistantMessage = { role: "assistant", api: model.api, provider: ref.provider,
    model: ref.id, thinkingLevel: "high", timestamp: Date.now(), stopReason: "toolUse",
    content: [{ type: "thinking", thinking: "synthetic reasoning" },
      { type: "toolCall", id: "call-1", name: "fixture_tool", arguments: { value: 7 } }],
    usage: { input: 2, output: 3, cacheRead: 0, cacheWrite: 0, totalTokens: 5,
      cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 } } };
  const privateHandle = { provider: ref.provider, modelId: ref.id, api: model.api, id: "private-provider-id",
    data: { token, conversion: "host-private" }, ...{ privateMarker: "host-private-marker" } };
  // Synthetic host authority hashes an internal operation ID, never provider conversion data.
  const reference = { provider: ref.provider, modelId: ref.id, api: model.api,
    id: createHash("sha256").update("synthetic-owner/synthetic-operation").digest("hex") };
  let known = false;
  let cleanup = false;
  let ownerAllowed = true;
  if (deferred) policy.deferred = {
    signal: generation.signal,
    project: (raw) => { expect(raw).toBe(privateHandle); known = true; return reference; },
    resolve: (handle) => {
      if (!known || JSON.stringify(handle) !== JSON.stringify(reference) || !ownerAllowed) throw new Error(token);
      return privateHandle;
    },
    authorize: async (_owner, kind) => { admissions.push(kind); if (!(kind === "cancelDeferred" && cleanup)) check(); },
    assertCurrent: (_owner, kind) => { if (!ownerAllowed) throw new Error(token); if (!(kind === "cancelDeferred" && cleanup)) check(); },
  };
  let useWireAfterTool = false;
  const run = (owner: Model<Api>, context: HostTranscript, options?: unknown) => {
    calls++; captured = { owner, context, options };
    if (useWireAfterTool && context.messages.some(message => message.role === 'toolResult')) {
      return streamOpenAI(owner as Model<'openai-completions'>, context, options as Parameters<typeof streamOpenAI>[2]);
    }
    const stream = createAssistantMessageEventStream();
    const result = deferred ? { ...message, stopReason: "deferred" as const, deferred: privateHandle } : structuredClone(message);
    if (finalDelta) stream.push({ type: "text_delta", contentIndex: 0, delta: "final delta", partial: result });
    if (heldProvider) {
      const signal = captured.options.signal;
      if (!(signal instanceof AbortSignal)) throw Error("Synthetic provider signal required");
      const cancelled = () => {
        const aborted = { ...result, stopReason: "aborted" as const, errorMessage: "synthetic transport cancelled" };
        stream.push({ type: "error", reason: "aborted", error: aborted }); stream.end(aborted); providerClosed.release();
      };
      signal.addEventListener("abort", cancelled, { once: true });
      if (signal.aborted) cancelled();
      return stream;
    }
    if (terminalError && terminalError !== "retry-once" && terminalError !== "retry-always" || terminalError === "retry-once" && calls === 2 || terminalError === "retry-always" && calls >= 2) {
      const error: AssistantMessage = { ...message, content: [], stopReason: "error" as const, errorMessage: errorText,
        usage: { ...message.usage, cost: { ...message.usage.cost, input: 0.1, output: 0.2, cacheRead: 0, cacheWrite: 0, total: 0.3 } } };
      if (terminalError === "retry-once" || terminalError === "retry-always") error.usage = { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, totalTokens: 0, cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 } };
      if (terminalError === "invalid-usage") error.usage.cost.total = -1;
      if (terminalError === "wrong-owner") error.provider = "different-provider";
      if (terminalError === "wrong-response") error.responseModel = "different-model";
      if (!resultOnly) stream.push({ type: "error", reason: "error", error });
      stream.end(error); return stream;
    }
    if (terminalError === "retry-once" && calls >= 3) { result.stopReason = "stop"; result.content = [{ type: "text", text: "continued after retained failure" }]; }
    if (deferred) stream.push({ type: "start", partial: result });
    if (!resultOnly) stream.push({ type: "done", reason: result.stopReason as "toolUse" | "deferred", message: result });
    stream.end(result);
    return stream;
  };
  const image: ImageModel<ImageApi> = { ...model, type: "image", api: "synthetic-images", output: ["image", "text"],
    headers: { Authorization: token }, inputLimits: { maxRequestBytes: 10000,
      images: { maxPerRequest: 2, resize: { maxWidth: 512, ...{ credential: token } }, ...{ token } }, ...{ token } },
    cost: { ...model.cost, ...{ token } } };
  const classifier: ClassifierModel<ClassifierApi> = { ...image, type: "classifier", api: "synthetic-classifier", contextWindow: 2048 };
  const oneShot = (owner: unknown, ctx: unknown, options: unknown) => { calls++; captured = { owner, context: ctx, options }; };
  const unapproved = { ...model, id: "unapproved-model" };
  runtime.registerNativeProvider({ id: ref.provider, name: "Synthetic", getModels: () => [physical, unapproved],
    getAllModels: () => multimodal ? [physical, unapproved, image, classifier] : [physical, unapproved],
    generateImages: async (owner, ctx, options) => {
      oneShot(owner, ctx, options);
      if (fail) throw new Error(token);
      return { api: owner.api, provider: owner.provider, model: owner.id, stopReason: "stop", timestamp: 2,
        output: [{ type: "image", data: "c3ludGhldGlj", mimeType: "image/png", ...{ token } }, { type: "text", text: "synthetic" }],
        usage: { ...message.usage, cost: { ...message.usage.cost, total: 0.25, ...{ token } } },
        ...{ token, cause: token, errorMessage: token } };
    },
    classify: async (owner, ctx, options) => {
      oneShot(owner, ctx, options);
      if (fail) throw new Error(token);
      return { api: owner.api, provider: owner.provider, model: owner.id, stopReason: "stop", timestamp: 2,
        answers: { valid: { type: "bool", probability: 0.9, ...{ token } },
          pick: { type: "choice", choice: "yes", probabilities: { yes: 0.8, no: 0.2 }, confidence: 0.8 },
          score: { type: "score", score: 0.7, confidence: 0.6 } }, usage: message.usage,
        ...{ token, cause: token, errorMessage: token } };
    },
    fetchDeferred: (owner, handle, options) => {
      expect(handle).toBe(privateHandle);
      oneShot(owner, handle, options);
      if (fail) throw new Error(token);
      const stream = createAssistantMessageEventStream();
      const result = { ...message, stopReason: "stop" as const };
      stream.push({ type: "done", reason: "stop", message: result }); stream.end(result); return stream;
    },
    cancelDeferred: async (owner, handle, options) => {
      expect(handle).toBe(privateHandle); oneShot(owner, handle, options);
      if (fail) throw new Error(token);
    },
    auth: { apiKey: { name: "Synthetic", check: async () => ({ type: "api_key" }),
      resolve: async ({ credential }) => {
        if (hold) { entered.release(); await held.promise; }
        if (fail) throw new Error(token);
        if (keyless) return { auth: {}, source: "synthetic-keyless" };
        return credential?.key ? { auth: { apiKey: credential.key, headers: { Authorization: `Bearer ${credential.key}` } } } : undefined;
      } } }, stream: run, streamSimple: run });
  if (deferred) runtime.registerNativeProvider({ id: "unapproved-provider", name: "Unapproved",
    getModels: () => [{ ...unapproved, provider: "unapproved-provider" }],
    auth: {}, stream: run, streamSimple: run });
  const approvedModels = multimodal ? [ref, { ...ref, type: "image" as const }, { ...ref, type: "classifier" as const }] : [ref];
  const models = createHostModels(runtime, approvedModels, policy);
  return { runtime, models, policy, requested, message, entered, held, admissions,
    model: models.getModel(ref.provider, ref.id)!,
    calls: () => calls, captured: () => captured, sendResultThroughOpenAI: () => { useWireAfterTool = true; },
    cleanup: () => { cleanup = true; }, denyOwner: () => { ownerAllowed = false; },
    hold: () => { hold = true; }, fail: () => { fail = true; }, fillCredentialDisk: () => { diskFull = true; },
    finalDelta: () => { finalDelta = true; message.content.unshift({ type: "text", text: "final delta" }); },
    resultOnly: () => { resultOnly = true; },
    holdUntilAbort: () => { heldProvider = true; finalDelta = true; message.content.unshift({ type: "text", text: "final delta" }); },
    providerClosed,
    observe: (observer: HostModelEventObserver["onEvent"]) => { eventObserver = observer; },
    eventAuthority: (check: () => void) => { eventGuard = check; },
    revoke: () => { approved = false; },
    abort: () => generation.abort(), onFence: (fn: () => void) => { onFence = fn; } };
}
const context = { messages: [{ role: "user" as const, content: "fixture", timestamp: 1 }],
  tools: [{ name: "fixture_tool", description: "fixture", parameters: { type: "object" as const } }] };

for (const method of ["stream", "streamSimple", "complete", "completeSimple"] as const) {
  test(`${method}: delegates actual host runtime; preserves JSON tool/thinking/options`, async () => {
    const f = await fixture();
    const options = { reasoning: "high" as const, maxTokens: 42, temperature: 0.2 };
    const value = f.models[method](f.model, context, options);
    const result = "result" in value ? await value.result() : await value;
    expect(result.stopReason).toBe("toolUse");
    expect(result.content).toEqual(f.message.content);
    expect(result.model).toBe(ref.id);
    expect(result.thinkingLevel).toBe("high");
    expect(f.calls()).toBe(1);
    expect(f.captured().options).toMatchObject({ ...options, apiKey: token, maxRetries: 0 });
    expect(f.captured().context.messages[0].toolsAdded).toEqual(context.tools);
    expect(f.requested.every((id) => id === ref.provider)).toBe(true);
    expect(JSON.stringify(result)).not.toContain(token);
    const reads = f.requested.length;
    expect(JSON.stringify(await f.models.getAuth(f.model))).not.toContain(token);
    expect((await f.models.getAuth(f.model))?.auth).toEqual({});
    expect(f.requested.length).toBe(reads); // No host auth resolution/cache in 1.3.
    f.abort();
    expect(f.captured().options.signal.aborted).toBe(true);
    expect(JSON.stringify(f.models.getAllModels())).not.toContain("Authorization");
  });
  for (const reason of ["revoke", "abort"] as const) {
    test(`${method}: ${reason} during held host auth prevents fake provider dispatch`, async () => {
      const f = await fixture(); f.hold();
      const value = f.models[method](f.model, context);
      const result = "result" in value ? value.result() : value;
      try { await bounded(f.entered.promise); f[reason](); } finally { f.held.release(); }
      expect((await result).stopReason).toBe("error");
      expect(f.calls()).toBe(0);
    });
  }
}
test("denied approval, auth failure and host logout never select another account", async () => {
  for (const action of ["revoke", "fail", "logout"] as const) {
    const f = await fixture();
    if (action === "logout") await f.runtime.logout(ref.provider); else f[action]();
    const result = await f.models.completeSimple(f.model, context);
    expect(result.stopReason).toBe("error"); expect(f.calls()).toBe(0);
    expect(JSON.stringify(result)).not.toContain(token);
    expect(f.requested.every((id) => id === ref.provider)).toBe(true);
  }
});
test("complete factory interface denies non-chat, deferred, auth UI, overrides and provider bypass", async () => {
  const f = await fixture();
  expect(f.models.getModel(ref.provider, "alternative")).toBeUndefined();
  expect(f.models.getAllModels()).toHaveLength(1);
  expect(await f.models.getAvailableOfType("classifier")).toEqual([]);
  expect(await f.models.getAvailableOfType("image")).toEqual([]);
  const handle = { id: "synthetic", provider: ref.provider, modelId: ref.id, api: f.model.api };
  expect((await f.models.fetchDeferred(f.model, handle)).stopReason).toBe("error");
  expect((await f.models.streamDeferred(f.model, handle).result()).stopReason).toBe("error");
  await expect(f.models.cancelDeferred(f.model, handle)).rejects.toThrow();
  const image: ImageModel<ImageApi> = { ...f.model, type: "image", output: ["image"] };
  const classifier: ClassifierModel<ClassifierApi> = { ...f.model, type: "classifier", compat: undefined };
  expect((await f.models.generateImages(image, { input: [] })).stopReason).toBe("error");
  expect((await f.models.classify(classifier, { state: {}, questions: {} })).stopReason).toBe("error");
  expect(() => f.models.logout(ref.provider)).toThrow();
  expect(() => f.models.login(ref.provider, "api_key", { prompt: async () => token, notify: () => {} })).toThrow();
  for (const options of [{ deferred: true }, { apiKey: "override" },
    { transformHeaders: async () => ({}) }, { onResponse: () => {} }, { maxRetries: 1 }]) {
    expect(() => f.models.streamSimple(f.model, context, options)).toThrow();
  }
  f.revoke();
  const provider = f.models.getProvider(ref.provider)!;
  expect((await provider.streamSimple(f.model, normalizeContext(context)).result()).stopReason).toBe("error");
  expect(f.calls()).toBe(0);
});

for (const kind of ["chat", "image", "classifier"] as const) test(`SDK 1.4 ${kind}: JSON identity crosses, private telemetry and callbacks do not`, async () => {
  const f = await fixture(kind !== "chat");
  const identity = { userAgent: { custom: "synthetic-client" }, attribution: { name: "Synthetic", url: "https://fixture.invalid" }, version: "1" };
  let spanReads = 0;
  const span = new Proxy({}, { get() { spanReads++; throw Error("Private span crossed the bridge"); },
    ownKeys() { spanReads++; throw Error("Private span was serialised"); } }) as NonNullable<SimpleStreamOptions["telemetry"]>;
  const invoke = () => kind === "chat" ? f.models.completeSimple(f.model, context, { identity, telemetry: span })
    : kind === "image" ? f.models.generateImages(f.models.getModelOfType("image", ref.provider, ref.id)!, imageContext, { identity, telemetry: span })
      : f.models.classify(f.models.getModelOfType("classifier", ref.provider, ref.id)!, classifierContext, { identity, telemetry: span });
  expect((await invoke()).stopReason).toBe(kind === "chat" ? "toolUse" : "stop");
  expect(f.calls()).toBe(1);
  expect(f.captured().options.identity).toEqual(identity);
  expect(f.captured().options.telemetry).not.toBe(span);
  expect(spanReads).toBe(0);
  expect(() => f.models.streamSimple(f.model, context, { identity: { version: () => token } } as never)).toThrow("Only JSON data");
  f.revoke();
  expect((await invoke()).stopReason).toBe("error");
  expect(f.calls()).toBe(1); expect(spanReads).toBe(0);
});
test("SDK 1.4 deferred: identity is data, telemetry stays local and exact private handle authority survives", async () => {
  const f = await fixture(false, false, true);
  const identity = { userAgent: "short" as const, attribution: null };
  const span = new Proxy({}, { get() { throw Error("Private deferred span crossed"); }, ownKeys() { throw Error("Private deferred span serialised"); } }) as NonNullable<SimpleStreamOptions["telemetry"]>;
  const first = await f.models.completeSimple(f.model, context, { deferred: true });
  expect(first.stopReason).toBe("deferred");
  expect((await f.models.fetchDeferred(f.model, first.deferred!, { identity, telemetry: span })).stopReason).toBe("stop");
  expect(f.captured().options.identity).toEqual(identity); expect(f.captured().options.telemetry).not.toBe(span);
  await f.models.cancelDeferred(f.model, first.deferred!, { identity, telemetry: span });
  expect(f.captured().options.identity).toEqual(identity); expect(f.captured().options.telemetry).not.toBe(span);
  expect(f.calls()).toBe(3);
});

const imageContext = { input: [{ type: "text" as const, text: "draw synthetic" }] };
const classifierContext = { state: { text: "synthetic", numbers: [1, 2] }, questions: {
  valid: { type: "bool" as const, instructions: "valid?", criteria: { true: "yes", false: "no" } } } };
for (const kind of ["image", "classifier"] as const) {
  const invoke = (f: Awaited<ReturnType<typeof fixture>>, override?: Record<string, unknown>, options?: Record<string, unknown>, direct = false) => {
    const provider = direct ? f.models.getProvider(ref.provider)! : f.models;
    return kind === "image"
      ? provider.generateImages!({ ...f.models.getModelOfType("image", ref.provider, ref.id)!, ...override }, imageContext, options)
      : provider.classify!({ ...f.models.getModelOfType("classifier", ref.provider, ref.id)!, ...override }, classifierContext, options);
  };
  test(`${kind}: public host runtime success, keyless and credential auth, typed options and sanitized cost/results`, async () => {
    for (const keyless of [false, true]) {
      const f = await fixture(true, keyless);
      const options = kind === "image" ? { metadata: { purpose: "fixture" }, timeoutMs: 12 } : { temperature: 0.5, timeoutMs: 12 };
      const result = await invoke(f, undefined, options);
      expect(result.stopReason).toBe("stop");
      expect(f.calls()).toBe(1);
      expect(f.captured().options).toMatchObject({ ...options, maxRetries: 0 });
      expect(f.captured().owner.api).toBe(kind === "image" ? "synthetic-images" : "synthetic-classifier");
      expect(f.captured().context).toEqual(kind === "image" ? imageContext : classifierContext);
      expect(f.admissions).toEqual([`${ref.provider}/${ref.id}/${kind === "image" ? "generateImages" : "classify"}`]);
      expect(JSON.stringify(result)).not.toContain(token);
      expect(result.usage?.totalTokens).toBe(5);
      if ("output" in result) {
        expect(result.output[0]).toEqual({ type: "image", data: "c3ludGhldGlj", mimeType: "image/png" });
        expect(result.usage?.cost.total).toBe(0.25);
      } else expect(result.answers.valid).toEqual({ type: "bool", probability: 0.9 });
      f.abort(); expect(f.captured().options.signal.aborted).toBe(true);
    }
  });
  for (const action of ["revoke", "abort"] as const) {
    test(`${kind}: ${action} before auth and during held auth prevents dispatch`, async () => {
      for (const held of [false, true]) {
        const f = await fixture(true);
        if (held) f.hold(); else f[action]();
        const pending = invoke(f);
        if (held) { try { await bounded(f.entered.promise); f[action](); } finally { f.held.release(); } }
        expect((await pending).stopReason).toBe("error"); expect(f.calls()).toBe(0);
      }
    });
  }
  test(`${kind}: auth failures/logout sanitized; no account fallback`, async () => {
    for (const action of ["fail", "logout"] as const) {
      const f = await fixture(true);
      if (action === "logout") await f.runtime.logout(ref.provider); else f.fail();
      const result = await invoke(f);
      expect(result.stopReason).toBe("error"); expect(f.calls()).toBe(0);
      expect(JSON.stringify(result)).not.toContain(token);
      expect(f.requested.every((id) => id === ref.provider)).toBe(true);
    }
  });
  test(`${kind}: foreign ownership, API/type spoofing and direct provider policy bypass denied`, async () => {
    const f = await fixture(true);
    for (const override of [{ id: "different" }, { provider: "different" }, { api: model.api }, { type: "chat" }]) {
      expect((await invoke(f, override)).stopReason).toBe("error");
    }
    f.revoke(); expect((await invoke(f, undefined, undefined, true)).stopReason).toBe("error");
    expect(f.calls()).toBe(0);
  });
  test(`${kind}: public transforms never execute before policy, even when approved`, async () => {
    for (const denied of [false, true]) {
      const f = await fixture(true);
      if (denied) f.revoke();
      const reads = f.requested.length;
      let callbacks = 0;
      const result = await invoke(f, undefined, { transformHeaders: async () => { callbacks++; return {}; } });
      expect(result.stopReason).toBe("error");
      expect(callbacks).toBe(0);
      expect(f.calls()).toBe(0);
      expect(f.requested.length).toBe(reads);
      expect(f.admissions).toEqual([]);
    }
  });
  test(`${kind}: public and direct allowed option values must be JSON data before admission`, async () => {
    class Invalid { value = 1; }
    const keys = ["timeoutMs", "maxRetryDelayMs", "maxRetries", kind === "image" ? "metadata" : "temperature"];
    for (const direct of [false, true]) {
      const f = await fixture(true);
      for (const key of keys) {
        for (const value of [() => 1, new Invalid(), NaN, Infinity, -Infinity]) {
          expect((await invoke(f, undefined, { [key]: value }, direct)).stopReason).toBe("error");
        }
      }
      expect(f.calls()).toBe(0);
      expect(f.admissions).toEqual([]);
    }
  });
  test(`${kind}: caller abort signal survives public preflight and combines with grant`, async () => {
    const f = await fixture(true);
    const caller = new AbortController();
    expect((await invoke(f, undefined, { signal: caller.signal, maxRetries: 0, maxRetryDelayMs: 0 })).stopReason).toBe("stop");
    expect(f.captured().options.maxRetryDelayMs).toBe(0);
    expect(f.captured().options.signal.aborted).toBe(false);
    caller.abort();
    expect(f.captured().options.signal.aborted).toBe(true);
    const aborted = await fixture(true);
    expect((await invoke(aborted, undefined, { signal: caller.signal })).stopReason).toBe("aborted");
    expect(aborted.calls()).toBe(0);
  });
  test(`${kind}: public model data and false API fail closed without stream fallback`, async () => {
    const f = await fixture(true);
    const reads = f.requested.length;
    for (const override of [{ api: "false-api" }, { extra: () => 1 }, { extra: new Date() }]) {
      expect((await invoke(f, override)).stopReason).toBe("error");
    }
    expect(f.calls()).toBe(0);
    expect(f.requested.length).toBe(reads);
    expect(f.admissions).toEqual([]);
  });
  test(`${kind}: keyless bridge auth describes no credentials, not host authentication`, async () => {
    const f = await fixture(true);
    const owner = f.models.getModelOfType(kind, ref.provider, ref.id)!;
    const reads = f.requested.length;
    const auth = await f.models.getAuth(owner);
    expect(auth?.auth).toEqual({});
    expect(auth?.source).toBe("host-bridge-keyless");
    expect(f.requested.length).toBe(reads);
    f.revoke();
    expect((await invoke(f)).stopReason).toBe("error");
    expect(f.calls()).toBe(0);
  });
  test(`${kind}: raw auth, transforms, retries and other-operation options denied even via provider`, async () => {
    const f = await fixture(true);
    for (const options of [{ apiKey: token }, { headers: { Authorization: token } }, { transformHeaders: () => ({}) },
      { onPayload: () => ({}) }, { maxRetries: 1 }, { deferred: true }, { size: "1024x1024" },
      kind === "image" ? { temperature: 1 } : { metadata: {} }]) {
      expect((await invoke(f, undefined, options, true)).stopReason).toBe("error");
    }
    expect(f.calls()).toBe(0);
  });
}
test("multimodal catalog keeps type-qualified shared IDs immutable, strips nested metadata and does not auto-approve", async () => {
  const f = await fixture(true);
  expect(f.models.getModels()).toHaveLength(1);
  expect(f.models.getAllModels()).toHaveLength(3);
  expect(await f.models.getAvailableOfType("image")).toHaveLength(1);
  expect(await f.models.getAvailableOfType("classifier")).toHaveLength(1);
  const image = f.models.getModelOfType("image", ref.provider, ref.id)!;
  expect(image.inputLimits).toEqual({ maxRequestBytes: 10000, images: { maxPerRequest: 2, resize: { maxWidth: 512 } } });
  expect(Object.isFrozen(image)).toBe(true); expect(Object.isFrozen(image.inputLimits!.images!.resize)).toBe(true);
  expect(JSON.stringify(f.models.getAllModels())).not.toContain(token);
  const chatOnly = createHostModels(f.runtime, [ref], f.policy);
  expect(chatOnly.getAllModels()).toHaveLength(1);
  expect((await chatOnly.generateImages(image, imageContext)).stopReason).toBe("error");
  expect(f.calls()).toBe(0);
  const port = { getPhysicalModel: f.runtime.getPhysicalModel.bind(f.runtime), stream: f.runtime.stream.bind(f.runtime), streamSimple: f.runtime.streamSimple.bind(f.runtime) };
  expect(() => createHostModels(port, [{ ...ref, type: "image" }], f.policy)).toThrow("unavailable");
});
test("non-JSON image bytes/class instances are denied rather than JSON-cloned", async () => {
  const f = await fixture(true);
  const image = f.models.getModelOfType("image", ref.provider, ref.id)!;
  const bad = { input: [{ type: "text" as const, text: "bad", bytes: new Uint8Array([1]) }] };
  expect((await f.models.generateImages(image, bad)).stopReason).toBe("error");
  expect(f.calls()).toBe(0);
});

for (const method of ["streamDeferred", "fetchDeferred", "cancelDeferred"] as const) {
  const invoke = (f: Awaited<ReturnType<typeof fixture>>, handle: any, options?: any, direct = false, owner = f.model) => {
    if (direct) {
      const provider = f.models.getProvider(ref.provider)!;
      return method === "cancelDeferred" ? provider.cancelDeferred!(owner, handle, options)
        : provider.fetchDeferred!(owner, handle, options).result();
    }
    return method === "streamDeferred" ? f.models.streamDeferred(owner, handle, options).result()
      : method === "fetchDeferred" ? f.models.fetchDeferred(owner, handle, options) : f.models.cancelDeferred(owner, handle, options);
  };
  const issue = async (f: Awaited<ReturnType<typeof fixture>>) => {
    const stream = f.models.streamSimple(f.model, context, { deferred: true });
    const events = []; for await (const event of stream) events.push(event);
    const receipt = await stream.result();
    expect(receipt.stopReason).toBe("deferred");
    expect(JSON.stringify([events, receipt])).not.toContain(token);
    expect(JSON.stringify([events, receipt])).not.toContain("private-provider-id");
    expect(JSON.stringify([events, receipt])).not.toContain("host-private");
    expect(receipt.deferred?.id).toMatch(/^[a-f0-9]{64}$/);
    expect(receipt.deferred?.data).toBeUndefined();
    return JSON.parse(JSON.stringify(receipt.deferred));
  };
  const denied = async (pending: ReturnType<typeof invoke>) => {
    if (method === "cancelDeferred") {
      let failure: unknown;
      try { await pending; } catch (error) { failure = error; }
      expect(failure).toBeInstanceOf(Error);
      expect((failure as Error).message).toBe("Host deferred cancellation denied or failed");
    } else {
      const result = await pending;
      expect(result?.stopReason).toBe("error");
      expect(JSON.stringify(result)).not.toContain(token);
      expect(JSON.stringify(result)).not.toContain("host-private");
    }
  };
  test(`${method}: host-issued safe JSON reference, actual root runtime dispatch and direct provider path`, async () => {
    for (const direct of [false, true]) {
      const f = await fixture(false, false, true); const handle = await issue(f);
      const result = await invoke(f, handle, { timeoutMs: 100, maxRetryDelayMs: 0, ...(method === "cancelDeferred" ? {} : { wait: 0 }) }, direct);
      if (method !== "cancelDeferred") expect(result?.stopReason).toBe("stop");
      expect(f.calls()).toBe(2);
      expect(f.captured().options).toMatchObject({ apiKey: token, maxRetries: 0, timeoutMs: 100 });
      expect(f.admissions).toContain(method === "cancelDeferred" ? "cancelDeferred" : "fetchDeferred");
    }
  });
  test(`${method}: unknown, swapped owner, private data and malformed references rejected before host auth`, async () => {
    const f = await fixture(false, false, true); const handle = await issue(f); const reads = f.requested.length;
    for (const direct of [false, true]) {
      for (const bad of [{ ...handle, id: "forged" }, { ...handle, provider: "foreign" }, { ...handle, modelId: "foreign" },
        { ...handle, api: "foreign" }, { ...handle, data: { token } }, { ...handle, id: Infinity }]) await denied(invoke(f, bad, undefined, direct));
      for (const owner of [{ ...f.model, provider: "foreign" }, { ...f.model, id: "foreign" }, { ...f.model, type: "image" as const }]) {
        await denied(invoke(f, handle, undefined, direct, owner as Model<Api>));
      }
    }
    expect(f.calls()).toBe(1); expect(f.requested.length).toBe(reads);
    f.denyOwner(); await denied(invoke(f, handle)); expect(f.calls()).toBe(1);
  });
  test(`${method}: transforms, credentials, callbacks, retries and non-JSON denied before admission`, async () => {
    const f = await fixture(false, false, true); const handle = await issue(f); const reads = f.requested.length;
    let callbacks = 0; const count = () => { callbacks++; return {}; };
    for (const direct of [false, true]) for (const options of [{ transformHeaders: count }, { onPayload: count }, { onResponse: count },
      { apiKey: token }, { headers: { Authorization: token } }, { env: {} }, { fetch: count }, { maxRetries: 1 },
      { wait: Infinity }, { timeoutMs: new Date() }, { maxRetryDelayMs: count }]) await denied(invoke(f, handle, options, direct));
    expect(callbacks).toBe(0); expect(f.calls()).toBe(1); expect(f.requested.length).toBe(reads);
    expect(f.admissions).toHaveLength(1);
  });
  for (const action of ["revoke", "abort"] as const) test(`${method}: ${action} before and during held auth blocks dispatch`, async () => {
    for (const held of [false, true]) {
      const f = await fixture(false, false, true); const handle = await issue(f);
      if (held) f.hold(); else f[action]();
      const pending = invoke(f, handle);
      // Bun's rejects matcher may synchronously wait: observe first, release, assert last.
      void pending.catch(() => {});
      if (held) { try { await bounded(f.entered.promise); f[action](); } finally { f.held.release(); } }
      await denied(pending); expect(f.calls()).toBe(1);
    }
  });
  test(`${method}: caller abort and host auth failure never dispatch or leak credentials`, async () => {
    for (const action of ["fail", "logout", "callerAbort"] as const) {
      const f = await fixture(false, false, true); const handle = await issue(f);
      const caller = new AbortController();
      if (action === "logout") await f.runtime.logout(ref.provider);
      else if (action === "fail") f.fail(); else caller.abort();
      await denied(invoke(f, handle, { signal: caller.signal }));
      expect(f.calls()).toBe(1);
      expect(f.requested.every((id) => id === ref.provider)).toBe(true);
    }
  });
  test(`${method}: keyless host auth and caller cancellation preserve host signal`, async () => {
    const f = await fixture(false, true, true); const handle = await issue(f);
    const caller = new AbortController();
    await invoke(f, handle, { signal: caller.signal });
    expect(f.calls()).toBe(2);
    expect(f.captured().options.apiKey).toBeUndefined();
    expect(f.captured().options.signal.aborted).toBe(false);
    caller.abort();
    expect(f.captured().options.signal.aborted).toBe(true);
  });
  test(`${method}: revocation during bounded authority admission denies before host auth`, async () => {
    const f = await fixture(false, false, true); const handle = await issue(f);
    const entered = barrier(), held = barrier();
    const original = f.policy.deferred!.authorize;
    f.policy.deferred!.authorize = async (...args) => {
      entered.release(); await held.promise; await original(...args);
    };
    const reads = f.requested.length;
    const pending = invoke(f, handle); void pending.catch(() => {});
    try { await bounded(entered.promise); f.revoke(); } finally { held.release(); }
    await denied(pending);
    expect(f.calls()).toBe(1); expect(f.requested.length).toBe(reads);
  });
  test(`${method}: caller model/handle/options mutation cannot change authority or physical owner`, async () => {
    for (const direct of [false, true]) for (const phase of ["authority", "hostAuth"] as const)
      for (const provider of [ref.provider, "unapproved-provider"]) {
      const f = await fixture(false, false, true); const handle = await issue(f);
      const owner = structuredClone(f.model);
      const expected = structuredClone(owner);
      const originalHandle = structuredClone(handle);
      const options = { timeoutMs: 100, maxRetries: 0 };
      const entered = barrier(), held = barrier();
      const authority = f.policy.deferred!;
      const seen: { model: unknown; handle: unknown }[] = [];
      const resolve = authority.resolve, authorize = authority.authorize, current = authority.assertCurrent;
      authority.resolve = (h, m) => { seen.push({ model: m, handle: h }); return resolve(h, m); };
      authority.authorize = async (m, op, h, signal) => {
        seen.push({ model: m, handle: h });
        if (phase === "authority") { entered.release(); await held.promise; }
        await authorize(m, op, h, signal);
      };
      authority.assertCurrent = (m, op, h, signal) => {
        seen.push({ model: m, handle: h }); current(m, op, h, signal);
      };
      if (phase === "hostAuth") f.hold();
      const pending = invoke(f, handle, options, direct, owner); void pending.catch(() => {});
      try {
        await bounded(phase === "authority" ? entered.promise : f.entered.promise);
        owner.provider = provider; owner.id = "unapproved-model";
        if (phase === "hostAuth") owner.api = "mutated-api";
        handle.provider = "unapproved-provider"; handle.modelId = "unapproved-model"; handle.id = "swapped";
        options.timeoutMs = 999;
      } finally { held.release(); f.held.release(); }
      const result = await pending;
      if (method !== "cancelDeferred") expect(result?.stopReason).toBe("stop");
      expect(f.calls()).toBe(2);
      expect(f.captured().owner).toMatchObject({ ...ref, api: expected.api });
      expect(f.captured().options.timeoutMs).toBe(100);
      expect(seen.length).toBeGreaterThanOrEqual(3);
      for (const item of seen) {
        expect(item.model).toBe(seen[0]!.model);
        expect(item.model).toEqual(expected);
        expect(Object.isFrozen(item.model)).toBe(true);
        expect(item.handle).toBe(seen[0]!.handle);
        expect(item.handle).toEqual(originalHandle);
        expect(Object.isFrozen(item.handle)).toBe(true);
      }
    }
  });
  test(`${method}: private authority errors are sanitized without dispatch`, async () => {
    const f = await fixture(false, false, true); const handle = await issue(f);
    const reads = f.requested.length;
    f.policy.deferred!.authorize = async () => { throw new Error(`${token}/host-private-marker`); };
    const pending = invoke(f, handle); void pending.catch(() => {});
    await denied(pending);
    expect(f.calls()).toBe(1); expect(f.requested.length).toBe(reads);
  });
  test(`${method}: post-auth provider failure is sanitized`, async () => {
    const f = await fixture(false, false, true); const handle = await issue(f);
    if (method === "cancelDeferred") f.runtime.getProvider(ref.provider)!.cancelDeferred = async () => { throw new Error(token); };
    else f.runtime.getProvider(ref.provider)!.fetchDeferred = () => { throw new Error(token); };
    await denied(invoke(f, handle));
  });
  test(`${method}: reopened bridge uses host-owned authority, not a local handle registry`, async () => {
    const f = await fixture(false, false, true); const handle = await issue(f);
    const reopened = { ...f, models: createHostModels(f.runtime, [ref], f.policy) };
    await invoke(reopened, JSON.parse(JSON.stringify(handle)));
    expect(f.calls()).toBe(2);
    // This proves bridge recreation only, not production/process recovery storage.
  });
}
for (const method of ["stream", "streamSimple", "complete", "completeSimple"] as const) {
  test(`${method}: unsafe authority projection fails closed for initial deferred receipt`, async () => {
    const f = await fixture(false, false, true);
    f.policy.deferred!.project = (raw) => raw;
    const value = f.models[method](f.model, context, { deferred: true });
    const result = "result" in value ? await value.result() : await value;
    expect(result.stopReason).toBe("error");
    expect(JSON.stringify(result)).not.toContain(token);
    expect(JSON.stringify(result)).not.toContain("private-provider-id");
    expect(JSON.stringify(result)).not.toContain("host-private");
    expect(result.deferred).toBeUndefined();
  });
}
test("deferred cancel has explicit exact-owner cleanup grant after spend withdrawal", async () => {
  const f = await fixture(false, false, true);
  const handle = (await f.models.completeSimple(f.model, context, { deferred: true })).deferred!;
  f.revoke(); f.cleanup();
  expect((await f.models.fetchDeferred(f.model, handle)).stopReason).toBe("error");
  await f.models.cancelDeferred(f.model, handle); expect(f.calls()).toBe(2);
  f.denyOwner(); await expect(f.models.cancelDeferred(f.model, handle)).rejects.toThrow(); expect(f.calls()).toBe(2);
});

for (const method of ["stream", "streamSimple", "complete", "completeSimple"] as const) {
  test(`${method}: public preflight snapshots before keyless factory auth yields`, async () => {
    const f = await fixture(false, false, true);
    const owner = structuredClone(f.model);
    const ctx = structuredClone(context);
    const options = { deferred: true, maxTokens: 42, metadata: { purpose: "original" } };
    const value = f.models[method](owner, ctx, options);
    owner.provider = "unapproved-provider"; owner.id = "unapproved-model"; owner.api = "mutated-api";
    ctx.messages[0]!.content = "mutated"; options.maxTokens = 999; options.metadata.purpose = "mutated";
    const result = "result" in value ? await value.result() : await value;
    expect(result.stopReason).toBe("deferred");
    expect(result.deferred).toMatchObject({ provider: ref.provider, modelId: ref.id, api: model.api });
    expect(f.calls()).toBe(1);
    expect(f.captured().owner).toMatchObject({ ...ref, api: model.api });
    expect(JSON.stringify(f.captured().context.messages)).toContain("fixture");
    expect(JSON.stringify(f.captured().context.messages)).not.toContain("mutated");
    expect(f.captured().options).toMatchObject({ maxTokens: 42, metadata: { purpose: "original" } });
    expect(f.admissions).toEqual([`${ref.provider}/${ref.id}/chat`]);
  });
}

test("chat transcript detachment preserves JSON projection and provider ownership", async () => {
  const f = await fixture();
  const ctx = structuredClone(context);
  const message = ctx.messages[0]!;
  const metadata = { empty: undefined, array: [undefined, -0, 'unchanged'], ...JSON.parse('{"__proto__":{"own":true}}') };
  Object.defineProperty(message, 'fixtureMetadata', { value: metadata, enumerable: true });
  const expected = JSON.parse(JSON.stringify(metadata));
  const pending = f.models.completeSimple(f.model, ctx);
  metadata.array[2] = 'caller changed';
  expect((await pending).stopReason).toBe('toolUse');
  const captured = (f.captured().context as { messages: Record<string, unknown>[] }).messages.find(item => Object.hasOwn(item, 'fixtureMetadata'));
  expect(captured?.fixtureMetadata).toEqual(expected);
  expect(Object.hasOwn(captured?.fixtureMetadata as object, '__proto__')).toBe(true);
  expect(Object.getPrototypeOf(captured?.fixtureMetadata)).toBe(Object.prototype);
});

test("image capability: authorization, real post-auth fence, and accepted SQLite recovery", async () => {
  const image = { type: "image" as const, data: "c3ludGhldGlj", mimeType: "image/png" };
  // Registration starts a background availability refresh even with refreshOnCreate:false.
  const baseline = await fixture(false, true, false, true);
  expect(baseline.requested).toEqual([]);
  await new Promise((resolve) => setTimeout(resolve, 0));
  expect(baseline.requested).toEqual([ref.provider, ref.provider]);
  expect(baseline.calls()).toBe(0);
  for (const role of ["user", "toolResult"] as const) {
    const ctx = { messages: [role === "user"
      ? { role, content: [image], timestamp: 1 }
      : { role, content: [image], toolCallId: "call-1", toolName: "fixture_tool", isError: false, timestamp: 1 }] };
    for (const phase of ["authorize", "post-auth"] as const) {
      const f = await fixture(false, true, false, true);
      // Settle registration plus an explicit public refresh before counting dispatch auth.
      await f.runtime.refresh({ allowNetwork: false });
      const initialReads = f.requested.length;
      expect(initialReads).toBe(4);
      const physical = f.runtime.getPhysicalModel(ref.provider, ref.id)!;
      // The SDK catalog preserves the NativeProvider getModels() object, not a clone.
      expect(f.runtime.getPhysicalModel(ref.provider, ref.id)).toBe(physical);
      const revoke = () => {
        physical.input.splice(0, physical.input.length, "text");
        expect(f.runtime.getPhysicalModel(ref.provider, ref.id)!.input).toEqual(["text"]);
      };
      if (phase === "authorize") f.policy.authorize = async () => { await Promise.resolve(); revoke(); };
      else f.hold();
      const pending = f.models.completeSimple(f.model, ctx);
      if (phase === "post-auth") {
        try { await bounded(f.entered.promise); revoke(); } finally { f.held.release(); }
      }
      const result = await pending;
      expect(result.stopReason).toBe("error");
      expect(result.errorMessage).toBe(modelFailureDetail({ phase: phase === "authorize" ? "admission" : "provider", category: "unknown", ...(phase === "post-auth" ? { upstreamMessage: "Model owner changed" } : {}) }));
      expect(f.calls()).toBe(0);
      expect(JSON.stringify(result)).not.toContain(token);
      expect(f.requested.length - initialReads).toBe(phase === "authorize" ? 0 : 1);
      // Text-only requests remain legal on the same downgraded physical owner.
      f.policy.authorize = async () => {};
      expect((await f.models.completeSimple(f.model, context)).stopReason).toBe("toolUse");
      expect(f.calls()).toBe(1);
    }
  }
  const f = await fixture(false, true, false, true);
  const directory = await mkdtemp(join(process.env.PICLAW_WORKSPACE!, "image-recovery-"));
  const path = join(directory, "candidate.sqlite");
  const registry = createRegistry();
  const open = async () => Harness.open(await SqliteStorage.open(new BunSqliteDatabase(path)), {
    models: f.models, registry:withTaskModelRequestScope(registry), settings: { retry: { enabled: false }, compaction: { enabled: false } },
  }, durableContext);
  let harness = await open();
  try {
    const root = await harness.root(durableContext, { agent: { model: { provider: ref.provider, modelId: ref.id } } });
    f.message.content = [{ type: "text", text: "Image accepted" }];
    f.message.stopReason = "stop";
    const accepted = await root.submit({ type: "input", requestId: "accepted-image", content: [image] }, durableContext);
    expect((await accepted.wait(durableContext)).status).toBe("done");
    const before = await accepted.status(durableContext);
    const callsBeforeReopen = f.calls();
    await harness.close(durableContext);
    f.runtime.getPhysicalModel(ref.provider, ref.id)!.input.splice(0, 2, "text");
    expect(f.runtime.getPhysicalModel(ref.provider, ref.id)!.input).toEqual(["text"]);
    f.policy.authorize = async () => {};
    harness = await open();
    const recovered = (await harness.submission(accepted.id, durableContext))!;
    expect(await recovered.status(durableContext)).toEqual(before);
    expect(f.calls()).toBe(callsBeforeReopen);
    const reopenedRoot = await harness.root(durableContext);
    expect(JSON.stringify((await reopenedRoot.context(durableContext)).messages)).toContain(image.data);
    const continuation = await reopenedRoot.submit({ type: "input", requestId: "after-capability-change", content: "Continue" }, durableContext);
    await continuation.wait(durableContext);
    expect((await continuation.status(durableContext)).status).toBe("unanswered");
    expect(f.calls()).toBe(callsBeforeReopen);
  } finally { await harness.close(durableContext); await rm(directory, { recursive: true, force: true }); }
});

for (const mode of ['vision', 'text-only', 'oversized', 'malformed'] as const) test(`native read PNG uses the stock provider: ${mode}`, async () => {
  const sharp = (await import('sharp')).default;
  const small = await sharp({ create: { width: 32, height: 24, channels: 3, background: '#2970b5' } }).png().toBuffer();
  const pixels = Buffer.alloc(360 * 300 * 3);
  if (mode === 'oversized') {
    let next = 1837441;
    for (let i = 0; i < pixels.length; i++) {
      next ^= next << 13; next ^= next >>> 17; next ^= next << 5;
      pixels[i] = next & 255;
    }
  }
  const bytes = mode === 'malformed' ? small.subarray(0, 20) : mode === 'oversized'
    ? await sharp(pixels, { raw: { width: 360, height: 300, channels: 3 } }).png().toBuffer() : small;
  const png = bytes.toString('base64');
  if (mode === 'oversized') expect(png.length).toBeGreaterThan(256 * 1024);
  const directory = await mkdtemp(join(process.env.PICLAW_WORKSPACE!, 'read-png-'));
  const file = join(directory, 'sample.png');
  await writeFile(file, bytes);
  const f = await fixture(false, false, false, mode !== 'text-only');
  f.message.content = [{ type: 'toolCall', id: 'read-png', name: 'read', arguments: { path: 'sample.png' } }];
  f.sendResultThroughOpenAI();
  const registry = createRegistry();
  const tools = createHostBuiltinTools({ cwd: directory, names: ['read'], authority: { assertAllowed() {} } });
  const extension = defineExtension({ name: 'read-png', tools });
  registry.install(extension);
  const savedFetch = globalThis.fetch;
  const requests: string[] = [];
  const event = { id: 'synthetic', object: 'chat.completion.chunk', created: 1, model: ref.id,
    choices: [{ index: 0, delta: { role: 'assistant', content: 'Provider received result' }, finish_reason: 'stop' }] };
  globalThis.fetch = Object.assign(async (input: string | URL | Request, init?: RequestInit) => {
    const request = new Request(input, init);
    expect(new URL(request.url).hostname).toBe('fixture.invalid');
    requests.push(await request.text());
    return new Response(`data: ${JSON.stringify(event)}\n\ndata: [DONE]\n\n`, { headers: { 'Content-Type': 'text/event-stream' } });
  }, { preconnect: () => { throw Error('No network'); } }) as typeof fetch;
  const open = async () => Harness.open(await SqliteStorage.open(new BunSqliteDatabase(join(directory, 'candidate.sqlite'))), {
    models: f.models, registry: withTaskModelRequestScope(registry), settings: { retry: { enabled: false }, compaction: { enabled: false } },
  }, durableContext);
  let harness: Harness | undefined;
  try {
    harness = await open();
    const root = await harness.root(durableContext, { agent: { model: { provider: ref.provider, modelId: ref.id }, extensions: [extension], tools } });
    const submission = await root.submit({ type: 'input', requestId: 'native-read-png', content: 'Read the image' }, durableContext);
    expect((await submission.wait(durableContext)).status).toBe('done');
    expect(f.calls()).toBe(2);
    expect(requests).toHaveLength(1);
    if (mode === 'vision') expect(requests[0]).toContain(`data:image/png;base64,${png}`);
    else {
      expect(requests[0]).not.toContain('data:image/');
      expect(JSON.stringify(f.captured().context)).not.toContain(png);
      expect(requests[0]).toContain(mode === 'text-only' ? '(tool image omitted: model does not support images)'
        : mode === 'oversized' ? 'exceeds the persistence budget' : 'Image omitted');
    }
    const history = (await root.context(durableContext)).messages;
    const stored = history.find(message => message.role === 'toolResult');
    if (mode === 'vision' || mode === 'text-only') {
      expect(stored?.content).toContainEqual({ type: 'image', data: png, mimeType: 'image/png' });
    } else expect(stored?.content.every(block => block.type === 'text')).toBe(true);
    await harness.close(durableContext);
    harness = undefined;
    harness = await open();
    const reopened = await harness.root(durableContext);
    expect((await reopened.context(durableContext)).messages.find(message => message.role === 'toolResult')).toEqual(stored);
    expect(f.calls()).toBe(2);
    expect((await readFile(file)).toString('base64')).toBe(png);
  } finally {
    globalThis.fetch = savedFetch;
    await harness?.close(durableContext);
    await rm(directory, { recursive: true, force: true });
  }
});

test("post-admission fence observes revocation queued during header preparation", async () => {
  const f = await fixture();
  f.onFence(() => queueMicrotask(() => { f.revoke(); f.abort(); }));
  const result = await f.models.completeSimple(f.model, context);
  expect(result.stopReason).toBe("error");
  expect(f.calls()).toBe(0);
});

test("accepted limitation: public transformHeaders is awaited, not an atomic dispatch fence", async () => {
  const f = await fixture();
  const current = f.policy.assertCurrent;
  let checks = 0;
  f.policy.assertCurrent = (owner, kind, signal) => {
    current(owner, kind, signal);
    if (++checks === 3) queueMicrotask(() => { f.revoke(); f.abort(); });
  };
  await f.models.completeSimple(f.model, context);
  // Revocation after the final bridge fence still precedes root provider entry.
  // A cooperative transport sees abort; no asynchronous hook makes SDK entry atomic.
  expect(checks).toBeGreaterThanOrEqual(3);
  expect(f.calls()).toBe(1);
  expect(f.captured().options.signal.aborted).toBe(true);
});

for (const method of ["stream", "streamSimple", "complete", "completeSimple"] as const) for (const failed of [false, true]) {
  test(`${method}: optional observer failure on terminal preserves original outcome/telemetry; providerError=${failed}`, async () => {
    const f = await fixture(false, false, false, false, failed, `HTTP 504 timed out ${token}`);
    const settlements: AssistantMessage[] = [], records: LogRecord[] = [];
    let observers = 0;
    f.policy.observeUsage = message => { settlements.push(structuredClone(message)); };
    f.observe(() => { observers++; throw Error(token); });
    const sink = (record: LogRecord) => { records.push(record); }; addLogSink(sink);
    try {
      const value = f.models[method](f.model, context);
      const result = "result" in value ? await value.result() : await value;
      expect(result.stopReason).toBe(failed ? "error" : "toolUse");
      expect(settlements).toHaveLength(1);
      expect(result.usage).toEqual(settlements[0]!.usage);
      if (failed) expect(parseModelFailure(result.errorMessage)).toEqual({ phase: "provider", category: "timeout", httpStatus: 504, upstreamMessage: modelFailureUpstreamMessage(`HTTP 504 timed out ${token}`) });
      else expect(result.content).toEqual(f.message.content);
      expect(observers).toBe(1); expect(f.calls()).toBe(1);
      expect(records.filter(record => record.operation === "durable_model.observer_failed")).toHaveLength(1);
      expect(JSON.stringify([result, records])).not.toContain(token);
    } finally { removeLogSink(sink); }
  });
}

test("optional observer failure on final delta detaches while provider terminal still settles once", async () => {
  const f = await fixture(); f.finalDelta();
  let observers = 0, settlements = 0;
  f.observe(() => { observers++; throw Error(token); });
  f.policy.observeUsage = () => { settlements++; };
  const result = await f.models.completeSimple(f.model, context);
  expect(result.stopReason).toBe("toolUse"); expect(result.content).toEqual(f.message.content);
  expect(result.usage).toEqual(f.message.usage);
  expect(observers).toBe(1); expect(settlements).toBe(1); expect(f.calls()).toBe(1);
  expect(f.captured().options.signal.aborted).toBe(false);
});

test("optional observer mutations never change provider terminal or usage evidence", async () => {
  const f = await fixture(); f.finalDelta();
  let settled: AssistantMessage | undefined;
  f.observe(event => {
    if ("partial" in event) { event.partial.usage.input = 999; event.partial.content.length = 0; }
    if (event.type === "done") { event.message.usage.input = 999; event.message.content.length = 0; }
  });
  f.policy.observeUsage = message => {
    settled = structuredClone(message);
    message.usage.input = 777; message.content.length = 0;
  };
  const stream = f.models.streamSimple(f.model, context);
  const seen: string[] = [];
  for await (const event of stream) {
    seen.push(event.type);
    if (event.type === "text_delta") {
      expect(event.partial.content).toEqual(f.message.content);
      expect(event.partial.usage).toEqual(f.message.usage);
      event.partial.usage.input = 888; event.partial.content.length = 0;
    }
  }
  const result = await stream.result();
  expect(seen).toEqual(["text_delta", "done"]);
  expect(result.content).toEqual(f.message.content); expect(result.usage).toEqual(f.message.usage);
  expect(settled?.content).toEqual(f.message.content); expect(settled?.usage).toEqual(f.message.usage);
  expect(f.calls()).toBe(1);
});

test("ordinary synchronous observer return values do not detach notification", async () => {
  const f = await fixture(); f.finalDelta(); const seen: string[] = [];
  f.observe(event => seen.push(event.type));
  const result = await f.models.completeSimple(f.model, context);
  expect(result.stopReason).toBe("toolUse"); expect(result.content).toEqual(f.message.content);
  expect(seen).toEqual(["text_delta", "done"]); expect(f.calls()).toBe(1);
});

test("rejected asynchronous observer cannot poison result publication or produce unhandled rejection", async () => {
  const f = await fixture();
  f.observe(async () => { throw Error(token); });
  const result = await f.models.completeSimple(f.model, context); await Bun.sleep(0);
  expect(result.stopReason).toBe("toolUse"); expect(result.content).toEqual(f.message.content);
  expect(result.usage).toEqual(f.message.usage); expect(f.calls()).toBe(1);
});

for (const boundary of ['source', 'cancel'] as const) for (const observed of [false, true]) for (const streamed of [false, true]) {
  test(`live publication rechecks authority after telemetry; ${boundary}, observer=${observed}, streamed=${streamed}`, async () => {
    const f = await fixture(); let current = true, retentions = 0, settlements = 0;
    // Keep the complete expected terminal deterministic: the SDK stream stamps
    // duration only when its wall-clock creation shares the message's millisecond.
    f.message.durationMs = 7;
    const retained: AssistantMessage[] = [];
    f.policy.captureSourceGuard = () => () => { if (!current) throw Error(token); };
    if (observed) f.observe(() => {});
    f.policy.observeUsage = message => { retentions++; retained.push(structuredClone(message)); settlements++; if (boundary === 'source') current = false; else f.abort(); };
    const stream = streamed ? f.models.streamSimple(f.model, context) : undefined;
    const events: string[] = [];
    if (stream) for await (const event of stream) events.push(event.type);
    const result = stream ? await stream.result() : await f.models.completeSimple(f.model, context);
    expect(result.stopReason).toBe('error'); expect(parseModelFailure(result.errorMessage)?.phase).toBe('source');
    expect(result.usage).toEqual(f.message.usage); expect(JSON.stringify(result)).not.toContain(token);
    expect(retained).toEqual([f.message]); expect(retentions).toBe(1); expect(settlements).toBe(1); expect(f.calls()).toBe(1);
    expect(events).not.toContain('done'); if (stream) expect(events.at(-1)).toBe('error');
  });
}

test("late observer rejection after SDK-visible result publication preserves outcome and at-most-once settlement", async () => {
  const f = await fixture(), release = barrier(); let observers = 0, settlements = 0;
  f.observe(() => { observers++; return release.promise.then(() => { throw Error(token); }); });
  f.policy.observeUsage = () => { settlements++; };
  try {
    const result = await bounded(f.models.completeSimple(f.model, context));
    const published = JSON.stringify(result);
    expect(result.stopReason).toBe("toolUse"); expect(result.content).toEqual(f.message.content);
    expect(result.usage).toEqual(f.message.usage); expect(settlements).toBe(1);
    release.release(); await Bun.sleep(0);
    expect(JSON.stringify(result)).toBe(published);
    expect(observers).toBe(1); expect(settlements).toBe(1); expect(f.calls()).toBe(1);
  } finally { release.release(); await Bun.sleep(0); }
});

test("mandatory event authority failure remains fatal after retaining the full original terminal before the fence", async () => {
  const f = await fixture(); let observers = 0, settlements = 0;
  const retained: AssistantMessage[] = [], order: string[] = [];
  f.eventAuthority(() => { order.push('fence'); throw Error(token); });
  f.observe(() => { observers++; });
  f.policy.observeUsage = message => { retained.push(structuredClone(message)); order.push('retain'); };
  const result = await f.models.completeSimple(f.model, context);
  expect(result.stopReason).toBe("error"); expect(parseModelFailure(result.errorMessage)?.phase).toBe("source");
  expect(result.usage).toEqual(f.message.usage);
  expect(retained).toHaveLength(1); expect(retained[0]).toMatchObject({ content: f.message.content, usage: f.message.usage, stopReason: f.message.stopReason });
  expect(order).toEqual(['retain', 'fence']);
  expect(observers).toBe(0); expect(settlements).toBe(0); expect(f.calls()).toBe(1);
  expect(JSON.stringify(result)).not.toContain(token);
});

test('mandatory nonterminal fence failure drains and retains the actual terminal without provider or observation replay', async () => {
  const f = await fixture(); f.finalDelta();
  const retained: AssistantMessage[] = [], order: string[] = []; let settlements = 0, observers = 0;
  f.eventAuthority(() => { order.push('fence'); throw Error(token); }); f.observe(() => { observers++; });
  f.policy.observeUsage = message => { retained.push(structuredClone(message)); order.push('retain'); };
  const result = await f.models.completeSimple(f.model, context);
  expect(parseModelFailure(result.errorMessage)?.phase).toBe('source'); expect(result.stopReason).toBe('error');
  expect(retained).toHaveLength(1); expect(retained[0]).toMatchObject({ content: f.message.content, usage: f.message.usage, stopReason: f.message.stopReason });
  expect(order).toEqual(['fence', 'retain']); expect(f.captured().options.signal.aborted).toBe(true);
  expect(f.calls()).toBe(1); expect(settlements).toBe(0); expect(observers).toBe(0);
});

test('result-only terminal is retained before its final mandatory authority check', async () => {
  const f = await fixture(); f.resultOnly(); const order: string[] = []; let settlements = 0;
  f.eventAuthority(() => { order.push('fence'); throw Error(token); }); f.observe(() => {});
  f.policy.observeUsage = message => { expect(message.content).toEqual(f.message.content); order.push('retain'); };
  const result = await f.models.completeSimple(f.model, context);
  expect(parseModelFailure(result.errorMessage)?.phase).toBe('source'); expect(result.usage).toEqual(f.message.usage);
  expect(order).toEqual(['retain', 'fence']); expect(settlements).toBe(0); expect(f.calls()).toBe(1);
});

test("terminal projection failure cannot erase validated original usage", async () => {
  const f = await fixture(); Object.assign(f.message, { unsupportedProviderMetadata: new Date() });
  const observations:AssistantMessage[]=[];f.policy.observeUsage=message=>{observations.push(message);};
  const result = await f.models.completeSimple(f.model, context);
  expect(result.stopReason).toBe("error");
  expect(result.usage).toEqual(f.message.usage);
  expect(parseModelFailure(result.errorMessage)?.phase).toBe("conversion");
  expect(observations).toHaveLength(1);expect(observations[0]!.usage).toEqual(f.message.usage);
  expect(f.calls()).toBe(1);
});

test("provider error facts survive a simultaneous mandatory observer authority failure", async () => {
  const f = await fixture(false, false, false, false, true, `HTTP 504 timed out ${token}`);
  f.eventAuthority(() => { throw Error("source authority revoked"); }); f.observe(() => {});
  const result = await f.models.completeSimple(f.model, context);
  expect(result.stopReason).toBe("error");
  expect(parseModelFailure(result.errorMessage)).toEqual({ phase: "source", category: "timeout", httpStatus: 504, upstreamMessage: modelFailureUpstreamMessage(`HTTP 504 timed out ${token}`) });
  expect(result.usage.cost.total).toBe(0.3); expect(f.calls()).toBe(1);
  expect(JSON.stringify(result)).not.toContain(token);
});

test("result-only provider error is classified before the mandatory post-result fence", async () => {
  const f = await fixture(false, false, false, false, true, `HTTP 504 timed out ${token}`); f.resultOnly();
  let observers = 0;
  f.eventAuthority(() => { throw Error("result authority revoked"); }); f.observe(() => { observers++; });
  const result = await f.models.completeSimple(f.model, context);
  expect(result.stopReason).toBe("error");
  expect(parseModelFailure(result.errorMessage)).toEqual({ phase: "source", category: "timeout", httpStatus: 504, upstreamMessage: modelFailureUpstreamMessage(`HTTP 504 timed out ${token}`) });
  expect(result.usage.cost.total).toBe(0.3); expect(observers).toBe(0); expect(f.calls()).toBe(1);
});

test("nonterminal authority failure aborts and joins the actual provider result without replay", async () => {
  const f = await fixture(); f.holdUntilAbort(); let observers = 0;
  f.eventAuthority(() => { throw Error("stream authority revoked"); }); f.observe(() => { observers++; });
  try {
    const result = await bounded(f.models.completeSimple(f.model, context));
    await bounded(f.providerClosed.promise);
    expect(f.captured().options.signal.aborted).toBe(true);
    expect(result.stopReason).toBe("error"); expect(parseModelFailure(result.errorMessage)?.phase).toBe("source");
    expect(result.usage).toEqual(f.message.usage); expect(observers).toBe(0); expect(f.calls()).toBe(1);
  } finally { f.abort(); await bounded(f.providerClosed.promise); }
});

test("asynchronous event authority is rejected rather than ignored as an optional observer", async () => {
  const f = await fixture(); let observers = 0;
  f.eventAuthority(async () => { throw Error(token); });
  f.observe(() => { observers++; });
  const result = await f.models.completeSimple(f.model, context); await Bun.sleep(0);
  expect(result.stopReason).toBe("error"); expect(parseModelFailure(result.errorMessage)?.phase).toBe("source");
  expect(result.usage).toEqual(f.message.usage); expect(observers).toBe(0); expect(f.calls()).toBe(1);
  expect(JSON.stringify(result)).not.toContain(token);
});

test("event authority is rechecked after result publication before accounting or SDK success", async () => {
  const f = await fixture(); let settlements = 0;
  f.observe(() => { f.eventAuthority(() => { throw Error(token); }); });
  f.policy.observeUsage = () => { settlements++; };
  const result = await f.models.completeSimple(f.model, context);
  expect(result.stopReason).toBe("error"); expect(parseModelFailure(result.errorMessage)?.phase).toBe("source");
  expect(result.usage).toEqual(f.message.usage); expect(settlements).toBe(1); expect(f.calls()).toBe(1);
});

test('failed host request preserves validated reported usage without private diagnostics', async () => {
  const f = await fixture(false, false, false, false, true);
  const result = await f.models.complete(f.model, context);
  expect(result.stopReason).toBe('error');
  expect(result.usage).toMatchObject({ input: 2, output: 3, totalTokens: 5, cost: { input: 0.1, output: 0.2, total: 0.3 } });
  expect(JSON.stringify(result)).not.toContain(token);
  expect(result.content).toEqual([]);
  expect(f.calls()).toBe(1);
});

test("provider failure preserves safe category, accounting and a single dispatch", async () => {
  const f = await fixture(false, false, false, false, true, `HTTP 504 timed out; Authorization: Bearer ${token}`);
  const records: LogRecord[] = [], sink = (record: LogRecord) => { records.push(record); };
  let settlements = 0;
  f.policy.observeUsage = () => { settlements++; };
  addLogSink(sink);
  try {
    const result = await f.models.completeSimple(f.model, context);
    expect(result.stopReason).toBe("error");
    expect(parseModelFailure(result.errorMessage)).toEqual({ phase: "provider", category: "timeout", httpStatus: 504, upstreamMessage: modelFailureUpstreamMessage(`HTTP 504 timed out; Authorization: Bearer ${token}`) });
    expect(f.calls()).toBe(1); expect(settlements).toBe(1);
    expect(result.usage.cost.total).toBe(0.3);
    expect(records.filter(record => record.operation === "durable_model.request_failed")).toHaveLength(1);
    expect(records.find(record => record.operation === "durable_model.request_failed")).toMatchObject({ phase: "provider", category: "timeout", httpStatus: 504 });
    expect(JSON.stringify([result, records])).not.toContain(token);
  } finally { removeLogSink(sink); }
});

test("admission failure reports its stage without dispatch or private exception text", async () => {
  const f = await fixture();
  f.policy.authorize = async () => { throw Error(`Invalid API key: ${token}`); };
  const result = await f.models.completeSimple(f.model, context);
  expect(result.stopReason).toBe("error");
  expect(result.errorMessage).toBe("Host model request failed [phase=admission; category=authentication]");
  expect(f.calls()).toBe(0);
  expect(JSON.stringify(result)).not.toContain(token);
});

for (const invalid of ['invalid-usage', 'wrong-owner'] as const) test(`failed host usage rejects ${invalid} without disclosing diagnostics`, async () => {
  const f = await fixture(false, false, false, false, invalid);
  const result = await f.models.complete(f.model, context);
  expect(result.stopReason).toBe('error');
  expect(result.usage).toEqual({ input: 0, output: 0, cacheRead: 0, cacheWrite: 0, totalTokens: 0,
    cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 } });
  expect(JSON.stringify(result)).not.toContain(token);
  expect(result.content).toEqual([]);
  expect(f.calls()).toBe(1);
});

for (const archiveFails of [false, true]) for (const exhausted of [false, true]) test(`SDK bounded retry retains failures and never repeats committed tools: exhausted=${exhausted}, archiveFails=${archiveFails}`, async () => {
  const { retainModelFailureEvidence } = await import("../../runtime/durable-engine/src/host-model-failure-evidence.js");
  const { readdir, readFile } = await import("node:fs/promises");
  const f = await fixture(false, true, false, false, exhausted ? "retry-always" : "retry-once", "HTTP 504 timed out; upstream request interrupted");
  const directory = await mkdtemp(join(process.env.PICLAW_WORKSPACE!, "retained-model-retry-"));
  const observations: AssistantMessage[] = [];
  f.policy.observeUsage = message => { observations.push(structuredClone(message)); };
  f.policy.retainFailure = evidence => {
    if (archiveFails) throw Error("fixture evidence storage unavailable");
    return retainModelFailureEvidence(join(directory, "failures"), evidence);
  };
  let effects = 0;
  const tool = defineTool({name: "fixture_tool", description: "Committed effect counter", callers: ["model"], replay: "unsafe", parameters: Type.Object({value:Type.Number()}), execute: async () => {effects++;return {output:[{type:"text",text:"effect committed"}]};}});
  const registry = createRegistry(); registry.install(defineExtension({name:"retained-retry-fixture", tools:[tool]}));
  const harness = await Harness.open(await SqliteStorage.open(new BunSqliteDatabase(join(directory,"sdk.sqlite"))), {models:f.models, registry:withTaskModelRequestScope(registry),
    settings:{retry:{enabled:true,maxRetries:1,baseDelayMs:1},compaction:{enabled:false}}}, durableContext);
  try {
    const root = await harness.root(durableContext,{agent:{model:{provider:ref.provider,modelId:ref.id},tools:[tool]}});
    const submitted = await root.submit({type:"input",requestId:"retained-retry",content:"Perform one effect and continue"},durableContext);
    expect((await submitted.wait(durableContext)).status).toBe(exhausted ? "unanswered" : "done");
    expect(effects).toBe(1); expect(f.calls()).toBe(3);
    expect(observations.map(message=>message.stopReason)).toEqual(exhausted ? ["toolUse","error","error"] : ["toolUse","error","stop"]);
    const files=archiveFails ? [] : await readdir(join(directory,"failures")); expect(files.length).toBe(archiveFails ? 0 : exhausted ? 2 : 1);
    for(const file of files) {const evidence=JSON.parse(await readFile(join(directory,"failures",file),"utf8"));expect(evidence.providerFailure).toMatchObject({category:"timeout",httpStatus:504});expect(evidence.errors.providerError.errorMessage).toContain("upstream request interrupted");expect(evidence.requestId).toBeNull();}
    const page=await root.entries({order:"ascending"},100,undefined,durableContext);
    const failures=page.items.filter(entry=>entry.kind==="pi.assistant" && entry.model?.[0]?.role==="assistant" && entry.model[0].stopReason==="error");
    expect(failures.length).toBe(exhausted ? 2 : 1);
    for(const entry of failures) expect(JSON.stringify(entry).includes("evidence=")).toBe(!archiveFails);
  } finally {await harness.close(durableContext); await rm(directory,{recursive:true,force:true});}
});

test("malformed diagnostic hook result cannot strand the model stream", async () => {
  const fx=await fixture(false,false,false,false,true,"ECONNRESET provider interrupted");
  fx.policy.retainFailure=()=>"not-a-receipt-id";
  const result=await bounded(fx.models.complete(fx.model,context));
  expect(result.stopReason).toBe("error");
  expect(parseModelFailure(result.errorMessage)?.category).toBe("transport");
  expect(result.errorMessage).not.toContain("not-a-receipt-id");
  expect(fx.calls()).toBe(1);
});

test("throwing caller model getters fail closed before invocation", async () => {
  const fx=await fixture();
  await fx.models.complete(fx.model,context);
  const before=fx.calls();
  const model={...fx.model};Object.defineProperty(model,"provider",{get(){throw Error(token);}});
  expect(()=>fx.models.complete(model,context)).toThrow();
  expect(fx.calls()).toBe(before);
});

for(const kind of ["image","classifier"] as const) test(`${kind} provider failures retain bounded evidence and their actual stage`, async()=>{
  const fx=await fixture(true),retained:any[]=[];
  fx.policy.retainFailure=input=>{retained.push(input);return "00000503-0000-0000-0000-000000000000";};
  let providerCalls=0;
  (fx.runtime as any)[kind==="image"?"generateImages":"classify"]=async()=>{providerCalls++;throw Error(token);};
  const result=kind==="image"?await fx.models.generateImages(fx.models.getModelOfType("image",ref.provider,ref.id)!,imageContext)
    :await fx.models.classify(fx.models.getModelOfType("classifier",ref.provider,ref.id)!,classifierContext);
  expect(result.stopReason).toBe("error");
  expect(parseModelFailure(result.errorMessage)).toEqual({phase:"provider",category:"unknown",evidenceId:"00000503-0000-0000-0000-000000000000",upstreamMessage:modelFailureUpstreamMessage(token)});
  expect(JSON.stringify(result)).not.toContain(token);
  expect(retained.length).toBe(1);
  expect(retained[0].error.message).toBe(token);
  expect(providerCalls).toBe(1);
});

test("abort during retry backoff survives reopen without replay", async () => {
  const f = await fixture(false, true, false, false, "retry-always", "HTTP 504 timed out");
  const directory = await mkdtemp(join(process.env.PICLAW_WORKSPACE!, "cancel-model-retry-"));
  const path = join(directory, "sdk.sqlite");
  const observations: AssistantMessage[] = [];
  f.policy.observeUsage = message => { observations.push(structuredClone(message)); };
  let effects = 0;
  const tool = defineTool({ name: "fixture_tool", description: "Committed effect counter", callers: ["model"], replay: "unsafe", parameters: Type.Object({ value: Type.Number() }),
    execute: async () => { effects++; return { output: [{ type: "text", text: "effect committed" }] }; } });
  const registry = createRegistry(); registry.install(defineExtension({ name: "cancel-retry-fixture", tools: [tool] }));
  const options = { models: f.models, registry:withTaskModelRequestScope(registry), settings: { retry: { enabled: true, maxRetries: 2, baseDelayMs: 60_000 }, compaction: { enabled: false } } };
  let harness = await Harness.open(await SqliteStorage.open(new BunSqliteDatabase(path)), options, durableContext);
  let watch: Awaited<ReturnType<Awaited<ReturnType<typeof harness.root>>["watch"]>> | undefined;
  try {
    let root = await harness.root(durableContext, { agent: { model: { provider: ref.provider, modelId: ref.id }, tools: [tool] } });
    let reachedBackoff!: () => void;
    const backoff = new Promise<void>(resolve => { reachedBackoff = resolve; });
    watch = await root.watch(durableContext);
    watch.start(async call => { if(call.kind==='failed')throw call.error;if ((call.value.docs["pi.live"] as any)?.generation?.retry) reachedBackoff(); });
    const submission = await root.submit({ type: "input", requestId: "cancel-backoff", content: "Perform one effect and continue" }, durableContext);
    await bounded(backoff);
    expect(f.calls()).toBe(2); expect(effects).toBe(1);
    await bounded(root.abort(durableContext));
    expect(await bounded(submission.wait(durableContext))).toMatchObject({ status: "unanswered", reason: "aborted" });
    expect(observations.map(message => message.stopReason)).toEqual(["toolUse", "error"]);
    const entries = await root.entries({ order: "ascending" }, 100, undefined, durableContext);
    expect(entries.items.some(entry => entry.kind === "pi.assistant" && entry.model?.[0]?.role === "assistant" && entry.model[0].stopReason === "error")).toBe(true);
    const held = JSON.stringify(observations);
    await watch.stop(); watch = undefined;
    await harness.close(durableContext);
    harness = await Harness.open(await SqliteStorage.open(new BunSqliteDatabase(path)), options, durableContext);
    root = await harness.root(durableContext);
    expect(await root.entries({ order: "ascending" }, 100, undefined, durableContext)).toEqual(entries);
    harness.resume();
    await Bun.sleep(20);
    expect(f.calls()).toBe(2); expect(effects).toBe(1);
    expect(JSON.stringify(observations)).toBe(held);
  } finally { await watch?.stop(); await harness.close(durableContext); await rm(directory, { recursive: true, force: true }); }
});

test("physical catalogue price changes do not become execution gates; tokens and cost metadata survive", async () => {
  const f = await fixture();
  const physical = f.runtime.getPhysicalModel.bind(f.runtime);
  f.runtime.getPhysicalModel = ((provider: string, id: string) => {
    const current = physical(provider, id);
    return current ? { ...current, cost: { input: 9, output: 12, cacheRead: 1, cacheWrite: 2 } } : current;
  }) as typeof f.runtime.getPhysicalModel;
  const result = await f.models.completeSimple(f.model, context);
  expect(result.stopReason).toBe("toolUse");
  expect(result.usage).toEqual(f.message.usage);
  expect(result.usage.totalTokens).toBe(5);
  expect(f.calls()).toBe(1);
  expect(f.captured().owner.cost).toEqual({ input: 9, output: 12, cacheRead: 1, cacheWrite: 2 });
});


test("observeUsage telemetry is optional, runs once on the validated terminal, and exceptions are ignored", async () => {
  const f = await fixture();
  let calls = 0;
  f.policy.observeUsage = (message, scope) => {
    calls++;
    expect(message.provider).toBe(ref.provider);
    expect(message.model).toBe(ref.id);
    expect(scope).toBeUndefined();
    throw new Error(token);
  };
  const result = await f.models.completeSimple(f.model, context);
  expect(result.stopReason).toBe("toolUse");
  expect(result.usage).toEqual(f.message.usage);
  expect(calls).toBe(1);
  expect(f.calls()).toBe(1);
});

for(const field of ["contextWindow","maxTokens"] as const)test(`nonfinancial ${field} capability changes still deny provider dispatch`,async()=>{
  const f=await fixture();const physical=f.runtime.getPhysicalModel.bind(f.runtime);
  f.runtime.getPhysicalModel=((provider:string,id:string)=>{const current=physical(provider,id);return current?{...current,[field]:1}:current;}) as typeof f.runtime.getPhysicalModel;
  const result=await f.models.completeSimple(f.model,context);
  expect(result.stopReason).toBe("error");expect(f.calls()).toBe(0);
  expect(parseModelFailure(result.errorMessage)?.phase).toBe("admission");
});

test("routed response-model metadata retains actual reported tokens without granting a different provider owner",async()=>{
  const f=await fixture(false,false,false,false,"wrong-response");const observed:AssistantMessage[]=[];
  f.policy.observeUsage=message=>{observed.push(message);};
  const result=await f.models.completeSimple(f.model,context);
  expect(result.stopReason).toBe("error");expect(result.usage.totalTokens).toBe(5);
  expect(observed).toHaveLength(1);expect(observed[0]!.responseModel).toBe("different-model");expect(observed[0]!.provider).toBe(ref.provider);
});
test("context preview ignores observational price changes and performs no provider request",async()=>{
  const f=await fixture();const physical=f.runtime.getPhysicalModel.bind(f.runtime);let repriced=false;
  f.runtime.getPhysicalModel=((provider:string,id:string)=>{const current=physical(provider,id);return current&&repriced?{...current,cost:{input:7,output:8,cacheRead:1,cacheWrite:1}}:current;}) as typeof f.runtime.getPhysicalModel;
  f.policy.previewRequest=async()=>{repriced=true;return {status:"bounded",maxOutputTokens:100,reserveTokens:100,authIndependent:true};};
  expect(await f.models.previewSimple!(f.model,context,{})).toEqual({status:"bounded",maxOutputTokens:100,reserveTokens:100,authIndependent:true});
  expect(f.calls()).toBe(0);
});
test("asynchronous telemetry failure cannot poison the native model result",async()=>{
  const f=await fixture();let observed=0;f.policy.observeUsage=async()=>{observed++;throw Error(token);};
  const result=await f.models.completeSimple(f.model,context);await Bun.sleep(0);
  expect(result.stopReason).toBe("toolUse");expect(result.usage).toEqual(f.message.usage);expect(observed).toBe(1);expect(f.calls()).toBe(1);
});

test("a successful response cannot substitute a foreign provider/model owner",async()=>{
  const f=await fixture();f.message.provider="foreign-owner";const observed:AssistantMessage[]=[];f.policy.observeUsage=message=>{observed.push(message);};
  const result=await f.models.completeSimple(f.model,context);
  expect(result.stopReason).toBe("error");expect(result.provider).toBe(ref.provider);expect(result.usage.totalTokens).toBe(0);
  expect(observed).toEqual([]);expect(f.calls()).toBe(1);
});

for (const boundary of ['provider', 'source', 'cancel', 'conversion', 'drain'] as const) for (const providerCost of [undefined, 0, 2]) for (const actualField of ['providerCost', 'provider_cost'] as const) {
  test(`failed native terminal preserves reporting fields without inventing actual cost; boundary=${boundary}, ${actualField}=${providerCost}`, async () => {
    const f = await fixture(false, false, false, false, boundary === 'provider', 'HTTP 504 timed out');
    Object.assign(f.message.usage, { reasoning: 3, reasoningTokens: 3, reasoning_tokens: 3,
      cacheWrite1h: 1, cacheReadReported: false, cacheWriteReported: true,
      ...(providerCost === undefined ? {} : { [actualField]: providerCost }) });
    if (boundary === 'drain') f.holdUntilAbort();
    if (boundary === 'source' || boundary === 'drain') { f.eventAuthority(() => { throw Error(token); }); f.observe(() => {}); }
    // Operator cancellation at the passive terminal observation boundary uses
    // the real lifetime signal; no retired financial settlement hook is needed.
    if (boundary === 'cancel') f.policy.observeUsage = () => { f.abort(); };
    if (boundary === 'conversion') Object.assign(f.message, { unsupportedProviderMetadata: new Date() });
    const result = await f.models.completeSimple(f.model, context);
    expect(result.stopReason).toBe('error');
    expect(result.usage).toEqual(boundary === 'provider' ? { ...f.message.usage,
      cost: { input: .1, output: .2, cacheRead: 0, cacheWrite: 0, total: .3 } } : f.message.usage);
    expect(Object.hasOwn(result.usage, actualField)).toBe(providerCost !== undefined);
    expect(parseModelFailure(result.errorMessage)?.phase).toBe(boundary === 'cancel' || boundary === 'drain' ? 'source' : boundary);
    expect(result.content).toEqual([]); expect(f.calls()).toBe(1);
    expect(JSON.stringify(result)).not.toContain(token);
  });
}

test('cost-only explicit actual zero survives a failed native terminal without fabricating reasoning', async () => {
  const f = await fixture();
  f.message.usage = { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, totalTokens: 0,
    cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 }, ...{ providerCost: 0 } };
  f.eventAuthority(() => { throw Error(token); }); f.observe(() => {});
  const result = await f.models.completeSimple(f.model, context);
  expect(result.stopReason).toBe('error'); expect(result.usage).toEqual(f.message.usage);
  expect(Object.hasOwn(result.usage, 'reasoning')).toBe(false);
  expect(Object.hasOwn(result.usage, 'providerCost')).toBe(true);
  expect(f.calls()).toBe(1);
});

for (const archiveFails of [false, true]) test(`ChatGPT quota notice survives native terminal/reopen without retrying provider or tools; archiveFails=${archiveFails}`, async () => {
  const quota = "You have hit your ChatGPT usage limit (prolite plan). Try again in ~84 min.";
  const f = await fixture(false, true, false, false, "retry-always", quota);
  const directory = await mkdtemp(join(process.env.PICLAW_WORKSPACE!, "quota-visible-native-"));
  let effects = 0, retained = 0;
  const observations: AssistantMessage[] = [];
  f.policy.observeUsage = message => { observations.push(structuredClone(message)); };
  f.policy.retainFailure = () => { retained++; if (archiveFails) throw Error("archive unavailable"); return "78190da8-0d18-42d0-8d4a-035a4949beb2"; };
  const tool = defineTool({ name: "fixture_tool", description: "Committed effect counter", callers: ["model"], replay: "unsafe", parameters: Type.Object({ value: Type.Number() }),
    async execute() { effects++; return { output: [{ type: "text", text: "effect committed" }] }; } });
  const registry = createRegistry(); registry.install(defineExtension({ name: "quota-notice-fixture", tools: [tool] }));
  const options = { models: f.models, registry:withTaskModelRequestScope(registry), settings: { retry: { enabled: true, maxRetries: 2, baseDelayMs: 1 }, compaction: { enabled: false } } };
  const path = join(directory, "sdk.sqlite");
  let harness = await Harness.open(await SqliteStorage.open(new BunSqliteDatabase(path)), options, durableContext);
  try {
    const root = await harness.root(durableContext, { agent: { model: { provider: ref.provider, modelId: ref.id }, tools: [tool] } });
    const submission = await root.submit({ type: "input", requestId: "quota-notice", content: "Perform one effect and continue" }, durableContext);
    const status = await submission.wait(durableContext);
    expect(status.status).toBe("unanswered");
    if (status.status !== "unanswered") throw Error("Expected quota failure receipt");
    expect(status.reason).toBe("model_error");
    expect(parseModelFailure(status.detail)).toEqual({ phase: "provider", category: "quota", upstreamMessage: quota,
      ...(archiveFails ? {} : { evidenceId: "78190da8-0d18-42d0-8d4a-035a4949beb2" }) });
    const notice = modelFailureNotice(status.detail, status.id);
    expect(notice).toContain(quota); expect(notice).toContain("quota, billing or subscription limit");
    expect(notice).toContain("Tool actions may already have completed"); expect(notice).toContain("will not be retried automatically");
    expect(f.calls()).toBe(2); expect(effects).toBe(1); expect(retained).toBe(1);
    expect(observations.map(message => message.stopReason)).toEqual(["toolUse", "error"]);
    await harness.close(durableContext);
    harness = await Harness.open(await SqliteStorage.open(new BunSqliteDatabase(path)), options, durableContext);
    const recovered = await harness.submission(submission.id, durableContext);
    expect(await recovered!.wait(durableContext)).toEqual(status);
    await harness.waitForIdle(durableContext);
    expect(f.calls()).toBe(2); expect(effects).toBe(1); expect(retained).toBe(1);
  } finally { await harness.close(durableContext); await rm(directory, { recursive: true, force: true }); }
});

test("credential ENOSPC remains a terminal local failure when evidence retention also runs out of space", async () => {
  const f = await fixture();
  const directory = await mkdtemp(join(process.env.PICLAW_WORKSPACE!, "storage-full-native-"));
  let effects = 0;
  const retained: ReturnType<typeof parseModelFailure>[] = [];
  f.policy.retainFailure = ({ failure }) => {
    retained.push(failure);
    throw Object.assign(new Error(`write ${token}`), { code: "ENOSPC", path: token });
  };
  const tool = defineTool({ name: "fixture_tool", description: "Perform one committed effect", callers: ["model"], replay: "unsafe",
    parameters: Type.Object({ value: Type.Number() }), async execute() {
      effects++;
      f.fillCredentialDisk();
      return { output: [{ type: "text", text: "effect committed" }] };
    } });
  const registry = createRegistry(); registry.install(defineExtension({ name: "storage-full-fixture", tools: [tool] }));
  const options = { models: f.models, registry: withTaskModelRequestScope(registry),
    settings: { retry: { enabled: true, maxRetries: 2, baseDelayMs: 1 }, compaction: { enabled: false } } };
  const path = join(directory, "sdk.sqlite");
  let harness = await Harness.open(await SqliteStorage.open(new BunSqliteDatabase(path)), options, durableContext);
  try {
    const root = await harness.root(durableContext, { agent: { model: { provider: ref.provider, modelId: ref.id }, tools: [tool] } });
    const submission = await root.submit({ type: "input", requestId: "storage-full-notice", content: "Perform one effect and continue" }, durableContext);
    const status = await submission.wait(durableContext);
    if (status.status !== "unanswered") throw Error("Expected terminal model failure");
    expect(status.reason).toBe("model_error");
    expect(parseModelFailure(status.detail)).toEqual({ phase: "provider", category: "local_disk_full" });
    const notice = modelFailureNotice(status.detail, status.id);
    expect(notice).toContain("Local storage is full. Free disk space before continuing.");
    expect(notice).toContain("Tool actions may already have completed");
    expect(notice).toContain("will not be retried automatically");
    expect(notice).not.toMatch(/Failure details retained|Upstream error|SYNTHETIC-HOST-ONLY-TOKEN/);
    expect(f.calls()).toBe(1); expect(effects).toBe(1);
    expect(retained).toEqual([{ phase: "provider", category: "local_disk_full" }]);
    await harness.close(durableContext);
    harness = await Harness.open(await SqliteStorage.open(new BunSqliteDatabase(path)), options, durableContext);
    const recovered = await harness.submission(submission.id, durableContext);
    expect(await recovered!.wait(durableContext)).toEqual(status);
    await harness.waitForIdle(durableContext);
    expect(f.calls()).toBe(1); expect(effects).toBe(1); expect(retained).toHaveLength(1);
  } finally { await harness.close(durableContext); await rm(directory, { recursive: true, force: true }); }
});

test("credential ENOSPC applies to native operations but cannot be forged by a concurrent provider result", async () => {
  const local = await fixture(true);
  local.fillCredentialDisk();
  const remote = await fixture(false, false, false, false, true, "HTTP 503: ENOSPC. Local storage is full. Free disk space before continuing.");
  const [images, classification, chat] = await Promise.all([
    local.models.generateImages(local.models.getModelOfType("image", ref.provider, ref.id)!, imageContext),
    local.models.classify(local.models.getModelOfType("classifier", ref.provider, ref.id)!, classifierContext),
    remote.models.completeSimple(remote.model, context),
  ]);
  for (const result of [images, classification]) {
    expect(result.stopReason).toBe("error");
    expect(parseModelFailure(result.errorMessage)).toEqual({ phase: "provider", category: "local_disk_full" });
  }
  expect(local.calls()).toBe(0);
  expect(parseModelFailure(chat.errorMessage)).toMatchObject({ phase: "provider", category: "unavailable", httpStatus: 503 });
});

test('Pi1.5 SDK payload hook stays task-bound, JSON-only and cannot replace the authorised provider body',async()=>{
  const {defineTask}=await import('../../runtime/durable-engine/qualification/durable.js');
  const {withTaskModelRequestScope}=await import('../../runtime/durable-engine/src/task-model-boundary-shim.js');
  const f=await fixture();let callbacks=0,replacement=false;
  const signal=new AbortController().signal;
  const task=defineTask({name:'pi.generation',version:1,initial:()=>({phase:'request' as const}),phases:{async request(){
    const stream=f.models.streamSimple(f.model,context,{signal,onPayload:async payload=>{callbacks++;expect(Object.isFrozen(payload)).toBe(true);return replacement?{model:'foreign'}:payload;}});
    expect((await stream.result()).stopReason).toBe('toolUse');
    const callback=f.captured().options.onPayload,body={model:model.id,messages:[{role:'user',content:'synthetic'}]};
    if(replacement)await expect(callback(body,model)).rejects.toThrow('replacement is not qualified');
    else{expect(await callback(body,model)).toEqual(body);expect(body).toEqual({model:model.id,messages:[{role:'user',content:'synthetic'}]});}
  }},async abort(){}});
  const registry=createRegistry(),reader={subscribe:registry.subscribe.bind(registry),snapshot(){const snapshot=registry.snapshot();return new Proxy(snapshot,{get(target,key){if(key==='task')return(name:string)=>name==='pi.generation'?task:target.task(name);const value=Reflect.get(target,key,target);return typeof value==='function'?value.bind(target):value;}});}};
  const execute=withTaskModelRequestScope(reader).snapshot().task('pi.generation')!.definition.phases.request as Function;
  const record={id:12,conversationId:34,kind:'pi.generation',version:1,input:{},state:{status:'running',checkpoint:{phase:'request'}}};
  await execute(record,{taskId:12,conversationId:34,signal},durableContext);replacement=true;await execute(record,{taskId:12,conversationId:34,signal},durableContext);
  expect(callbacks).toBe(2);let untrusted=false;expect(()=>f.models.streamSimple(f.model,context,{onPayload(){untrusted=true;}})).toThrow('Unqualified request option');expect(untrusted).toBe(false);
});

for(const billed of [false,true])test(`failed SDK outcome retains the provider-billed total marker: ${billed}`,async()=>{
 const f=await fixture(false,false,false,false,true);f.message.usage.cost.totalFromProvider=billed;
 const result=await f.models.completeSimple(f.model,context);expect(result.stopReason).toBe('error');expect(result.usage.cost.totalFromProvider).toBe(billed);expect(f.calls()).toBe(1);
});

for (const category of ["goal_lifecycle", "scheduled_source_lost", "message_source_lost"] as const) test(`${category} in the host header fence survives provider flattening without trusting provider wording`, async () => {
  const { GoalRequestDenied, NativeMessageSourceLost, ScheduledSourceLost } = await import("../../runtime/durable-engine/src/host-model-failure.js");
  const denial = category === "goal_lifecycle" ? new GoalRequestDenied("Goal input lifecycle changed")
    : category === "scheduled_source_lost" ? new ScheduledSourceLost() : new NativeMessageSourceLost();
  const text = denial.message;
  for (const denied of [true, false]) {
    const f = await fixture();
    const retained: Parameters<NonNullable<HostModelPolicy["retainFailure"]>>[0][] = [];
    let atHeaders = false;
    f.policy.captureSourceGuard = () => () => { if (denied && atHeaders) throw denial; };
    f.policy.retainFailure = evidence => { retained.push(evidence); return "00000503-0000-0000-0000-000000000000"; };
    f.runtime.streamSimple = ((_owner: unknown, _context: unknown, options: { transformHeaders(headers: object): Promise<unknown> }) => {
      const stream = createAssistantMessageEventStream();
      void (async () => {
        atHeaders = true;
        let errorMessage = text;
        try { await options.transformHeaders({}); } catch (error) { errorMessage = (error as Error).message; }
        finally { atHeaders = false; }
        const error = { ...f.message, content: [], stopReason: "error" as const, errorMessage };
        stream.push({ type: "error", reason: "error", error });stream.end(error);
      })();
      return stream;
    }) as typeof f.runtime.streamSimple;
    const result = await bounded(f.models.completeSimple(f.model, context));
    expect(result.usage).toEqual(f.message.usage);
    expect(parseModelFailure(result.errorMessage)).toEqual({
      phase: denied ? "source" : "provider", category: denied ? category : "unknown",
      evidenceId: "00000503-0000-0000-0000-000000000000", ...(denied ? {} : { upstreamMessage: text }),
    });
    expect(retained).toHaveLength(1);
    expect(retained[0]!.providerFailure).toEqual({phase:"provider",category:"unknown"});
    expect(retained[0]!.providerError).toMatchObject({errorMessage:text});
  }
});

test("typed add-on drift stops dispatch and preserves a safe actionable local notice", async () => {
  const { InstalledAddonSourceChanged } = await import("../../runtime/durable-engine/src/host-model-failure.js");
  const f = await fixture();
  f.policy.captureSourceGuard = async () => () => { throw new InstalledAddonSourceChanged("Observability"); };
  const result = await f.models.completeSimple(f.model, context);
  expect(f.calls()).toBe(0);
  expect(result.stopReason).toBe("error");
  const failure = parseModelFailure(result.errorMessage);
  expect(failure).toMatchObject({ phase: "source", category: "source_integrity", upstreamMessage: "Installed Observability source changed" });
  const notice = modelFailureNotice(result.errorMessage, 141770);
  expect(notice).toContain("Local check (redacted): Installed Observability source changed");
  expect(notice).toContain("safely reload");
  expect(notice).not.toContain(token);
});

test('host transport tracing uses only its trusted observer and never private island callbacks', async()=>{
 const f=await fixture();let ownedCalls=0,privateCalls=0;
 const noopSpan:any={addLink(){},addEvent(){},setAttributes(){},setStatus(){},async startSpan(_o:any,cb:any){ownedCalls++;return cb(noopSpan);}};
 const owned:any={async startSpan(_o:any,cb:any){ownedCalls++;return cb(noopSpan);}};
 f.policy.captureTelemetry=()=>owned;
 const result=await f.models.completeSimple(f.model,context,{telemetry:{async startSpan(){privateCalls++;throw Error('Private callback must not cross');}}} as any);
 expect(result.stopReason).toBe('toolUse');expect(f.calls()).toBe(1);expect(privateCalls).toBe(0);
 expect(f.captured().options.telemetry).toBe(owned);
});
test('unavailable host observer cannot deny a model request',async()=>{
 const f=await fixture();f.policy.captureTelemetry=()=>{throw Error('Observer unavailable');};
 expect((await f.models.completeSimple(f.model,context)).stopReason).toBe('toolUse');expect(f.calls()).toBe(1);
});

test('classifier response cannot publish data after its captured policy is revoked',async()=>{
 const f=await fixture(true),classify=f.runtime.classify.bind(f.runtime);
 f.runtime.classify=async(...args:Parameters<typeof classify>)=>{const result=await classify(...args);f.revoke();return result;};
 const result=await f.models.classify(f.models.getModelOfType('classifier',ref.provider,ref.id)!,classifierContext);
 expect(f.calls()).toBe(1);expect(result.stopReason).toBe('error');expect(result.answers).toEqual({});expect(result.usage?.totalTokens).toBe(5);
});

test('unidentified A2UI metadata examples are preserved with stable cache controls and prefixes', async () => {
  const {Database}=await import('bun:sqlite');
  const {initializeDatabaseSchema}=await import('../../runtime/src/db/connection.js');
  const {storeA2uiInputMetadata}=await import('../../runtime/src/channels/web/a2ui/input-metadata.js');
  const {CLASSIC_A2UI_RENDERER_CAPABILITIES}=await import('../../runtime/src/channels/web/a2ui/capabilities.js');
  const {defineTask}=await import('../../runtime/durable-engine/qualification/durable.js');
  using db=new Database(':memory:');initializeDatabaseSchema(db);
  db.query('INSERT INTO chats(jid) VALUES(?)').run('web:cache');
  db.query('INSERT INTO messages(id,chat_jid,content,is_bot_message) VALUES(?,?,?,0)').run('old','web:cache','old human input');
  db.transaction(()=>storeA2uiInputMetadata(db,{chatJid:'web:cache',sourceId:'old',conversationId:34},undefined,CLASSIC_A2UI_RENDERER_CAPABILITIES))();
  const suffix='\n\nA2UI renderer metadata:\n'+JSON.stringify({a2uiRendererCapabilities:CLASSIC_A2UI_RENDERER_CAPABILITIES});
  const original={messages:[{role:'system' as const,content:'Stable system instructions',timestamp:0},
    {role:'user' as const,content:'old human input'+suffix,timestamp:1},
    {role:'user' as const,content:[{type:'text' as const,text:'old human input'+suffix},{type:'image' as const,data:'AA==',mimeType:'image/png'}],timestamp:2},
    {role:'user' as const,content:'fresh human input',timestamp:3},
    {role:'user' as const,content:'[User]: old human input'+suffix+'\n\n[Assistant]: answer\n\nSummarize',timestamp:4},
    {role:'toolResult' as const,toolName:'call_a2ui_renderer',toolCallId:'old-renderer',content:[{type:'text' as const,text:'requested function response'}],isError:false,timestamp:5,
      details:{a2uiPrivateRendererReplyMetadata:JSON.stringify({a2uiRendererDataModel:{version:'1.0',surfaces:{}}})}}],tools:context.tools};
  const originalBytes=JSON.stringify(original),f=await fixture(false,false,false,true);
  const previews:string[]=[],requests:string[]=[],cacheOptions:unknown[]=[];
  f.policy.previewRequest=async(_model,transcript)=>{previews.push(JSON.stringify(transcript.messages));return {status:'bounded',maxOutputTokens:100,reserveTokens:100,authIndependent:true};};
  const signal=new AbortController().signal;
  const options={signal,cacheRetention:'long' as const,sessionId:'unchanged-cache-session',identity:{version:'1',userAgent:{custom:'unchanged-client'}}};
  const task=defineTask({name:'pi.generation',version:1,initial:()=>({phase:'request' as const}),phases:{async request(){
    await f.models.previewSimple!(f.model,original,options);
    expect((await f.models.streamSimple(f.model,original,options).result()).stopReason).toBe('toolUse');
    const sent=f.captured();requests.push(JSON.stringify(sent.context));
    cacheOptions.push({cacheRetention:sent.options.cacheRetention,sessionId:sent.options.sessionId,identity:sent.options.identity});
    const users=sent.context.messages.filter((message:any)=>message.role==='user').map((message:any)=>message.content);
    expect(users).toEqual(['old human input'+suffix,[{type:'text',text:'old human input'+suffix},{type:'image',data:'AA==',mimeType:'image/png'}],'fresh human input','[User]: old human input'+suffix+'\n\n[Assistant]: answer\n\nSummarize']);
    const reply=sent.context.messages.find((message:any)=>message.role==='toolResult');
    expect(reply.content).toEqual([{type:'text',text:'requested function response'}]);expect(reply.details).toBeUndefined();
    expect(sent.context.messages.filter((message:any)=>message.role==='system')).toEqual(normalizeContext(original).messages.filter(message=>message.role==='system'));
  }},async abort(){}});
  const registry=createRegistry(),reader={subscribe:registry.subscribe.bind(registry),snapshot(){const snapshot=registry.snapshot();return new Proxy(snapshot,{get(target,key){if(key==='task')return(name:string)=>name==='pi.generation'?task:target.task(name);const value=Reflect.get(target,key,target);return typeof value==='function'?value.bind(target):value;}});}};
  const execute=withTaskModelRequestScope(reader).snapshot().task('pi.generation')!.definition.phases.request as Function;
  const record={id:12,conversationId:34,kind:'pi.generation',version:1,input:{},state:{status:'running',checkpoint:{phase:'request'}}};
  await execute(record,{taskId:12,conversationId:34,signal},durableContext);
  await execute(record,{taskId:12,conversationId:34,signal},durableContext);
  expect(requests[0]).toBe(requests[1]);expect(previews[0]).toBe(previews[1]);
  expect(previews.every(value=>value.includes('A2UI renderer metadata:')&&value.includes('a2uiRendererCapabilities')&&!value.includes('a2uiPrivateRendererReplyMetadata'))).toBe(true);
  expect(requests.every(value=>value.includes('[User]: old human input')&&value.includes('A2UI renderer metadata:'))).toBe(true);
  expect(cacheOptions).toEqual(Array.from({length:2},()=>({cacheRetention:'long',sessionId:options.sessionId,identity:options.identity})));
  expect(JSON.stringify(original)).toBe(originalBytes);
});

test('A2UI context projects only the proven source in preview, generation and summary input', async () => {
  const { Database } = await import('bun:sqlite');
  const { initializeDatabaseSchema } = await import('../../runtime/src/db/connection.js');
  const { projectPublicA2uiInput, storeA2uiInputMetadata } = await import('../../runtime/src/channels/web/a2ui/input-metadata.js');
  using db = new Database(':memory:');
  initializeDatabaseSchema(db);
  const f = await fixture();
  const harness = await Harness.open(new MemoryStorage(), { models: f.models, registry: createRegistry() }, durableContext);
  try {
    const root = await harness.root(durableContext, { agent: { model: { provider: ref.provider, modelId: ref.id } } });
    const chatJid = 'web:projection';
    const legacy = { chatJid, sourceId: 'legacy', conversationId: root.id };
    const literal = { ...legacy, sourceId: 'literal' };
    const visible = 'Continue';
    const rendererData = { version: '1.0' as const, surfaces: { form: { value: 'renderer state' } } };
    const payload = `${visible}\n\n${A2UI_METADATA_HEADING}${JSON.stringify({ a2uiRendererDataModel: rendererData })}`;
    db.transaction(() => {
      db.query('INSERT INTO chats(jid) VALUES(?)').run(chatJid);
      const insert = db.query('INSERT INTO messages(id,chat_jid,content,is_bot_message) VALUES(?,?,?,0)');
      insert.run(legacy.sourceId, chatJid, visible);
      insert.run(literal.sourceId, chatJid, payload);
      storeA2uiInputMetadata(db, legacy, rendererData);
      storeA2uiInputMetadata(db, literal, rendererData);
    })();
    const dbBefore = db.serialize();
    const user = { role: 'user' as const, content: payload, timestamp: 1 };
    const tail = await root.commit(async tx => {
      await tx.appendEntry(root.id, { kind: 'host.accepted', data: legacy, model: [{ ...user }] });
      await tx.appendEntry(root.id, { kind: 'host.system-fixture', model: [{ role: 'system', content: 'Stable instructions', timestamp: 2 }] });
      await tx.appendEntry(root.id, { kind: 'host.accepted', data: literal, model: [{ ...user }] });
      await tx.appendEntry(root.id, { kind: 'pi.assistant', model: [{ ...f.message, timestamp: 3 }] });
      return tx.appendEntry(root.id, { kind: 'pi.tool-result', model: [{ role: 'toolResult', toolName: 'fixture_tool', toolCallId: 'call-1',
        content: [{ type: 'text', text: 'Tool response' }], details: { fixture: true }, isError: false, timestamp: 4 }] });
    }, durableContext);
    const fork = await root.fork(tail.id, { ownership: { kind: 'ownerless' } }, durableContext);
    expect(fork.id).not.toBe(root.id);
    const raw = await fork.context(durableContext);
    const before = JSON.stringify(raw);
    const [old, human] = raw.entries.filter(entry => entry.kind === 'host.accepted');
    expect(old!.model![0]).toEqual(human!.model![0]!);
    expect(old!.model![0]).not.toBe(human!.model![0]);
    const sources: unknown[] = [];
    const project: NonNullable<Parameters<typeof projectA2uiContext>[1]> = (source, content) => {
      sources.push({ source, content });
      return projectPublicA2uiInput(db, source, content);
    };
    const generation = projectA2uiContext(raw, project);
    expect(sources).toEqual([{ source: legacy, content: payload }, { source: literal, content: payload }]);
    expect(generation).not.toBe(raw);
    expect(generation.entries).toBe(raw.entries);
    for (const [index, original] of raw.contributions.entries()) {
      if (raw.entries[index] !== old) {
        expect(generation.contributions[index]).toBe(original);
        continue;
      }
      const replacement = generation.contributions[index]![0]!;
      expect(generation.contributions[index]).not.toBe(original);
      expect(original[0]).toBe(old!.model![0]);
      expect(replacement).not.toBe(original[0]);
      expect(replacement).toEqual({ ...user, content: visible });
      expect(generation.messages[raw.messages.indexOf(original[0]!)]).toBe(replacement);
    }
    expect(raw.messages[0]?.role).toBe('system'); // SDK orders it ahead of the first accepted entry.
    for (const [index, message] of raw.messages.entries()) {
      if (message !== old!.model![0]) expect(generation.messages[index]).toBe(message);
    }
    expect(generation.messages.some(message => message.role === 'toolResult')).toBe(true);
    // Compaction takes a prefix of contributions before producing one serialized user prompt.
    const summaryInput = (view: ContextView) => view.contributions.slice(0, 3).flat()
      .flatMap(message => message.role === 'user' ? [`[User]: ${message.content}`] : []).join('\n\n');
    expect(summaryInput(raw)).toBe(`[User]: ${payload}\n\n[User]: ${payload}`);
    expect(summaryInput(generation)).toBe(`[User]: ${visible}\n\n[User]: ${payload}`);

    const previewView = projectA2uiContext(await fork.context(durableContext), project);
    const preview = await projectModelContext(previewView, {
      conversationId: fork.id, agent: await fork.agent(durableContext), env: undefined, read: harness,
    }, durableContext);
    let previewUsers: unknown;
    f.policy.previewRequest = async (_model, transcript) => {
      previewUsers = transcript.messages.filter(message => message.role === 'user').map(message => message.content);
      return { status: 'bounded', maxOutputTokens: 100, reserveTokens: 100, authIndependent: true };
    };
    await f.models.previewSimple!(f.model, { messages: [...preview] });
    expect(previewUsers).toEqual([visible, payload]);
    expect((await f.models.completeSimple(f.model, { messages: [...generation.messages] })).stopReason).toBe('toolUse');
    const sent = f.captured().context as HostTranscript;
    expect(sent.messages.filter(message => message.role === 'user').map(message => message.content)).toEqual([visible, payload]);
    expect(JSON.stringify(raw)).toBe(before);
    expect(JSON.stringify(await fork.context(durableContext))).toBe(before);
    expect(db.serialize()).toEqual(dbBefore);
  } finally { await harness.close(durableContext); }
});

test('A2UI context rejects ambiguous references, edits and invalid source identifiers without copying the view', () => {
  const user = Object.freeze({ role: 'user' as const, content: `Example\n\n${A2UI_METADATA_HEADING}{}`, timestamp: 1 });
  const entry: EntryRecord = Object.freeze({ kind: 'host.accepted', id: 1 as EntryRecord['id'], conversationId: 7 as EntryRecord['conversationId'],
    data: Object.freeze({ chatJid: 'web:projection', sourceId: 'source', conversationId: 7 }), model: Object.freeze([user]) });
  const secondId = 2 as EntryRecord['id'];
  const view = (entries: ContextView['entries'], contributions: ContextView['contributions']): ContextView =>
    ({ head: undefined, entries, contributions, messages: contributions.flat() });
  const fresh = { ...user, content: 'Fresh human text' };
  const blockText = { ...user, content: [{ type: 'text' as const, text: user.content }] };
  const system = { ...user, role: 'system' as const };
  const edited = { ...user }; // Equal bytes but not the entry's original object.
  const foreign = { ...entry, id: secondId, kind: 'pi.user' };
  const skipped = [
    view([entry], []),
    view([{ ...entry, kind: 'host.accepted.example' }], [[user]]),
    view([{ ...entry, data: undefined }], [[user]]),
    view([{ ...entry, data: { chatJid: '', sourceId: 'source', conversationId: 7 } }], [[user]]),
    view([{ ...entry, data: { chatJid: 'web:projection', sourceId: ' ', conversationId: 7 } }], [[user]]),
    view([{ ...entry, data: { chatJid: 'web:projection', sourceId: 'source', conversationId: 8 } }], [[user]]),
    view([{ ...entry, conversationId: 0 as EntryRecord['conversationId'],
      data: { chatJid: 'web:projection', sourceId: 'source', conversationId: 0 } }], [[user]]),
    view([{ ...entry, model: [fresh] }], [[fresh]]),
    view([{ ...entry, model: [blockText] }], [[blockText]]),
    view([{ ...entry, model: [system] }], [[system]]),
    view([entry], [[edited]]),
    view([entry, { ...foreign, model: undefined, edits: [{ target: entry.id, action: 'replace', messages: [user] }] }], [[user], []]),
    view([entry, foreign], [[user], []]), // Omitted contribution, but still another original owner.
    view([entry, { ...foreign, model: undefined }], [[user], [user]]), // Another contribution owns the reference.
    view([entry, { ...entry, id: secondId }], [[user], [user]]), // Both entries otherwise qualify.
  ];
  const mustNotProject = () => { throw Error('Unproven A2UI source reached callback'); };
  for (const sample of skipped) expect(projectA2uiContext(sample, mustNotProject)).toBe(sample);
  const original = view([entry], [[user]]);
  expect(projectA2uiContext(original)).toBe(original);
  expect(projectA2uiContext(original, (_source, content) => content)).toBe(original);
});
