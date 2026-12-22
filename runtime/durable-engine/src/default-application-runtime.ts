import { durableIndexedText } from '../../src/db/durable-indexed-text.js';
import { buildRecoverySurface } from "../../src/channels/web/a2ui/recovery.js";
import { resolveAcceptedMessageThread } from "./host-message-thread.js";
import { modelFailureNotice, parseModelFailure, GoalRequestDenied, NativeMessageSourceLost, ScheduledSourceLost } from "./host-model-failure.js";
import { storeMessageInDatabase } from "../../src/db/messages.js";
import { attachMediaToMessageInDatabase } from "../../src/db/media.js";
import { getIdentityConfig } from "../../src/core/config.js";
import { recordMessageUsage } from "../../src/agent-pool/usage.js";
import { admitSqliteWrite, type SyncSqliteOperation, isSqliteContention } from "../../src/db/sqlite-async-admission.js";
import { RuntimePreparationError } from "../../src/runtime/preparation-error.js";
import { ModelSelectionRequiredError } from "../../src/runtime/model-selection-required.js";
import { HostEffectError } from "./host-effects.js";
import { getSupportedThinkingLevels } from "@earendil-works/pi-ai";
import { createNativeTurnView, type NativeTurnViewChannel } from "../../src/channels/web/agent/native-turn-view.js";
import { createLogger } from "../../src/utils/logger.js";
import { registerProcessAdmissionGuard } from "../../src/runtime/process-admission.js";
import { createHostRemotePeerTool } from "./host-remote-peer-tool.js";
import { registerChatTransport } from "../../src/extensions/chat-transport-registry.js";
import { createHostRegretsTool, createHostRegretsPromptExtension, createHostRegretsSettings } from "./host-regrets-tool.js";
import { createHostRegretsBindings } from "./host-regrets-bindings.js";
import { pathToFileURL } from "node:url";
import { qualifyNativeResourceSource, createRootDashboardReader } from "./host-addon-resources.js";
import { addonLocalContextApi } from "../../src/addons/local-context.js";
import { importPreparedAddonModule, preparedAddonModulePath } from "../../src/addons/compiled-module-loader.js";
import { registerOwnedAddonConfigApi, registerAddonConfigKvAuthority } from "../../src/channels/web/handlers/addon-config-api.js";
import { createHash, randomUUID } from "node:crypto";
import { createHostCodexToolGroup, type HostCodexToolGroupAddon } from "./host-codex-tool-group.js";
import { HostCodexModelServices } from "./host-codex-model-services.js";
import { createHostCodexArtifactStore, createHostCodexAnswerMaterializer, renderCodexAnswer } from "./host-codex-artifacts.js";
import type { CodexOperation, NativeCodexFactories } from "./host-codex-model-profile.js";
import { existsSync, readdirSync, readFileSync, mkdirSync, writeFileSync,openSync,closeSync,fsyncSync,fstatSync,lstatSync,realpathSync } from "node:fs";
import { readNativeBackgroundContexts,readNativeBackgroundPayloads,publishNativeBackgroundContext,backgroundPolicyProvenance,assertStoredBackgroundExecution,type NativeBackgroundContext } from './host-background-context.js';
import { nativeBackgroundIdentity,assertNativeBackgroundModel,createNativeBackgroundPayload,assertNativeBackgroundDeadline,type NativeBackgroundPayload } from '../../src/agent-pool/background-operation-contract.js';
import { join, extname } from "node:path";
import { BACKGROUND_CONTEXT as context, withAbortSignal } from "@earendil-works/chord/context";
import { apply } from "@earendil-works/chord/delta";
import { drainErasedAnswerFiles } from "./session-erasure-payloads.js";
import { Harness, AgentDoc, LiveDoc, configure, createRegistry, defineDoc, defineExtension, defineTool, type ToolExecutionApi, type ToolHooks, type ConversationId } from "@earendil-works/pi-durable";
import { SqliteStorage } from "@earendil-works/pi-durable/storage/sqlite";
import type { CodemodeSandbox } from "@earendil-works/pi-codemode";
import { createHostCodemodeSandbox } from "./mcp/host-codemode-sandbox.js";
import { accessSync, constants } from "node:fs";
import { createReadToolDefinition, SettingsManager, normalizeContext } from "../../src/durable-legacy-sdk.js";
import { assertModelContextFits, modelSelectionFrame } from "./host-model-context.js";
import { filterModelPickerModels } from "../../src/utils/model-picker-scope.js";
import type { RuntimeModelServices } from "../../src/agent-pool/model-services.js";
import type { RuntimeLockHandle } from "../../src/runtime/single-instance.js";
import type { RuntimeBackend } from "../../src/runtime/bootstrap.js";
import { getChatBranchByChatJid, getDb, getMessageByRowId, storeChatMetadata } from "../../src/db.js";
import { normalizeBranchAgentName } from "../../src/db/chat-branches.js";
import { RuntimeStartupCleanupError } from "../../src/runtime/startup-cleanup-error.js";
import { DATA_DIR, SESSIONS_DIR, WORKSPACE_DIR } from "../../src/core/config.js";
import { retainModelFailureEvidence } from "./host-model-failure-evidence.js";
import { getPiclawAgentDir } from "../../src/core/agent-dir.js";
import { installTerminalSettlementCompositionSchema } from "../../src/service-effects/current-piclaw/terminal-settlement-schema.js";
import { BunSqliteDatabase } from "./bun-sqlite.js";
import { applicationOwnership, createApplicationBootstrapBundle } from "./application-bootstrap.js";
import { previewHostRequest } from "../../src/agent-pool/model-request-preview.js";
import { createHostModels, type HostModelPolicy } from "./host-models.js";
import { refreshModelCatalogForSelection } from "../../src/runtime/model-catalog-refresh.js";
import { resolveModelScope } from "../../src/utils/scoped-models.js";
import { readStoredProviderUsageAccountRef } from "../../src/agent-pool/provider-usage.js";
import { createHostDreamTools } from './host-dream-tools.js';
import { buildDreamPrompt } from '../../src/agent-memory/dream-prompt.js';
import type { NativeDreamRequest,AgentOutput } from '../../src/agent-pool/contracts.js';
import { createApplicationMcp } from "./mcp/application.js";
import { checkCommittedMcpApp, listRunningMcpApps, openCommittedMcpApp, openSelectedRunningMcpApp } from './mcp/app-open.ts';
import { readCommittedMcpApp } from './mcp/app-receipt.ts';
import { createMcpAppConsentChallenges } from './mcp/app-consent.ts';
import { approveMcpAppOperation, discardMcpAppOperation, issueMcpAppOperation } from './mcp/app-operation.ts';
import { readLiveMcpAppOutcome, type LiveMcpAppTask } from './mcp/app-live-task.ts';
import { createMcpAppLiveAttachments } from './mcp/app-live-attachment.ts';
import { createMcpAppOpenHandler } from '../../src/channels/web/handlers/mcp-app-open.js';
import { classicMcpAppOrigins, readMcpAppOrigins } from '../../src/channels/web/http/security.js';
import { createMcpSettingsHandler } from "./mcp/settings.js";
import { createMcpCodemodeTool } from "./mcp/codemode.js";
import { applicationRetainedDatabase, conversationLineage } from "./mcp/retained-database.js";
import { createRetainedOutputReader, createRetainedOutputTools } from "./retained-tool-output.js";
import { createHostFetch } from "./host-fetch.js";
import { taskModelRequestScope, taskModelHookScope, taskModelToolScope, type TaskModelRequestScope } from "./task-model-boundary-shim.js";
import { createHostA2uiTool } from "./host-a2ui-tool.js";
import { createHostScheduledTaskTools } from "./host-scheduled-tasks-tool.js";
import { createHostChatTool, nativeChatInstructions } from "./host-chat-tool.js";
import { createHostAttachFileTool, hasNativeAnswerAttachments, takeNativeAnswerAttachments } from "./host-attach-file-tool.js";
import { createHostInboundAttachmentTools } from "./host-inbound-attachment-tools.js";
import { readForegroundMessages, searchForegroundWorkspace } from "./host-workspace-search-tool.js";
import { createHostConnectionInfoTool } from "./host-connection-info.js";
import { createHostListToolsTool } from "./host-list-tools-tool.js";
import { createHostImageTools } from "./host-image-tools.js";
import { createHostA2uiRendererTool } from './host-a2ui-renderer-tool.js';
import { RendererRpcBroker } from '../../src/channels/web/a2ui/renderer-rpc.js';
import { createHostAutoresearch, type AutoresearchNativeExports } from "./host-autoresearch-tool.js";
import { createHostBuiltinTools } from "./host-builtins.js";
import { createHostWorkspaceTools } from "./host-workspace-tools.js";
import { createHostBashTool } from './host-bash.js';
import { createHostSshTool, HostSshDoc } from './host-ssh-tool.js';
import { connectHostSsh } from './host-ssh-transport.js';
import { createHostModelTools, nativeToolInstructions } from "./host-model-controls.js";
import { createHostKeychainTool } from "./host-keychain-tool.js";
import { keychainInstructions } from "../../src/secure/keychain-inventory.js";
import { createHostCommandPolicy } from "./host-command-policy.js";
import { createHostProcessControls, nativeProcessInstructions } from "./host-process-controls.js";
import { bindInstalledAddonDiscovery } from "../../src/addons/package-entries.js";
import { createInstalledExtensionActivation } from "./host-installed-extensions.js";
import { applicationAddonDiscovery, inspectAddonInstall, loadApplicationExtensionCatalog, qualifyInstalledAddon, bindInstalledAddon, qualifyInstalledCodeReview, qualifyInstalledEditableTable, qualifyInstalledOfficeViewer, qualifyInstalledDrawio, qualifyInstalledObservability, qualifyInstalledRestic, assertApplicationExtensionCatalogSupported } from "./host-extension-catalog.js";
import * as coreGoal from "./host-goal-service.js";
import { createHostDelegateTool } from "./host-delegate-tool.js";
import { buildModelCandidates, isDelegateModelId, migrateLegacyDelegateConfig, type DelegateConfig } from "../../src/delegate/policy.js";
import { createDelegateSettings, delegateInstructions } from "../../src/delegate/settings.js";
import { createHostDelegateFileReader } from "./host-delegate-files.js";
import { extensionKvGet, extensionKvSet } from "../../src/db/extension-kv.js";
import { createHostProxmoxTool, type ProxmoxNativeExports } from "./host-proxmox-tool.js";
import { createHostPortainerTool, type PortainerNativeExports } from "./host-portainer-tool.js";
import { createHostImapTool, type ImapNativeExports } from "./host-imap-tool.js";
import { infrastructurePrompt, infrastructureLifecycle } from "./host-addon-prompts.js";
import { createPlanTool } from "./plan-tool.js";
import { readLegacyPlan } from "../../src/plan/legacy.js";
import { readCompletedSessionImport } from "./session-history-import-record.js";
import { parsePlanMarkdown, type SessionPlan } from "../../src/plan/markdown.js";
import { createHostOperationAuthority } from "./host-operation-authority.js";
import { hashCanonicalRequest } from "../../src/service-effects/contracts/common.js";
import { createHostCodeReviewTool } from "./host-code-review-tool.js";
import { createHostEditableTableTool, type WidgetPublisher } from "./host-editable-table-tool.js";
import { createHostOfficeViewerTool } from "./host-office-viewer-tool.js";
import { createHostDrawioTool, type WorkspaceFileOpener, type DrawioNativeExports } from "./host-drawio-tool.js";
import { createHostPlanPrompt } from "./host-plan-prompt.js";
import { startRuntimeLatencyMetrics } from "./runtime-latency.js";
import { createHostObservabilityPrompt } from "./host-observability.js";
import { createHostResticTool } from "./host-restic-tool.js";
import { createHostGoalTools } from "./host-goal-tools.js";
import { createHostGoalPrompt } from "./host-goal-prompt.js";
import { createHostGoalTerminalFence } from "./host-goal-terminal.js";
import { createHostGoalInput } from "./host-goal-input.js";
import { isGoalBudgetWrapup } from "./host-goal-usage.js";
import { createHostGoalSettlement, createNativeGoalProjection } from "./host-goal-settlement.js";
import { createHostGoalProgressReader } from "./host-goal-progress.js";

import { registerAddonConfigApi } from "../../src/channels/web/handlers/addon-config-api.js";
import { createHostGoalConfig } from "./host-goal-config.js";
import { createHostGoalCommand } from "./host-goal-command.js";
import type { HostConversationRuntime } from "./host-runtime.js";
import { readAccessConfig } from "../../src/core/config-access.js";
import { registerRootExtensionKvStore } from "../../src/db/register-extension-kv.js";
import { getExtensionKvStore, withExtensionKvAuthority, requireExtensionKvAuthority } from "../../src/extension-kv-registry.js";
import { registerExtensionRoute } from "../../src/channels/web/http/extension-routes.js";

import { HostManagedInstructions, instructionHash, shouldManageInstructions } from "./host-managed-instructions.js";
import { loadHostInstructions } from "./host-instructions.js";
import { detectChannel } from "../../src/router.js";
import { buildChannelSystemPromptAppendix } from "../../src/channels/formatting.js";

import { ApplicationConversations, type ApplicationMapping } from './application-conversations-doc.js';
const defaultToolNames = ["read", "bash", "edit", "write", "find", "ls", "grep"] as const;

/** Decorate only this executor's public commit port. The SDK owns the SQL
 * transaction; both checks run under its write lock, including store/result and
 * run-journal commits. Private memo/task bookkeeping and parent settlement keep
 * their original API and lifecycle; this is not a global storage policy. */
function withGuardedCommit(api: ToolExecutionApi, assertCurrent: () => void): ToolExecutionApi {
  const originalCommit = api.commit.bind(api);
  const commit: ToolExecutionApi["commit"] = (body, context) => originalCommit(async tx => {
    assertCurrent();
    const value = await body(tx);
    assertCurrent();
    return value;
  }, context);
  return new Proxy(api, { get(target, key) {
    if (key === "commit") return commit;
    const value = Reflect.get(target, key, target);
    return typeof value === "function" ? value.bind(target) : value;
  } });
}
/** Read-only preflight before Harness.open can normalize pending work, also
 * repeated synchronously under the configuration write lock. Opening another
 * Session here would normalise work or re-enter that lock. This compatibility
 * reader checks raw versions; configuration writes use public configure only. */
function storedDocument(root: ReturnType<typeof getDb>, id: number, maxVersion = 1): any {
  let value: unknown, baseVersion: number | undefined;
  const revisions = root.query("SELECT kind, version, content FROM document_revisions WHERE document_id=? ORDER BY seq").iterate(id) as Iterable<{ kind: string; version: number; content: string }>;
  for (const revision of revisions) {
    if (!Number.isSafeInteger(revision.version) || revision.version < 1 || revision.version > maxVersion) throw Error("Invalid persisted document version");
    if (revision.kind === "base") { value = JSON.parse(revision.content); baseVersion = revision.version; }
    else if (revision.kind === "delta" && value && revision.version === baseVersion) value = apply(value, JSON.parse(revision.content));
    else throw Error("Invalid persisted document");
  }
  if (!value) throw Error("Invalid persisted document");
  return value;
}
function assertToolUpgradeIdle(root: ReturnType<typeof getDb>): void {
  if (root.inTransaction) throw Error("Root connection transaction active");
  if (root.query("SELECT 1 FROM tasks WHERE status <> 'terminal' UNION ALL SELECT 1 FROM submissions WHERE status IN ('queued','placed') LIMIT 1").get())
    throw Error("Host tool upgrade requires idle SDK work");
  const indexed = durableIndexedText(root);
  const docs = root.query(`SELECT id, kind FROM documents WHERE kind IN (?,?) AND retired_at IS NULL`).all(indexed('pi.inbox'), indexed('pi.live')) as { id: number; kind: string }[];
  for (const doc of docs) {
    const state = storedDocument(root, doc.id, doc.kind === indexed('pi.live') ? LiveDoc.definition.version : 1);
    if (doc.kind === indexed('pi.inbox') ? state.items?.length : state.run) throw Error("Host tool upgrade requires idle SDK work");
  }
  const exists = (table: string) => !!root.query("SELECT 1 FROM sqlite_master WHERE type='table' AND name=?").get(table);
  if (exists("service_effect_s01_chats") && root.query(`SELECT 1 FROM service_effect_s01_chats WHERE active_operation_id IS NOT NULL
    UNION ALL SELECT 1 FROM service_effect_s01_sources WHERE state NOT IN ('consumed','disposed')
    UNION ALL SELECT 1 FROM service_effect_s01_operations WHERE phase <> 'terminal'
    UNION ALL SELECT 1 FROM service_effect_s01_queued_inputs WHERE state NOT IN ('consumed','disposed') LIMIT 1`).get())
    throw Error("Host tool upgrade requires idle host work");
}
function validateApplicationMapping(root: ReturnType<typeof getDb>, value: unknown): asserts value is ApplicationMapping {
  const m = value as ApplicationMapping;
  const canonical = (v: unknown): v is string => typeof v === "string" && !!v && v === v.trim();
  if (!m || m.version !== 1 || !canonical(m.domain) || !Array.isArray(m.bindings) || !m.bindings.length ||
    ["chatJid", "branchId", "conversationId", "sessionId"].some(key => new Set(m.bindings.map(b => b?.[key as keyof typeof b])).size !== m.bindings.length) ||
    m.bindings.some(b => !b || !canonical(b.chatJid) || !canonical(b.branchId) || !canonical(b.sessionId) || !Number.isSafeInteger(b.conversationId) || b.conversationId <= 1 ||
      !root.query("SELECT 1 FROM conversations WHERE id=?").get(b.conversationId) ||
      !root.query("SELECT 1 FROM chat_branches WHERE chat_jid=? AND branch_id=?").get(b.chatJid, b.branchId))) throw Error("Invalid durable application conversation manifest");
}

function readBackgroundPayloadText(ref:string):string|undefined {
  if(typeof ref!=='string'||!/^background:[a-f0-9]{64}$/.test(ref))throw Error('Invalid background payload reference');
  const file=join(DATA_DIR,'durable-answers',createHash('sha256').update(ref).digest('hex'));
  let named;try{named=lstatSync(file);}catch(error){if((error as NodeJS.ErrnoException).code==='ENOENT')return undefined;throw error;}
  if(!named.isFile()||named.nlink!==1||(process.getuid&&named.uid!==process.getuid())||realpathSync(file)!==file||named.size>1024*1024||(named.mode&0o077)!==0)throw Error('Invalid private background payload file');
  const fd=openSync(file,constants.O_RDONLY|constants.O_NOFOLLOW);
  try{
    const before=fstatSync(fd);if(before.dev!==named.dev||before.ino!==named.ino)throw Error('Background payload identity changed');
    const value=readFileSync(fd,'utf8'),after=fstatSync(fd),current=lstatSync(file);
    if(!current.isFile()||current.nlink!==1||(current.mode&0o077)!==0||after.dev!==current.dev||after.ino!==current.ino||before.size!==after.size||before.mtimeMs!==after.mtimeMs||before.ctimeMs!==after.ctimeMs||Buffer.byteLength(value)!==before.size)throw Error('Background payload changed while reading');
    return value;
  }finally{closeSync(fd);}
}

/** Validate persisted SDK storage, conversation identities and execution routes. */
export function assertNativeApplicationHistory(root: ReturnType<typeof getDb>): void {
  const exists = (name: string) => !!root.query("SELECT 1 FROM sqlite_master WHERE type='table' AND name=?").get(name);
  const sdkTables = ["durable_schema", "durable_metadata", "record_ids", "conversations", "entries", "tasks", "submissions", "documents", "document_revisions"];
  let mapping: ApplicationMapping | undefined;
  if (sdkTables.some(exists)) {
    if (!sdkTables.every(exists)) throw Error("Unsupported partial native store; use a fresh separate destination");
    const indexed = durableIndexedText(root);
    const docs = root.query("SELECT id FROM documents WHERE kind=? AND scope_kind='conversation' AND owner_id=1 AND retired_at IS NULL").all(indexed('app.application-conversations')) as { id: number }[];
    if (docs.length === 0 && readCompletedSessionImport(root)) return;
    if (docs.length !== 1) throw Error("Invalid native application manifest or incomplete import");
    const revisions = root.query("SELECT kind, version, content FROM document_revisions WHERE document_id=? ORDER BY seq").all(docs[0]!.id) as { kind: string; version: number; content: string }[];
    let materialized: unknown;
    for (const revision of revisions) {
      if (revision.version !== 1) throw Error("Invalid durable application conversation manifest");
      if (revision.kind === "base") materialized = JSON.parse(revision.content);
      else if (revision.kind === "delta" && materialized) materialized = apply(materialized, JSON.parse(revision.content));
      else throw Error("Invalid durable application conversation manifest");
    }
    mapping = materialized as ApplicationMapping;
    validateApplicationMapping(root, mapping);
    for (const b of mapping.bindings) {
      const rows = root.query(`SELECT r.kind,r.version,r.content FROM documents d JOIN document_revisions r ON r.document_id=d.id WHERE d.kind=? AND d.scope_kind='conversation' AND d.owner_id=? AND d.retired_at IS NULL ORDER BY r.seq`).all(indexed('app.application-identity'), b.conversationId) as { kind: string; version: number; content: string }[];
      if (rows.length !== 1 || rows[0]!.kind !== "base" || rows[0]!.version !== 1 || rows[0]!.content !== JSON.stringify({ domain: mapping.domain, chatJid: b.chatJid, branchId: b.branchId, sessionId: b.sessionId })) throw Error("Invalid durable application identity");
    }
  }
  const privateContexts=mapping?readNativeBackgroundContexts(root,mapping.domain):[];
  const privatePayloads=mapping?readNativeBackgroundPayloads(root,privateContexts,readBackgroundPayloadText):new Map<string,NativeBackgroundPayload>();
  if (mapping) for (const table of ["piclaw_durable_bindings_v1", "piclaw_durable_intent_bindings_v1"]) {
    if (!exists(table)) continue;
    const rows = root.query(`SELECT domain, incarnation, chat_jid, branch_id, conversation_id, operation_id, source_seq,source_id,payload_ref,request_id,request_hash FROM ${table}`).all() as { domain: string; incarnation: string; chat_jid: string; branch_id: string; conversation_id: number; operation_id: string; source_seq: number;source_id:string;payload_ref:string;request_id:string;request_hash:string }[];
    for (const row of rows) {
      const privateContext=privateContexts.find(entry=>entry.chatJid===row.chat_jid&&entry.branchId===row.branch_id&&entry.conversationId===row.conversation_id);
      if(privateContext){
        const payload=privatePayloads.get(row.source_id),id=payload&&nativeBackgroundIdentity(payload.policy);
        const proof=payload&&root.query(`SELECT 1 FROM service_effect_s01_sources s JOIN service_effect_s01_operations o ON o.chat_jid=s.chat_jid AND o.primary_source_seq=s.source_seq
          JOIN service_effect_s01_operation_sources os ON os.chat_jid=s.chat_jid AND os.source_seq=s.source_seq AND os.operation_id=o.operation_id
          WHERE s.chat_jid=? AND s.source_seq=? AND s.source_id=? AND s.payload_ref=? AND s.kind='internal' AND s.provenance_ref=? AND o.operation_id=?`)
          .get(row.chat_jid,row.source_seq,row.source_id,row.payload_ref,backgroundPolicyProvenance(payload),row.operation_id);
        if(table!=='piclaw_durable_bindings_v1'||!payload||!id||row.domain!==mapping.domain||row.incarnation!==mapping.domain||id.contextKey!==privateContext.contextKey||id.operationId!==row.operation_id||
          id.payloadRef!==row.payload_ref||id.requestId!==row.request_id||row.request_hash!==hashCanonicalRequest({type:'input',requestId:id.requestId,content:payload.prompt})||!proof)throw Error('Invalid private background routing provenance');
        continue;
      }
      const scope = mapping.bindings.find(b => b.chatJid === row.chat_jid && b.branchId === row.branch_id);
      if (row.domain !== mapping.domain || row.incarnation !== mapping.domain || !scope) throw Error("Invalid durable application routing provenance");
      if (scope.conversationId === row.conversation_id) continue;
      // Side forks retain exact source/operation and parent provenance after settlement.
      const side = table === "piclaw_durable_bindings_v1" && root.query(`SELECT b.source_id,b.payload_ref,b.request_id FROM piclaw_durable_bindings_v1 b
        JOIN service_effect_s01_sources s ON s.chat_jid=b.chat_jid AND s.source_seq=b.source_seq AND s.source_id=b.source_id AND s.payload_ref=b.payload_ref
        JOIN service_effect_s01_operations o ON o.operation_id=b.operation_id AND o.chat_jid=b.chat_jid AND o.primary_source_seq=b.source_seq
        JOIN service_effect_s01_operation_sources os ON os.operation_id=o.operation_id AND os.chat_jid=s.chat_jid AND os.source_seq=s.source_seq
        JOIN conversations c ON c.id=b.conversation_id
        WHERE b.domain=? AND b.incarnation=? AND b.operation_id=? AND b.source_seq=? AND b.conversation_id=?
          AND s.kind='internal' AND s.state IN ('claimed','consumed','disposed') AND json_extract(c.record,'$.parent.conversationId')=?
          AND json_extract(c.record,'$.owner.taskId') IS NULL AND json_extract(c.record,'$.owner.conversationId') IS NULL`)
        .get(row.domain, row.incarnation, row.operation_id, row.source_seq, row.conversation_id, scope.conversationId) as { source_id: string; payload_ref: string; request_id: string } | null | false;
      if (side && /^side-prompt:[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(side.source_id) &&
        side.payload_ref === side.source_id && side.request_id === side.source_id) continue;
      // Scheduled forks use persisted EF-S07/EF-S01 provenance, including completed occurrences.
      const scheduled = table === "piclaw_durable_bindings_v1" && exists("service_effect_s07_occurrences") && root.query(`SELECT 1 FROM piclaw_durable_bindings_v1 b
        JOIN service_effect_s01_sources s ON s.chat_jid=b.chat_jid AND s.source_seq=b.source_seq AND s.source_id=b.source_id AND s.payload_ref=b.payload_ref
        JOIN service_effect_s07_occurrences r ON r.run_id=s.source_id AND r.operation_id=b.operation_id AND r.accepted_source_seq=s.source_seq
        JOIN service_effect_s01_operation_sources os ON os.operation_id=b.operation_id AND os.chat_jid=b.chat_jid AND os.source_seq=b.source_seq
        JOIN service_effect_s01_operations o ON o.operation_id=b.operation_id AND o.chat_jid=b.chat_jid AND o.primary_source_seq=b.source_seq
        JOIN conversations c ON c.id=b.conversation_id
        WHERE b.domain=? AND b.incarnation=? AND b.operation_id=? AND b.source_seq=? AND b.conversation_id=?
          AND s.kind='scheduled_agent' AND b.request_id='scheduled:' || r.run_id
          AND c.owner_conversation_id IS NULL AND c.owner_task_id IS NULL
          AND (json_extract(c.record,'$.parent.conversationId') IS NULL OR json_extract(c.record,'$.parent.conversationId')=?)`)
        .get(mapping.domain, mapping.domain, row.operation_id, row.source_seq, row.conversation_id, scope.conversationId);
      if (!scheduled) throw Error("Invalid durable application routing provenance");
    }
  }
}

/** Mainstream source factory. Only startup-known chats are admitted; unknown chats fail closed. */
export async function createDefaultApplicationRuntime(owner: RuntimeLockHandle, getModels: () => Promise<RuntimeModelServices>, remotePeerOptions?: { offlineMaintenance?: boolean; transportFactory?: (options: any) => any; discoveryFactory?: (options: any) => any }): Promise<RuntimeBackend> {
  const offlineMaintenance = remotePeerOptions?.offlineMaintenance === true;
  let processControls: ReturnType<typeof createHostProcessControls> | undefined;
  let closeForProcessControl: (() => Promise<void>) | undefined;
  const assertAdmission = () => {
    if (offlineMaintenance) throw Error("Offline maintenance cannot admit conversations");
    processControls?.assertAdmission();
  };
  if (process.platform !== "linux" && process.platform !== "darwin")
    throw Error("Durable application ownership is qualified only on Linux and macOS");
  if (readAccessConfig().mode !== "single-user") throw Error("Durable host builtins require single-user policy; family effect ports are not qualified");
  const ownership = applicationOwnership(owner);
  const assert = () => owner.assertCurrentOwner();
  const root = getDb();
  assertNativeApplicationHistory(root); // BEFORE SDK/schema/model construction
  registerRootExtensionKvStore();
  requireExtensionKvAuthority();
  const settings = SettingsManager.create(WORKSPACE_DIR, getPiclawAgentDir());
  // Public registration happens before model construction, AgentPool, or SDK
  // writes. Unsupported optional packages stay installed but inactive.
  const catalog = await loadApplicationExtensionCatalog({ cwd: WORKSPACE_DIR, agentDir: getPiclawAgentDir(), settingsManager: settings });
  const addonDiscovery = applicationAddonDiscovery(catalog, assert);
  const installedExtensions = createInstalledExtensionActivation({ cwd: WORKSPACE_DIR, agentDir: getPiclawAgentDir(),
    settingsManager: settings, isNativelyBound: addonDiscovery.check, assertOwner: assert });
  // Privileged integrations retain pre-evaluation source checks.
  // Source qualification alone is never a native binding/provider receipt.
  const codex = await qualifyInstalledAddon(catalog, WORKSPACE_DIR, "codex-conversion");
  const codexHost = codex ? await getModels() : undefined;
  const observability = await qualifyInstalledObservability(catalog, WORKSPACE_DIR);
  const restic = await qualifyInstalledRestic(catalog, WORKSPACE_DIR);
  const readObservabilityConfiguration = () => {
    assert(); observability?.assertCurrent();
    const saved = extensionKvGet<Record<string, unknown>>("observability", "config", "global");
    assert(); observability?.assertCurrent();
    return saved;
  };
  const codeReview = await qualifyInstalledCodeReview(catalog, WORKSPACE_DIR);
  const editableTable = await qualifyInstalledEditableTable(catalog, WORKSPACE_DIR);
  const officeViewer = qualifyInstalledOfficeViewer(catalog, WORKSPACE_DIR);
  const drawio = await qualifyInstalledDrawio(catalog, WORKSPACE_DIR);
  const lifetime = new AbortController(), terminalLifetime = new AbortController();
  const assertCoreDelegate = () => { assert(); lifetime.signal.throwIfAborted();
    if (getDb() !== root || readAccessConfig().mode !== "single-user") throw Error("Core Delegate owner unavailable"); };
  // Fatal source errors seal execution. Passive reporting retains its own
  // database lifetime until SDK shutdown has joined provider calls.
  const usageReports = new Set<Promise<void>>();
  const reportUsage = (chat: string, message: unknown, id: string, source: "assistant" | "compaction" | "tool") => {
    const fact = structuredClone(message) as Record<string, unknown>;
    const report = admitSqliteWrite(root, () => {
      if (getDb() !== root) throw Error("Usage database binding changed");
      recordMessageUsage(chat, { ...fact, id }, source);
    }, assert, terminalLifetime.signal)
      .catch(error => { log.warn("Token telemetry write failed", { operation: "durable.usage_failed", chatJid: chat, err: error }); })
      .finally(() => usageReports.delete(report));
    usageReports.add(report);
  };
  let notifyStorageFailure!: (error: unknown) => void;
  const storageFailure = new Promise<unknown>(resolve => { notifyStorageFailure = resolve; });
  const remotePeer = await qualifyInstalledAddon(catalog, WORKSPACE_DIR, "remote-peer");
  const remoteNative = remotePeer?.nativeExports["native.ts"] as any;
  let remotePorts: any;
  let remoteClosing: Promise<void> | undefined;
  const remoteDisposers: (() => void)[] = [];
  const assertRemote = () => { assert(); lifetime.signal.throwIfAborted(); remotePeer?.assertCurrent();
    if (readAccessConfig().mode !== "single-user") throw Error("Remote Peer requires single-user policy"); };
  const closeRemote = () => {
    for (const dispose of remoteDisposers.splice(0).reverse()) dispose();
    return remoteClosing ??= remotePorts?.close() ?? Promise.resolve();
  };
  const remoteTool = remotePeer ? createHostRemotePeerTool(remoteNative, { root, cwd: WORKSPACE_DIR, runtime: () => runtime(), assertOwner: assertRemote,
    nativeHostPorts: new Proxy({}, { get(_target, key) { if (!remotePorts) throw Error("Remote Peer not attached"); return remotePorts[key]; } }) }) : undefined;
  // All captured declarations retain their native dispatcher; unsupported exact controls fail closed.
  const remoteReceipt = remotePeer ? bindInstalledAddon(remotePeer, { tools: [remoteTool!], commands: {},
    lifecycle: { resources_discover: () => ({ skillPaths: remotePeer.skillPaths }) } }) : undefined;
  const regrets = await qualifyInstalledAddon(catalog, WORKSPACE_DIR, "late-night-regrets");
  const regretsAddon = regrets?.nativeExports["native.ts"] as any;
  const assertRegrets = () => { assert(); lifetime.signal.throwIfAborted(); regrets?.assertCurrent();
    if (readAccessConfig().mode !== "single-user") throw Error("Regrets requires single-user mode"); };
  const configWrite = <T>(body: SyncSqliteOperation<T>): Promise<T> => getExtensionKvStore().write!<T>("late-night-regrets", body);
  const regretsPorts = (chat: string, assertCurrent = assertRegrets, transactionalWrite = configWrite, accountedDecision?: any) => createHostRegretsBindings({
    root, historyDatabase: root, cwd: WORKSPACE_DIR, chat, assertCurrent, transactionalWrite,
    accessMode: () => readAccessConfig().mode, allowAllChats: () => true,
    readExchanges: regretsAddon.readExchanges,
    async readFile(path) { return existsSync(path) ? readFileSync(path, "utf8") : undefined; },
    async admitConversationInput(text) {
      assertAdmission();
      assertCurrent(); assertRegrets();
      const target = bundle.sessionTargets.list().find(target => target.chatJid === chat);
      if (!target) throw Error("Unbound Regrets chat");
      if (!owner.record.nonce) throw Error("Regrets runtime owner identity unavailable");
      const principal = { id: `runtime-owner:${owner.record.nonce}`, revision: hashCanonicalRequest(owner.record) };
      return bundle.admitApplicationInput({ source: "regrets.command", sourceId: crypto.randomUUID(), text,
        queuedAt: new Date().toISOString(), principal, target, mode: "queue", assertCurrent() { assertCurrent(); assertRegrets(); } });
    }, accountedDecision,
  });
  const regretsCommand = async (chat: string) => {
    assertRegrets();
    return regretsAddon.createLateNightRegrets(regretsPorts(chat)).command();
  };
  let regretsDecision: ((captured: Awaited<ReturnType<HostConversationRuntime["captureToolSource"]>>, authority: ReturnType<typeof createHostOperationAuthority>, scope: TaskModelRequestScope) => ReturnType<typeof createHostRegretsBindings>["accountedDecision"]) | undefined;
  const regretsTool = regrets ? createHostRegretsTool(regretsAddon, { root, runtime: () => runtime(), assertOwner: assertRegrets,
    definition: regrets.extension!.tools.get("regrets_review")!.definition as Parameters<typeof createHostRegretsTool>[1]["definition"],
    bind(captured, authority, call) {
      const scope = taskModelToolScope(call);
      if (!scope?.checkpointHash) throw Error('Exact Regrets SDK tool scope required');
      return regretsPorts(captured.operation.chatJid, authority.assertSourceCurrent, body => admitSqliteWrite(root, body, authority.assertCurrent), regretsDecision!(captured, authority, scope));
    },
  }) : undefined;
  const regretsPrompt = regrets ? createHostRegretsPromptExtension(regretsAddon, { async bindBeforeModelRequest(input) {
    assertRegrets();
    const target = bundle.sessionTargets.list().find(target => target.conversationId === input.conversationId);
    if (!target) throw Error("Unbound Regrets prompt conversation");
    // Pure native prompt: config reads only, no execution context or captured operation.
    return { chat: target.chatJid, assertCurrent: assertRegrets, config: { get() { assertRegrets(); return extensionKvGet("late-night-regrets", "config", "global") ?? {}; } } };
  } }) : undefined;
  const regretsReceipt = regrets ? bindInstalledAddon(regrets, { tools: [regretsTool!],
    lifecycle: { resources_discover: () => ({ skillPaths: regrets.skillPaths }) },
    commands: { regrets: regretsCommand } }) : undefined;
  let workspaceFileOpener: WorkspaceFileOpener | undefined;
  let managedBrowser: (() => { port: number; identity: object } | null) | undefined;
  let widgetPublisher: WidgetPublisher | undefined;
  let terminalBroadcast: ((type: string, data: Record<string, unknown>) => void) | undefined;
  let firstUnannouncedNativeAnswer = Number.MAX_SAFE_INTEGER;
  const pendingTerminalEvents = new Set<string>(), publishedTerminalEvents = new Set<string>();
  const publishTerminal = (operationId: string) => {
    if (publishedTerminalEvents.has(operationId)) return;
    const row = root.query("SELECT rowid,chat_jid FROM messages WHERE id=?").get(`service-terminal:${operationId}`) as { rowid: number; chat_jid: string } | null;
    if (!row) return;
    const interaction = getMessageByRowId(row.chat_jid, row.rowid);
    if (!terminalBroadcast || !interaction) { pendingTerminalEvents.add(operationId); return; }
    try {
      terminalBroadcast("new_post", interaction as unknown as Record<string, unknown>);
      publishedTerminalEvents.add(operationId); pendingTerminalEvents.delete(operationId);
    } catch { pendingTerminalEvents.add(operationId); /* Committed reply remains available on reload. */ }
  };
  const autoresearch = await qualifyInstalledAddon(catalog, WORKSPACE_DIR, "autoresearch");
  const infrastructure = (await Promise.all((["proxmox", "portainer", "imap"] as const).map(kind => qualifyInstalledAddon(catalog, WORKSPACE_DIR, kind)))).filter(item => item !== undefined);
  let features: ReturnType<typeof createApplicationMcp> | undefined;
  let captureRuntime: HostConversationRuntime | undefined;
  let liveChannel: NativeTurnViewChannel | undefined;
  let nativeQueue: Parameters<RuntimeBackend["bind"]>[0]["queue"] | undefined;
  const liveWatches = new Map<string, Promise<() => Promise<void>>>();
  let viewsClosing=false;
  const log = createLogger("native.turn-view");
  const ensureLiveWatch = (chat: string) => {
    if (viewsClosing || !liveChannel || liveWatches.has(chat)) return;
    const target = bundle.sessionTargets.list().find(target => target.chatJid === chat);
    if (!target) return;
    const channel=liveChannel,render=createNativeTurnView(root,{
      broadcastEvent:channel.broadcastEvent.bind(channel),updateAgentStatus:channel.updateAgentStatus?.bind(channel),
      updateThoughtBuffer:channel.updateThoughtBuffer?.bind(channel),updateDraftBuffer:channel.updateDraftBuffer?.bind(channel),
      publishInput(sourceId){
        assert();const row=root.query("SELECT m.rowid FROM messages m JOIN piclaw_durable_bindings_v1 b ON b.chat_jid=m.chat_jid AND b.source_id=m.id WHERE m.chat_jid=? AND m.id=? AND b.conversation_id=? AND m.is_bot_message=0").get(chat,sourceId,target.conversationId) as {rowid:number}|null;
        const post=row&&getMessageByRowId(chat,row.rowid);if(post)channel.broadcastEvent("new_post",post as unknown as Record<string,unknown>);
      },
    },chat);
    const watching = runtime().watchSession({ incarnation: target.domain, chatJid: chat, branchId: target.branchId, conversationId: target.conversationId },
      (view, startedAt, summaries) => { if (liveChannel === channel) render(view, startedAt, summaries); });
    liveWatches.set(chat, watching);
    void watching.catch(error => { liveWatches.delete(chat); log.error("Conversation watch failed", { chatJid: chat, err: error }); });
  };
  const drainPending = (chat: string, recover=false, resolvePublishedHistory=false) => {
    if (viewsClosing || processControls?.pending()) return;
    assert(); ensureLiveWatch(chat);
    const target = resolvePublishedHistory ? bundle.sessionTargets.list().find(target => target.chatJid === chat) : undefined;
    // Recover delivery/correlation only for this direct SDK path. An exact
    // published reply needs no startup redispatch; unresolved rows still use
    // the ordinary admission/authority path. This read grants no SDK work.
    const inputs = root.query(`SELECT s.source_id,m.rowid FROM service_effect_s01_sources s
      JOIN messages m ON m.chat_jid=s.chat_jid AND m.id=s.source_id
      LEFT JOIN piclaw_durable_bindings_v1 b ON b.chat_jid=s.chat_jid AND b.source_seq=s.source_seq
      WHERE s.chat_jid=? AND s.kind='message' AND (
        (s.state='pending' AND s.provenance_ref LIKE 'application:pi-durable%')
        OR (?=1 AND s.state='consumed' AND b.operation_id LIKE 'native-message:%' AND NOT EXISTS (
          SELECT 1 FROM submissions sdk
          JOIN messages published ON published.chat_jid=s.chat_jid
            AND published.id='native-answer:' || b.domain || ':' || b.conversation_id || ':' || json_extract(sdk.record,'$.answer')
            AND published.is_bot_message=1 AND published.is_terminal_agent_reply=1
          JOIN messages thread ON thread.chat_jid=s.chat_jid AND thread.rowid=coalesce(m.thread_id,m.rowid)
            AND (thread.thread_id IS NULL OR thread.thread_id=thread.rowid)
          WHERE sdk.id=b.submission_id AND sdk.conversation_id=b.conversation_id AND sdk.request_id=b.request_id
            AND sdk.status='done' AND json_extract(sdk.record,'$.type')='input'
            AND json_type(sdk.record,'$.answer')='integer' AND json_extract(sdk.record,'$.answer')>0
            AND json_extract(sdk.record,'$.answer') < ?
            AND published.thread_id=thread.rowid
            AND b.domain=? AND b.incarnation=? AND b.conversation_id=? AND b.branch_id=?
            AND b.operation_id='native-message:' || b.conversation_id || ':' || s.source_seq
            AND b.source_id=s.source_id AND b.payload_ref=s.payload_ref
            AND b.request_id='message:' || m.rowid || ':' || s.source_id AND m.is_bot_message=0
            AND (s.payload_ref='message-row:' || m.rowid OR s.payload_ref='queued-source:' || s.source_id)
        ))
      ) ORDER BY s.source_seq`).all(chat, recover ? 1 : 0, firstUnannouncedNativeAnswer, target?.domain ?? null,
        target?.domain ?? null, target?.conversationId ?? null, target?.branchId ?? null) as { source_id: string; rowid: number }[];
    for (const input of inputs) void bundle.dispatchAcceptedInput(chat,input.source_id,input.rowid)
      .catch(error=>{if(!viewsClosing)log.warn("Native input delivery could not be reconciled",{operation:"native.input_delivery_pending",chatJid:chat,err:error});});
  };
  const stopLiveViews = () => { viewsClosing=true;liveChannel = undefined; };
  const closeLiveViews = async () => {
    stopLiveViews();
    await Promise.allSettled([...liveWatches.values()].map(async pending => { const stop = await pending; await stop(); }));
    liveWatches.clear();
  };
  const wakeGoalFollowups = (chat: string) => { assert(); if(!lifetime.signal.aborted)drainPending(chat); };
  const wakeGoalFollowupsSafely = (chat: string) => {
    try { wakeGoalFollowups(chat); } catch { /* Never turn a committed result into a failed admission. */ }
  };
  const runtime = () => {
    assert(); lifetime.signal.throwIfAborted();
    if (!captureRuntime) throw Error("Host capture runtime unavailable");
    return captureRuntime;
  };
  const sshSourceOperations = new WeakMap<() => void, string>();
  const captureSource = async (call: { conversationId: ConversationId; taskId: import("@earendil-works/pi-durable").TaskId; toolCallId: string }) => {
    const dream = await captureDreamSource({conversationId:call.conversationId,taskId:call.taskId,taskKind:'pi.tool',callId:call.toolCallId,signal:taskModelToolScope(call)?.signal});
    if(dream)return dream.assertCurrent;
    const captured = await runtime().captureToolSource(call.conversationId, call.taskId, call.toolCallId);
    const authority = createHostOperationAuthority(root, captured, () => {
      assert(); lifetime.signal.throwIfAborted(); runtime().assertCapturedSourceCurrent(captured.inputs);
    }, true);
    const guard = () => { authority.assertCurrent(); if (captured.delegateModel) assertDelegateModel(captured.delegateModel, captured.delegateModel.parent); };
    if (captured.native && !captured.delegateModel) sshSourceOperations.set(guard, captured.operation.operationId);
    return guard;
  };
  type DelegateModelRef = { provider: string; modelId: string };
  let assertDelegateModel: (model: DelegateModelRef, parent: DelegateModelRef | undefined) => void = () => { throw Error("Delegate unavailable"); };
  const autoresearchHost = autoresearch ? createHostAutoresearch(autoresearch.nativeExports["index.ts"] as unknown as AutoresearchNativeExports, {
    root, runtime,
    assertOwner() {
      assert(); lifetime.signal.throwIfAborted(); autoresearch.assertCurrent();
      if (getDb() !== root || readAccessConfig().mode !== "single-user") throw Error("Autoresearch host owner unavailable");
    },
    assertAttached() { assertAdmission(); if (!terminalBroadcast || !liveChannel || viewsClosing) throw Error("Autoresearch web host unavailable"); },
    broadcast(type, data) { terminalBroadcast?.(type, data as Record<string, unknown>); },
  }) : undefined;
  const infrastructureTools = infrastructure.map(qualified => {
    const options = { root, runtime, assertOwner() { assert(); lifetime.signal.throwIfAborted(); qualified.assertCurrent(); } };
    const native = qualified.nativeExports["index.ts"]!;
    return qualified.kind === "proxmox" ? createHostProxmoxTool(native as unknown as ProxmoxNativeExports, options)
      : qualified.kind === "portainer" ? createHostPortainerTool(native as unknown as PortainerNativeExports, options)
      : createHostImapTool(native as unknown as ImapNativeExports, options);
  });
  let bundle!: Awaited<ReturnType<typeof createApplicationBootstrapBundle>>;
  const dreamOwners=new Map<string,{payload:NativeBackgroundPayload;assertCurrent():void}>();
  const assertDreamCurrent=(payload:NativeBackgroundPayload)=>{
    const owned=dreamOwners.get(payload.policy.sourceId);if(!owned||JSON.stringify(owned.payload)!==JSON.stringify(payload))throw Error('Live Dream invocation unavailable');owned.assertCurrent();
    assertNativeBackgroundDeadline(payload.policy,Date.now());
  };
  const assertBackgroundCurrent=(payload:NativeBackgroundPayload)=>{if(payload.policy.origin.kind!=='dream')throw Error('Retired add-on background execution is unavailable');assertDreamCurrent(payload);};
  const maintenanceRequests = new WeakMap<AbortSignal, { chatJid: string; workId: string; operationId?: string; assertCurrent(): void }>();
  const requestSources = new WeakMap<AbortSignal, Awaited<ReturnType<HostConversationRuntime["captureRunSource"]>>>();
  const dreamRequests = new WeakMap<AbortSignal, Awaited<ReturnType<typeof captureDreamSource>>>();
  let assertDreamModel: (model: NativeBackgroundPayload['policy']['model']) => void = () => { throw Error('Dream model authority unavailable'); };
  async function captureDreamSource(scope:{conversationId:number;taskId:number;taskKind:'pi.generation'|'pi.compaction'|'pi.tool';callId?:string;signal?:AbortSignal}){
    const source=bundle.dreamSourceFor(scope.conversationId);if(!source)return;
    const owned=dreamOwners.get(source.payload.policy.sourceId);if(!owned)throw Error('Live Dream invocation unavailable');
    const current=()=>{
      assert();lifetime.signal.throwIfAborted();scope.signal?.throwIfAborted();
      if(dreamOwners.get(source.payload.policy.sourceId)!==owned)throw Error('Dream invocation owner changed');
      assertDreamCurrent(source.payload);
      assertDreamModel(source.payload.policy.model);
      assertStoredBackgroundExecution(root,source.context.conversationId,source.payload);
    };
    current();await runtime().qualifyDreamSource(source.context,source.payload,scope,current);current();
    return Object.freeze({...source,assertCurrent:current});
  }
  const codexNative = {} as HostCodexToolGroupAddon & NativeCodexFactories & Record<string, any>;
  for (const exports of Object.values(codex?.nativeExports ?? {})) for (const [name, value] of Object.entries(exports)) {
    if (name in codexNative && codexNative[name] !== value) throw Error("Ambiguous qualified Codex export: " + name);
    codexNative[name] = value;
  }
  const assertCodex = () => { assert(); lifetime.signal.throwIfAborted(); codex?.assertCurrent(); if (!owner.record.nonce) throw Error("Codex application owner identity unavailable"); };
  const outputs = new Map<string, any>();
  const outputBindings = new WeakMap<CodexOperation, ReturnType<typeof createHostCodexArtifactStore>>();
  const accountBindings = new WeakMap<CodexOperation, { turnId: string; accountRef: string | null; provider: object | undefined }>();
  const codexAuthPath = join(getPiclawAgentDir(), "auth.json");
  const codexServices = codex ? new HostCodexModelServices({
    preserveHostTools: true,
    async capture(signal, model, original) {
      assertCodex();
      const scope = taskModelRequestScope(original);
      if (!scope) throw Error("Codex native task source unavailable");
      const captured = scope.taskKind === "pi.generation" ? requestSources.get(scope.signal) : undefined;
      const dream=dreamRequests.get(scope.signal);
      if (scope.taskKind === "pi.generation" && !captured && !dream) throw Error("Codex generation source unavailable");
      const sourceCurrent = () => { assertCodex(); signal.throwIfAborted(); scope.signal.throwIfAborted();
        if(dream)dream.assertCurrent();else if (captured) runtime().assertCapturedSourceCurrent(captured.inputs); else { const maintenance = maintenanceRequests.get(scope.signal); if (!maintenance) throw Error("Compaction source capture unavailable"); maintenance.assertCurrent(); } };
      sourceCurrent();
      const accountRef = readStoredProviderUsageAccountRef(model.provider, codexAuthPath);
      const accountProvider = codexHost!.modelRuntime.getRegisteredNativeProvider(model.provider);
      if (["openai-codex", "github-copilot"].includes(model.provider) && !accountRef) throw Error("Codex profile account identity unavailable");
      const current = () => {
        sourceCurrent();
        if (readStoredProviderUsageAccountRef(model.provider, codexAuthPath) !== accountRef ||
            codexHost!.modelRuntime.getRegisteredNativeProvider(model.provider) !== accountProvider) throw Error("Codex source account changed");
        const physical = codexHost!.modelRuntime.getPhysicalModel(model.provider, model.id);
        if (!physical || physical.api !== model.api || model.input.some(mode => !physical.input.includes(mode))) throw Error("Codex source capability changed");
      };
      const operation: CodexOperation = Object.freeze({ id: randomUUID(), sessionId: "native-conversation:" + scope.conversationId,
        cwd: WORKSPACE_DIR, model: Object.freeze({ provider: model.provider, id: model.id, api: model.api, input: Object.freeze([...model.input]) }),
        signal, profilePrompt: scope.taskKind === "pi.generation", assertCurrent: current });
      // Physical task IDs change each tool round. Keep the actual accepted SDK
      // input identity separate from Delegate and maintenance request scopes.
      const turnId = dream?.payload.policy.sourceId ?? (captured ? captured.operation.operationId : maintenanceRequests.get(scope.signal)!.workId);
      accountBindings.set(operation, { turnId, accountRef, provider: accountProvider });
      if (captured || dream && scope.taskKind === "pi.generation") outputBindings.set(operation, createHostCodexArtifactStore(root, operation, {
        hostOperationId: turnId, chatJid: dream?.context.chatJid ?? captured!.operation.chatJid, assertCurrent: current,
        write(body) { return admitSqliteWrite(root, body, current, signal); },
      }));
      return operation;
    },
    routingScope(operation) {
      operation.assertCurrent();
      const binding = accountBindings.get(operation);
      if (!binding) throw Error("Codex routing authority unavailable");
      // A compaction summarizer has no tool loop. Retire its hint even if the
      // task fails before its normal maintenance cleanup.
      return { ...binding, requestOnly: operation.profilePrompt === false };
    },
    assertAccount(operation) {
      operation.assertCurrent();
      const binding = accountBindings.get(operation);
      if (!binding || readStoredProviderUsageAccountRef(operation.model.provider, codexAuthPath) !== binding.accountRef ||
          codexHost!.modelRuntime.getRegisteredNativeProvider(operation.model.provider) !== binding.provider) throw Error("Codex provider/account identity changed");
      if (!codexHost!.modelRegistry.getAvailable().some(m => m.provider === operation.model.provider && m.id === operation.model.id)) throw Error("Codex account/model unavailable");
      const actual = codexHost!.modelRuntime.getPhysicalModel(operation.model.provider, operation.model.id);
      if (!actual || actual.api !== operation.model.api) throw Error("Codex physical model changed");
    },
    async observe(operation, response, beforeEffect) {
      beforeEffect();
      let output = outputs.get(operation.id);
      if (!output) {
        output = await codexNative.createNativeCodexOutput(operation, async (actual: CodexOperation, activity: any) => {
          beforeEffect(); const store = outputBindings.get(actual);
          if (activity.kind === "image" && !store) throw Error("Maintenance image output is not authorised");
          if (store) await store.publish(actual, activity);
        });
        beforeEffect(); outputs.set(operation.id, output);
      }
      try {
        // HostCodexModelServices already supplied a dedicated observer clone.
        if (typeof output.captureOwned === "function") await output.captureOwned(response);
        else await output.capture(response);
        beforeEffect();
      } catch (error) { if (output.discardFailedCapture()) outputs.delete(operation.id); throw error; }
    },
    async flush(operation) { const output = outputs.get(operation.id); if (output) {
      try { await output.finish(); outputs.delete(operation.id); }
      catch (error) { if (output.discardFailedCapture()) outputs.delete(operation.id); throw error; }
    } },
  }, codexNative) : undefined;
  const codexDeclarations = new Map<string, any>([...(codex?.extension?.tools.values() ?? [])].map((tool: any) => [tool.definition.name, tool.definition]));
  const codexTarget = (chat: string) => { assertCodex(); const target = bundle.sessionTargets.list().find(t => t.chatJid === chat); if (!target) throw Error("Codex session target unavailable"); return bundle.sessionTargets.resolve(target); };
  const codexGroup = codex ? createHostCodexToolGroup(codexNative, {
    process: { root, runtime, assertOwner: assertCodex, ownerIncarnation: owner.record.nonce!, declarations: codexDeclarations,
      async bind(chat) { const target = codexTarget(chat); return { cwd: WORKSPACE_DIR, sessionRevision: target.revision }; } },
    applyPatch: codexDeclarations.get("apply_patch"),
    provider: { root, runtime, assertOwner: assertCodex, declarations: codexDeclarations,
      metadata() {
        assertCodex();
        // Registry validation admits the supported schema union; each request advertises
        // the exact source-model schema and execution independently checks that model.
        const available = codexHost!.modelRegistry.getAvailable();
        const selected = available.find(model => codexNative.createNativeCodexHooks(model)
          .toolDeclarations!([{ name: "view_image", parameters: { properties: {} as Record<string, unknown> } }])[0]!.parameters.properties.detail) ?? available[0];
        if (!selected) throw Error("Codex model metadata unavailable");
        return { cwd: WORKSPACE_DIR, model: selected };
      },
      async bind({chatId, signal, assertCurrent, sourceModel}) {
        const target = codexTarget(chatId);
        const model = codexHost!.modelRuntime.getPhysicalModel(sourceModel.provider, sourceModel.id);
        assertCurrent(); bundle.sessionTargets.resolve(target);
        if (!model || model.api !== sourceModel.api) throw Error("Codex physical source model unavailable");
        return { chatId, cwd: WORKSPACE_DIR, model, signal, assertCurrent,
          async readImage(input) {
            const check = () => { input.assertCurrent(); input.signal?.throwIfAborted(); };
            check();
            const read = createReadToolDefinition(WORKSPACE_DIR, { autoResizeImages: !input.original, operations: {
              readFile: async path => { check(); return readFileSync(path); },
              access: async path => { check(); accessSync(path, constants.R_OK); },
              detectImageMimeType: async path => { check(); return ({".png":"image/png",".jpg":"image/jpeg",".jpeg":"image/jpeg",".gif":"image/gif",".webp":"image/webp",".bmp":"image/bmp"} as Record<string,string>)[extname(path).toLowerCase()]; },
            } });
            const result = await read.execute(input.toolCallId, { path: input.path }, input.signal, undefined, undefined as never); check(); return result;
          },
        };
      },
    },
  }) : undefined;
  let providerBinding: { check(): void } | undefined;
  const codexProviderRegistrations = [...catalog.runtime.pendingProviderRegistrations];
  if (codex) {
    // The qualified legacy override only decorates Responses streamSimple.
    // Its replacement is the owned constructor pipeline above, not that legacy closure.
    if (codexProviderRegistrations.length !== 1 || codexProviderRegistrations[0]!.name !== "openai-codex" ||
        codexProviderRegistrations[0]!.config.api !== "openai-codex-responses" ||
        typeof codexProviderRegistrations[0]!.config.streamSimple !== "function" ||
        Object.keys(codexProviderRegistrations[0]!.config).some(key => !["api", "streamSimple"].includes(key)) ||
        catalog.runtime.pendingNativeProviderRegistrations.length || catalog.runtime.pendingVirtualModelRegistrations.length)
      throw Error("Unsupported Codex provider override contract");
    const provider = codexHost!.modelRuntime.getRegisteredNativeProvider("openai-codex") ?? codexHost!.modelRuntime.getProvider("openai-codex");
    if (!provider) throw Error("Codex native base provider unavailable");
    providerBinding = codexNative.bindNativeCodexProvider({ setProvider: (p: any) => codexServices!.register(codexHost!.modelRuntime,p), getProvider: (id: string) => codexHost!.modelRuntime.getRegisteredNativeProvider(id) }, provider, () => closeCodex());
  }
  const codexReceipt = codex ? bindInstalledAddon(codex, {
    tools: codex.capabilities.tools.map(name => { const tool = codexGroup!.tools.find(tool => tool.name === name); if (!tool) throw Error("Missing Codex native tool: " + name); return tool; }),
    commands: {},
    // These are the concrete native entrypoints, not legacy event adapters.
    // Model phases are composed by bind(); execution state comes from the SDK
    // task wrapping execute(). Legacy exploration render caches remain in the
    // unchanged TUI entry; Smith Web never consumed those component callbacks.
    lifecycle: {
      session_start: codexServices!.register.bind(codexServices),
      model_select: codexServices!.bind.bind(codexServices),
      message_start: codexNative.createNativeCodexOutput,
      agent_end: flushCodexOutputs,
      tool_execution_start: codexGroup!.tools.find(tool => tool.name === "exec_command")!.execute!,
      tool_execution_end: codexGroup!.tools.find(tool => tool.name === "exec_command")!.execute!,
      session_shutdown: closeCodex,
      before_agent_start: codexServices!.bind.bind(codexServices),
      before_provider_headers: codexServices!.bind.bind(codexServices),
      before_provider_request: codexServices!.bind.bind(codexServices),
      context: codexServices!.bind.bind(codexServices),
    },
    provider: { registrations: codexProviderRegistrations, assertCurrent() { assertCodex(); providerBinding!.check(); } },
  }) : undefined;
  async function closeCodex() { codexServices?.dispose(); codexGroup?.dispose(); await flushCodexOutputs(); }
  async function flushCodexOutputs() {
    const entries = [...outputs];
    const results = await Promise.allSettled(entries.map(async ([id, output]) => { try { await output.finish(); outputs.delete(id); }
      catch (error) { if (output.discardFailedCapture()) outputs.delete(id); throw error; } }));
    const failures = results.filter((result): result is PromiseRejectedResult => result.status === "rejected");
    if (failures.length) throw new AggregateError(failures.map(result => result.reason), "Codex output cleanup uncertain");
  }
  const resourceDisposers: (() => void)[] = [];
  const resourceKinds = ["diagram-tools", "export-timeline-pdf", "kanban-editor", "yolo-vibe", "mindmap", "web-viewer", "eml-viewer", "session-dashboard"] as const;
  const resourceReceipts = [];
  const resourceQualifications: NonNullable<Awaited<ReturnType<typeof qualifyInstalledAddon>>>[] = [];
  try {
    for (const kind of resourceKinds) {
      const qualified = await qualifyInstalledAddon(catalog, WORKSPACE_DIR, kind);
      if (!qualified) continue;
      resourceQualifications.push(qualified);
      const source = await qualifyNativeResourceSource(kind, pathToFileURL(preparedAddonModulePath(qualified.source, join(qualified.source.packageDir, "native-resources.ts"))), qualified.source.packageDir);
      qualified.assertCurrent();
      const pkg = JSON.parse(readFileSync(join(qualified.source.packageDir, "package.json"), "utf8"));
      const descriptor = source.descriptor;
      if (JSON.stringify(descriptor.webEntries) !== JSON.stringify(pkg.pi?.web?.entries ?? []) ||
          JSON.stringify(descriptor.skillPaths.map(p => join(qualified.source.packageDir, p)).sort()) !== JSON.stringify([...qualified.skillPaths].sort()) ||
          JSON.stringify(descriptor.routes) !== JSON.stringify(qualified.capabilities.routes) ||
          JSON.stringify(descriptor.settingsActions) !== JSON.stringify(qualified.capabilities.configActions)) throw Error("Native resource declaration mismatch: " + kind);
      let registration: ReturnType<typeof registerOwnedAddonConfigApi> | undefined;
      const isCurrent = () => { assert(); lifetime.signal.throwIfAborted(); qualified.assertCurrent(); return true; };
      if (source.factory) {
        const scope = { ownerId: "default", authScope: "single-user:operator:root" };
        const reader = createRootDashboardReader({ root, scope, isCurrent, sessionTargets: () => bundle.sessionTargets,
          canReadTarget(request, target) {
            isCurrent();
            return readAccessConfig().mode === "single-user" && request.ownerId === scope.ownerId && request.authScope === scope.authScope &&
              !!root.query("SELECT 1 FROM chat_branches WHERE chat_jid=? AND branch_id=? AND archived_at IS NULL AND handle_owner_id=''").get(target.chatJid, target.branchId);
          } });
        const dispose = source.factory({ scope, reader, isCurrent,
          authorize(req: Request, requested: typeof scope) {
            const operator = addonLocalContextApi.getRequestContext(req);
            return readAccessConfig().mode === "single-user" && operator?.kind === "operator" && operator.accessMode === "single-user" &&
              operator.ownerId === requested.ownerId && requested.authScope === scope.authScope;
          },
          register(addon: string, action: string, handlers: any) {
            registration = registerOwnedAddonConfigApi(addon, action, handlers, qualified.source.packageDir);
            return registration.dispose;
          } });
        resourceDisposers.push(dispose);
      }
      resourceReceipts.push(bindInstalledAddon(qualified, { tools: [], lifecycle: {}, commands: {}, resources: {
        assertCurrent() { isCurrent(); registration?.assertCurrent(); }
      } }));
    }
  } catch (error) { for (const dispose of resourceDisposers.reverse()) dispose(); throw error; }
  const closeResources = () => { for (const dispose of resourceDisposers.splice(0).reverse()) dispose(); };
  const receipts = infrastructure.map((qualified, index) => bindInstalledAddon(qualified, {
    tools: [infrastructureTools[index]!], lifecycle: infrastructureLifecycle(qualified), commands: {},
  }));
  if (autoresearch && autoresearchHost) receipts.push(bindInstalledAddon(autoresearch, {
    tools: autoresearchHost.tools, lifecycle: { before_agent_start: autoresearchHost.prompt, session_start: autoresearchHost.attach }, commands: {},
  }));
  try {
    assert(); assertApplicationExtensionCatalogSupported(catalog, codeReview, editableTable, officeViewer, drawio, observability, restic, [...receipts, ...resourceReceipts, ...(remoteReceipt ? [remoteReceipt] : []), ...(regretsReceipt ? [regretsReceipt] : []), ...(codexReceipt ? [codexReceipt] : [])]);
  } catch (error) { closeResources(); throw error; } finally { catalog.runtime.invalidate("Application extension preflight ended"); }
  let infrastructureClosed = false;
  const closeInfrastructure = () => { if (infrastructureClosed) return; infrastructureClosed = true; for (const qualified of infrastructure) if (qualified.kind === "imap") (qualified.nativeExports["index.ts"]!.disposeImapPool as () => void)(); };
  let drawioHost: ReturnType<DrawioNativeExports["bindDrawioVendorHost"]> | undefined;
  let sandbox: CodemodeSandbox | undefined;
  let sandboxClose: Promise<void> | undefined;
  const closeSandbox = () => sandboxClose ??= sandbox?.close() ?? Promise.resolve();
  const releaseReviewSource = codeReview?.addon.setReviewDatabaseSource({ database: root, assertOwner: assert,
    admitWrite: body => admitSqliteWrite(root, body, () => { assert(); codeReview!.assertCurrent(); }) });
  if (codeReview) await codeReview.addon.prepareReviewService();
  const assertObservability = () => { assert(); lifetime.signal.throwIfAborted(); observability?.assertCurrent(); };
  let releaseObservabilityConfiguration: (() => void) | undefined;
  let releaseRuntimeLatency: (() => void) | undefined;
  const stopRuntimeLatency = () => { releaseRuntimeLatency?.(); releaseRuntimeLatency = undefined; };
  const refreshRuntimeLatency = () => {
    const record = observability?.addon.recordMetric;
    if (!record || offlineMaintenance) return;
    try {
      const saved = readObservabilityConfiguration();
      if (saved?.enabled !== true || saved.graphite_enabled !== true || typeof saved.graphite_host !== "string" || !saved.graphite_host.trim()) {
        stopRuntimeLatency();
        return;
      }
      releaseRuntimeLatency ??= startRuntimeLatencyMetrics((name, value) => { assertObservability(); record(name, value); });
    } catch {
      // Optional metrics must not change startup or committed setting writes.
      stopRuntimeLatency();
    }
  };
  let releaseAdminKv: (() => void) | undefined;
  try {
    // Native consumers are qualified separately from generic installed add-ons.
    // Keep their exact namespaces and source assertions after legacy preflight ends.
    const nativeConfigOwners = new Map<string, { assertCurrent(): void } | undefined>([
      ["goal", { assertCurrent() { assert(); lifetime.signal.throwIfAborted(); } }], ["observability", observability],
      ["delegate", { assertCurrent: assertCoreDelegate }], ["code-review", codeReview],
    ]);
    releaseAdminKv = registerAddonConfigKvAuthority((extensionId, chatJid, request) => {
      const qualified = infrastructure.find(item => item.kind === extensionId) ?? resourceQualifications.find(item => item.kind === extensionId) ?? (regrets?.kind === extensionId ? regrets : undefined)
        ?? nativeConfigOwners.get(extensionId);
      if (!qualified) throw Error("Addon configuration namespace denied");
      const assertCurrent = () => { assert(); lifetime.signal.throwIfAborted(); qualified.assertCurrent();
        if (readAccessConfig().mode !== "single-user") throw Error("Configuration requires single-user policy"); };
      assertCurrent();
      return { extensionId, chatJid, globalRead: extensionId !== "session-dashboard" && extensionId !== "goal", globalWrite: extensionId !== "session-dashboard" && extensionId !== "goal", assertCurrent,
        admitWrite<T>(body: SyncSqliteOperation<T>) {
          if (request.method !== "POST") throw Error("Extension KV scope denied");
          const current = () => this.assertCurrent();
          return admitSqliteWrite(root, body, current, request.signal, undefined, current);
        },
        write: body => {
          if (request.method !== "POST") throw Error("Extension KV scope denied");
          assertCurrent(); if (!root.inTransaction) throw Error("Admitted configuration write transaction required");
          const result = body(); assertCurrent(); return result;
        } };
    });
  if (observability) releaseObservabilityConfiguration = observability.addon.bindObservabilityConfiguration({
    assertCurrent: assertObservability, read: readObservabilityConfiguration,
    async write(config) {
      const store = getExtensionKvStore();
      await store.write!("observability", () => store.set("observability", "config", config, "global"));
      refreshRuntimeLatency();
    },
  });
  if (drawio) {
    drawioHost = drawio.addon.bindDrawioVendorHost({
      assertCurrent() { assert(); lifetime.signal.throwIfAborted(); drawio.assertCurrent(); },
      baseDir: drawio.source.packageDir, cwd: WORKSPACE_DIR,
      cacheDir: drawio.addon.getDrawioVendorCacheDir(DATA_DIR),
    });
    // SDK evaluation and native imports can have distinct module state. Route
    // the existing owner/prefix to the same native module that owns preparation.
    if (registerExtensionRoute("/drawio", (request, pathname) => {
      try { assert(); lifetime.signal.throwIfAborted(); drawio.assertCurrent(); }
      catch { return new Response("Draw.io vendor unavailable", { status: 503 }); }
      return drawio.addon.handleRoute(request, pathname);
    }, drawio.source.packageDir) === "rejected") throw Error("Draw.io native route unavailable");
    if (!offlineMaintenance) await drawioHost.prepare();
  }
  if (observability && !offlineMaintenance) {
    assertObservability();
    await observability.addon.prepareObservabilityRuntime(assertObservability);
    assertObservability();
    refreshRuntimeLatency();
  }
  const host = codexHost ?? await getModels(); assert();
  if (!offlineMaintenance) await installedExtensions.activate(host.modelRegistry);
  const provider = settings.getDefaultProvider(), modelId = settings.getDefaultModel();
  // Only the host's authenticated/approved catalog grants admission, never getAll().
  let scopeKey = "", approved: ReturnType<typeof host.modelRegistry.getAvailable> = [];
  const available = () => {
    const current = host.modelRegistry.getAvailable();
    const scope = resolveModelScope(current, settings);
    const key = JSON.stringify([scope.scoped, scope.patterns,
      scope.models.map(model => [model.provider, model.id, model.name, model.cost, modelSelectionFrame(model)])]);
    if (key !== scopeKey) {
      approved = scope.models.filter(model => {
        const physical = host.modelRuntime.getPhysicalModel(model.provider, model.id);
        return physical?.provider === model.provider && physical.id === model.id;
      });
      scopeKey = key;
    }
    return approved;
  };
  const delegateModels = () => {
    assertCoreDelegate();
    return available().flatMap(model => {
      const physical = host.modelRuntime.getPhysicalModel(model.provider, model.id);
      if (!physical || physical.provider !== model.provider || physical.id !== model.id) return [];
      return [{ provider: physical.provider, id: physical.id, fullId: `${physical.provider}/${physical.id}`, name: physical.name,
        supportsImages: physical.input?.includes("image"), reasoning: physical.reasoning, contextWindow: physical.contextWindow, maxOutputTokens: physical.maxTokens }];
    });
  };
  const selectDefaultModel = (choices: readonly ReturnType<typeof available>[number][] = available(),
    defaultProvider = provider, defaultModelId = modelId) => defaultProvider && defaultModelId
    ? choices.find(model => model.provider === defaultProvider && model.id === defaultModelId) : choices[0];
  const selectableSessionModels = () => filterModelPickerModels(available()).filter(model =>
    Number.isFinite(model.contextWindow) && model.contextWindow > 0 && Number.isFinite(model.maxTokens) && model.maxTokens >= 0);
  const assertNewSessionModel = (model: ReturnType<typeof available>[number]) => {
    check(model, lifetime.signal);
    if (!selectableSessionModels().some(candidate => candidate.provider === model.provider && candidate.id === model.id &&
      modelSelectionFrame(candidate) === modelSelectionFrame(model))) throw Error('Model changed during session creation');
  };
  const newSessionDefault = (choices = selectableSessionModels()) => {
    // Read the current saved default without changing the execution settings
    // used by already-bound sessions or waiting on their settings writer.
    const current = SettingsManager.create(WORKSPACE_DIR, getPiclawAgentDir());
    return selectDefaultModel(choices, current.getDefaultProvider() ?? '', current.getDefaultModel() ?? '');
  };
  // An unconfigured workspace still needs its authenticated web control plane.
  const selected = selectDefaultModel();
  const modelSelectionRequired = new Set<number>();
  // Freeze the broad legacy approvals before recovery can admit Delegate work.
  // Do not convert an old policy against an empty, unconfigured catalogue.
  if (!offlineMaintenance && available().length > 0) {
    const readDelegateConfig = () => extensionKvGet("delegate", "config", "global");
    const legacy = readDelegateConfig();
    if (legacy && typeof legacy === "object" && Object.hasOwn(legacy, "searchable_providers") && !Object.hasOwn(legacy, "approved_models")) {
      await admitSqliteWrite(root, () => {
        const config = migrateLegacyDelegateConfig(delegateModels(), readDelegateConfig());
        if (config) extensionKvSet("delegate", "config", config, "global");
      }, assertCoreDelegate, lifetime.signal, undefined, assertCoreDelegate);
    }
  }
  const defaultThinking = (model: any) => getSupportedThinkingLevels(model).includes("medium") ? "medium" as const : getSupportedThinkingLevels(model)[0]!;
  // Allocate/recover the shared namespace before any accepted task or API read.
  codeReview?.addon.reviewService();
  const check = (model: { provider: string; id: string }, signal: AbortSignal, unavailable?: () => Error) => {
    assertAdmission(); assert(); signal.throwIfAborted();
    if (!host.modelRegistry.getAvailable().some(entry => entry.provider === model.provider && entry.id === model.id)) throw (unavailable?.() ?? Error("Host model no longer available"));
    if (!available().some(entry => entry.provider === model.provider && entry.id === model.id)) throw (unavailable?.() ?? Error("Host model not approved"));
    const physical = host.modelRuntime.getPhysicalModel(model.provider, model.id);
    if (!physical || physical.provider !== model.provider || physical.id !== model.id) throw (unavailable?.() ?? Error("Host model no longer available"));
  };
  const requireDefaultModel = () => {
    const model = selected ?? selectDefaultModel();
    if (!model) throw Error("Configure an available model in Settings before starting work.");
    check(model, lifetime.signal);
    return model;
  };
  assertDreamModel = model => {
    check({ provider: model.provider, id: model.modelId }, lifetime.signal);
    const physical = host.modelRuntime.getPhysicalModel(model.provider, model.modelId);
    if (!physical || physical.api !== model.api) throw Error('Dream source model changed');
  };
  const instructionsFor = (chatJid?: string) => loadHostInstructions({ cwd: WORKSPACE_DIR, agentDir: getPiclawAgentDir(),
    projectTrusted: true, additionalSkillPaths: [...settings.getSkillPaths(), ...installedExtensions.skillPaths(), ...infrastructure.flatMap(item => [...item.skillPaths]), ...resourceQualifications.flatMap(item => [...item.skillPaths]), ...(regrets?.skillPaths ?? []), ...(autoresearch?.skillPaths ?? [])],
    channelAppendix: [nativeToolInstructions, nativeProcessInstructions, keychainInstructions, delegateInstructions, nativeChatInstructions, chatJid ? buildChannelSystemPromptAppendix(detectChannel(chatJid), chatJid) ?? "" : "", ...infrastructure.map(infrastructurePrompt), chatJid?.startsWith("web:") ? autoresearchHost?.prompt() : ""].filter(Boolean).join("\n\n") });
  const instructionUpgrades = new Map<number, string>();
  // Validate stored choices without opening/writing SDK documents or bundle ports.
  if (root.query("SELECT 1 FROM sqlite_master WHERE type='table' AND name='documents'").get()) {
    const indexed = durableIndexedText(root);
    const manifest = root.query(`SELECT id FROM documents WHERE kind=? AND owner_id=1 AND retired_at IS NULL`).get(indexed('app.application-conversations')) as { id: number };
    if (manifest) {
    const mapping = storedDocument(root, manifest.id) as ApplicationMapping;
    const active = new Set([1, ...mapping.bindings.map(binding => binding.conversationId)]);
    // The preflight proves private metadata and historical binding provenance.
    // Fresh Dream uses SDK input evidence; retained old choices remain readable
    // without becoming execution authority.
    const privateIds = new Set(readNativeBackgroundContexts(root, mapping.domain).map(binding => binding.conversationId));
    if ([...privateIds].some(id => active.has(id))) throw Error('Private background context overlaps a public route');
    const docs = root.query(`SELECT id, owner_id, scope_kind FROM documents WHERE kind=? AND retired_at IS NULL`).all(indexed('pi.agent')) as { id: number; owner_id: number; scope_kind: string }[];
    for (const doc of docs) {
      const stored = storedDocument(root, doc.id) as { model?: { provider: string; modelId: string }; tools?: unknown; extensions?: unknown; instructions?: string };
      if (doc.scope_kind !== "conversation" || !active.has(doc.owner_id)) continue;
      if (!stored.model) modelSelectionRequired.add(doc.owner_id);
      // Resume through pi-durable; current source, model and tool fences apply at execution.
      // Array equality cannot prove factory ownership. Every persisted SDK
      // tool/modelTools/extension filter remains authoritative, even an old default.
      const desired = instructionsFor(mapping.bindings.find(b => b.conversationId === doc.owner_id)?.chatJid);
      const metadata = root.query(`SELECT id FROM documents WHERE kind=? AND scope_kind='conversation' AND owner_id=? AND retired_at IS NULL`).get(indexed('app.host-managed-instructions'), doc.owner_id) as { id: number } | null;
      const managedHash = metadata ? storedDocument(root, metadata.id).managedHash : undefined;
      if (shouldManageInstructions(stored.instructions, managedHash) &&
        (stored.instructions !== desired || managedHash !== instructionHash(desired))) instructionUpgrades.set(doc.owner_id, desired);
    }
    if (instructionUpgrades.size) {
      assert();
      try { assertToolUpgradeIdle(root); }
      catch (error) {
        if (!(error instanceof Error) || !["Host tool upgrade requires idle host work", "Host tool upgrade requires idle SDK work"].includes(error.message)) throw error;
        // Recover admitted work with its persisted configuration before changing
        // tools or instructions. Upgrade guards still apply to explicit changes.
        instructionUpgrades.clear();
      }
    }
    }
  }
  const delegateId = (model: DelegateModelRef) => `${model.provider}/${model.modelId}`;
  const delegateConfig = () => {
    const config = extensionKvGet<DelegateConfig>("delegate", "config", "global");
    // The KV reader returns null for a missing or corrupt value. Only a genuinely
    // absent setting (or an explicit empty list) grants the chat-model fallback.
    if (config === null ? root.query("SELECT 1 FROM extension_kv WHERE extension_id='delegate' AND scope='global' AND scope_key='' AND key='config'").get()
      : !Array.isArray(config.approved_models) || !config.approved_models.every(isDelegateModelId)) throw Error("Invalid Delegate whitelist");
    return config;
  };
  const delegateSelectionError = (reason: string, parent: DelegateModelRef | undefined, config: DelegateConfig | null) => {
    // Put live choices in the tool error only, never in the prompt or tool schema.
    const availableIds = new Set(delegateModels().map(model => model.fullId));
    const whitelist = [...new Set(config?.approved_models ?? [])];
    if (!whitelist.length) {
      if (!parent) return Error(reason);
      const id = delegateId(parent);
      return Error(`${reason}\n${availableIds.has(id) ? `Retry with the chat model ${id}; the whitelist is empty.`
        : `The whitelist is empty and the chat model ${id} is currently unavailable.`}`);
    }
    const retry = whitelist.filter(id => availableIds.has(id));
    const unavailable = whitelist.filter(id => !availableIds.has(id));
    return Error([reason,
      ...(retry.length ? [`Retry with an exact whitelisted model ID: ${JSON.stringify(retry)}`] : []),
      ...(unavailable.length ? [`Whitelisted but currently unavailable: ${JSON.stringify(unavailable)}`] : []),
    ].join("\n"));
  };
  const assertDelegateSelection = (id: string, parent: DelegateModelRef | undefined, config: DelegateConfig | null) => {
    if (config?.approved_models.length) {
      if (!config.approved_models.includes(id)) throw delegateSelectionError(`Delegate model ${id} is not in the whitelist`, parent, config);
    } else if (!parent || delegateId(parent) !== id) {
      if (!parent) throw Error("Delegate parent model required");
      throw delegateSelectionError(`Delegate model ${id} does not match the chat model ${delegateId(parent)} (the whitelist is empty)`, parent, config);
    }
  };
  assertDelegateModel = (model, parent) => {
    assertCoreDelegate();
    const config = delegateConfig(), id = delegateId(model);
    assertDelegateSelection(id, parent, config);
    check({ provider: model.provider, id: model.modelId }, lifetime.signal,
      () => delegateSelectionError(`Delegate model ${id} is currently unavailable`, parent, config));
  };
  const sideObservers = new Map<string, NonNullable<import("../../src/agent-pool/contracts.js").SidePromptOptions["onEvent"]>>();
  // The SDK may continue after a prompt hook throws. Carry expected denials to
  // the model bridge on the exact task signal, not the application lifetime.
  const requestDenials = new WeakMap<AbortSignal, GoalRequestDenied | NativeMessageSourceLost | ScheduledSourceLost>();
  const failPromptClosed = (error: unknown, api: Parameters<typeof taskModelHookScope>[0]) => {
    const scope = taskModelHookScope(api);
    const denial = error instanceof GoalRequestDenied || error instanceof NativeMessageSourceLost || error instanceof ScheduledSourceLost ? error : undefined;
    if (scope && (denial || (scope.signal.aborted && error === scope.signal.reason))) {
      try { if (error instanceof GoalRequestDenied) assertGoal(); else assert(); }
      catch (fatal) { lifetime.abort(fatal); return; }
      if (denial) requestDenials.set(scope.signal, denial);
      return;
    }
    lifetime.abort(error);
  };
  const modelPolicy: HostModelPolicy = { signal: lifetime.signal, codex: codexServices,
    captureTelemetry: observability ? () => observability.addon.createNativeTelemetryContext() : undefined,
    previewRequest: (model, transcript, options) => previewHostRequest(host.modelRuntime, model, transcript, options ?? {}),
    async captureSourceGuard(signal) {
      const scope = taskModelRequestScope(signal);
      if (!scope) throw Error("Native model request source unavailable");
      const denied = requestDenials.get(scope.signal);
      if (denied) { runtime(); throw denied; } // Preserve ownership/fatal-lifetime fences first.
      if(scope.taskKind !== 'pi.generation' && scope.taskKind !== 'pi.compaction') throw Error('Native model task kind unavailable');
      const dream=await captureDreamSource({...scope,taskKind:scope.taskKind});
      if(dream){dreamRequests.set(scope.signal,dream);return dream.assertCurrent;}
      if (scope.taskKind === "pi.generation") {
        const captured = await runtime().captureRunSource(scope.conversationId, scope.taskId);
        requestSources.set(scope.signal, captured);
        let assertGoalInput:(()=>void)|undefined;
        {
          const authority=createHostOperationAuthority(root,captured,assertGoal,true);
          const inGoal=<T>(body:()=>T)=>withExtensionKvAuthority({extensionId:"goal",chatJid:captured.operation.chatJid,
            assertCurrent:authority.assertCurrent,write:authority.write},body);
          const texts=await runtime().readCapturedInputText(captured.inputs);
          const inputGoal:import("./host-goal-input.js").GoalInputAddon=coreGoal;
          const prepared=inGoal(()=>texts.map(text=>inputGoal.prepareGoalInput(text,captured.operation.chatJid)));
          if(prepared.some(input=>input.decision.action==="handled")&&!inGoal(()=>isGoalBudgetWrapup(coreGoal,captured.operation.chatJid,texts,
              {operationId:captured.operation.operationId,conversationId:captured.inputs[0]!.conversationId}))){
            // Do not renew a stale Goal by capturing its already-revoked state
            // after the prompt hook. Only this SDK round's terminal proof may
            // finish its own Goal; an unrelated stop is never that proof.
            const promptGoal:Parameters<typeof createHostGoalPrompt>[0]=coreGoal;
            const current=inGoal(()=>promptGoal.loadThreadGoal(captured.operation.chatJid));
            if(!current||(current.status!=="complete"&&current.status!=="stopped")||
                !await runtime().hasGoalTerminalResult(scope.conversationId,scope.taskId,
                  {goalId:current.goal_id,generation:current.lifecycle_generation,status:current.status}))throw new GoalRequestDenied("Goal input lifecycle changed");
          }
          // Goal input remains revocable across asynchronous credential/header
          // preparation too. Ordinary human input inherits no Goal grant.
          assertGoalInput=()=>inGoal(()=>{for(const input of prepared){
            try { input.assertCurrent(); }
            catch (error) {
              // The Core Goal input guard reports revocation as a plain Error.
              // Translate only that exact lifecycle denial into a local request denial.
              if (error instanceof Error && error.message === "Goal input lifecycle changed")
                throw new GoalRequestDenied(error.message);
              throw error;
            }
          }});
        }
        return () => {
          signal!.throwIfAborted();
          runtime().assertCapturedSourceCurrent(captured.inputs);
          assertGoalInput?.();
          if (captured.delegateModel) assertDelegateModel(captured.delegateModel, captured.delegateModel.parent);
        };
      }
      if (scope.taskKind !== "pi.compaction") throw Error("Native model request kind unavailable");
      let maintenance;
      if (runtime().ownsMaintenance(scope.taskId)) {
        const identity = runtime().maintenanceRequestIdentity(scope);
        maintenance = { ...identity, assertCurrent: () => runtime().assertMaintenanceRequest(scope) };
      } else {
        const target = bundle.sessionTargets.list().find(target => target.conversationId === scope.conversationId);
        const captured = await runtime().captureAutomaticCompaction(scope, target && { incarnation: target.domain, ...target });
        maintenance = { ...captured, assertCurrent() { captured.assertCurrent(); if (captured.delegateModel) assertDelegateModel(captured.delegateModel, captured.delegateModel.parent); } };
      }
      maintenanceRequests.set(scope.signal, maintenance);
      maintenance.assertCurrent();
      return maintenance.assertCurrent;
    },
    retainFailure(evidence) {
      assert();
      const id = retainModelFailureEvidence(join(DATA_DIR, "diagnostics", "model-failures"), evidence);
      assert();
      return id;
    },
    captureEventObserver(signal) {
      const captured = signal && requestSources.get(signal);
      if (!captured || captured.delegateModel) return;
      const source = captured.inputs.find(input => input.sourceSeq === captured.operation.primarySourceSeq);
      if (!source || !sideObservers.has(source.sourceId)) return;
      return {
        assertCurrent() {
          assert(); signal!.throwIfAborted(); runtime().assertCapturedSourceCurrent(captured.inputs);
        },
        // Preserve the return for async misuse detection; the bridge owns the copy.
        onEvent(event) { return sideObservers.get(source.sourceId)?.(event); },
      };
    },
    observeUsage(message, scope) {
      if (!scope?.checkpointHash) return;
      const source = requestSources.get(scope.signal);
      const chat = dreamRequests.get(scope.signal)?.context.chatJid ?? source?.operation.chatJid ?? maintenanceRequests.get(scope.signal)?.chatJid;
      if (chat) reportUsage(chat, message, `native:${mapping.domain}:${scope.taskId}:${scope.checkpointHash}`, scope.taskKind === "pi.compaction" ? "compaction" : "assistant");
    },
    async authorize(model, _kind, signal) { check(model, signal); }, assertCurrent(model, _kind, signal) { check(model, signal); } };
  // Pi-durable calls HarnessOptions.models for each request/tool. Keep prepared
  // requests immutable and read the latest admitted publication on the next use.
  let modelPublication: ReturnType<typeof available> | undefined;
  let modelSnapshot: ReturnType<typeof createHostModels> | undefined;
  const models = () => {
    const current = available();
    if (current !== modelPublication) {
      modelSnapshot = createHostModels(host.modelRuntime, current.map(({ provider, id }) => ({ provider, id })), modelPolicy);
      modelPublication = current;
    }
    return modelSnapshot!;
  };
  let decisionSequence = 0;
  regretsDecision = (captured, authority, scope) => ({
    getAvailable() {
      assertRegrets(); authority.assertSourceCurrent();
      return host.modelRuntime.getAvailableSnapshot().filter(model => {
        const physical = host.modelRuntime.getPhysicalModel(model.provider, model.id);
        return available().some(approved => approved.provider === model.provider && approved.id === model.id) && physical?.provider === model.provider
          && physical.id === model.id && physical.api === model.api;
      });
    },
    async complete(model, context, options) {
      const producer = host.modelRuntime.getProvider?.(model.provider);
      const checkModel = () => {
      assertRegrets(); authority.assertSourceCurrent(); options.signal?.throwIfAborted();
      const physical = host.modelRuntime.getPhysicalModel(model.provider, model.id);
      if (!available().some(a => a.provider === model.provider && a.id === model.id) ||
          !host.modelRuntime.getAvailableSnapshot().some(a => a.provider === model.provider && a.id === model.id) ||
          physical?.provider !== model.provider || physical.id !== model.id || physical.api !== model.api
          || physical.contextWindow !== model.contextWindow || physical.maxTokens !== model.maxTokens
          || host.modelRuntime.getProvider?.(model.provider) !== producer)
        throw Error("Regrets model no longer approved");
      };
      checkModel();
      const normalized = normalizeContext(context);
      const output = await models().previewSimple?.(model, normalized, options);
      checkModel();
      assertModelContextFits(normalized.messages, model, output);
      const message = await host.modelRuntime.completeSimple(model, context, { ...options, transformHeaders: headers => { checkModel(); return headers; } });
      reportUsage(captured.operation.chatJid, message, `native:${mapping.domain}:${scope.taskId}:decision:${decisionSequence++}`, "tool");
      checkModel(); return message;
    },
  });
  const registry = createRegistry();
  // Preserve old persisted extension names without depending on their hook selection.
  registry.install(defineExtension({ name: "app.host-scheduled-source" }));
  const assertGoal = () => { assert(); lifetime.signal.throwIfAborted(); };
  const readGoalState = (chat: string) => withExtensionKvAuthority({ extensionId: "goal", chatJid: chat,
    assertCurrent: assertGoal, write<T>(_body: () => T): T { throw Error("Goal projection read cannot write"); } },
    () => coreGoal.loadThreadGoal(chat));
  const assertHostTool = () => {
    assert(); lifetime.signal.throwIfAborted();
    if (readAccessConfig().mode !== 'single-user') throw Error('Host tool permission denied');
  };
  const tools = createHostBuiltinTools({ cwd: WORKSPACE_DIR,
    captureSourceGuard: captureSource, authority: { assertAllowed: assertHostTool },
    signal: lifetime.signal, shellPath: () => settings.getShellPath(), names: defaultToolNames,
    async connectSsh(source, call, check, signal) {
      const operation = source && sshSourceOperations.get(source);
      if (!operation) return;
      check();
      const doc = await runtime().coreExtensionHarness().snapshot(HostSshDoc, call.conversationId, context);
      check();
      if (doc?.operation === operation && doc.profile) return connectHostSsh(doc.profile, check, signal);
    },
  });
  const builtins = [...tools];
  tools.push(
    createHostSshTool({ runtime, assertOwner: assertHostTool, async verify(profile, check, signal) {
      const connection = await connectHostSsh(profile, check, signal);
      connection.dispose();
    } }),
    createHostBashTool({ name: 'local_bash', cwd: WORKSPACE_DIR, shellPath: () => settings.getShellPath(),
      authority: { assertAllowed: assertHostTool }, captureSourceGuard: captureSource }),
  );
  const a2uiRendererRpc = new RendererRpcBroker();
  const assertA2uiOwner = () => {
    assert(); lifetime.signal.throwIfAborted();
    if (readAccessConfig().mode !== 'single-user' || !terminalBroadcast) throw Error('Native A2UI is unavailable');
  };
  tools.push(createHostA2uiTool({ root, runtime, assertOwner:assertA2uiOwner,
    broadcast(event, post) { terminalBroadcast?.(event, post); },
  }));
  tools.push(createHostA2uiRendererTool({ root, runtime, assertOwner:assertA2uiOwner, renderer:a2uiRendererRpc }));
  tools.push(createHostChatTool({ root, runtime, assertOwner: assert }));
  tools.push(...createHostScheduledTaskTools({ root, runtime, assertOwner: assert }));
  const attachmentAuthority = { root, cwd: WORKSPACE_DIR, runtime, assertOwner() {
    assert(); lifetime.signal.throwIfAborted();
    if (getDb() !== root) throw Error("Native attachment database binding changed");
  } };
  tools.push(createHostAttachFileTool(attachmentAuthority), ...createHostInboundAttachmentTools(attachmentAuthority));
  processControls = createHostProcessControls({ root, runtime,
    assertOwner() { assert(); if (readAccessConfig().mode !== "single-user") throw Error("Native process control requires single-user policy"); },
    assertHostIdle(input) {
      bundle.assertProcessControlIdle(input);
      if (!nativeQueue) throw Error("Shared execution queue unavailable");
      if (!input) { nativeQueue.assertProcessControlIdle(); return; }
      const message = root.query("SELECT rowid FROM messages WHERE chat_jid=? AND id=? AND is_bot_message=0").get(input.chatJid, input.sourceId) as { rowid: number } | null;
      const chat = input.chatJid;
      const ids = [`durable-recovery:${input.operationId}`, `chat:${chat}`, `resume:${chat}`, `resume:${chat}:wake`,
        ...(message ? [`chat:${chat}:${message.rowid}`, `resume:${chat}:${message.rowid}`, `compaction-resume:${chat}:${input.sourceId}`] : [])];
      nativeQueue.assertProcessControlIdle({ lane: `chat:${chat}`, ids });
    },
    async closeNative() { if (!closeForProcessControl) throw Error("Native cleanup owner unavailable"); await closeForProcessControl(); },
  });
  const releaseProcessAdmission = registerProcessAdmissionGuard(() => processControls!.assertAdmission());
  // A failed/uncertain or successful shutdown stays sealed through process exit.
  resourceDisposers.push(() => { if (!processControls!.pending()) releaseProcessAdmission(); });
  tools.push(...processControls.tools);
  tools.push(...createHostModelTools({
    assertCurrent() { assert(); lifetime.signal.throwIfAborted(); if (readAccessConfig().mode !== "single-user") throw Error("Native model controls unavailable"); },
    prepareContext: (call, model, thinkingLevel, signal) => runtime().prepareToolModelContext(call, model, thinkingLevel, signal),
    available,
    async refresh(signal) {
      assert(); lifetime.signal.throwIfAborted();
      const outcome = await refreshModelCatalogForSelection(host.modelRuntime, { signal });
      assert(); lifetime.signal.throwIfAborted();
      terminalBroadcast?.("models_refreshed", { status: outcome.status });
    },
    assertModel: choice => check({ provider: choice.provider, id: choice.modelId }, lifetime.signal),
    captureSourceGuard: captureSource,
  }));
  tools.push(createHostKeychainTool({
    assertCurrent() { assert(); lifetime.signal.throwIfAborted(); if (readAccessConfig().mode !== "single-user") throw Error("Keychain inventory requires single-user policy"); },
    captureSourceGuard: captureSource,
  }));
  tools.push(...infrastructureTools, ...(codexGroup?.tools ?? []), ...(autoresearchHost?.tools ?? []));
  if (regretsTool) tools.push(regretsTool);
  if (remoteTool) tools.push(remoteTool);
  tools.push(createHostFetch({ async captureSource(api) {
    const source = await captureSource({ conversationId: api.conversationId, taskId: api.taskId, toolCallId: api.callId });
    return () => { source(); if (readAccessConfig().mode !== "single-user") throw Error("Host fetch permission denied"); };
  } }));

  tools.push(...createHostWorkspaceTools({ root, runtime, cwd: WORKSPACE_DIR, models: host.modelRuntime,
    assertOwner() { assert(); lifetime.signal.throwIfAborted(); },
    opener: () => workspaceFileOpener, browser: () => managedBrowser?.() ?? null,
  }));

  if (restic) tools.push(createHostResticTool(restic.addon, { root, runtime,
    assertOwner() { assert(); lifetime.signal.throwIfAborted(); restic.assertCurrent(); } }));
  const notifyGoal = (chatJid: string, source: "tool" | "api" | "command" | "runtime", action: string) => {
    try { terminalBroadcast?.("extension_ui_status", { key: "goal.thread-goal-updated", addon: "core", chat_jid: chatJid, source, action }); }
    catch { /* UI invalidation must not change committed Goal state. */ }
  };
  tools.push(...createHostGoalTools(coreGoal.createGoalTools, { root, runtime, assertOwner: assertGoal, resolveGoalInput: coreGoal.resolveGoalInput,
    changed(chatJid, name) { notifyGoal(chatJid, "tool", name); } }));
  const notifyPlan = (plan: SessionPlan, source: "tool" | "api", action: string) => {
    terminalBroadcast?.("extension_ui_status", { key: "plan.changes", addon: "core", chat_jid: plan.chat_jid, updated_at: plan.updated_at, source, action });
  };
  tools.push(createPlanTool({ runtime, assertOwner() { assert(); lifetime.signal.throwIfAborted(); },
    readLegacy: chat => readLegacyPlan(root, chat), changed: (plan, action) => notifyPlan(plan, "tool", action) }));
  if (codeReview) tools.push(createHostCodeReviewTool(codeReview.addon, { root, cwd: WORKSPACE_DIR, runtime,
    assertOwner() { assert(); lifetime.signal.throwIfAborted(); codeReview.assertCurrent(); } }));
  if (officeViewer) tools.push(createHostOfficeViewerTool(officeViewer.definition as Parameters<typeof createHostOfficeViewerTool>[0], { root, runtime, workspace: WORKSPACE_DIR,
    assertOwner() { assert(); lifetime.signal.throwIfAborted(); officeViewer.assertCurrent();
      if (readAccessConfig().mode !== "single-user") throw Error("Office viewer requires single-user mode");
    } }));
  if (editableTable) tools.push(createHostEditableTableTool(editableTable.addon, { root, runtime, publisher: () => widgetPublisher,
    assertOwner() { assert(); lifetime.signal.throwIfAborted(); editableTable.assertCurrent();
      if (readAccessConfig().mode !== "single-user") throw Error("Editable table requires single-user mode");
    } }));
  if (drawio) tools.push(createHostDrawioTool(drawio.addon, { root, cwd: WORKSPACE_DIR, runtime, opener: () => workspaceFileOpener,
    assertOwner() { assert(); lifetime.signal.throwIfAborted(); drawio.assertCurrent();
      if (readAccessConfig().mode !== "single-user") throw Error("Draw.io requires single-user mode");
    } }));
  {
    const readers = builtins.filter(tool => ["read", "grep", "find", "ls"].includes(tool.name));
    const readerExtension = defineExtension({ name: "app.host-delegate-readers", tools: readers });
    const standardExtension = defineExtension({ name: "app.host-delegate-standard", tools: builtins });
    registry.install(readerExtension);
    registry.install(standardExtension);
    tools.push(createHostDelegateTool({
      assertCurrent: assertCoreDelegate, runtime,
      async selectModel(args, parent) {
        if (args.task_category !== undefined && !["quick", "summarize", "code", "analyze", "reason"].includes(String(args.task_category))) throw Error("Native Delegate task category not qualified");
        const config = delegateConfig();
        let model = parent;
        if (args.model !== undefined) {
          if (!isDelegateModelId(args.model)) throw delegateSelectionError("Delegate model must be an exact provider/model ID", parent, config);
          const slash = args.model.indexOf("/");
          model = { provider: args.model.slice(0, slash), modelId: args.model.slice(slash + 1) };
        } else if (config?.approved_models.length) {
          const candidates = buildModelCandidates(delegateModels(), config);
          const selected = (parent && candidates.find(candidate => candidate.id === delegateId(parent))) || candidates[0];
          if (!selected) throw delegateSelectionError("No whitelisted Delegate model is currently available", parent, config);
          model = { provider: selected.provider, modelId: selected.modelId };
        }
        if (!model) throw Error("Delegate parent model required");
        assertDelegateModel(model, parent); return model;
      },
      invalidModelError(parent) {
        return delegateSelectionError("Delegate model must be an exact provider/model ID", parent, delegateConfig());
      }, assertModelCurrent: assertDelegateModel,
      modelSupportsImages(model, parent) {
        assertDelegateModel(model, parent);
        const physical = host.modelRuntime.getPhysicalModel(model.provider, model.modelId);
        return physical?.provider === model.provider && physical.id === model.modelId && physical.input?.includes("image") === true;
      }, readFiles: createHostDelegateFileReader(WORKSPACE_DIR), readonlyTools: readers, readonlyExtensions: [readerExtension], standardTools: builtins, standardExtensions: [standardExtension],
    }));
  }
  sandbox = await createHostCodemodeSandbox({ memoryLimitBytes: 128 * 1024 * 1024 });
  // Native tool description includes discovery instructions. Deliberately no dynamic
  // declaration section: scheduled overrides retain their own model choice.
  const codemode = createMcpCodemodeTool(sandbox);
  tools.push(defineTool<typeof codemode.parameters>({ ...codemode, async execute(args, api, context) {
    const sourceCurrent = await captureSource({ conversationId: api.conversationId, taskId: api.taskId, toolCallId: api.callId });
    const assertCurrent = () => { sourceCurrent(); assertCoreDelegate(); };
    assertCurrent();
    const scoped=new Proxy(withGuardedCommit(api,assertCurrent),{get(target,key){if(key==="agent")return async(ctx:typeof context)=>features!.mcp.visibleAgent(api.conversationId,await target.agent(ctx),ctx);const value=Reflect.get(target,key,target);return typeof value==="function"?value.bind(target):value;}});
    const result = await codemode.execute(args, scoped, context);
    assertCurrent();
    return result;
  } }));
  const queryAuthority={runtime,assertOwner(){assert();lifetime.signal.throwIfAborted();}};
  const dreamTools=createHostDreamTools({assertOwner(){queryAuthority.assertOwner();if(readAccessConfig().mode!=='single-user')throw Error('Native local query requires single-user authority');},async capture(call){
    const source=await captureDreamSource({conversationId:call.conversationId,taskId:call.taskId,taskKind:'pi.tool',callId:call.toolCallId,signal:taskModelToolScope(call)?.signal});
    if(source)return{chatJid:source.context.chatJid,assertCurrent:source.assertCurrent};
  },foreground:{messages:readForegroundMessages(queryAuthority),search:searchForegroundWorkspace(queryAuthority)}});
  const retainedOutputTools = createRetainedOutputTools(createRetainedOutputReader(applicationRetainedDatabase(root,assertCoreDelegate)),async id=>{
    const owner=await features!.identity(id);assertCoreDelegate();if(!owner||owner.readOnly)return null;
    const lineage=await conversationLineage(runtime().coreExtensionHarness(),id,context);assertCoreDelegate();
    return {owner:JSON.stringify([features!.workspaceId,features!.environmentRevision,owner.binding.chatJid]),lineage};
  });
  tools.push(createHostConnectionInfoTool(queryAuthority));
  tools.push(createHostListToolsTool({ runtime, assertOwner: assert }));
  tools.push(...createHostImageTools({ cwd: WORKSPACE_DIR, runtime, assertOwner() {
    assert(); lifetime.signal.throwIfAborted();
    if (readAccessConfig().mode !== "single-user") throw Error("Image tool permission denied");
  } }));
  registry.install(defineExtension({ name: "app.host-builtins", tools:[...tools,...dreamTools,...retainedOutputTools], hooks: processControls.extension.hooks }));
  const backgroundExtension=defineExtension({name:'app.host-background-policy',hooks:[{task:'pi.tool',handlers:{beforeTool:async(call:Parameters<ToolHooks['beforeTool']>[0],api:Parameters<ToolHooks['beforeTool']>[1])=>{
    await captureDreamSource({conversationId:api.conversationId,taskId:api.taskId,taskKind:'pi.tool',callId:call.id});
  }}}]});
  registry.install(backgroundExtension);
  // Goal and Plan retain immutable context before request-only system hooks.
  // Their shared materializer repairs only source-owned trailing snapshots at
  // the SDK pinned cutoff; neither prompt moves across later tool results.
  registry.install(createHostGoalPrompt(coreGoal, { root, runtime, assertOwner: assertGoal, failClosed: failPromptClosed }));
  registry.install(createHostPlanPrompt({ root, runtime,
    assertOwner() { assert(); lifetime.signal.throwIfAborted(); }, failClosed: failPromptClosed }));
  if (regretsPrompt) registry.install(regretsPrompt);
  if (observability) registry.install(createHostObservabilityPrompt(observability.addon, { root, runtime,
    assertOwner() { assert(); lifetime.signal.throwIfAborted(); observability.assertCurrent(); }, failClosed: failPromptClosed }));
  registry.install(createHostGoalTerminalFence(coreGoal, { root, runtime, assertOwner: assertGoal }));
  features=createApplicationMcp({root,workspaceRoot:WORKSPACE_DIR,registry,appReceipts:()=>readMcpAppOrigins().length>0,harness:()=>runtime().coreExtensionHarness(),async bindings(harness){const mapping=await harness.snapshot(ApplicationConversations,1 as ConversationId,context);if(!mapping)throw Error("Application namespace is absent");return mapping.bindings;},assertOwner:assertCoreDelegate,assertCleanupOwner:assert,captureSource:api=>captureSource({conversationId:api.conversationId,taskId:api.taskId,toolCallId:api.callId}),offlineMaintenance});
  await features.prepare();
  const commandPolicy = createHostCommandPolicy(root, () => { assert(); if (readAccessConfig().mode !== "single-user") throw Error("Native controls require single-user policy"); });
  // Preparation stays paused; the executing HostConversationRuntime installs
  // the single task-source/cancellation adapter when it opens its Harness.
  const harnessOptions = { models, registry, settings: commandPolicy.settings, telemetry: observability?.addon.createNativeTelemetryContext() };
  const path = (root.query("PRAGMA database_list").all() as { name: string; file: string }[]).find(row => row.name === "main")?.file;
  if (!path) throw Error("Durable default requires a file-backed application database");
  const storage = new BunSqliteDatabase(path, { root, assertOwner: assert, fenceTransactions: true });
  let harness: Awaited<ReturnType<typeof Harness.open>> | undefined;
  let mapping!: { version: number; domain: string; bindings: { chatJid: string; branchId: string; conversationId: number; sessionId: string }[] };
  let primary: unknown;
  let backgroundContexts:readonly NativeBackgroundContext[]=[];
  let backgroundPayloads=new Map<string,NativeBackgroundPayload>();
  // Bootstrap publishes metadata even in explicit offline maintenance. Runtime
  // creation checks execution admission separately, before and after publication.
  async function publishApplicationBinding(tx: import("@earendil-works/pi-durable").Tx, domain: string, chatJid: string, branchId: string, existingId?: number, model: typeof selected | null = selected, preserveAgent = false) {
    assert(); lifetime.signal.throwIfAborted();
    const doc = await tx.doc(ApplicationConversations, 1 as ConversationId);
    if (doc.domain !== domain || doc.bindings.some(b => b.chatJid === chatJid || b.branchId === branchId)) throw Error("Application mapping conflict");
    // Imported history is prevalidated; a native fork supplies a child staged in this transaction.
    const conversation = existingId === undefined ? await tx.createConversation({ ownership: { kind: "ownerless" } }) : { id: existingId as ConversationId };
    const instructions = instructionsFor(chatJid);
    await configure(tx, conversation.id, preserveAgent ? { instructions }
      : { ...(model ? { model: { provider: model.provider, modelId: model.id }, thinkingLevel: defaultThinking(model) } : {}), tools: null, instructions });
    if ((preserveAgent || !model) && !(await tx.doc(AgentDoc, conversation.id)).model) modelSelectionRequired.add(conversation.id);
    (await tx.doc(HostManagedInstructions, conversation.id)).managedHash = instructionHash(instructions);
    const binding = { chatJid, branchId, conversationId: conversation.id, sessionId: crypto.randomUUID() };
    const identity = { domain, chatJid, branchId, sessionId: binding.sessionId };
    const token = defineDoc({ kind: "app.application-identity", version: 1, scope: "conversation", history: "latest", fork: "initial", checkpointWhen: () => false, initial: () => identity });
    await tx.doc(token, conversation.id);
    doc.bindings.push(binding);
    assert(); lifetime.signal.throwIfAborted();
    return Object.freeze(binding);
  }
  async function publishNewRoot(tx: import("@earendil-works/pi-durable").Tx, domain: string, chat: string, branchId: string) {
    const model = newSessionDefault() ?? null;
    const binding = await publishApplicationBinding(tx, domain, chat, branchId, undefined, model);
    if (model) assertNewSessionModel(model);
    return binding;
  }
  let failed = false;
  try {
    assert();
    harness = await Harness.open(await SqliteStorage.open(storage), harnessOptions, context);
    // One application publication: root config, every initial conversation,
    // creation anchor and populated manifest share the public root-creation commit.
    const initial = !root.query("SELECT 1 FROM documents WHERE kind='app.application-conversations' AND scope_kind='conversation' AND owner_id=1 AND retired_at IS NULL").get();
    const importedChats = new Map<string, number>();
    if (initial) {
      // Validate before writing any host metadata, and reserve the default handle.
      const imports = readCompletedSessionImport(root) ?? [];
      storeChatMetadata("web:default", new Date().toISOString());
      let index = 0;
      for (const imported of imports) {
        for (const leaf of imported.leaves) {
          const chat = `web:imported:${imported.sourceSha256.slice(0, 16)}:${createHash("sha256").update(leaf.sourceLeafId).digest("hex").slice(0, 16)}`;
          if (importedChats.has(chat)) throw Error("Imported chat identifier collision");
          const fallback = `Imported session ${++index}`;
          const handle = normalizeBranchAgentName(leaf.name ?? fallback) || normalizeBranchAgentName(fallback);
          // If bootstrap previously stopped after registration, retain the allocated handle.
          storeChatMetadata(chat, new Date().toISOString(), leaf.name ?? fallback, getChatBranchByChatJid(chat) ? undefined : handle);
          importedChats.set(chat, leaf.conversationId);
        }
      }
    }
    const initialBranches = initial ? root.query("SELECT c.jid,b.branch_id FROM chats c JOIN chat_branches b ON b.chat_jid=c.jid WHERE b.archived_at IS NULL ORDER BY c.jid").all() as { jid: string; branch_id: string }[] : [];
    const assertInitial = () => {
      assert(); lifetime.signal.throwIfAborted();
      if (initial && selected && !offlineMaintenance) check(selected, lifetime.signal);
      for (const branch of initialBranches) if (!root.query("SELECT 1 FROM chat_branches WHERE chat_jid=? AND branch_id=? AND archived_at IS NULL").get(branch.jid, branch.branch_id)) throw Error("Initial application branch changed");
    };
    const app = await storage.withAdmissionGuard(assertInitial, () => harness!.root(context, { init: async (tx, id) => {
      assertInitial();
      const doc = await tx.doc(ApplicationConversations, id);
      if (doc.domain || doc.bindings.length) throw Error("Application mapping conflict");
      doc.domain = crypto.randomUUID();
      const instructions = instructionsFor();
      await configure(tx, id, { ...(selected ? { model: { provider: selected.provider, modelId: selected.id }, thinkingLevel: defaultThinking(selected) } : {}), tools: null, instructions });
      (await tx.doc(HostManagedInstructions, id)).managedHash = instructionHash(instructions);
      for (const branch of initialBranches) await publishApplicationBinding(tx, doc.domain, branch.jid, branch.branch_id, importedChats.get(branch.jid));
      assertInitial();
    } }));
    let persisted = await harness.snapshot(ApplicationConversations, app.id, context);
    validateApplicationMapping(root, persisted);
    if (!initial && !offlineMaintenance) {
      // Earlier Classic root creation could commit just host metadata. Bind
      // these existing roots before exposing any web controls. Never allocate
      // a replacement for a known, private, archived, or non-Classic route.
      const { domain } = persisted;
      const known = new Set(persisted.bindings.map(binding => binding.chatJid));
      const controlRoots = () => root.query<{ chat_jid: string; branch_id: string }, []>(`SELECT b.chat_jid,b.branch_id FROM chat_branches b
        WHERE b.chat_jid GLOB 'web:*' AND b.chat_jid=b.root_chat_jid AND b.parent_branch_id IS NULL
          AND b.archived_at IS NULL AND b.handle_owner_id='' AND NOT EXISTS (SELECT 1 FROM session_roots s WHERE s.root_branch_id=b.branch_id)
        ORDER BY b.chat_jid`).all().filter(row => /^web:[a-z0-9_-]+$/.test(row.chat_jid) && !known.has(row.chat_jid));
      const missing = controlRoots();
      if (missing.length) {
        const checkRoots = () => {
          assert(); lifetime.signal.throwIfAborted();
          if (readAccessConfig().mode !== 'single-user' || JSON.stringify(controlRoots()) !== JSON.stringify(missing))
            throw Error('Registered Classic roots changed during startup');
        };
        await storage.withAdmissionGuard(checkRoots, () => app.commit(async tx => {
          checkRoots();
          for (const row of missing) await publishNewRoot(tx, domain, row.chat_jid, row.branch_id);
          checkRoots();
        }, context));
        persisted = await harness.snapshot(ApplicationConversations, app.id, context);
        validateApplicationMapping(root, persisted);
      }
    }
    mapping = JSON.parse(JSON.stringify(persisted));
    backgroundContexts=readNativeBackgroundContexts(root,mapping.domain);
    backgroundPayloads=readNativeBackgroundPayloads(root,backgroundContexts,readBackgroundPayloadText);
    // Retired protocol history stays readable. Never resume its unfinished SDK
    // work or invent a terminal outcome after removing its execution owner.
    const retiredContexts=new Set([...backgroundPayloads.values()].filter(payload=>payload.policy.origin.kind==='addon').map(payload=>nativeBackgroundIdentity(payload.policy).contextKey));
    for(const retired of backgroundContexts){
      if(root.query("SELECT 1 FROM tasks WHERE conversation_id=? AND status<>'terminal' LIMIT 1").get(retired.conversationId)||
         root.query("SELECT 1 FROM submissions WHERE conversation_id=? AND status NOT IN ('done','unanswered') LIMIT 1").get(retired.conversationId)||
         root.query("SELECT 1 FROM service_effect_s01_operations WHERE chat_jid=? AND phase<>'terminal' LIMIT 1").get(retired.chatJid))
        throw Error(retiredContexts.has(retired.contextKey)?'A2A support was removed; unfinished retired add-on work requires explicit operator reconciliation':'Interrupted Dream SDK work has no live caller lease; explicit reconciliation is required without resubmission');
    }
    // Older native bootstrap omitted thinkingLevel entirely. Repair only that
    // omission through the public SDK; an explicitly selected off is preserved.
    const missingThinking = await app.commit(async tx => {
      const missing: ConversationId[] = [];
      for (const id of [app.id, ...mapping.bindings.map(binding => binding.conversationId as ConversationId)]) {
        const agent = await tx.doc(AgentDoc, id);
        if (agent.thinkingLevel === undefined && agent.model) missing.push(id);
      }
      return missing;
    }, context);
    // A no-op startup read must not demand global idleness: it would reject a
    // genuine paused compaction checkpoint before exact same-task recovery.
    if (missingThinking.length) {
      let idle = true;
      try { assertToolUpgradeIdle(root); }
      catch (error) {
        if (!(error instanceof Error) || !["Host tool upgrade requires idle host work", "Host tool upgrade requires idle SDK work"].includes(error.message)) throw error;
        idle = false;
      }
      if (idle) await storage.withIdleModelGuard(() => app.commit(async tx => {
        assert(); assertToolUpgradeIdle(root);
        for (const id of missingThinking) {
          const agent = await tx.doc(AgentDoc, id);
          if (agent.thinkingLevel !== undefined || !agent.model) continue;
          const model = models().getModel(agent.model.provider, agent.model.modelId);
          if (model) await configure(tx, id, { thinkingLevel: defaultThinking(model) });
        }
        assert(); assertToolUpgradeIdle(root);
      }, context));
    }
    // Bootstraps before the outbound MCP cutover pinned the then-current host
    // tool list into every chat. Those stale arrays hide tools registered later,
    // including every enabled MCP server. Clear them once, while idle, so chats use
    // the same unset (all enabled tools) policy as new conversations. Delegate and
    // background conversations are not application bindings and keep their filters.
    const toolFilterReset = "native.tool-filter-reset.v1";
    if (!offlineMaintenance && !root.query("SELECT 1 FROM router_state WHERE key=?").get(toolFilterReset)) {
      let idle = true;
      try { assertToolUpgradeIdle(root); }
      catch (error) {
        if (!(error instanceof Error) || !["Host tool upgrade requires idle host work", "Host tool upgrade requires idle SDK work"].includes(error.message)) throw error;
        idle = false;
      }
      if (idle) {
        await storage.withIdleModelGuard(() => app.commit(async tx => {
          assert(); assertToolUpgradeIdle(root);
          for (const id of [app.id, ...mapping.bindings.map(binding => binding.conversationId as ConversationId)])
            if (Array.isArray((await tx.doc(AgentDoc, id)).tools)) await configure(tx, id, { tools: null });
          assert(); assertToolUpgradeIdle(root);
        }, context));
        await admitSqliteWrite(root, () => {
          assert(); root.query("INSERT OR IGNORE INTO router_state(key,value) VALUES(?,?)").run(toolFilterReset, "done");
        }, assert, undefined, undefined, assert);
      }
    }
    validateApplicationMapping(root, mapping);
    if (instructionUpgrades.size) {
      // Same-file BEGIN IMMEDIATE fences host admissions for the whole public
      // commit. Repeat global SDK/host preflight under that lock before ANY
      // configuration, not one conversation at a time after partial writes.
      await storage.withIdleModelGuard(() => app.commit(async tx => {
        assert(); assertToolUpgradeIdle(root);
        for (const [id, instructions] of instructionUpgrades) {
          const agent = await tx.doc(AgentDoc, id as ConversationId);
          const metadata = await tx.doc(HostManagedInstructions, id as ConversationId);
          if (!shouldManageInstructions(agent.instructions, metadata.managedHash)) throw Error("Persisted host instructions changed");
          await configure(tx, id as ConversationId, { instructions });
          metadata.managedHash = instructionHash(instructions);
        }
        assert(); assertToolUpgradeIdle(root);
      }, context));
    }
  } catch (error) { failed = true; primary = error; }
  // Harness.open may allocate storage before rejecting; the application connection
  // is ours even when no harness was returned. Confirm both layers closed.
  const cleanupFailures: unknown[] = [];
  if (harness) {
    try { await harness.close(context); } catch (error) { cleanupFailures.push(error); }
  }
  try { await storage.close(); } catch (error) { if (!cleanupFailures.includes(error)) cleanupFailures.push(error); }
  if (cleanupFailures.length) throw new RuntimeStartupCleanupError(
    [...(failed ? [primary] : []), ...cleanupFailures], "Application preparation cleanup uncertain");
  if (failed) throw primary;
  assert();
  installTerminalSettlementCompositionSchema(root);
  const payloadDir = join(DATA_DIR, "durable-answers");
  const payloadPath = (ref: string) => join(payloadDir, createHash("sha256").update(ref).digest("hex"));
  const cleanupErased = () => drainErasedAnswerFiles(root, payloadDir, assert);
  if (!offlineMaintenance) {
    try { cleanupErased(); }
    catch (error) { log.warn("Private answer file cleanup still pending", { operation: "application.session_erasure.cleanup_pending", err: error }); }
  }
  const answers = { cleanupErased, put(ref: string, text: string) {
    assert(); mkdirSync(payloadDir, { recursive: true });
    const file = payloadPath(ref);
    if (existsSync(file)) { if (readFileSync(file, "utf8") !== text) throw Error("Immutable answer collision"); return; }
    writeFileSync(file, text, { flag: "wx", mode: 0o600 });
  }, resolver: { resolve(ref: string) {
    assert(); const file = payloadPath(ref); if (!existsSync(file)) return null;
    const bytes = new Uint8Array(readFileSync(file));
    return { ref, bytes, byteLength: bytes.length, sha256: createHash("sha256").update(bytes).digest("hex"), mediaType: "text/plain", redactionClass: "private" as const };
  } } };

      // Routes can be created after startup. The bundle publishes the persisted
      // SDK mapping atomically; the preparation-time mapping is only a snapshot.
      const goalAdmission = (chat: string) => { assertAdmission(); assertGoal(); if (!bundle.sessionTargets.list().some(binding => binding.chatJid === chat)) throw Error("Unbound Goal chat"); };
      const goalInput = createHostGoalInput(coreGoal, goalAdmission);
      const goalCommand = createHostGoalCommand(coreGoal, { root, assertAdmission: goalAdmission, admit: input => bundle.admitHostFollowup(input) });
      const goalProjectionOptions: Parameters<typeof createNativeGoalProjection>[1] = { root, runtime, assertOwner: assertGoal, continuation: {
        addon: coreGoal, prepare: createHostGoalProgressReader(coreGoal, { runtime, assertOwner: assertGoal }),
        admit: input => bundle.admitHostFollowup(input),
      }};
      const goalSettlement = createHostGoalSettlement(coreGoal, { root, runtime, assertOwner: assertGoal });
      const nativeGoalProjection = createNativeGoalProjection(coreGoal, goalProjectionOptions);
      bundle = await createApplicationBootstrapBundle({ root, path, ownership, offlineInitialize: true, answers, a2uiRendererRpc, contentionSignal: lifetime.signal,
        background:{contexts:backgroundContexts,payloads:backgroundPayloads,
          assertCurrent(payload){check({provider:payload.policy.model.provider,id:payload.policy.model.modelId},lifetime.signal);assertBackgroundCurrent(payload);
            const model=host.modelRuntime.getPhysicalModel(payload.policy.model.provider,payload.policy.model.modelId)!;assertNativeBackgroundModel(payload.policy,model);},

          put(payload){assert();const file=payloadPath(payload.policy.sourceId),encoded=JSON.stringify(payload);if(Buffer.byteLength(encoded)>1024*1024)throw Error('Background payload exceeds storage bound');
            mkdirSync(payloadDir,{recursive:true});let fd:number,created=false;
            try{fd=openSync(file,constants.O_WRONLY|constants.O_CREAT|constants.O_EXCL|constants.O_NOFOLLOW,0o600);created=true;}
            catch(error){if((error as NodeJS.ErrnoException).code!=='EEXIST')throw error;if(readBackgroundPayloadText(payload.policy.sourceId)!==encoded)throw Error('Immutable background input collision');
              fd=openSync(file,constants.O_RDONLY|constants.O_NOFOLLOW);}
            try{if(created)writeFileSync(fd,encoded,'utf8');fsyncSync(fd);}finally{closeSync(fd);}
            if(readBackgroundPayloadText(payload.policy.sourceId)!==encoded)throw Error('Background payload publication changed');
            const directory=openSync(payloadDir,'r');try{fsyncSync(directory);}finally{closeSync(directory);}
          },
          publish: (tx,payload)=>publishNativeBackgroundContext(tx,mapping.domain,payload,[...tools,...dreamTools].filter(tool=>payload.policy.allowedTools.includes(tool.name)),[registry.snapshot().extension('app.host-builtins')!,backgroundExtension],()=>{
            check({provider:payload.policy.model.provider,id:payload.policy.model.modelId},lifetime.signal);assertBackgroundCurrent(payload);
          }),
        },
        assertAdmission: input => processControls!.assertAdmission(input),
        assertInputAdmission(chat, _content, conversationId) {
          assertAdmission();
          if (modelSelectionRequired.has(conversationId)) {
            const doc = root.query<{id: number}, [number]>(`SELECT id FROM documents WHERE owner_id=? AND scope_kind='conversation' AND kind='pi.agent' AND retired_at IS NULL`).get(conversationId);
            if (!doc) throw Error("Missing persisted Agent document during model admission");
            const model = storedDocument(root, doc.id).model;
            if (!model) throw new ModelSelectionRequiredError();
            check({ provider: model.provider, id: model.modelId }, lifetime.signal);
          }
          ensureLiveWatch(chat);
        },
        materializeAnswer: codex ? createHostCodexAnswerMaterializer({ root, cwd: WORKSPACE_DIR, answers, assertOwner: assert }) : undefined,
        async onMessageResult(input,result) {
          assert();
          const status=result.status;
          if (status.type!=="input" || (status.status!=="done" && status.status!=="unanswered")) return;
          const primary=result.inputs[0];
          if (!primary || primary.chatJid!==input.chatJid || primary.conversationId!==input.conversationId) throw Error("Native reply source conflict");
          const assertReplyOwner = () => { assert(); if (getDb()!==root) throw Error("Native reply database binding changed"); };
          assertReplyOwner();
          const staged = hasNativeAnswerAttachments(root, primary);
          if (status.status==="unanswered" && status.reason!=="model_error") {
            if (staged) await admitSqliteWrite(root, () => { takeNativeAnswerAttachments(root, primary, false); }, assertReplyOwner, terminalLifetime.signal);
            return;
          }
          // Cold attach must still publish a potentially live reply.
          if (status.status === "done" && !terminalBroadcast) firstUnannouncedNativeAnswer = Math.min(firstUnannouncedNativeAnswer, status.answer);
          const messageId=`native-answer:${mapping.domain}:${input.conversationId}:${status.status==="done"?status.answer:"failed-"+status.id}`;
          const existing=root.query("SELECT rowid,thread_id,is_bot_message,is_terminal_agent_reply FROM messages WHERE chat_jid=? AND id=?").get(input.chatJid,messageId) as {rowid:number;thread_id:number|null;is_bot_message:number;is_terminal_agent_reply:number}|null;
          if(existing){
            if(existing.is_bot_message!==1||existing.is_terminal_agent_reply!==1||existing.thread_id!==resolveAcceptedMessageThread(root,primary))throw Error("Native reply identity conflict");
            codexServices?.releaseTurn(result.runId);
            processControls!.onMessagePublished(primary,existing.rowid,result.answer?.processExit);
            const interaction=getMessageByRowId(input.chatJid,existing.rowid);
            if(interaction)terminalBroadcast?.("new_post",interaction as unknown as Record<string,unknown>);
            return;
          }
          const content=result.answer ? codex ? await renderCodexAnswer(root,WORKSPACE_DIR,input.chatJid,result.runId,result.answer.text,assert) : result.answer.text
            :modelFailureNotice(status.status==="unanswered"?status.detail:undefined,status.id);
          if(!content.trim() && !staged)return; // A tool-only turn needs a verified exit receipt or staged attachments.
          const failure = status.status === "unanswered" ? parseModelFailure(status.detail) : undefined;
          const offerRecovery = failure?.phase === "provider" && ["timeout", "transport", "unavailable", "rate_limit"].includes(failure.category);
          const applyGoal=status.status==="done"&&!result.answer?.processExit&&nativeGoalProjection?await nativeGoalProjection(primary,result):undefined;
          const publish = (plan?: ReturnType<typeof coreGoal.summarizeGoalPlan>) => admitSqliteWrite(root,()=>{
            assertReplyOwner();
            if (failure?.category === "message_source_lost") {
              try { runtime().assertCapturedSourceCurrent([primary]); }
              catch (error) {
                // The SDK retains the terminal receipt. A deleted or revoked
                // source cannot own a timeline reply or its staged attachments.
                if (!(error instanceof NativeMessageSourceLost)) throw error;
                if (staged) takeNativeAnswerAttachments(root, primary, false);
                return null;
              }
            }
            const threadId=resolveAcceptedMessageThread(root,primary);
            const prior=root.query("SELECT rowid,thread_id,is_bot_message,is_terminal_agent_reply FROM messages WHERE chat_jid=? AND id=?").get(input.chatJid,messageId) as {rowid:number;thread_id:number|null;is_bot_message:number;is_terminal_agent_reply:number}|null;
            if(prior){
              if(prior.is_bot_message!==1||prior.is_terminal_agent_reply!==1||prior.thread_id!==threadId)throw Error("Native reply identity conflict");
              return prior.rowid; // Preserve original/user-edited history; no record rewrite on ACK repair.
            }
            if (failure?.category === "goal_lifecycle" && result.inputs.length === 1) {
              // Unanswered results are projected per SDK submission, including
              // when the SDK settles several inputs from one failing run.
              // Keep receipts; an old host follow-up needs no second notice.
              const source = root.query<{content: string}, [string, string]>(
                "SELECT content FROM messages WHERE chat_jid=? AND id=? AND sender='goal' AND is_bot_message=0",
              ).get(primary.chatJid, primary.sourceId);
              const identity = source && hashCanonicalRequest({type:"input",requestId:primary.requestId,content:source.content}) === primary.requestHash
                ? coreGoal.goalInputIdentity(source.content) : null;
              if (identity) {
                const current = readGoalState(primary.chatJid);
                if (!current || current.goal_id !== identity.goalId || current.lifecycle_generation !== identity.generation) {
                  if (staged) takeNativeAnswerAttachments(root, primary, false);
                  return "superseded-goal" as const;
                }
              }
            }
            const singleUser = readAccessConfig().mode === "single-user";
            const attach = staged && singleUser && status.status==="done" && !result.answer?.processExit;
            if (attach) runtime().assertCapturedSourceCurrent([primary]);
            const attachments = staged ? takeNativeAnswerAttachments(root, primary, attach) : undefined;
            if (!content.trim() && !attachments?.mediaIds.length) return null;
            const blocks = offerRecovery && threadId && singleUser && input.chatJid.startsWith("web:")
              ? [buildRecoverySurface()] : attachments?.blocks;
            const rowId=storeMessageInDatabase(root,{id:messageId,chat_jid:input.chatJid,sender:"assistant",sender_name:getIdentityConfig().assistantName,
              content,timestamp:new Date().toISOString(),is_from_me:true,is_bot_message:true,is_terminal_agent_reply:true,thread_id:threadId,
              ...(blocks?.length ? { content_blocks: blocks } : {}) });
            if (attachments?.mediaIds.length) attachMediaToMessageInDatabase(root, rowId, attachments.mediaIds, { index: false });
            if(applyGoal){
              const check=()=>{
                assertGoal();if(!root.inTransaction||getDb()!==root)throw Error("Native Goal publication transaction required");
                const publication=root.query("SELECT rowid FROM messages WHERE chat_jid=? AND id=? AND is_bot_message=1 AND is_terminal_agent_reply=1").get(input.chatJid,messageId) as {rowid:number}|null;
                if(publication?.rowid!==rowId)throw Error("Native Goal publication identity changed");
              };
              const authority={extensionId:"goal",chatJid:input.chatJid,assertCurrent:check,write<T>(body:()=>T):T{check();const value=body();check();return value;}};
              withExtensionKvAuthority(authority,()=>applyGoal(authority,new Date().toISOString(),plan));
            }
            return rowId;
          },assertReplyOwner,terminalLifetime.signal);
          const rowId = applyGoal ? await runtime().withPlanSnapshot(input.chatJid, () => readLegacyPlan(root, input.chatJid), assertGoal,
            plan => publish(coreGoal.summarizeGoalPlan(parsePlanMarkdown(plan.markdown).plan))) : await publish();
          codexServices?.releaseTurn(result.runId);
          if (rowId === null) return;
          if (rowId !== "superseded-goal") {
            processControls!.onMessagePublished(primary,rowId,result.answer?.processExit);
            const interaction=getMessageByRowId(input.chatJid,rowId);
            if(interaction)terminalBroadcast?.("new_post",interaction as unknown as Record<string,unknown>);
          }
          if (!result.answer?.processExit && readGoalState(input.chatJid)) {
            wakeGoalFollowupsSafely(input.chatJid); notifyGoal(input.chatJid, "runtime", "settled");
          }
        },
    onExecutionSettled(workId) { codexServices?.releaseTurn(workId); assert(); },
    async onOperationSettled(operationId, processExit) {
      codexServices?.releaseTurn(operationId);
      assert();
      if (processExit || processControls!.ownsOperation(operationId)) {
        publishTerminal(operationId);
        processControls!.onOperationSettled(operationId, processExit);
        return; // No Goal or queue continuation after a committed exit receipt.
      }
      publishTerminal(operationId);
      const row = root.query("SELECT chat_jid FROM service_effect_s01_operations WHERE operation_id=?").get(operationId) as { chat_jid: string } | null;
      if (row) {
        if (readGoalState(row.chat_jid)) { wakeGoalFollowupsSafely(row.chat_jid); notifyGoal(row.chat_jid, "runtime", "settled"); }
        drainPending(row.chat_jid);
      }
    },
    async onRuntime(value) { captureRuntime = value; await features!.attach(); },
        prepareInputText: goalInput, prepareTerminalEffect: goalSettlement,
        readExecutionPolicy: commandPolicy.read,
        setExecutionPolicy: commandPolicy.set,
        prepareInterruptedScheduledHarness: identity => runtime().captureInterruptedScheduledHarness(identity),
        requestProcessExit: reason => processControls!.requestCommandExit(reason),
        dispatchHostCommand: async (chat, text) => {
          if (regrets && /^\/regrets(?:\s|$)/.test(text.trim())) { await regretsCommand(chat); return { status: "success", message: "Regrets input queued" }; }
          if (/^\/goal(?:\s|$)/.test(text.trim())) {
            const args = text.trim().replace(/^\/goal(?:\s+|$)/i, "").trim().toLowerCase();
            const result = await goalCommand(chat, text);
            if (!["", "help", "?", "commands", "status", "edit"].includes(args)) { wakeGoalFollowupsSafely(chat); notifyGoal(chat, "command", "update"); }
            return result;
          }
          return { status: "error", message: "Unknown host command" };
        },
    observeSidePrompt(sourceId, observer) {
      assert();
      if (sideObservers.has(sourceId)) throw Error("Side prompt observer already registered");
      sideObservers.set(sourceId, observer);
      return () => { if (sideObservers.get(sourceId) === observer) sideObservers.delete(sourceId); };
    },
    manifest: mapping.bindings.map(({ chatJid, branchId, conversationId }) => ({ chatJid, branchId, conversationId: conversationId as ConversationId })),
    sessions: new Map(mapping.bindings.map(binding => [binding.chatJid, binding.sessionId])),
    resolveScheduledModel(label) {
      const slash = label.indexOf("/");
      const choice = { provider: label.slice(0, slash), id: label.slice(slash + 1) };
      check(choice, lifetime.signal);
      const physical = host.modelRuntime.getPhysicalModel(choice.provider, choice.id)!;
      if (!Number.isFinite(physical.contextWindow) || physical.contextWindow <= 0 ||
        !Number.isFinite(physical.maxTokens) || physical.maxTokens < 0) throw Error("Model context unavailable");
      return { provider: choice.provider, modelId: choice.id };
    },
    historicalBindings: true,
    publishForkBinding: offlineMaintenance ? undefined : async (tx, binding) => {
      const inherited = (await tx.doc(AgentDoc, binding.conversationId)).model;
      const choices = selectableSessionModels();
      const permitted = choices.find(model => model.provider === inherited?.provider && model.id === inherited.modelId);
      const model = permitted ?? newSessionDefault(choices);
      if (!permitted) await configure(tx, binding.conversationId, { model: model ? { provider: model.provider, modelId: model.id } : null,
        thinkingLevel: model ? defaultThinking(model) : null });
      const created = await publishApplicationBinding(tx, mapping.domain, binding.chatJid, binding.branchId, binding.conversationId, null, true);
      if (model) assertNewSessionModel(model);
      return created;
    },
    createConversation: offlineMaintenance ? undefined : (tx, chat, branchId) => publishNewRoot(tx, mapping.domain, chat, branchId),
    runtime: { onStorageFailure: notifyStorageFailure, incarnation: mapping.domain, sessionId: mapping.domain, now: () => new Date().toISOString(), harnessOptions,
      codemodeExecute: tools.find(tool => tool.name === "codemode")!.execute } }, context);
  if(!offlineMaintenance){
    const handler=createMcpSettingsHandler(features!,root,()=>{assertAdmission();assertCoreDelegate();});
    if(registerExtensionRoute('/agent/settings/mcp',handler,'core:outbound-mcp')==='rejected')throw Error('MCP settings route unavailable');
    {
      const service=features!,attachments=createMcpAppLiveAttachments(),consent=createMcpAppConsentChallenges();
      const openApp=createMcpAppOpenHandler({workspaceId:service.workspaceId,assertOwner(){assertAdmission();assertCoreDelegate();},
        resolveActiveTarget(chatJid){
          const target=bundle.sessionTargets.list().find(item=>item.chatJid===chatJid);
          if(!target||!root.query('SELECT 1 FROM chat_branches WHERE chat_jid=? AND branch_id=? AND archived_at IS NULL').get(chatJid,target.branchId))return;
          return {chatJid,branchId:target.branchId,conversationId:target.conversationId,incarnation:target.domain};
        },
        readTurn:(target,answerId)=>runtime().readTurnEntries(target,answerId),
        async live(target,callId,handle,request,check,view,ownerId){
          const route=classicMcpAppOrigins(request);
          if(!route)return;
          const assertSource=()=>{check();const current=classicMcpAppOrigins(request);
            if(current?.hostOrigin!==route.hostOrigin||current.sandboxOrigin!==route.sandboxOrigin)throw Error('MCP App sandbox pairing changed');};
          const host=runtime(),conversationId=target.conversationId as ConversationId;
          const scope=JSON.stringify([ownerId,target.chatJid,target.incarnation,target.branchId,conversationId,callId,route.hostOrigin,route.sandboxOrigin]);
          if(view!==null){
            const attached=attachments.read(scope,view);
            if(!attached)return;
            const enforce=()=>{
              assertSource();
              if(!attachments.read(scope,view)||service.mcp.checkApp(attached.binding,request.signal,assertSource)!==attached.generation)
                throw Error('MCP App live attachment expired');
            };
            return await readLiveMcpAppOutcome(host.coreExtensionHarness(),attached.target,attached.binding,withAbortSignal(request.signal,context),enforce);
          }
          const authority={harness:host.coreExtensionHarness(),conversationId,parentCallId:callId,signal:request.signal,context,assertSource,
            async authoriseParent(task:LiveMcpAppTask){
              assertSource();
              const capture=await host.captureToolSource(task.conversationId,task.parentTaskId,task.parentCallId);
              if(!capture.native||capture.delegateModel||!capture.inputs.length)throw Error('MCP App source is unavailable');
              return ()=>{assertSource();host.assertCapturedSourceCurrent(capture.inputs);};
            },captureRunningApp:service.mcp.captureRunningApp};
          if(handle===null)return {live_apps:await listRunningMcpApps({...authority,listRunningApps:service.mcp.listRunningApps})};
          const app=await openSelectedRunningMcpApp({...authority,handle,selectRunningApp:service.mcp.selectRunningApp,readApp:service.mcp.readApp});
          assertSource();
          if(!app)return;
          const liveView=attachments.issue(scope,app.attachment);
          return liveView&&{sandboxOrigin:route.sandboxOrigin,generation:app.generation,html:app.resource.html,csp:app.resource.origins,arguments:app.arguments,live_view:liveView};
        },
        async open(target,ref,signal,check,request,validateOnly){
          const route=classicMcpAppOrigins(request);
          if(!route)return;
          const assertRoute=()=>{check();const current=classicMcpAppOrigins(request);
            if(current?.hostOrigin!==route.hostOrigin||current.sandboxOrigin!==route.sandboxOrigin)throw Error("MCP App sandbox pairing changed");};
          const authority={harness:runtime().coreExtensionHarness(),
            source:{...ref,entryId:ref.entryId as import('@earendil-works/pi-durable').EntryId,
              parentTaskId:ref.parentTaskId as import('@earendil-works/pi-durable').TaskId,taskId:ref.taskId as import('@earendil-works/pi-durable').TaskId,
              conversationId:target.conversationId as ConversationId},context,signal,assertSource:assertRoute};
          if(validateOnly){
            const generation=await checkCommittedMcpApp({...authority,checkApp:service.mcp.checkApp});
            assertRoute();
            return generation?{sandboxOrigin:route.sandboxOrigin,generation}:undefined;
          }
          const app=await openCommittedMcpApp({...authority,readApp:service.mcp.readApp});
          assertRoute();
          return app&&{sandboxOrigin:route.sandboxOrigin,generation:app.generation,html:app.resource.html,csp:app.resource.origins,arguments:app.arguments,result:app.result};
        },
        async operation(target,identity,input,signal,check,request,ownerId){
          const route=classicMcpAppOrigins(request);
          if(!route)return;
          const assertSource=()=>{check();const current=classicMcpAppOrigins(request);
            if(current?.hostOrigin!==route.hostOrigin||current.sandboxOrigin!==route.sandboxOrigin)throw Error('MCP App sandbox pairing changed');};
          const host=runtime(),harness=host.coreExtensionHarness(),conversationId=target.conversationId as ConversationId;
          let binding:import('./mcp/app-receipt.ts').AppBinding, generation:string, attachment:string, document:string;
          const liveScope=identity.kind==='live'?JSON.stringify([ownerId,target.chatJid,target.incarnation,target.branchId,conversationId,
            identity.callId,route.hostOrigin,route.sandboxOrigin]):undefined;
          if(identity.kind==='live'){
            const attached=liveScope&&attachments.read(liveScope,identity.view);
            if(!attached)return;
            binding=attached.binding;generation=attached.generation;attachment=identity.view;document=identity.callId;
          }else{
            const source={...identity.reference,entryId:identity.reference.entryId as import('@earendil-works/pi-durable').EntryId,
              parentTaskId:identity.reference.parentTaskId as import('@earendil-works/pi-durable').TaskId,
              taskId:identity.reference.taskId as import('@earendil-works/pi-durable').TaskId,conversationId};
            const committed=await readCommittedMcpApp(harness,source,withAbortSignal(signal,context),assertSource);
            if(!committed)return;
            binding=committed.binding;attachment=`${identity.reference.parentTaskId}:${identity.reference.taskId}:${identity.reference.entryId}`;
            document=identity.reference.key;generation=service.mcp.checkApp(binding,signal,assertSource);
          }
          const scope={owner:ownerId,workspace:service.workspaceId,chat:target.chatJid,branch:target.branchId,
            scopeEpoch:target.incarnation,origin:route.hostOrigin,sandbox:route.sandboxOrigin,attachment,document,
            connection:binding.connectionId,generation};
          const capture=(operation:import('./mcp/app-wire-grant.ts').McpAppWireOperation)=>service.mcp.appOperation(binding,operation,signal,assertSource);
          const common={harness,conversationId,context:withAbortSignal(signal,context),scope,consent,capture};
          if(input.phase==='discard'){discardMcpAppOperation({...common,challenge:input.challenge});return {discarded:true};}
          if(input.phase==='approve')return approveMcpAppOperation({...common,challenge:input.challenge});
          return issueMcpAppOperation({...common,packet:input.packet});
        }});
      const registerAppRoute=(path:string,label:string)=>registerExtensionRoute(path,(request,currentPath)=>{
        if(currentPath!==path)return null;
        if(!classicMcpAppOrigins(request))return new Response('Not found',{status:404,headers:{'X-Mcp-App-Reason':'pairing-unavailable'}});
        return openApp(request,currentPath).then(result=>result ?? new Response('Not found',{status:404,headers:{'X-Mcp-App-Reason':'handler-unavailable'}}));
      },label);
      if(registerAppRoute('/agent/mcp-app/open','core:mcp-app')==='rejected'||
          registerAppRoute('/agent/mcp-app/operation','core:mcp-app-operation')==='rejected')throw Error('MCP App preview route unavailable');
    }

  }
  if (remotePeer) {
    const native = await importPreparedAddonModule<Record<string, any>>(remotePeer.source, join(remotePeer.source.packageDir, "native.ts"));
    assertRemote();
    const canonical = (target: any) => {
      assertRemote();
      const row = root.query("SELECT agent_name FROM chat_branches WHERE chat_jid=? AND branch_id=? AND archived_at IS NULL").get(target.chatJid, target.branchId) as { agent_name: string } | null;
      if (!row?.agent_name) throw Error("Canonical peer target unavailable");
      return { ...target, agentName: row.agent_name };
    };
    remotePorts = await native.bindNativeRemotePeer({ ...remotePeerOptions, dataDir: join(DATA_DIR, "addons", "remote-peer"),
      nativeRootServiceOwner: { assertCurrent() { assert(); remotePeer.assertCurrent(); if (readAccessConfig().mode !== "single-user") throw Error("Remote Peer policy revoked"); } },
      bundle: { sessionTargets: { list: () => bundle.sessionTargets.list().map(canonical), resolve: (target: any) => canonical(bundle.sessionTargets.resolve(target)) },
        admitApplicationInput: (input: any) => { assertAdmission(); return bundle.admitApplicationInput(input); },
        steerApplicationInput: (input: any) => { assertAdmission(); return bundle.steerApplicationInput(input); } },
      scopedRoot: <T>(assertCurrent: () => void, body: () => T) => {
        assertCurrent(); const result = body();
        if (result instanceof Promise) return result.then(value => { assertCurrent(); return value; }) as T;
        assertCurrent(); return result;
      },
      registerChatTransport,
    });
    for (const action of ["config", "dashboard"] as const) {
      const handlers = action === "config" ? { get: () => remotePorts.config.get(), set: (input: any) => remotePorts.config.set(input) }
        : { get: () => remotePorts.authority.application("dashboard.get", () => remotePorts.service.dashboard(remotePorts.localContext())),
            set: (input: any) => remotePorts.authority.application("dashboard.set", () => remotePorts.dashboard({ chatJid: "", cwd: WORKSPACE_DIR, assertCurrent: assertRemote }, input)) };
      const registration = registerOwnedAddonConfigApi("remote-peer", action, handlers, remotePeer.source.packageDir);
      remoteDisposers.push(registration.dispose);
    }
    remoteDisposers.push(registerChatTransport(remotePorts.chatTransport));
    if (!offlineMaintenance) await remotePorts.start();
  }
  const delegateSettings = createDelegateSettings({ assertCurrent: assertCoreDelegate, defaultModel: () => { const model = selected ?? selectDefaultModel(); return model ? `${model.provider}/${model.id}` : null; }, models: delegateModels });
  for (const [action, handlers] of [["config", { get: () => delegateSettings.get(), set: (patch: unknown) => delegateSettings.set(patch) }],
    ["models", { get: () => delegateSettings.models(), set: () => delegateSettings.models() }]] as const) {
    const registration = registerOwnedAddonConfigApi("delegate", action, handlers, "core:delegate");
    resourceDisposers.push(registration.dispose);
  }
  if (regrets) {
    const settings = createHostRegretsSettings(regretsAddon, async () => {
      assertRegrets(); const target = bundle.sessionTargets.list()[0];
      if (!target) throw Error("Regrets application configuration unavailable");
      return regretsPorts(target.chatJid, assertRegrets, configWrite, { getAvailable: available });
    });
    registerAddonConfigApi("late-night-regrets", "config", { get: () => settings.getConfig(), set: patch => settings.setConfig(patch) }, regrets.source.packageDir);
    registerAddonConfigApi("late-night-regrets", "models", { get: () => settings.getModels() }, regrets.source.packageDir);
  }
  {
    const config = createHostGoalConfig(coreGoal, { assertAdmission: goalAdmission, admit: input => bundle.admitHostFollowup(input) });
    const chatFrom = (payload: unknown, request: Request) => {
      const body = payload && typeof payload === "object" ? payload as Record<string, unknown> : {};
      const chat = new URL(request.url).searchParams.get("chat_jid") || body.chat_jid;
      if (typeof chat !== "string" || !chat.trim()) throw Error("Explicit Goal Settings chat required");
      return chat.trim();
    };
    const registration = registerOwnedAddonConfigApi("goal", "goal", {
      get(payload, request) { return config.get(chatFrom(payload, request)); },
      async set(payload, request) {
        const chat = chatFrom(payload, request);
        const result = await config.set(chat, payload && typeof payload === "object" ? payload as Record<string, unknown> : {});
        wakeGoalFollowupsSafely(chat); notifyGoal(chat, "api", "update");
        return result;
      },
    }, "core:goal");
    resourceDisposers.push(registration.dispose);
  }
  if (!offlineMaintenance) await bundle.retryRecoveredWork();
  const dispatchDreamOperation=async(request:NativeDreamRequest):Promise<AgentOutput>=>{
    const signal=request.signal??new AbortController().signal;signal.throwIfAborted();
    assertAdmission();const checkInvocation=request.assertCurrent.bind(request);checkInvocation();
    const invocation=Object.freeze({invocationId:request.invocationId,chatJid:request.chatJid,mode:request.mode,days:request.days,model:request.model,timeoutMs:request.timeoutMs,acceptedAt:request.acceptedAt});
    if(!/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(invocation.invocationId)||!invocation.chatJid||!['manual','auto'].includes(invocation.mode)||!Number.isSafeInteger(invocation.days)||invocation.days<1||!Number.isSafeInteger(invocation.timeoutMs)||invocation.timeoutMs<1)throw Error('Invalid Dream invocation');
    const label=invocation.model?.trim();
    const choices=label ? available().filter(model=>model.provider+'/'+model.id===label||model.id===label) : [requireDefaultModel()];
    if(choices.length!==1)throw Error('Exact approved Dream model required');const choice=choices[0]!;check(choice,lifetime.signal);
    const physical=host.modelRuntime.getPhysicalModel(choice.provider,choice.id)!;
    const allowedTools=['read','edit','write','grep','find','ls','messages','search_workspace'];
    if(allowedTools.some(name=>![...tools,...dreamTools].some(tool=>tool.name===name)))throw Error('Full native Dream tool set unavailable');
    const acceptedAt=invocation.acceptedAt;if(!Number.isFinite(Date.parse(acceptedAt))||new Date(acceptedAt).toISOString()!==acceptedAt||Date.parse(acceptedAt)>Date.now())throw Error('Original Dream admission time required');
    const invocationId=invocation.invocationId;
    const payload=createNativeBackgroundPayload({origin:{kind:'dream',invocationId,chatJid:invocation.chatJid,mode:invocation.mode},workId:'background:dream:'+invocationId,parentWorkId:null,
      model:{provider:physical.provider,modelId:physical.id,api:physical.api},allowedTools,maxToolCalls:null,acceptedAt,expiresAt:new Date(Date.parse(acceptedAt)+invocation.timeoutMs).toISOString(),prompt:buildDreamPrompt(invocation),instructions:instructionsFor()});
    const identity=nativeBackgroundIdentity(payload.policy);checkInvocation();assertNativeBackgroundDeadline(payload.policy,Date.now());
    if(dreamOwners.has(payload.policy.sourceId))throw Error('Dream invocation already has a live owner');
    dreamOwners.set(payload.policy.sourceId,{payload,assertCurrent:checkInvocation});
    try{
      assertDreamCurrent(payload);const result=await bundle.dispatchDreamPayload(payload,signal);checkInvocation();
      if(result.status==='success'&&codex&&result.result){
        try {
          result.result=await renderCodexAnswer(root,WORKSPACE_DIR,identity.chatJid,payload.policy.sourceId,result.result,()=>{assert();checkInvocation();});
        } catch (error) {
          assert();checkInvocation();
          log.warn('Dream SDK result retained without optional artifact projection',{operation:'durable_dream.artifact_projection_failed',err:error});
        }
      }
      return result;
    }
    finally{codexServices?.releaseTurn(payload.policy.sourceId);dreamOwners.delete(payload.policy.sourceId);}
  };
  let closing: Promise<void> | undefined;
  const releaseAddonDiscovery = bindInstalledAddonDiscovery(
    (dir, executable) => addonDiscovery.check(dir, executable) || installedExtensions.check(dir, executable),
    (dir, executable) => addonDiscovery.check(dir, executable) ? addonDiscovery.resolve(dir, executable) : installedExtensions.resolve(dir, executable),
  );
  resourceDisposers.push(releaseAddonDiscovery);
  const backend: RuntimeBackend = { storageFailure, sessionOptions: offlineMaintenance ? { getDurableSession(chat) {
      const position = bundle.sessionOptions.getDurableSession?.(chat);
      return position && { ...position, compact: async () => { throw Error("Offline maintenance cannot admit compaction"); } };
    },
    dispatchDreamOperation:async()=>{throw Error('Offline maintenance cannot execute Dream');},
    dispatchScheduledAgent: async () => { throw Error("Offline maintenance cannot admit conversations"); }, dispatchSidePrompt: async () => { throw Error("Offline maintenance cannot admit conversations"); },
    dispatchHostCommand: async () => { throw Error("Offline maintenance cannot admit conversations"); } } : {...bundle.sessionOptions,dispatchDreamOperation},
    bind(options) {
      assertAdmission(); nativeQueue=options.queue; // Resource-idle check for process controls only.
      return Object.freeze({ ...bundle.bind(options), inspectAddonInstall(name: string, version?: string, directory?: string, compatibleVersions?: string, installed?: boolean) {
        const result = inspectAddonInstall(name, version, directory, compatibleVersions);
        if (!installed || !directory || result.problem) return result;
        return { ...result, ...(addonDiscovery.check(directory) ? { active: true } : installedExtensions.status(directory)) };
      },
        handlePlanRequest(request: Request, chat: string, check: () => void) {
          assertAdmission(); return runtime().handlePlanRequest(request, chat, check, () => readLegacyPlan(root, chat),
            (plan, action) => notifyPlan(plan, "api", action));
        }, resumeNativeInputs(chatJid?: string) {
        assertAdmission();
        const targets = bundle.sessionTargets.list().filter(target => !chatJid || chatJid === "all" || target.chatJid === chatJid);
        if (chatJid && chatJid !== "all" && targets.length === 0) throw Error("Unbound native input target");
        for (const target of targets) drainPending(target.chatJid);
      } });
    },
    attachChannel(channel, origin) {
      assertAdmission();
      assert(); lifetime.signal.throwIfAborted();
      if (widgetPublisher) throw Error("Widget channel already attached");
      const broadcast = channel.broadcastEvent.bind(channel);
      terminalBroadcast = broadcast;
      for (const operationId of pendingTerminalEvents) publishTerminal(operationId);
      bundle.bindInputProjection({ pendingLinkPreviews: new Set<number>(), broadcastEvent: (event, data) => broadcast(event, data as Record<string, unknown>) });
      liveChannel = channel;
      for (const target of bundle.sessionTargets.list()) ensureLiveWatch(target.chatJid);
      workspaceFileOpener = channel.requestWorkspaceFileOpen?.bind(channel);
      managedBrowser = channel.currentManagedBrowser?.bind(channel);
      widgetPublisher = (chatJid, key, content, options) => {
        assert(); lifetime.signal.throwIfAborted();
        broadcast("extension_ui_widget", { chat_jid: chatJid, key, content, options });
      };
      autoresearchHost?.attach();
      for (const target of bundle.sessionTargets.list()) drainPending(target.chatJid,true,origin === "cold-start");
    },
    stop() {
      autoresearchHost?.dispose();
      stopLiveViews();
      bundle.bindInputProjection(undefined);
      terminalBroadcast = undefined; pendingTerminalEvents.clear(); publishedTerminalEvents.clear();
      widgetPublisher = undefined; workspaceFileOpener = undefined; managedBrowser = undefined;
      // Stop producers/observers, not execution dependencies. Aborting the model
      // bridge while the SDK can still commit would manufacture model_error and
      // consume the accepted input instead of preserving its request checkpoint.
      bundle.stop();
    }, close() {
      return closing ??= (async () => {
      autoresearchHost?.dispose();
      bundle.bindInputProjection(undefined);
      widgetPublisher = undefined; workspaceFileOpener = undefined; managedBrowser = undefined;
      bundle.stop();
      // Finish/stop display handshakes while their SDK reader still exists.
      // Admission is already sealed; neither watch nor delivery may restart it.
      await closeLiveViews();
      // Public SDK close seals scheduling and joins invocations without writing
      // cancellation outcomes. Keep tool/provider dependencies alive until then.
      // If close is uncertain or held maintenance cannot join, retain them and
      // ownership; the operator's process-wide backstop still bounds shutdown.
      await bundle.close();
      await Promise.allSettled([...usageReports]);
      stopRuntimeLatency();
      const producerResults = await Promise.allSettled([closeRemote(), closeCodex(), features?.close(), observability?.addon.shutdownObservabilityRuntime()]);
      terminalLifetime.abort(); lifetime.abort(); installedExtensions.close(); closeResources(); releaseAdminKv?.(); closeInfrastructure(); releaseReviewSource?.(); releaseObservabilityConfiguration?.();
      const results = [...producerResults, ...await Promise.allSettled([closeSandbox(), drawioHost?.close()])];
      const failures: unknown[] = results.filter((result): result is PromiseRejectedResult => result.status === "rejected").map(result => result.reason);
      if (failures.length) throw new AggregateError(failures, "Native tool cleanup uncertain");
      })();
    } };
  closeForProcessControl = () => backend.close();
  return backend;
  } catch (error) {
    // A post-construction failure still owns a live SDK scheduler/storage graph.
    // Join it before invalidating execution dependencies or releasing ownership.
    if (typeof bundle !== 'undefined') {
      try { bundle.stop(); await bundle.close(); }
      catch (cleanup) { throw new RuntimeStartupCleanupError([error, cleanup], 'Application startup cleanup uncertain'); }
    }
    const cleanupFailures: unknown[] = [];
    try { await features?.close(); } catch (cleanup) { cleanupFailures.push(cleanup); }
    for (const release of [() => terminalLifetime.abort(), () => lifetime.abort(), installedExtensions.close, autoresearchHost?.dispose, closeResources, releaseAdminKv,
      closeInfrastructure, releaseReviewSource, stopRuntimeLatency, releaseObservabilityConfiguration]) {
      try { release?.(); } catch (cleanup) { cleanupFailures.push(cleanup); }
    }
    try { await observability?.addon.shutdownObservabilityRuntime(); } catch (cleanup) { cleanupFailures.push(cleanup); }
    try { await closeRemote(); } catch (cleanup) { cleanupFailures.push(cleanup); }
    try { await closeCodex(); } catch (cleanup) { cleanupFailures.push(cleanup); }
    try { await closeSandbox(); } catch (cleanup) { cleanupFailures.push(cleanup); }
    try { await drawioHost?.close(); } catch (cleanup) { cleanupFailures.push(cleanup); }
    if (cleanupFailures.length) throw new RuntimeStartupCleanupError([error, ...cleanupFailures], "Native tool preparation cleanup uncertain");
    // Inner cleanup uncertainty cannot be repaired by disposing outer tools.
    if (error instanceof RuntimeStartupCleanupError) throw error;
    // Certify only after every partial SDK/tool/ownership resource has closed.
    // This permits another preparation, never replay of an existing invocation.
    throw new RuntimePreparationError(error, isSqliteContention(error) || (error instanceof HostEffectError && error.retryableStorage));
  }
}
