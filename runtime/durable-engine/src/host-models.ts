import { observeProviderTransport } from "./runtime-latency.js";
import type { HostCodexModelServices } from "./host-codex-model-services.js";
import { createLogger } from "../../src/utils/logger.js";
import { captureCredentialStorageFailure } from "../../src/agent-pool/runtime-credential-store.js";
import { taskModelRequestScope, type TaskModelRequestScope } from "./task-model-boundary-shim.js";
import { isBoxedPrimitive, isPromise, isProxy } from "node:util/types";
import { GoalRequestDenied, NativeMessageSourceLost, ScheduledSourceLost, classifyModelFailure, modelFailureDetail, type ModelFailure, type ModelFailurePhase } from "./host-model-failure.js";
import { modelFailureUpstreamMessage, type ModelFailureEvidence } from "./host-model-failure-evidence.js";
const log = createLogger("durable.models");
import {
  createModels, createProvider, createAssistantMessageEventStream, normalizeContext,
  type Api, type Model, type SimpleStreamOptions, type ModelsSimpleStreamOptions,
  type TranscriptContext, type AssistantMessage, type AssistantMessageEvent, type AnyModel, type ModelType,
  type ImageModel, type ImageApi, type ClassifierModel, type ClassifierApi,
  type ImagesContext, type ImagesOptions, type AssistantImages,
  type ClassifierContext, type ClassifierOptions, type ClassifierResult, type Usage, type Message,
  type DeferredHandle, type DeferredFetchOptions, type DeferredCancelOptions,
} from "@earendil-works/pi-ai";
import { normalizeContext as normalizeHostContext, type ModelRuntime } from "../../src/durable-legacy-sdk.js";
import type { previewSdkRequest, SimpleRequestPreview } from "../../src/agent-pool/model-request-preview.js";
import { awaitWithContext, BACKGROUND_CONTEXT, withAbortSignal } from "@earendil-works/chord/context";
import type { PreviewModels } from "./host-model-context.js";
import { MODEL_THINKING_LEVELS } from "@earendil-works/pi-ai/providers/model-schema";
import { transformMessages } from "@earendil-works/pi-ai/api/transform-messages";
import { A2UI_RENDERER_TOOL } from '../../src/channels/web/a2ui/transport-metadata.js';

export interface ModelRef { provider: string; id: string; type?: ModelType }
type Operation = "chat" | "generateImages" | "classify";
type HostPort = Pick<ModelRuntime, "getPhysicalModel" | "stream" | "streamSimple"> &
  Partial<Pick<ModelRuntime, "getProvider" | "getModelOfType" | "generateImages" | "classify" | "streamDeferred" | "cancelDeferred">>;
type DeferredOperation = "fetchDeferred" | "cancelDeferred";
export interface HostModelEventObserver {
  /** Mandatory synchronous authority fence, independent of observer health. */
  assertCurrent(): void;
  /** Optional synchronous observation receives a detached event copy. */
  onEvent(event: AssistantMessageEvent): void;
}
export interface HostModelPolicy {
  /** Optional host-owned preview for a known SDK producer; never an execution grant. */
  previewRequest?: typeof previewSdkRequest;
  /** Trusted host observer only; private request callbacks never cross the JSON bridge. */
  captureTelemetry?(): SimpleStreamOptions["telemetry"];
  /** Invocation-local source fence retained through asynchronous credential resolution. */
  captureSourceGuard?(signal: AbortSignal | undefined): (() => void) | Promise<() => void>;
  /** Resolve once after source capture; ordinary requests without observers do
   * not clone every streaming partial. Observer failure cannot change outcomes. */
  captureEventObserver?(requestSignal?: AbortSignal): HostModelEventObserver | undefined;
  retainFailure?(evidence: ModelFailureEvidence): string | Promise<string>;
  /** Passive terminal telemetry. Reporting cannot grant or deny execution. */
  observeUsage?(message: AssistantMessage, scope: TaskModelRequestScope | undefined): void;
  /** Host model approval; never auth/login approval. */
  authorize(ref: ModelRef, kind: Operation, signal: AbortSignal): Promise<void>;
  /** Synchronous source/provider approval after host auth has resolved. */
  assertCurrent(ref: ModelRef, kind: Operation, signal: AbortSignal): void;
  /** Host must abort the grant generation on revocation (including in-flight work). */
  signal: AbortSignal;
  /** Host-owned durable reference authority. Never persist provider conversion data.
   * project must idempotently issue a non-secret reference; resolve must verify its operation/
   * account scope, including after reopen. No bridge-local registry is authority.
   * Cancel grants are explicit owner-cleanup grants, independent of spend approval.
   */
  codex?: HostCodexModelServices;
  deferred?: {
    project(handle: DeferredHandle, model: ModelRef): DeferredHandle;
    resolve(handle: DeferredHandle, model: ModelRef): DeferredHandle;
    authorize(model: ModelRef, operation: DeferredOperation, handle: DeferredHandle, signal: AbortSignal): Promise<void>;
    assertCurrent(model: ModelRef, operation: DeferredOperation, handle: DeferredHandle, signal: AbortSignal): void;
    signal: AbortSignal;
  };
}

// Only JSON data crosses package families; no provider/runtime/stream class is shared.
function data<T>(value: T): T {
  const check = (item: unknown): void => {
    if (item === undefined || item === null) return;
    if (typeof item === "object") {
      if (!Array.isArray(item) && Object.getPrototypeOf(item) !== Object.prototype) throw new Error("Only JSON data is qualified");
      for (const child of Object.values(item)) check(child);
    } else if (!["string", "boolean", "number"].includes(typeof item) ||
      (typeof item === "number" && !Number.isFinite(item))) throw new Error("Only JSON data is qualified");
  };
  check(value);
  return JSON.parse(JSON.stringify(value, (_key, item) => {
    if (typeof item === "function") throw new Error("Callbacks are not qualified");
    return item;
  }));
}
const cannotCopy = Symbol("requires JSON projection");
/** Detach plain JSON containers without encoding their strings a
 * second time. Exotic values still go through the existing JSON-only guard. */
function copyJsonData<T>(value: T): T {
  const ancestors = new Set<object>();
  const copy = (item: unknown): unknown => {
    if (item === null || typeof item === "string" || typeof item === "boolean") return item;
    if (typeof item === "number" && Number.isFinite(item)) return item === 0 ? 0 : item;
    if (!item || typeof item !== "object" || isProxy(item) || isBoxedPrimitive(item) || ancestors.has(item)) return cannotCopy;
    const array = Array.isArray(item);
    if (Object.getPrototypeOf(item) !== (array ? Array.prototype : Object.prototype) || "toJSON" in item) return cannotCopy;
    const keys = Object.keys(item);
    if (array && keys.length !== item.length) return cannotCopy;
    const result: Record<string, unknown> | unknown[] = array ? [] : {};
    ancestors.add(item);
    try {
      for (let i = 0; i < keys.length; i++) {
        const key = keys[i]!;
        if (array && key !== String(i)) return cannotCopy;
        const descriptor = Object.getOwnPropertyDescriptor(item, key);
        if (!descriptor || !("value" in descriptor)) return cannotCopy;
        if (descriptor.value === undefined && !array) continue;
        const child = descriptor.value === undefined ? null : copy(descriptor.value);
        if (child === cannotCopy) return cannotCopy;
        // Define data properties, including __proto__, without invoking setters.
        Object.defineProperty(result, key, { value: child, enumerable: true, writable: true, configurable: true });
      }
      return result;
    } finally { ancestors.delete(item); }
  };
  const detached = copy(value);
  return detached === cannotCopy ? data(value) : detached as T;
}
function freeze<T>(value: T): T {
  if (value && typeof value === "object") {
    for (const child of Object.values(value)) freeze(child);
    Object.freeze(value);
  }
  return value;
}
const optionKeys = new Set([
  "temperature", "samplingParams", "maxTokens", "transport", "cacheRetention",
  "sessionId", "metadata", "timeoutMs", "websocketConnectTimeoutMs",
  "reasoning", "thinkingBudgets", "toolChoice", "maxRetryDelayMs", "maxRetries", "identity",
]);
function requestOptions(options: ModelsSimpleStreamOptions = {}, deferred = false): ModelsSimpleStreamOptions {
  if (Object.getPrototypeOf(options) !== Object.prototype) throw new Error("Only JSON data is qualified");
  const scope=taskModelRequestScope(options.signal);
  const sdkPayload=typeof options.onPayload==='function'&&scope?.taskKind==='pi.generation'&&scope.phase==='request'&&!!scope.checkpointHash;
  for (const [key, value] of Object.entries(options)) {
    if (!(key==='onPayload'&&sdkPayload) && key !== "signal" && key !== "telemetry" && value !== undefined && !optionKeys.has(key) && !(deferred && key === "deferred")) {
      throw new Error(`Unqualified request option: ${key}`);
    }
  }
  if (options.maxRetries !== undefined && options.maxRetries !== 0) {
    throw new Error("Transport retries are not qualified");
  }
  // SDK spans stay in their originating island. The host transport retains its
  // own tracing; no span methods or callbacks cross this JSON-only bridge.
  const { signal: _signal, telemetry: _telemetry,onPayload, ...rest } = options;
  return { ...data(rest), ...(onPayload?{onPayload}:{}), maxRetries: 0 };
}

function catalogCost(cost: AnyModel["cost"]): AnyModel["cost"] {
  const rates = (c: AnyModel["cost"]) => ({ input: c.input, output: c.output, cacheRead: c.cacheRead, cacheWrite: c.cacheWrite });
  return { ...rates(cost), tiers: cost.tiers?.map((tier) => ({ ...rates(tier), inputTokensAbove: tier.inputTokensAbove })) };
}
function usage(value?: Usage): Usage | undefined {
  if (!value) return;
  const result: Usage = { input: value.input, output: value.output, cacheRead: value.cacheRead,
    cacheWrite: value.cacheWrite, totalTokens: value.totalTokens,
    cost: { input: value.cost.input, output: value.cost.output, cacheRead: value.cost.cacheRead,
      cacheWrite: value.cost.cacheWrite, total: value.cost.total } };
  // Keep the same reporting scalars as retained terminals. In particular, a
  // supplied actual zero is not absence; neither implies a currency or price.
  for (const key of ['reasoning', 'cacheWrite1h', 'providerCost', 'provider_cost', 'reasoningTokens', 'reasoning_tokens'] as const) {
    const item: unknown = Object.getOwnPropertyDescriptor(value, key)?.value;
    if (typeof item === 'number' && Number.isFinite(item) && item >= 0) Object.assign(result, { [key]: item });
  }
  if (typeof value.cost.totalFromProvider === 'boolean') result.cost.totalFromProvider = value.cost.totalFromProvider;
  for(const key of ['providerCostCurrency','provider_cost_currency'] as const){
    const item=Object.getOwnPropertyDescriptor(value,key)?.value;
    if(typeof item==='string'&&item.trim())Object.assign(result,{[key]:item});
  }
  for (const key of ['cacheReadReported', 'cacheWriteReported'] as const) {
    const item: unknown = Object.getOwnPropertyDescriptor(value, key)?.value;
    if (typeof item === 'boolean') Object.assign(result, { [key]: item });
  }
  return result;
}
function operationOptions(operation: "generateImages" | "classify", options: ImagesOptions | ClassifierOptions = {}) {
  if (Object.getPrototypeOf(options) !== Object.prototype) throw new Error("Only JSON data is qualified");
  const allowed = new Set(["timeoutMs", "maxRetries", "maxRetryDelayMs", "identity",
    operation === "generateImages" ? "metadata" : "temperature"]);
  for (const [key, value] of Object.entries(options)) {
    if (key !== "signal" && key !== "telemetry" && value !== undefined && !allowed.has(key)) throw new Error("Unqualified request option");
  }
  if (options.maxRetries !== undefined && options.maxRetries !== 0) throw new Error("Transport retries are not qualified");
  const { signal: _signal, telemetry: _telemetry, ...rest } = options;
  const safe = data(rest);
  const extra = operation === "generateImages" && "metadata" in safe ? { metadata: safe.metadata }
    : operation === "classify" && "temperature" in safe ? { temperature: safe.temperature } : {};
  return { timeoutMs: safe.timeoutMs, maxRetryDelayMs: safe.maxRetryDelayMs, identity: safe.identity, ...extra, maxRetries: 0 };
}

/** Inactive bridge: physical models; no credential transfer or production wiring.
 * Root and private 1.4.0 graphs remain physically separate. A private factory
 * owns the complete interface; JSON identity crosses, SDK spans stay local. Deferred execution
 * requires an explicit host reference authority. transformHeaders is a post-auth fence, NOT an
 * atomic send hook: the SDK awaits it and may dispatch in a later microtask.
 */
export function createHostModels(
  hostModelRuntime120: HostPort,
  approved: readonly ModelRef[],
  policy: HostModelPolicy,
): PreviewModels {
  const stripPrivateRendererDetails = (messages: Message[]): Message[] => {
    let projected: Message[] | undefined;
    for (const [index, message] of messages.entries()) {
      if (message.role === "toolResult" && message.toolName === A2UI_RENDERER_TOOL && message.details !== undefined) {
        const { details: _details, ...reply } = message;
        projected ??= [...messages]; projected[index] = reply;
      }
    }
    return projected ?? messages;
  };
  const backing = createModels({ authContext: {
    env: async () => undefined, fileExists: async () => false,
  } });
  const catalog = approved.map((ref): AnyModel => {
    const type = ref.type ?? "chat";
    if (type !== "chat" && (typeof hostModelRuntime120.getModelOfType !== "function" ||
      typeof hostModelRuntime120[type === "image" ? "generateImages" : "classify"] !== "function")) {
      throw new Error("Host operation is unavailable");
    }
    // Host 1.2 has virtual routing only for chat; typed non-chat lookup is physical.
    const model = type === "chat" ? hostModelRuntime120.getPhysicalModel(ref.provider, ref.id)
      : hostModelRuntime120.getModelOfType?.(type, ref.provider, ref.id);
    if (!model || (model.type ?? "chat") !== type || model.provider !== ref.provider || model.id !== ref.id) {
      throw new Error("Approved physical model is unavailable");
    }
    const limits = model.inputLimits, images = limits?.images, resize = images?.resize;
    const base = { provider: model.provider, id: model.id, name: model.name, api: model.api,
      baseUrl: "https://host-bridge.invalid", input: model.input.map((mode) => {
        if (mode !== "text" && mode !== "image") throw new Error("Unsupported input mode");
        return mode;
      }), cost: catalogCost(model.cost), inputLimits: limits && {
        maxRequestBytes: limits.maxRequestBytes, images: images && {
          maxPerMessage: images.maxPerMessage, maxPerRequest: images.maxPerRequest,
          resize: resize && { maxWidth: resize.maxWidth, maxHeight: resize.maxHeight,
            maxBytes: resize.maxBytes, jpegQuality: resize.jpegQuality } } } };
    return freeze(data(model.type === "image" ? { ...base, type: "image", output: model.output.map((mode) => {
      if (mode !== "text" && mode !== "image") throw new Error("Unsupported output mode");
      return mode;
    }) } : model.type === "classifier" ? { ...base, type: "classifier", contextWindow: model.contextWindow }
      : { ...base, type: "chat", reasoning: model.reasoning,
        thinkingLevelMap: model.thinkingLevelMap && Object.fromEntries(MODEL_THINKING_LEVELS
          .filter(level => model.thinkingLevelMap?.[level] !== undefined)
          .map(level => [level, model.thinkingLevelMap![level]])),
        contextWindow: model.contextWindow, maxTokens: model.maxTokens }));
  });
  const validatedChatModel = (model: Model<Api>): Model<Api> => {
    // Validate a detached JSON snapshot, then use only the immutable host catalog.
    const snapshot = freeze(data(model));
    const listed = catalog.find((m) => (m.type ?? "chat") === "chat" &&
      m.provider === snapshot.provider && m.id === snapshot.id);
    if (!listed || (snapshot.type ?? "chat") !== "chat" || listed.api !== snapshot.api) {
      throw new Error("Model not approved");
    }
    return listed as Model<Api>;
  };
  const previewSimple = async (model: Model<Api>, context: Pick<TranscriptContext, "messages">, options?: SimpleStreamOptions): Promise<SimpleRequestPreview> => {
    model = validatedChatModel(model);
    const safe = requestOptions(options);
    const signal = options?.signal ? AbortSignal.any([options.signal, policy.signal]) : policy.signal;
    signal.throwIfAborted();
    // Selection readers own route/source fences. Do not enter the execution-only
    // request-source capture: an idle selection has no generation request grant.
    const provider = hostModelRuntime120.getProvider?.(model.provider);
    const physical = hostModelRuntime120.getPhysicalModel(model.provider, model.id);
    if (!physical || (physical.type ?? "chat") !== "chat" || physical.api !== model.api || physical.provider !== model.provider || physical.id !== model.id ||
      physical.contextWindow !== model.contextWindow || physical.maxTokens !== model.maxTokens || physical.reasoning !== model.reasoning ||
      MODEL_THINKING_LEVELS.some(level => physical.thinkingLevelMap?.[level] !== model.thinkingLevelMap?.[level])) throw Error("Model owner changed");
    if (!policy.previewRequest) return Object.freeze({ status: "unknown", reason: "unsupported" });
    const snapshot = freeze(data(physical));
    const {cost:_observationalCost,...capabilities}=snapshot;
    const frame = JSON.stringify(capabilities);
    const transcript = normalizeHostContext({ messages: copyJsonData(stripPrivateRendererDetails(context.messages)) });
    const result = await awaitWithContext(Promise.resolve().then(() => {
      signal.throwIfAborted();
      return policy.previewRequest!(snapshot, transcript, { ...safe, signal });
    }), withAbortSignal(signal, BACKGROUND_CONTEXT));
    signal.throwIfAborted();
    const current = hostModelRuntime120.getPhysicalModel(model.provider, model.id);
    const {cost:_currentCost,...currentCapabilities}=current?data(current):{};
    if (!current || hostModelRuntime120.getProvider?.(model.provider) !== provider ||
      JSON.stringify(currentCapabilities) !== frame) throw Error("Model owner changed");
    return freeze(data(result.status === "bounded" && !result.authIndependent ? { status: "unknown", reason: "auth_dependent" } as const : result));
  };
  const publicHandle = (handle: DeferredHandle, model: Model<Api>) => {
    const safe = data(handle);
    if (Object.keys(safe).some((key) => !["provider", "modelId", "api", "id", "expiresAt", "pollAfterMs"].includes(key)) ||
      safe.provider !== model.provider || safe.modelId !== model.id || safe.api !== model.api ||
      typeof safe.id !== "string" || !safe.id ||
      (safe.expiresAt !== undefined && typeof safe.expiresAt !== "number") ||
      (safe.pollAfterMs !== undefined && typeof safe.pollAfterMs !== "number")) throw new Error("Invalid deferred reference");
    return freeze(safe);
  };
  const deferredOptions = (options: DeferredFetchOptions = {}, cancel = false) => {
    if (Object.getPrototypeOf(options) !== Object.prototype) throw new Error("Invalid options");
    for (const [key, value] of Object.entries(options)) {
      if (value !== undefined && !["signal", "telemetry", "identity", "timeoutMs", "maxRetries", "maxRetryDelayMs", ...(cancel ? [] : ["wait"])].includes(key)) throw new Error("Invalid options");
    }
    if (options.maxRetries !== undefined && options.maxRetries !== 0) throw new Error("Retries denied");
    const { signal: _signal, telemetry: _telemetry, ...rest } = options;
    return { ...data(rest), maxRetries: 0 };
  };
  const projectMessage = (message: AssistantMessage, model: Model<Api>): AssistantMessage => {
    if(message.provider!==model.provider||message.model!==model.id||message.api!==model.api)throw Error("Model response owner changed");
    const { deferred, ...rest } = message;
    if (!deferred) return copyJsonData(rest);
    if (!policy.deferred) throw new Error("Deferred authority unavailable");
    if (deferred.provider !== model.provider || deferred.modelId !== model.id || deferred.api !== model.api) throw new Error("Wrong deferred owner");
    return { ...copyJsonData(rest), deferred: publicHandle(policy.deferred.project(deferred, model), model) };
  };
  const deferredAdmission = async (model: Model<Api>, handle: DeferredHandle,
    options: DeferredFetchOptions | undefined, operation: DeferredOperation) => {
    model = validatedChatModel(model);
    const safe = deferredOptions(options, operation === "cancelDeferred");
    const reference = publicHandle(handle, model);
    const authority = policy.deferred;
    if (!authority) throw new Error("Deferred authority unavailable");
    const sourceSignal = taskModelRequestScope(options?.signal)?.signal ?? options?.signal;
    const signal = sourceSignal ? AbortSignal.any([sourceSignal, authority.signal]) : authority.signal;
    signal.throwIfAborted();
    // Host scope verification happens before credentials are consulted.
    const raw = authority.resolve(reference, model);
    if (raw.provider !== model.provider || raw.modelId !== model.id || raw.api !== model.api) throw new Error("Wrong deferred owner");
    await authority.authorize(model, operation, reference, signal);
    const fence = () => { signal.throwIfAborted(); authority.assertCurrent(model, operation, reference, signal); };
    fence();
    const physical = hostModelRuntime120.getPhysicalModel(model.provider, model.id);
    if (!physical || physical.provider !== model.provider || physical.id !== model.id || physical.api !== model.api) throw new Error("Model owner changed");
    return { physical, raw, options: { ...safe, signal, transformHeaders: (headers: Record<string, string | null>) => { fence(); return headers; } } };
  };
  const relay = (simple: boolean, model: Model<Api>, context: TranscriptContext,
    options?: SimpleStreamOptions, deferred?: { handle: DeferredHandle; options?: DeferredFetchOptions }) => {
    const output = createAssistantMessageEventStream();
    const credentials = captureCredentialStorageFailure();
    let terminalUsage: Usage | undefined;
    let phase: ModelFailurePhase = "validation";
    let providerFailure: ModelFailure | undefined;
    let providerError: unknown;
    let scope: ReturnType<typeof taskModelRequestScope>;
    let codex: Awaited<ReturnType<HostCodexModelServices["bind"]>> | undefined;
    let transportAbort: AbortController | undefined;
    let providerResult: { result(): Promise<AssistantMessage> } | undefined;
    let sourceDenial: GoalRequestDenied | NativeMessageSourceLost | ScheduledSourceLost | undefined;
    let observed = false;
    const observeUsage = (message: AssistantMessage) => {
      if (observed || !terminalUsage) return;
      observed = true;
      const failed=()=>log.warn("Native usage observation failed", { operation: "durable_model.usage_failed", taskId: scope?.taskId, conversationId: scope?.conversationId });
      try {
        let observation:AssistantMessage;
        try { observation=copyJsonData(message); }
        catch {
          // Unsupported output metadata must not erase already validated usage.
          let reported=terminalUsage;
          try { reported=data(message.usage); } catch { /* Keep validated numeric categories. */ }
          observation={role:"assistant",provider:model.provider,model:model.id,api:model.api,content:[],
            timestamp:Number.isFinite(message.timestamp)?message.timestamp:Date.now(),stopReason:message.stopReason,usage:reported,
            ...(typeof message.responseModel==="string"?{responseModel:message.responseModel}: {})};
        }
        const reported:unknown=policy.observeUsage?.(observation,scope);
        if(isPromise(reported))void Promise.prototype.catch.call(reported,failed);
      } catch { failed(); }
    };
    const captureTerminalUsage = (message: AssistantMessage) => {
      if (message.provider !== model.provider || message.model !== model.id || message.api !== model.api) return;
      const projected = usage(message.usage);
      if (!projected || ![projected.input, projected.output, projected.cacheRead, projected.cacheWrite, projected.totalTokens,
        projected.cost.input, projected.cost.output, projected.cost.cacheRead, projected.cost.cacheWrite, projected.cost.total]
        .every(value => typeof value === "number" && Number.isFinite(value) && value >= 0)) return;
      terminalUsage = projected;
    };
    void (async () => {
      try {
        scope = taskModelRequestScope(options?.signal);
        const sourceSignal = scope?.signal ?? options?.signal;
        model = validatedChatModel(model);
        // This detached relay-owned snapshot is never passed to the authority
        // hooks. Transfer it to the host at dispatch instead of serialising again.
        context = copyJsonData(context);
        context.messages = stripPrivateRendererDetails(context.messages);
        if (deferred) {
          phase = "admission";
          if (!hostModelRuntime120.streamDeferred) throw new Error("Host operation unavailable");
          const admitted = await deferredAdmission(model, deferred.handle, deferred.options, "fetchDeferred");
          phase = "provider";
          const stream = credentials.run(() => hostModelRuntime120.streamDeferred!(admitted.physical, admitted.raw, admitted.options));
          for await (const event of stream) {
            if (event.type === "error") { providerError = event.error; captureTerminalUsage(event.error); providerFailure = classifyModelFailure("provider", event.error); observeUsage(event.error); throw new Error("Host request failed"); }
            if (event.type === "done") { captureTerminalUsage(event.message); observeUsage(event.message); }
          output.push("message" in event ? { ...copyJsonData({ ...event, message: undefined }), message: projectMessage(event.message, model) }
              : "partial" in event ? { ...copyJsonData({ ...event, partial: undefined }), partial: projectMessage(event.partial, model) } : data(event));
          }
          const result = await stream.result();
          if (result.stopReason === "error" || result.stopReason === "aborted") { providerError = result; captureTerminalUsage(result); providerFailure = classifyModelFailure("provider", result); observeUsage(result); throw new Error("Host request failed"); }
          captureTerminalUsage(result); observeUsage(result);
          output.end(projectMessage(result, model));
          return;
        }
        const needsImages = context.messages.some(message =>
          (message.role !== "toolResult" || model.input.includes("image")) &&
          Array.isArray(message.content) && message.content.some(block => block.type === "image"));
        phase = "source";
        const checkSource = await policy.captureSourceGuard?.(options?.signal) ?? (() => {});
        const assertSource = () => {
          try { checkSource(); } catch (error) {
            // The provider may catch a callback rejection and return only its text.
            // Preserve provenance from this invocation's trusted source guard.
            if (error && typeof error === "object" && !isProxy(error) && (error instanceof GoalRequestDenied || error instanceof NativeMessageSourceLost || error instanceof ScheduledSourceLost)) sourceDenial = error;
            throw error;
          }
        };
        assertSource();
        const observer = policy.captureEventObserver?.(sourceSignal);
        let observerDetached = false;
        const assertEventCurrent = () => {
          if (!observer) return;
          phase = "source";
          const checked: unknown = observer.assertCurrent();
          if (checked !== undefined) {
            if (isPromise(checked)) void Promise.prototype.catch.call(checked, () => {});
            throw new TypeError("Model event authority must be synchronous");
          }
          phase = "provider";
        };
        const ref = { provider: model.provider, id: model.id };
        const listed = catalog.find((m) => (m.type ?? "chat") === "chat" && m.provider === ref.provider && m.id === ref.id);
        if ((model.type ?? "chat") !== "chat") throw new Error("Wrong model type");
        if (!listed || listed.api !== model.api) throw new Error("Model is not approved");
        transportAbort = new AbortController();
        const signal = AbortSignal.any([policy.signal, transportAbort.signal, ...(sourceSignal ? [sourceSignal] : [])]);
        const {onPayload:sdkPayload,...safeOptions} = requestOptions(options, !!policy.deferred);
        signal.throwIfAborted();
        phase = "admission";
        await policy.authorize(ref, "chat", signal);
        signal.throwIfAborted();
        assertSource();
        policy.assertCurrent(ref, "chat", signal);
        // Resolve the physical owner again, never accept caller model overrides/routing.
        const assertPhysicalCompatible = () => {
          const current = hostModelRuntime120.getPhysicalModel(ref.provider, ref.id);
          if (!current || (current.type ?? "chat") !== "chat" || current.provider !== ref.provider ||
            current.id !== ref.id || current.api !== listed.api || current.reasoning !== (listed as Model<Api>).reasoning ||
            current.contextWindow !== (listed as Model<Api>).contextWindow || current.maxTokens !== (listed as Model<Api>).maxTokens ||
            MODEL_THINKING_LEVELS.some(level => current.thinkingLevelMap?.[level] !== (listed as Model<Api>).thinkingLevelMap?.[level]) ||
            (needsImages && !current.input.includes("image"))) throw new Error("Model owner changed");
          return current;
        };
        const physical = freeze(data(assertPhysicalCompatible()));
        phase = "conversion";
        codex = await policy.codex?.bind(physical, signal, options?.signal);
        let telemetry: SimpleStreamOptions["telemetry"];
        try { telemetry = policy.captureTelemetry?.(); }
        catch { log.warn("Native host telemetry unavailable", { operation: "durable_model.telemetry_failed" }); }
        const hostOptions = { ...safeOptions, ...codex?.options, signal, ...(telemetry ? { telemetry } : {}),
          ...(sdkPayload?{onPayload:async(payload:unknown,actual:Model<Api>)=>{
            signal.throwIfAborted();assertSource();policy.assertCurrent(ref,'chat',signal);assertPhysicalCompatible();
            if(actual.provider!==physical.provider||actual.id!==physical.id||actual.api!==physical.api)throw Error('Provider payload owner changed');
            // Pi1.5 supplies this task-bound hook even without extension hooks.
            // Call it within its own island with detached data. The existing
            // host bridge does not authorise provider-body replacement.
            const original=freeze(copyJsonData(payload));
            const result=await sdkPayload(original,freeze(data(model)));
            signal.throwIfAborted();assertSource();policy.assertCurrent(ref,'chat',signal);assertPhysicalCompatible();
            // An unchanged result is the same deeply frozen, detached value.
            // Only a new object needs the existing exact JSON comparison.
            if(result!==undefined&&result!==original&&JSON.stringify(data(result))!==JSON.stringify(original))throw Error('Provider payload replacement is not qualified');
            return codex?.options.onPayload?codex.options.onPayload(payload,actual):payload;
          }}:{}), transformHeaders: async (headers: Record<string, string | null>) => {
          signal.throwIfAborted(); assertSource();
          policy.assertCurrent(ref, "chat", signal); assertPhysicalCompatible();
          const transformed = await (codex ? codex.headers(headers) : headers);
          signal.throwIfAborted(); assertSource();
          policy.assertCurrent(ref, "chat", signal); assertPhysicalCompatible();
          return transformed; // Host-only closure; no callback crosses the SDK bridge.
        } };
        // Let the SDK project tool-only image placeholders without changing the
        // committed history, provider-specific framing or accepted user inputs.
        const request = context;
        if (physical.provider === "github-copilot" && physical.api === "openai-completions" && physical.id.startsWith("gemini-")) {
          // Copilot's Gemini endpoint rejects closed argument objects without
          // a properties map. Fix the detached request, including persisted tool declarations.
          for (const message of request.messages) {
            if (message.role !== "system") continue;
            for (const tool of message.toolsAdded ?? []) {
              const schema = tool.parameters as Record<string, unknown>;
              if (schema.type === "object" && schema.additionalProperties === false && schema.properties === undefined) {
                schema.properties = {};
              }
            }
          }
        }
        if (!model.input.includes("image")) request.messages = request.messages.map(message =>
          message.role === "toolResult" && message.content.some(block => block.type === "image")
            ? transformMessages([message], model)[0]! : message);
        const providerContext = codex ? codex.context(request) : request;
        phase = "provider";
        const stream = observeProviderTransport(() => credentials.run(() => simple
          ? hostModelRuntime120.streamSimple(physical, providerContext, hostOptions)
          : hostModelRuntime120.stream(physical, providerContext, hostOptions)));
        providerResult = stream;
        let terminalReason: Extract<AssistantMessageEvent, { type: "done" }>["reason"] | undefined;
        for await (const event of stream) {
          // The stream owns its complete result. Capture validated facts before
          // fences/UI work, before optional reporting.
          if (event.type === "error" || event.type === "done") {
            const message = event.type === "error" ? event.error : event.message;
            captureTerminalUsage(message);
            if (event.type === "done") terminalReason = event.reason;
            if (event.type === "error" || message.stopReason === "error" || message.stopReason === "aborted") {
              providerError = message;
              providerFailure = classifyModelFailure("provider", message);
            }
            observeUsage(message);
          }
          assertEventCurrent();
          if (observer && !observerDetached) {
            try {
              const observed: unknown = observer.onEvent(copyJsonData(event));
              if (isPromise(observed)) {
                void Promise.prototype.catch.call(observed, () => {});
                throw new TypeError("Model event observer must be synchronous");
              }
            } catch {
              observerDetached = true;
              log.warn("Native model observer detached", { operation: "durable_model.observer_failed", eventType: event.type,
                taskId: scope?.taskId, conversationId: scope?.conversationId });
            }
          }
          if (event.type === "error" || event.type === "done") continue;
          output.push("partial" in event ? { ...copyJsonData({ ...event, partial: undefined }), partial: projectMessage(event.partial, model) } : data(event));
        }
        const result = await stream.result();
        captureTerminalUsage(result);
        if (result.stopReason === "error" || result.stopReason === "aborted") { providerError = result; providerFailure = classifyModelFailure("provider", result); }
        observeUsage(result);
        assertEventCurrent();
        phase = "conversion";
        await codex?.finish();
        phase = 'source'; signal.throwIfAborted(); assertSource(); assertEventCurrent();
        if (providerFailure) { phase = "provider"; throw new Error("Host request failed"); }
        phase = 'conversion'; const message = projectMessage(result, model);
        phase = 'source'; signal.throwIfAborted(); assertSource(); assertEventCurrent();
        if (terminalReason !== undefined) output.push({ type: "done", reason: terminalReason, message });
        output.end(message);
      } catch (cause) {
        // Authority/projection failure must not leave the physical request running
        // after its SDK observer has ended. Optional UI failures never reach here.
        transportAbort?.abort(cause);
        if (providerResult) {
          let terminal: AssistantMessage | undefined;
          try {
            terminal = await providerResult.result();
            captureTerminalUsage(terminal);
            if (terminal.stopReason === "error" || terminal.stopReason === "aborted") {
              providerError = terminal;
              providerFailure = classifyModelFailure("provider", terminal);
            }
          } catch (error) {
            providerError ??= error;
            providerFailure ??= classifyModelFailure("provider", error);
            log.warn("Native provider result drain failed", { operation: "durable_model.provider_drain_failed",
              taskId: scope?.taskId, conversationId: scope?.conversationId });
          }
          if (terminal) observeUsage(terminal);
        }
        // A proven local source revocation takes precedence over a provider echo.
        // Keep the actual provider result in the private receipt and preserve usage.
        const localDenial = cause && typeof cause === "object" && !isProxy(cause) && (cause instanceof NativeMessageSourceLost || cause instanceof ScheduledSourceLost) ? cause
          : phase === "provider" || cause === sourceDenial ? sourceDenial : undefined;
        const failure: ModelFailure = localDenial ? classifyModelFailure("source", localDenial)
          : phase === "provider" && credentials.diskFull && providerFailure?.category !== "aborted" ? { phase, category: "local_disk_full" }
          : providerFailure ? { ...providerFailure, phase } : classifyModelFailure(phase, cause);
        let evidenceId: string | undefined;
        try {
          const retained = await policy.retainFailure?.({ provider: model.provider, model: model.id,
            scope: scope ? { conversationId: scope.conversationId, taskId: scope.taskId, kind: scope.taskKind } : undefined, failure, providerFailure, error: localDenial ?? cause, providerError: providerError ?? (phase === "provider" ? cause : undefined) });
          if (retained !== undefined) { modelFailureDetail({ ...failure, evidenceId: retained }); evidenceId = retained; }
        } catch {
          log.warn("Native model failure evidence could not be retained", { operation: "durable_model.evidence_failed", phase, taskId: scope?.taskId, conversationId: scope?.conversationId });
        }
        log.warn("Native model request failed", { operation: "durable_model.request_failed", provider: model.provider,
          model: model.id, taskId: scope?.taskId, conversationId: scope?.conversationId, ...failure, ...(evidenceId ? { evidenceId } : {}) });
        try { await codex?.finish(); } catch {
          log.warn("Native model conversion cleanup remains unresolved", { operation: "durable_model.cleanup_failed", phase: "conversion", taskId: scope?.taskId, conversationId: scope?.conversationId });
        }
        // Provider explanation is redacted and byte-encoded separately from retry
        // classification. Never retain partial output or private exception stacks.
        const upstreamMessage = failure.category === "goal_lifecycle" || failure.category === "scheduled_source_lost" || failure.category === "message_source_lost" || failure.category === "local_disk_full" ? undefined
          : modelFailureUpstreamMessage(providerError ?? (failure.category === "source_integrity" ? cause : undefined));
        const error: AssistantMessage = { role: "assistant", content: [], api: model.api,
          provider: model.provider, model: model.id, timestamp: Date.now(),
          stopReason: "error", errorMessage: modelFailureDetail({ ...failure, ...(evidenceId ? { evidenceId } : {}), ...(upstreamMessage ? { upstreamMessage } : {}) }),
          usage: terminalUsage ?? { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, totalTokens: 0,
            cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 } } };
        output.push({ type: "error", reason: "error", error });
        output.end(error);
      }
    })();
    return output;
  };
  const operationFailure = async (model: AnyModel, phase: ModelFailure["phase"], cause: unknown, signal?: AbortSignal, diskFull = false) => {
    const failure: ModelFailure = phase === "provider" && diskFull && !signal?.aborted && !policy.signal.aborted
      ? { phase, category: "local_disk_full" } : classifyModelFailure(phase, cause);
    let evidenceId: string | undefined;
    try {
      const scope = taskModelRequestScope(signal);
      const retained = await policy.retainFailure?.({ provider: model.provider, model: model.id,
        scope: scope ? { conversationId: scope.conversationId, taskId: scope.taskId, kind: scope.taskKind } : undefined,
        failure, error: cause, providerError: phase === "provider" ? cause : undefined });
      if (retained !== undefined) { modelFailureDetail({ ...failure, evidenceId: retained }); evidenceId = retained; }
    } catch {
      log.warn("Native model failure evidence could not be retained", { operation: "durable_model.evidence_failed", phase });
    }
    log.warn("Native model request failed", { operation: "durable_model.request_failed", provider: model.provider, model: model.id, ...failure, ...(evidenceId ? { evidenceId } : {}) });
    const upstreamMessage = failure.category === "local_disk_full" ? undefined
      : modelFailureUpstreamMessage(phase === "provider" || failure.category === "source_integrity" ? cause : undefined);
    return modelFailureDetail({ ...failure, ...(evidenceId ? { evidenceId } : {}), ...(upstreamMessage ? { upstreamMessage } : {}) });
  };
  const operationModel = (operation: "generateImages" | "classify", model: AnyModel) => {
    const type = operation === "generateImages" ? "image" : "classifier";
    const listed = catalog.find((m) => m.type === type && m.provider === model.provider && m.id === model.id);
    if (!listed || model.type !== type || listed.api !== model.api) throw new Error("Model is not approved");
    data(model);
    return listed;
  };
  const admit = async (operation: "generateImages" | "classify", model: AnyModel,
    options?: ImagesOptions | ClassifierOptions) => {
    const listed = operationModel(operation, model);
    const type = operation === "generateImages" ? "image" : "classifier";
    const safe = operationOptions(operation, options);
    const ref = { provider: listed.provider, id: listed.id, type } as const;
    const signal = options?.signal ? AbortSignal.any([options.signal, policy.signal]) : policy.signal;
    signal.throwIfAborted();
    await policy.authorize(ref, operation, signal);
    signal.throwIfAborted();
    policy.assertCurrent(ref, operation, signal);
    return { ...safe, signal, transformHeaders: (headers: Record<string, string | null>) => {
      signal.throwIfAborted();
      policy.assertCurrent(ref, operation, signal);
      return headers;
    } };
  };
  const physicalOfType = <T extends "image" | "classifier">(type: T, model: AnyModel) => {
    const physical = hostModelRuntime120.getModelOfType?.(type, model.provider, model.id);
    if (!physical || physical.type !== type || physical.api !== model.api ||
      physical.provider !== model.provider || physical.id !== model.id) throw new Error("Model owner changed");
    return physical;
  };
  const images = async (model: ImageModel<ImageApi>, context: ImagesContext, options?: ImagesOptions): Promise<AssistantImages> => {
    const credentials = captureCredentialStorageFailure();
    let phase: ModelFailure["phase"] = "admission";
    try {
      const hostOptions = await admit("generateImages", model, options);
      const physical = physicalOfType("image", model);
      if (!hostModelRuntime120.generateImages) throw new Error("Host operation is unavailable");
      phase = "provider";
      const result = await credentials.run(() => hostModelRuntime120.generateImages!(physical, data(context), hostOptions));
      if (result.stopReason !== "stop") throw new Error("Host request failed");
      return data({ api: model.api, provider: model.provider, model: model.id, stopReason: "stop" as const,
        timestamp: result.timestamp, responseId: result.responseId, usage: usage(result.usage),
        output: result.output.map((part) => part.type === "image"
          ? { type: "image" as const, data: part.data, mimeType: part.mimeType }
          : { type: "text" as const, text: part.text }) });
    } catch (cause) {
      return { api: model.api, provider: model.provider, model: model.id, output: [],
        stopReason: "error", errorMessage: await operationFailure(model, phase, cause, options?.signal, credentials.diskFull), timestamp: Date.now() };
    }
  };
  const classify = async (model: ClassifierModel<ClassifierApi>, context: ClassifierContext, options?: ClassifierOptions): Promise<ClassifierResult> => {
    const credentials = captureCredentialStorageFailure();
    let phase: ModelFailure["phase"] = "admission", terminalUsage: Usage | undefined;
    try {
      const hostOptions = await admit("classify", model, options);
      const physical = physicalOfType("classifier", model);
      if (!hostModelRuntime120.classify) throw new Error("Host operation is unavailable");
      phase = "provider";
      const result = await credentials.run(() => hostModelRuntime120.classify!(physical, data(context), hostOptions));
      terminalUsage = usage(result.usage);
      phase = 'source'; hostOptions.signal.throwIfAborted();
      policy.assertCurrent({provider:model.provider,id:model.id,type:'classifier'},'classify',hostOptions.signal);
      if (result.stopReason !== "stop") { phase = 'provider'; throw new Error("Host request failed"); }
      return data({ api: model.api, provider: model.provider, model: model.id, stopReason: "stop" as const,
        timestamp: result.timestamp, usage: usage(result.usage),
        answers: Object.fromEntries(Object.entries(result.answers).map(([key, answer]) => [key,
          answer.type === "choice" ? { type: answer.type, choice: answer.choice,
            probabilities: Object.fromEntries(Object.entries(answer.probabilities)), confidence: answer.confidence }
            : answer.type === "score" ? { type: answer.type, score: answer.score, confidence: answer.confidence }
              : { type: answer.type, probability: answer.probability }])) });
    } catch (cause) {
      return { api: model.api, provider: model.provider, model: model.id, answers: {},
        stopReason: "error", errorMessage: await operationFailure(model, phase, cause, options?.signal, credentials.diskFull), timestamp: Date.now(), ...(terminalUsage ? {usage: terminalUsage} : {}) };
    }
  };
  const fetchDeferred = (model: Model<Api>, handle: DeferredHandle, options?: DeferredFetchOptions) =>
    relay(false, model, normalizeContext({ messages: [] }), undefined, { handle, options });
  const cancelDeferred = async (model: Model<Api>, handle: DeferredHandle, options?: DeferredCancelOptions) => {
    try {
      if (!hostModelRuntime120.cancelDeferred) throw new Error("Host operation unavailable");
      const admitted = await deferredAdmission(model, handle, options, "cancelDeferred");
      await hostModelRuntime120.cancelDeferred(admitted.physical, admitted.raw, admitted.options);
    } catch { throw new Error("Host deferred cancellation denied or failed"); }
  };
  for (const id of new Set(catalog.map((model) => model.provider))) {
    backing.setProvider(createProvider({ id, models: catalog.filter((m) => m.provider === id),
      auth: { apiKey: { name: "Host-owned authority (not credentials)",
        resolve: async () => ({ auth: {}, source: "host-bridge-keyless" }) } },
      images: Object.fromEntries(catalog.filter((m) => m.provider === id && m.type === "image")
        .map((m) => [m.api, { generateImages: images }])),
      classifiers: Object.fromEntries(catalog.filter((m) => m.provider === id && m.type === "classifier")
        .map((m) => [m.api, { classify }])),
      api: {
        fetchDeferred, cancelDeferred,
        stream: (model, context, options) => relay(false, model, context, options),
        streamSimple: (model, context, options) => relay(true, model, context, options),
      },
    }));
  }
  // Public factory implementation, not a partial Models cast. Guard mutation/auth UI
  // and request transforms before factory auth; getProvider exposes only our proxy.
  const chatMethods = new Set(["stream", "streamSimple", "complete", "completeSimple"]);
  return new Proxy(backing, {
    get(target, key) {
      if (key === "previewSimple") return previewSimple;
      if (["login", "logout", "setProvider", "deleteProvider", "clearProviders"].includes(String(key))) {
        return () => { throw new Error("Host auth UI/mutation is a separate scope"); };
      }
      const value = Reflect.get(target, key);
      // Bypass factory request preparation: no caller transforms/auth callbacks may run.
      if (key === "streamDeferred") return fetchDeferred;
      if (key === "fetchDeferred") return (model: Model<Api>, handle: DeferredHandle, options?: DeferredFetchOptions) => fetchDeferred(model, handle, options).result();
      if (key === "cancelDeferred") return cancelDeferred;
      if (key === "generateImages" || key === "classify") return async (
        model: AnyModel, context: ImagesContext | ClassifierContext, options?: ImagesOptions | ClassifierOptions,
      ) => {
        try {
          // Factory auth consumes transforms, so validate and copy BEFORE calling it.
          operationModel(key, model);
          const safe = operationOptions(key, options);
          return await Reflect.apply(value, target, [data(model), data(context), { ...safe, signal: options?.signal }]);
        } catch {
          return { api: model.api, provider: model.provider, model: model.id,
            ...(key === "generateImages" ? { output: [] } : { answers: {} }),
            stopReason: "error", errorMessage: "Host model request denied or failed", timestamp: Date.now() };
        }
      };
      if (chatMethods.has(String(key))) return (model: Model<Api>, context: TranscriptContext, options?: SimpleStreamOptions) => {
        const safeModel = validatedChatModel(model);
        const safeOptions = requestOptions(options, !!policy.deferred);
        const transcript=freeze(copyJsonData(context)),request={...safeOptions,signal:options?.signal};
        return Reflect.apply(value, target, [safeModel, transcript, request]);
      };
      return typeof value === "function" ? value.bind(target) : value;
    },
    set: () => false,
    defineProperty: () => false,
    deleteProperty: () => false,
  });
}
