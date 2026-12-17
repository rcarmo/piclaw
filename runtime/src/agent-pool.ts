import { captureHostDatabaseBinding } from "./db/connection.js";
import { admitSqliteWrite } from "./db/sqlite-async-admission.js";
/**
 * Host facade for admitted native dispatch, models/auth, metadata and resources.
 * SDK tasks/submissions and host accepted-source/terminal records own execution.
 * Supported execution requires admitted native operation ports.
 * Native ports are mandatory; resident legacy capture and construction are removed.
 */

import { existsSync, readFileSync, statSync } from "fs";
import { join } from "path";
import {
  type AgentSession,
  type AgentSessionRuntime,
  ModelRegistry,
  type ModelRuntime,
  SettingsManager,
} from "@earendil-works/pi-coding-agent";
import type { AssistantMessageEventStream, Context, Model, Provider, SimpleStreamOptions } from "@earendil-works/pi-ai";

import type { AgentControlCommand, AgentControlResult } from "./agent-control/index.js";
import { getNativeCommandCatalogue } from "./agent-control/native-control-capabilities.js";
import { resolveModelScope } from './utils/scoped-models.js';
import { getPiclawAgentDir } from "./core/agent-dir.js";
import { WORKSPACE_DIR } from "./core/config.js";
import { readAccessConfig } from "./core/config-access.js";
import { getExecutionIdentity } from "./core/execution-context.js";
import { getChatChannel, getChatJid } from "./core/chat-context.js";
import { registerChannelDetector } from "./router.js";
import type { ActiveChatAgent } from "./agent-pool/branch-manager.js";
import type { BranchMutationContext, SessionErasureReceipt } from "./agent-pool/contracts.js";
import {
  type AgentOutput,
  type AgentPoolOptions,
  type SidePromptOptions,
  type SidePromptResult,
} from "./agent-pool/contracts.js";
import { type AgentRuntimeFacade, type AvailableModelsResult } from "./agent-pool/runtime-facade.js";
import { createAgentPoolServices, type AgentPoolServices } from "./agent-pool/service-factory.js";
import type { PoolEntry } from "./agent-pool/contracts.js";
import type { PiclawCredentialStore } from "./agent-pool/credential-store.js";
import { type ChatBranchRecord, type MergeChatBranchIntoParentResult, type SshConfig, type SshConfigClearResult, type SshConfigSetResult, deleteSshConfig, getDb, getSshConfig, pruneOldTokenUsage, reclaimFreelistPages, restoreChatBranchIdentity, upsertSshConfig } from "./db.js";
import { registerRootExtensionKvStore } from "./db/register-extension-kv.js";
import { setSshToolHandlers } from "./extensions/ssh.js";
import { hasLiveChatSshConnection } from "./extensions/ssh-core.js";
import { getKeychainEntry } from "./secure/keychain.js";
import { addLogSink, createLogger, debugSuppressedError, removeLogSink } from "./utils/logger.js";

const log = createLogger("agent-pool");

export type {
  AgentOutput,
  AgentPoolOptions,
  SidePromptOptions,
  SidePromptResult,
  TurnOutput,
} from "./agent-pool/contracts.js";

interface RuntimeInteropBridge {
  getChatJid?: (defaultValue?: string) => string;
  getChatChannel?: (defaultValue?: string) => string;
  registerChannelDetector?: (detector: (chatJid: string) => string | null) => () => void;
  getModelRegistry?: () => ModelRegistry;
  hasKnownModelCost?: (provider: string, modelId: string) => boolean;
  streamSimple?: (model: Model<any>, context: Context, options?: SimpleStreamOptions) => AssistantMessageEventStream;
  getSessionId?: (chatJid?: string) => string | null;
  getScopedModels?: (chatJid?: string) => ReadonlyArray<{ model: Model<any>; thinkingLevel?: string }>;
  getExtensionKvStore?: () => {
    get<T = unknown>(extensionId: string, key: string, scope?: string, scopeKey?: string): T | null;
    set(extensionId: string, key: string, value: unknown, scope?: string, scopeKey?: string): void;
    delete(extensionId: string, key: string, scope?: string, scopeKey?: string): boolean;
    list(extensionId: string, prefix?: string, scope?: string, scopeKey?: string): string[];
    clear(extensionId: string, scope?: string, scopeKey?: string): number;
  };
  addLogSink?: typeof addLogSink;
  removeLogSink?: typeof removeLogSink;
  getKeychainEntry?: typeof getKeychainEntry;
}

export interface AgentPoolSessionResourceInstrumentationSnapshot {
  sessionEntries: number;
  activeMessages: number;
  persistedSessionBytes: number;
  loadedSkills: number;
  loadedExtensions: number;
  registeredTools: number;
}

export interface AgentPoolMemoryInstrumentationSnapshot {
  cachedMainSessions: number;
  cachedSideSessions: number;
  activeForkBaseLeaves: number;
  activeChats: number;
  sessionResources?: AgentPoolSessionResourceInstrumentationSnapshot;
}

function collectSessionResourceInstrumentation(
  entries: Iterable<PoolEntry>,
): AgentPoolSessionResourceInstrumentationSnapshot {
  const snapshot: AgentPoolSessionResourceInstrumentationSnapshot = {
    sessionEntries: 0,
    activeMessages: 0,
    persistedSessionBytes: 0,
    loadedSkills: 0,
    loadedExtensions: 0,
    registeredTools: 0,
  };
  const collect = (metric: keyof AgentPoolSessionResourceInstrumentationSnapshot, read: () => number): void => {
    try {
      snapshot[metric] += read();
    } catch (error) {
      debugSuppressedError(log, "Failed to collect best-effort session resource metric", error, {
        operation: "agent_pool.memory_instrumentation.metric_failed",
        metric,
      });
    }
  };
  for (const entry of entries) {
    const session = entry.runtime.session;
    collect("sessionEntries", () => session.sessionManager.getEntries().length);
    collect("activeMessages", () => session.state.messages.length);
    collect("persistedSessionBytes", () => session.sessionFile ? statSync(session.sessionFile).size : 0);
    collect("loadedSkills", () => session.resourceLoader.getSkills().skills.length);
    collect("loadedExtensions", () => session.resourceLoader.getExtensions().extensions.length);
    collect("registeredTools", () => session.extensionRunner.getAllRegisteredTools().length);
  }
  return snapshot;
}

function stripJsonCommentsAndTrailingCommas(input: string): string {
  let output = "";
  let inString = false;
  let escaped = false;
  let lineComment = false;
  let blockComment = false;
  for (let index = 0; index < input.length; index += 1) {
    const char = input[index] || "";
    const next = input[index + 1] || "";
    if (lineComment) {
      if (char === "\n") { lineComment = false; output += char; }
      continue;
    }
    if (blockComment) {
      if (char === "*" && next === "/") { blockComment = false; index += 1; }
      continue;
    }
    if (inString) {
      output += char;
      if (escaped) escaped = false;
      else if (char === "\\") escaped = true;
      else if (char === '"') inString = false;
      continue;
    }
    if (char === '"') { inString = true; output += char; continue; }
    if (char === "/" && next === "/") { lineComment = true; index += 1; continue; }
    if (char === "/" && next === "*") { blockComment = true; index += 1; continue; }
    output += char;
  }
  return output.replace(/,(\s*[}\]])/g, "$1");
}

function hasExplicitCostRates(value: unknown): boolean {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const record = value as Record<string, unknown>;
  return ["input", "output", "cacheRead", "cacheWrite"].every((field) =>
    typeof record[field] === "number" && Number.isFinite(record[field]) && Number(record[field]) >= 0);
}

export function createKnownModelCostResolver(agentDir: string): (provider: string, modelId: string) => boolean {
  const modelsPath = join(agentDir, "models.json");
  let signature = "unread";
  let provenanceReliable = !existsSync(modelsPath);
  let configuredCosts = new Map<string, boolean>();
  const refresh = () => {
    const nextSignature = existsSync(modelsPath)
      ? (() => { const stat = statSync(modelsPath); return `${stat.mtimeMs}:${stat.size}`; })()
      : "missing";
    if (nextSignature === signature) return;
    try {
      const nextCosts = new Map<string, boolean>();
      if (nextSignature !== "missing") {
        const parsed = JSON.parse(stripJsonCommentsAndTrailingCommas(readFileSync(modelsPath, "utf8"))) as {
          providers?: Record<string, { models?: Array<{ id?: unknown; cost?: unknown }> }>;
        };
        for (const [provider, config] of Object.entries(parsed.providers || {})) {
          for (const model of config.models || []) {
            if (typeof model?.id !== "string") continue;
            nextCosts.set(`${provider}/${model.id}`, hasExplicitCostRates(model.cost));
          }
        }
      }
      configuredCosts = nextCosts;
      signature = nextSignature;
      provenanceReliable = true;
    } catch (error) {
      // Invalid current configuration invalidates provenance. Retry only after
      // the file changes so a hot path cannot flood logs.
      configuredCosts = new Map();
      signature = nextSignature;
      provenanceReliable = false;
      log.warn("Could not inspect models.json cost provenance; all models fail closed until the file changes", {
        operation: "agent_pool.runtime_interop.model_cost_provenance_failed",
        modelsPath,
        error: error instanceof Error ? error.message : String(error),
      });
    }
  };
  return (provider, modelId) => {
    refresh();
    if (!provenanceReliable) return false;
    return configuredCosts.get(`${provider}/${modelId}`) ?? true;
  };
}

/**
 * Manages a pool of persistent AgentSession instances keyed by chat JID.
 *
 * First invocation for a JID pays the warm-up cost (resource discovery,
 * model initialisation). Subsequent calls reuse the live session – no
 * process-spawn overhead, conversation context already loaded.
 */
function chatHasStoredMessages(database: ReturnType<typeof getDb>, chatJid: string): boolean {
  return Boolean(database.query("SELECT 1 FROM messages WHERE chat_jid = ? LIMIT 1").get(chatJid));
}

export class AgentPool {
  private pool = new Map<string, PoolEntry>();
  private shuttingDown = false;
  // Shared across all sessions (expensive to create, safe to reuse)
  private credentialStore: PiclawCredentialStore;
  readonly modelRuntime: ModelRuntime;
  private modelRegistry: ModelRegistry;
  private settingsManager = SettingsManager.create(WORKSPACE_DIR, getPiclawAgentDir());
  private attachments: AgentPoolServices["attachments"];
  private branchManager: AgentPoolServices["branchManager"];
  private runtimeFacade: AgentPoolServices["runtimeFacade"];
  private readonly releaseModelInterop: () => void;
  private readonly releaseSshHandlers: () => void;
  private readonly sidePromptDispatch?: AgentPoolOptions["dispatchSidePrompt"];
  private readonly dreamDispatch?:AgentPoolOptions['dispatchDreamOperation'];
  dispatchDreamOperation(request:import('./agent-pool/contracts.js').NativeDreamRequest):Promise<AgentOutput>{
    if(!this.durableApplication||!this.dreamDispatch)throw Error('Native Dream dispatcher unavailable');
    return this.dreamDispatch(Object.freeze({...request,assertCurrent:request.assertCurrent.bind(request)}));
  }

  private readonly scheduledHarnessProof?: AgentPoolOptions["prepareInterruptedScheduledHarness"];
  prepareInterruptedScheduledHarness(identity: Parameters<NonNullable<AgentPoolOptions["prepareInterruptedScheduledHarness"]>>[0]) {
    return this.scheduledHarnessProof?.(Object.freeze({ ...identity })) ?? Promise.resolve(undefined);
  }
  private readonly scheduledDispatch: AgentPoolOptions["dispatchScheduledAgent"];
  private readonly durableApplication: boolean;
  private readonly durableSessionLookup?: AgentPoolOptions["getDurableSession"];
  private readonly durableSessionPurge?: AgentPoolOptions["purgeArchivedSession"];
  private readonly durableRootCreation?: AgentPoolOptions["createDurableRootSession"];
  private readonly durableSessionFork?: AgentPoolOptions["forkDurableSession"];
  private readonly hostCommandDispatch?: AgentPoolOptions["dispatchHostCommand"];
  dispatchScheduledAgent(lease: import("./service-effects/contracts/scheduled-run-store.js").ScheduledRunLease, options?: { signal?: AbortSignal }): Promise<AgentOutput> {
    if (!this.scheduledDispatch) throw new Error("Durable scheduled dispatcher unavailable");
    return this.scheduledDispatch(lease, options);
  }

  constructor(options: AgentPoolOptions) {
    this.dreamDispatch=options.dispatchDreamOperation?.bind(options);
    this.hostCommandDispatch = options.dispatchHostCommand?.bind(options);
    this.scheduledHarnessProof = options.prepareInterruptedScheduledHarness?.bind(options);
    this.scheduledDispatch = options.dispatchScheduledAgent?.bind(options);
    this.sidePromptDispatch = options.dispatchSidePrompt?.bind(options);
    if (options.getDurableSession !== undefined && typeof options.getDurableSession !== "function") {
      throw new Error("Durable session lookup must be callable");
    }
    if (Object.hasOwn(options, "legacyCapture")) {
      throw new Error("Resident legacy capture was removed; use session-import into a fresh separate store");
    }
    if (options.getDurableSession === undefined) throw Error("Native host requires a durable session lookup; use getDurableSession with an existing native lookup");
    this.durableApplication = true;
    this.durableSessionLookup = options.getDurableSession?.bind(options);
    this.durableSessionPurge = options.purgeArchivedSession?.bind(options);
    this.durableRootCreation = options.createDurableRootSession?.bind(options);
    this.durableSessionFork = options.forkDurableSession?.bind(options);
    if (!options.credentialStore || !options.modelRuntime) {
      throw new Error("AgentPool requires shared credentialStore and modelRuntime services");
    }
    this.credentialStore = options.credentialStore;
    this.modelRuntime = options.modelRuntime;
    this.modelRegistry = options.modelRegistry ?? new ModelRegistry(this.modelRuntime);
    ({
      attachments: this.attachments,
      runtimeFacade: this.runtimeFacade,
      branchManager: this.branchManager,
    } = createAgentPoolServices({
      pool: this.pool,
      authStorage: this.credentialStore,
      modelRuntime: this.modelRuntime,
      modelRegistry: this.modelRegistry,
      settingsManager: this.settingsManager,
      workspaceDir: WORKSPACE_DIR,
      getDurableSession: options.getDurableSession,
      onInfo: (message, details) => log.info(message, details),
      onWarn: (message, details) => log.warn(message, details),
      onError: (message, details) => log.error(message, details),
    }));
    this.releaseSshHandlers = setSshToolHandlers({
      get: (chatJid) => this.getSshConfig(chatJid),
      isActive: (chatJid) => hasLiveChatSshConnection(chatJid),
      set: (chatJid, config, signal) => this.setSshConfig(chatJid, config, signal),
      clear: (chatJid, signal) => this.clearSshConfig(chatJid, signal),
    });
    registerRootExtensionKvStore();
    const runtimeInterop = ((globalThis as { __piclawRuntimeInterop?: RuntimeInteropBridge }).__piclawRuntimeInterop ||= {});
    runtimeInterop.getChatJid = getChatJid;
    runtimeInterop.getChatChannel = getChatChannel;
    runtimeInterop.registerChannelDetector = registerChannelDetector;
    runtimeInterop.hasKnownModelCost = createKnownModelCostResolver(getPiclawAgentDir());
    const getSessionEntry = (chatJid = getChatJid("")): PoolEntry | undefined => {
      const normalizedChatJid = String(chatJid || "").trim();
      return normalizedChatJid ? this.pool.get(normalizedChatJid) : undefined;
    };
    const ownedModelInterop: Pick<RuntimeInteropBridge, "getModelRegistry" | "streamSimple" | "getSessionId" | "getScopedModels"> = {
      getModelRegistry: () => this.modelRegistry,
      streamSimple: (model, context, options) => this.modelRuntime.streamSimple(model, context, options),
      getSessionId: (chatJid) => this.runtimeFacade.getSessionGenerationForChat(chatJid ?? getChatJid("")),
      getScopedModels: (chatJid) => getSessionEntry(chatJid)?.runtime.session.scopedModels ?? [],
    };
    Object.assign(runtimeInterop, ownedModelInterop);
    this.releaseModelInterop = () => {
      for (const key of ["getModelRegistry", "streamSimple", "getSessionId", "getScopedModels"] as const)
        if (runtimeInterop[key] === ownedModelInterop[key]) delete runtimeInterop[key];
    };
    runtimeInterop.addLogSink = addLogSink;
    runtimeInterop.removeLogSink = removeLogSink;
    runtimeInterop.getKeychainEntry = getKeychainEntry;

  }

  async applyControlCommand(chatJid: string, command: AgentControlCommand): Promise<AgentControlResult> {
    if (command.type === "rollup") {
      try {
        const result = await this.mergeChatBranchIntoParent(chatJid);
        const counts = result.counts;
        return {
          status: "success",
          message: [
            `Rolled up ${result.source.chat_jid} into parent ${result.parent.chat_jid}.`,
            `Moved: ${counts.messages} message(s), ${counts.token_usage} token-usage row(s), ${counts.scheduled_tasks} scheduled task(s).`,
            "Note: Pi JSONL session files were not merged.",
          ].join("\n"),
          rolled_up_to: result.parent.chat_jid,
          source_chat_jid: result.source.chat_jid,
        };
      } catch (error) {
        return {
          status: "error",
          message: error instanceof Error ? error.message : String(error || "Failed to roll up branch."),
        };
      }
    }

    return this.runtimeFacade.applyControlCommand(chatJid, command);
  }

  async getCurrentModelLabel(chatJid: string): Promise<string | null> {
    return this.runtimeFacade.getCurrentModelLabel(chatJid);
  }

  async runSidePrompt(chatJid: string, prompt: string, options: SidePromptOptions = {}): Promise<SidePromptResult> {
    // A family-scoped caller cannot acquire single-user side authority from a
    // later global mode/configuration change.
    const origin = getExecutionIdentity();
    if (readAccessConfig().mode !== "single-user" || (origin && origin.mode !== "single-user")) {
      return { status: "error", result: null, thinking: null, error: "Side prompts are unavailable in multi-user mode.", model: null };
    }
    if (!this.sidePromptDispatch) return { status: "error", result: null, thinking: null, model: null, error: "Durable side prompt dispatcher unavailable" };
    try { return await this.sidePromptDispatch(chatJid, prompt, options); }
    catch { return { status: "error", result: null, thinking: null, model: null, error: "Native side prompt unavailable or failed" }; }
  }

  /** Return available model labels and current model for a chat session. */
  getSubscriptionAllowances(...args: Parameters<AgentRuntimeFacade["getSubscriptionAllowances"]>) {
    return this.runtimeFacade.getSubscriptionAllowances(...args);
  }

  async getAvailableModels(chatJid: string, options: { includeProviderUsage?: boolean; includeProviderDiagnostics?: boolean; includeCatalogue?: boolean } = {}): Promise<AvailableModelsResult> {
    return this.runtimeFacade.getAvailableModels(chatJid, options);
  }

  setProviderUsageRefreshListener(
    listener: Parameters<AgentRuntimeFacade["setProviderUsageRefreshListener"]>[0],
  ): () => void {
    return this.runtimeFacade.setProviderUsageRefreshListener(listener);
  }

  /** Return the current context token usage for a chat session, or null if unknown. */
  async getContextUsageForChat(chatJid: string): Promise<{
    tokens: number | null;
    contextWindow: number | null;
    percent: number | null;
    sessionGeneration?: string;
    tokensAreAuthoritative?: true;
    revision?: string;
  } | null> {
    return this.runtimeFacade.getContextUsageForChat(chatJid);
  }

  getContextRevisionForChat(chatJid: string) {
    return this.runtimeFacade.getContextRevisionForChat(chatJid);
  }

  getSessionGenerationForChat(chatJid: string): string | null {
    return this.runtimeFacade.getSessionGenerationForChat(chatJid);
  }

  getSessionTreeForChat(chatJid: string) {
    return this.runtimeFacade.getSessionTreeForChat(chatJid);
  }

  abortToolCallForChat(chatJid: string, callId: string, note?: string) {
    return this.runtimeFacade.abortToolCallForChat(chatJid, callId, note);
  }

  getTurnEntriesForChat(chatJid: string, answerEntryId?: number) {
    return this.runtimeFacade.getTurnEntriesForChat(chatJid, answerEntryId);
  }

  getSessionTreeSummaryForChat(chatJid: string): Promise<{ leafId: string | null; total: number } | null> {
    return this.runtimeFacade.getSessionTreeSummaryForChat(chatJid);
  }

  /**
   * Save the current session tree position so it can be restored later.
   * Used by the scheduler to isolate task execution in a side branch.
   */
  async saveSessionPosition(chatJid: string): Promise<string | null> {
    return this.runtimeFacade.saveSessionPosition(chatJid);
  }

  async disposeChatSession(chatJid: string): Promise<void> {
    throw Error("Durable application does not construct legacy sessions");
  }

  hasProviderModels(provider: string): boolean {
    return this.runtimeFacade.hasProviderModels(provider);
  }

  registerModelProvider(
    providerName: string,
    config: Parameters<ModelRegistry["registerProvider"]>[1]
  ): void {
    this.runtimeFacade.registerModelProvider(providerName, config);
  }

  registerNativeModelProvider(provider: Provider): void {
    this.runtimeFacade.registerNativeModelProvider(provider);
  }

  getModelRegistry(): ModelRegistry {
    return this.modelRegistry;
  }

  /** The existing Pi scope remains the outer bound on choices in Classic. */
  getAvailableModelPickerIds(): string[] {
    return resolveModelScope(this.modelRegistry.getAvailable(), this.settingsManager).models
      .map(model => `${model.provider}/${model.id}`);
  }

  resolveModelInput(input: string): { model?: string; error?: string } {
    return this.runtimeFacade.resolveModelInput(input);
  }

  isStreaming(chatJid: string): boolean {
    return this.runtimeFacade.isStreaming(chatJid);
  }

  isActive(chatJid: string): boolean {
    return this.runtimeFacade.isActive(chatJid);
  }

  async renameChatBranch(
    chatJid: string,
    options: BranchMutationContext & { agentName?: string | null } = {},
  ): Promise<ChatBranchRecord> {
    return this.branchManager.renameChatBranch(chatJid, options);
  }

  async pruneChatBranch(chatJid: string, context: BranchMutationContext = {}): Promise<ChatBranchRecord> {
    return this.branchManager.pruneChatBranch(chatJid, context);
  }

  async mergeChatBranchIntoParent(chatJid: string, context: BranchMutationContext = {}): Promise<MergeChatBranchIntoParentResult> {
    throw new Error("Durable branch rollup unavailable");
  }

  async renameChatJid(
    oldJid: string,
    newJid: string,
    context: BranchMutationContext = {},
  ): Promise<{ oldJid: string; newJid: string; branch: ChatBranchRecord }> {
    throw new Error("Durable chat identity rename unavailable");
  }

  async restoreChatBranch(
    chatJid: string,
    options: BranchMutationContext & { agentName?: string | null } = {},
  ): Promise<ChatBranchRecord> {
    if (!this.durableApplication) throw Error("Legacy branch restore unavailable");
    if (readAccessConfig().mode !== "single-user") throw Error("Native restore requires single-user policy");
    const database = getDb(), assertBinding = captureHostDatabaseBinding(database);
    const agentName = options.agentName, { signal, authorise } = options;
    const check = () => {
      assertBinding();
      if (readAccessConfig().mode !== "single-user") throw Error("Native restore authority changed");
      authorise?.();
    };
    return admitSqliteWrite(database, () => {
      const restored = restoreChatBranchIdentity({ chat_jid: chatJid,
        ...(agentName !== undefined ? { agent_name: agentName } : {}) });
      const position = this.durableSessionLookup?.(restored.chat_jid);
      // A session that never ran a turn has no durable session and no history to
      // bind; restoring it returns it to its pre-archive state. Anything with
      // stored messages must still bind exactly to its current native session.
      if (!position && !chatHasStoredMessages(database, restored.chat_jid)) return restored;
      if (!position || position.branchId !== restored.branch_id) throw Error("Exact native restore binding unavailable");
      if (position.assertCurrent !== undefined && typeof position.assertCurrent !== "function") {
        throw Error("Exact native restore binding invalid");
      }
      position.assertCurrent?.();
      return restored;
    }, check, signal, undefined, () => {
      if (database.inTransaction) throw Error("Native restore requires an outermost transaction");
      check();
    });
  }

  async permanentPurgeChatBranch(
    chatJid: string,
    context: BranchMutationContext = {},
  ): Promise<SessionErasureReceipt> {
    if (!this.durableSessionPurge) throw Error("Durable branch purge unavailable");
    if (readAccessConfig().mode !== "single-user") throw Error("Native session deletion requires single-user policy");
    const assertBinding = captureHostDatabaseBinding(getDb());
    return this.durableSessionPurge(chatJid, { signal: context.signal, authorise() {
      assertBinding();
      if (readAccessConfig().mode !== "single-user") throw Error("Native session deletion authority changed");
      context.authorise?.();
    } });
  }

  async createForkedChatBranch(
    sourceChatJid: string,
    options: BranchMutationContext & { agentName?: string | null } = {},
  ): Promise<ChatBranchRecord> {
    if (!this.durableSessionFork) throw Error("Durable branch fork unavailable");
    const assertBinding = captureHostDatabaseBinding(getDb());
    return this.durableSessionFork(sourceChatJid, { ...options, authorise() {
      assertBinding();
      options.authorise?.();
    } });
  }

  async createRootChatSession(agentName: string, context: BranchMutationContext = {}): Promise<ChatBranchRecord> {
    if (!this.durableRootCreation) throw new Error("Durable root session creation unavailable");
    const assertBinding = captureHostDatabaseBinding(getDb());
    return this.durableRootCreation(agentName, { ...context, authorise() { assertBinding(); context.authorise?.(); } });
  }

  listActiveChats(): ActiveChatAgent[] {
    return this.branchManager.listActiveChats();
  }

  listKnownChats(
    rootChatJid?: string | null,
    options?: { includeArchived?: boolean }
  ): ActiveChatAgent[] {
    return this.branchManager.listKnownChats(rootChatJid, options);
  }

  getMemoryInstrumentationSnapshot(): AgentPoolMemoryInstrumentationSnapshot {
    const sessionResources = collectSessionResourceInstrumentation([
      ...this.pool.values(),
    ]);
    return {
      cachedMainSessions: this.pool.size,
      cachedSideSessions: 0,
      activeForkBaseLeaves: 0,
      activeChats: this.branchManager.listActiveChats().length,
      sessionResources,
    };
  }

  findActiveChatByAgentName(agentName: string): ActiveChatAgent | null {
    return this.branchManager.findActiveChatByAgentName(agentName);
  }

  findChatByAgentName(agentName: string): { chat_jid: string; agent_name: string } | null {
    return this.branchManager.findChatByAgentName(agentName);
  }

  getAgentHandleForChat(chatJid: string): string {
    return this.branchManager.getAgentHandleForChat(chatJid);
  }

  /** Dispatch host slash commands through the admitted native command owner. */
  async applySlashCommand(chatJid: string, rawText: string): Promise<AgentControlResult> {
    if (this.hostCommandDispatch) {
      if (readAccessConfig().mode !== "single-user") throw Error("Native slash commands require single-user execution");
      return this.hostCommandDispatch(chatJid, rawText);
    }
    throw Error("Native slash command unavailable");
  }

  getSshConfig(chatJid: string): SshConfig | null {
    return getSshConfig(chatJid);
  }

  async setSshConfig(
    chatJid: string,
    config: Omit<SshConfig, "chat_jid" | "created_at" | "updated_at" | "last_used_at">,
    signal?: AbortSignal,
  ): Promise<SshConfigSetResult> {
    const database = getDb(), binding = captureHostDatabaseBinding(database), captured = structuredClone(config);
    const check = () => { binding(); if (this.shuttingDown) throw Error("SSH configuration owner is closing"); };
    const next = await admitSqliteWrite(database, () => upsertSshConfig({ ...captured, chat_jid: chatJid }), check, signal, undefined,
      () => { check(); if (database.inTransaction) throw Error("SSH configuration requires its own transaction"); });
    return { config: next, apply_timing: "next_session" };
  }

  async clearSshConfig(chatJid: string, signal?: AbortSignal): Promise<SshConfigClearResult> {
    const database = getDb(), binding = captureHostDatabaseBinding(database);
    const check = () => { binding(); if (this.shuttingDown) throw Error("SSH configuration owner is closing"); };
    const deleted = await admitSqliteWrite(database, () => deleteSshConfig(chatJid), check, signal, undefined,
      () => { check(); if (database.inTransaction) throw Error("SSH configuration requires its own transaction"); });
    return { deleted, apply_timing: "next_session" };
  }

  /** Gracefully shut down all sessions. */
  async shutdown(): Promise<void> {
    this.shuttingDown = true;
    this.releaseModelInterop();
    this.releaseSshHandlers();
  }

  /** The native backend owns recovery for the entire application, not legacy sessions. */
  isDurableRuntime(): boolean { return this.durableApplication; }

  async getDurableSessionMetadata(chatJid: string) {
    if (!this.durableApplication) return undefined;
    const position = this.durableSessionLookup?.(chatJid);
    if (!position) return null;
    if (position.readMetadata !== undefined && typeof position.readMetadata !== "function") {
      throw new Error("Durable metadata reader invalid");
    }
    if (!position.readMetadata) return null;
    const metadata = await position.readMetadata();
    return metadata ? { ...metadata, commandCatalogue: getNativeCommandCatalogue(position) } : null;
  }

  async getSessionForIntrospection(_chatJid: string): Promise<never> {
    throw Error("Durable application does not construct legacy sessions");
  }
}
