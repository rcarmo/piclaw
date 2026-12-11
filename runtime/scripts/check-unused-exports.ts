#!/usr/bin/env bun

import { spawnSync } from "bun";
import { lstatSync, realpathSync } from "node:fs";
import { createRequire } from "node:module";
import { join, posix, relative } from "node:path";
import { fileURLToPath } from "node:url";

/** Normalized unused-export policy entries with explicit retention reasons. Keep entries line-number free. */
const ALLOWED_UNUSED_EXPORTS = new Map<string, string>([
  ["src/addons/addon-api-health.ts - resetAddonApiHealthForTests", "test-only API for focused addons/addon-api-health.ts regression harnesses"],
  ["src/addons/runtime-contributions.ts - resetAddonRuntimeContributionsForTests", "test-only API for focused addons/runtime-contributions.ts regression harnesses"],
  ["src/addons/core-compatibility.ts - checkAddonCoreCompatibility", "declared-range admission consumed by the separately typechecked native engine (host-extension-catalog)"],
  ["src/addons/core-compatibility.ts - readDeclaredCompatibleVersions", "manifest declaration reader consumed by the separately typechecked native engine (host-extension-catalog)"],
  ["src/addons/core-compatibility.ts - setCoreVersionForTests", "test-only API for focused addons/core-compatibility.ts regression harnesses"],
  ["src/addons/external-routes.ts - getRegisteredExternalAddonRoutes", "external add-on route diagnostics surface retained for startup/security tests and future operator status"],
  ["src/addons/external-routes.ts - isExternalAddonRouteRegistryFrozen", "test/debug API for startup-only external add-on route registration lifecycle"],
  ["src/agent-control/handlers/control.ts - setKillTrackedProcessesForRestartForTests", "test-only API for focused agent-control/handlers/control.ts regression harnesses"],
  ["src/agent-memory/daily-notes.ts - DAILY_NOTES_DIR", "Dream daily-notes directory contract retained for memory maintenance"],
  ["src/agent-pool.ts - TurnOutput", "AgentPool public type export retained for runtime composition imports"],
  ["src/agent-pool/automatic-recovery.ts - DEFAULT_AUTOMATIC_RECOVERY_CONFIG", "recovery policy fixture retained for focused automatic-recovery regression tests"],
  ["src/core/domain-config.ts - boolField", "domain-config framework constructor retained for #752+ domain migration tranches"],
  ["src/core/domain-config.ts - clearDomainConfigRegistryForTests", "test-only API for focused core/domain-config.ts regression harnesses"],
  ["src/core/domain-config.ts - getRegisteredDomainConfigSchemas", "domain-config schema inspection retained for future settings surfaces and tests"],
  ["src/core/domain-config.ts - integerField", "domain-config framework constructor retained for #752+ domain migration tranches"],
  ["src/core/domain-config.ts - migrateDomainConfig", "domain-config migration API retained for #752+ domain migration tranches"],
  ["src/core/domain-config.ts - registerDomainConfig", "domain-config registration API retained for #752+ domain migration tranches"],
  ["src/core/domain-config.ts - resetDomainConfigWarningsForTests", "test-only API for focused core/domain-config.ts compatibility-warning regression harnesses"],
  ["src/core/domain-config.ts - stringField", "domain-config framework constructor retained for #752+ domain migration tranches"],
  ["src/agent-pool/compaction.ts - scheduleIdleAutoCompaction", "agent-pool compaction scheduling helper retained for runtime compatibility"],
  ["src/agent-pool/compaction.ts - setCompactionSettlementGraceForTests", "test-only API for bounded compaction settlement and generation-race coverage"],
  ["src/agent-pool/llm-context-normalizer.ts - normalizeAgentMessages", "LLM context normalizer helper retained for extension and provider-boundary compatibility"],
  ["src/agent-pool/provider-usage.ts - clearProviderUsageCache", "provider usage cache/control surface retained for status tools and tests"],
  ["src/agent-pool/provider-usage.ts - getProviderUsage", "provider usage cache/control surface retained for status tools and tests"],
  ["src/channels/web/handlers/addon-config-api.ts - resetAddonConfigApiRegistryForTests", "test-only API for focused channels/web/handlers/addon-config-api.ts regression harnesses"],
  ["src/channels/web/handlers/addons.ts - setAddonInstallTestHooksForTests", "test-only API for focused channels/web/handlers/addons.ts regression harnesses"],
  ["src/channels/web/http/client.ts - firstHeaderValue", "web HTTP client helper retained for route tests and future header parsing reuse"],
  ["src/channels/web/http/extension-routes.ts - clearExtensionRoutes", "extension route registry test/debug API retained for web extension route tests"],
  ["src/channels/web/http/extension-routes.ts - isExtensionRouteRegistryFrozen", "extension route registry test/debug API retained for web extension route tests"],
  ["src/channels/web/http/rate-limit.ts - resetRateLimiterStateForTests", "test-only API for focused channels/web/http/rate-limit.ts regression harnesses"],
  ["src/channels/web/ui-context.ts - bindSessionUiContext", "web UI context binder retained for web channel UI wiring compatibility"],
  // The private engine is a separate TypeScript project; ts-prune cannot see its imports.
  ...["DefaultResourceLoader", "SettingsManager", "createBashTool", "createReadToolDefinition", "createWriteToolDefinition", "createEditToolDefinition", "createLsToolDefinition", "createFindToolDefinition", "buildSessionContext", "convertToLlm", "sessionEntryToContextMessages", "BashToolOptions", "ExtensionContext", "LoadExtensionsResult", "ModelRuntime", "RegisteredCommand", "SessionEntry", "ToolDefinition", "AssistantMessage", "Api", "Model", "McpClient"].map(name => [
    `src/durable-legacy-sdk.ts - ${name}`, "actual host SDK binding consumed by the separately typechecked native engine",
  ] as [string, string]),
  ["src/db.ts - KvEntry", "public database barrel contract retained for runtime modules, add-ons, and tests importing ./db.js"],
  ["src/dream.ts - DREAM_TASK_CRON", "Dream scheduler compatibility export retained for fresh-process configuration tests"],
  ["src/db.ts - KvQueryOptions", "public database barrel contract retained for runtime modules, add-ons, and tests importing ./db.js"],
  ["src/db.ts - KvScope", "public database barrel contract retained for runtime modules, add-ons, and tests importing ./db.js"],
  ["src/db.ts - LinkPreviewImageCacheRecord", "public database barrel contract retained for runtime modules, add-ons, and tests importing ./db.js"],
  ["src/db.ts - endChatRunWithError", "public database barrel contract retained for runtime modules, add-ons, and tests importing ./db.js"],
  ["src/db.ts - getTaskRunLogs", "public database barrel contract retained for runtime modules, add-ons, and tests importing ./db.js"],
  ["src/db.ts - hasAgentRepliesAfter", "public database barrel contract retained for runtime modules, add-ons, and tests importing ./db.js"],
  ["src/db.ts - listSshConfigs", "public database barrel contract retained for runtime modules, add-ons, and tests importing ./db.js"],
  ["src/db.ts - previewPermanentDeleteArchivedBranch", "public database barrel contract retained for runtime modules, add-ons, and tests importing ./db.js"],
  ["src/db/media-compression.ts - isCompressed", "media compression helper retained for media storage and migration compatibility tests"],
  ["src/db/messages.ts - getMessageAnnotations", "database submodule API retained for messages.ts low-level runtime consumers"],
  ["src/db/messages.ts - getThinkingContent", "database submodule API retained for messages.ts low-level runtime consumers"],
  ["src/db/remote-interop.ts - countRemoteRequests", "remote interop persistence contract retained for pairing and remote-request workflows"],
  ["src/db/remote-interop.ts - createOutboundPairRequest", "remote interop persistence contract retained for pairing and remote-request workflows"],
  ["src/db/remote-interop.ts - getAllRemoteRequests", "remote interop persistence contract retained for pairing and remote-request workflows"],
  ["src/db/remote-interop.ts - getPairRequestById", "remote interop persistence contract retained for pairing and remote-request workflows"],
  ["src/db/remote-interop.ts - getPendingOutboundPairRequest", "remote interop persistence contract retained for pairing and remote-request workflows"],
  ["src/db/remote-interop.ts - getPendingPairRequests", "remote interop persistence contract retained for pairing and remote-request workflows"],
  ["src/db/remote-interop.ts - getPendingRemoteRequests", "remote interop persistence contract retained for pairing and remote-request workflows"],
  ["src/db/router-state.ts - deleteRouterState", "router state helper retained for runtime state maintenance compatibility"],
  ["src/extension-kv-registry.ts - getExtensionKvStore", "extension KV store factory retained for add-on dynamic KV consumers"],
  ["src/extensions/azure-openai-api.ts - applySessionCorrelationHeaders", "extension entrypoint/runtime-discovered API for azure-openai-api.ts packaged integration consumers"],
  ["src/extensions/azure-openai-api.ts - applyToolCallLimit", "extension entrypoint/runtime-discovered API for azure-openai-api.ts packaged integration consumers"],
  ["src/extensions/azure-openai-api.ts - buildBaseOptions", "extension entrypoint/runtime-discovered API for azure-openai-api.ts packaged integration consumers"],
  ["src/extensions/azure-openai-api.ts - clampReasoning", "extension entrypoint/runtime-discovered API for azure-openai-api.ts packaged integration consumers"],
  ["src/extensions/azure-openai-api.ts - resolveCacheSessionId", "extension entrypoint/runtime-discovered API for azure-openai-api.ts packaged integration consumers"],
  ["src/extensions/bun-runner.ts - bunRunner", "extension entrypoint/runtime-discovered API for bun-runner.ts packaged integration consumers"],
  ["src/extensions/chat-transport-registry.ts - resetChatTransportRegistryForTests", "test-only API for focused chat transport registry lifecycle coverage"],
  ["src/extensions/context-mode-api.ts - buildPreview", "context-mode compatibility bridge consumed by packaged context-mode extension imports"],
  ["src/extensions/context-mode-api.ts - createBatchExecTool", "context-mode compatibility bridge consumed by packaged context-mode extension imports"],
  ["src/extensions/context-mode-api.ts - createToolOutputSearchTool", "context-mode compatibility bridge consumed by packaged context-mode extension imports"],
  ["src/extensions/context-mode-api.ts - getToolResultCompactionEnabled", "context-mode compatibility bridge consumed by packaged context-mode extension imports"],
  ["src/extensions/context-mode-api.ts - getToolResultCompactionThresholdsByTool", "context-mode compatibility bridge consumed by packaged context-mode extension imports"],
  ["src/extensions/context-mode-api.ts - getToolResultCompactionTools", "context-mode compatibility bridge consumed by packaged context-mode extension imports"],
  ["src/extensions/context-mode-api.ts - getToolResultSemanticSummaryConfig", "context-mode compatibility bridge consumed by packaged context-mode extension imports"],
  ["src/extensions/context-mode-api.ts - readToolOutputFile", "context-mode compatibility bridge consumed by packaged context-mode extension imports"],
  ["src/extensions/context-mode-api.ts - saveToolOutput", "context-mode compatibility bridge consumed by packaged context-mode extension imports"],
  ["src/extensions/context-mode-api.ts - startToolOutputCleanup", "context-mode compatibility bridge consumed by packaged context-mode extension imports"],
  ["src/extensions/context-prune/batch-capture.ts - serializeBatchesForSummarizer", "extension entrypoint/runtime-discovered API for context-prune/batch-capture.ts packaged integration consumers"],
  ["src/extensions/github-copilot-dynamic-models.ts - setGitHubCopilotDynamicModelsFetchForTests", "test-only API for focused extensions/github-copilot-dynamic-models.ts regression harnesses"],
  ["src/extensions/index.ts - builtinExtensionFactories", "built-in extension registry consumed by session startup and extension-hook audits"],
  ["src/extensions/keychain-tools.ts - keychainTools", "extension entrypoint/runtime-discovered API for keychain-tools.ts packaged integration consumers"],
  ["src/extensions/model-execution-runtime.ts - __setRuntimeModelExecutorForTests", "test-only API for focused extensions/model-execution-runtime.ts regression harnesses"],
  ["src/extensions/model-execution-runtime.ts - getRuntimeModelExecutor", "runtime model-executor API used by context/smart-compaction integrations and focused tests"],
  ["src/extensions/smart-compaction/remote-compaction.ts - getLatestRemoteCompactionDetails", "data-only historical branch selector retained for explicit offline readers; no execution or replay"],
  ["src/extensions/smart-compaction/remote-compaction.ts - extractRemoteCompactionReadableCheckpoint", "data-only marked checkpoint decoder retained for historical readers; never exposes opaque provider state"],
  ["src/extensions/request-batch.ts - BatchedRequestItem", "request-batch compatibility API for packaged batch-request extension consumers"],
  ["src/extensions/request-batch.ts - RequestBatchControls", "request-batch compatibility API for packaged batch-request extension consumers"],
  ["src/extensions/request-batch.ts - appendOutputFileNote", "request-batch compatibility API for packaged batch-request extension consumers"],
  ["src/extensions/request-batch.ts - runRequestBatch", "request-batch compatibility API for packaged batch-request extension consumers"],
  ["src/extensions/request-batch.ts - writeRequestOutputFile", "request-batch compatibility API for packaged batch-request extension consumers"],
  ["src/extensions/session-status.ts - removeSession", "extension entrypoint/runtime-discovered API for session-status.ts packaged integration consumers"],
  ["src/extensions/ssh-core.ts - createSshCoreExtension", "extension entrypoint/runtime-discovered API for ssh-core.ts packaged integration consumers"],
  ["src/extensions/ssh-core.ts - setPersistentSshInterruptGraceMsForTests", "test-only API for focused extensions/ssh-core.ts regression harnesses"],
  ["src/extensions/ssh-core.ts - setPersistentSshSpawnForTests", "test-only API for focused extensions/ssh-core.ts regression harnesses"],
  ["src/extensions/ssh-core.ts - setSshConnectionResolverForTests", "test-only API for focused extensions/ssh-core.ts regression harnesses"],
  ["src/extensions/ssh.ts - sshTool", "extension entrypoint/runtime-discovered API for ssh.ts packaged integration consumers"],
  ["src/remote/identity.ts - exportPublicKey", "remote interop API retained for identity.ts pairing/signature/security workflows"],
  ["src/remote/identity.ts - resetInteropIdentityForTests", "test-only API for focused remote/identity.ts regression harnesses"],
  ["src/remote/service-security.ts - verifyCallbackProof", "remote interop API retained for service-security.ts pairing/signature/security workflows"],
  ["src/router.ts - escapeXml", "router XML escaping helper retained for channel formatting compatibility"],
  ["src/runtime/progress-watchdog-supervisor.ts - resetProgressWatchdogSupervisorForTests", "test-only API for focused runtime/progress-watchdog-supervisor.ts regression harnesses"],
  ["src/runtime/progress-watchdog-supervisor.ts - setProgressWatchdogMonitorSpawnForTests", "test-only API for focused runtime/progress-watchdog-supervisor.ts regression harnesses"],
  ["src/runtime/progress-watchdog-supervisor.ts - setProgressWatchdogSupervisorEnvironmentForTests", "test-only API for focused runtime/progress-watchdog-supervisor.ts regression harnesses"],
  ["src/runtime/progress-watchdog.ts - resetProgressWatchdogForTests", "test-only API for focused runtime/progress-watchdog.ts regression harnesses"],
  ["src/runtime/progress-watchdog.ts - setProgressWatchdogTerminationHook", "progress watchdog test/control hook retained for runtime watchdog tests"],
  ["src/runtime/progress-watchdog.ts - setProgressWatchdogTimeoutForTests", "test-only API for focused runtime/progress-watchdog.ts regression harnesses"],
  ["src/runtime/provider-bootstrap.ts - resetProviderBootstrapForTests", "test-only API for focused runtime/provider-bootstrap.ts regression harnesses"],
  ["src/runtime/provider-bootstrap.ts - setProviderBootstrapLoaderForTests", "test-only API for focused runtime/provider-bootstrap.ts regression harnesses"],
  ["src/secure/keychain-providers.ts - clearKeychainProviders", "keychain provider registry public API retained for dynamic keychain integrations"],
  ["src/secure/keychain-providers.ts - getRegisteredKeychainProviders", "keychain provider registry public API retained for dynamic keychain integrations"],
  ["src/secure/keychain-providers.ts - registerKeychainProvider", "keychain provider registry public API retained for dynamic keychain integrations"],
  ["src/secure/keychain-providers.ts - unregisterKeychainProvider", "keychain provider registry public API retained for dynamic keychain integrations"],
  ["src/secure/keychain.ts - isInjectableKeychainEnvName", "keychain test/injection helper retained for secure keychain tests and env injection"],
  ["src/secure/keychain.ts - setKeyMaterialProviderForTests", "test-only API for focused secure/keychain.ts regression harnesses"],
  ["src/secure/shell-secrets.ts - buildInjectedPosixCommand", "shell secret injection builder retained for shell/keychain integration tests"],
  ["src/secure/shell-secrets.ts - buildInjectedPowerShellCommand", "shell secret injection builder retained for shell/keychain integration tests"],
  ["src/task-scheduler.ts - getSchedulerMetrics", "scheduler metrics helpers retained for scheduler diagnostics and tests"],
  ["src/task-scheduler.ts - resetSchedulerMetricsForTests", "test-only API for focused task-scheduler.ts regression harnesses"],
  ["src/tools/tracked-bash.ts - createTrackedPowerShellOperations", "dynamic packaged Windows PowerShell extension imports this factory from runtime/extensions/platform/windows/powershell"],
  ["src/types.ts - ChatConfig", "shared runtime public type contract retained for channel adapters and add-on consumers"],
  ["src/types.ts - OnChatMetadata", "shared runtime public type contract retained for channel adapters and add-on consumers"],
  ["src/types.ts - OnInboundMessage", "shared runtime public type contract retained for channel adapters and add-on consumers"],
  ["src/types.ts - PortainerConfigClearResult", "shared runtime public type contract retained for channel adapters and add-on consumers"],
  ["src/types.ts - PortainerConfigSetResult", "shared runtime public type contract retained for channel adapters and add-on consumers"],
  ["src/types.ts - ProxmoxConfigClearResult", "shared runtime public type contract retained for channel adapters and add-on consumers"],
  ["src/types.ts - ProxmoxConfigSetResult", "shared runtime public type contract retained for channel adapters and add-on consumers"],
  ["src/utils/ids.ts - createId", "ID helper retained for runtime/test compatibility imports"],
  ["src/utils/process-tracker.ts - listTrackedProcesses", "process tracker diagnostics API retained for process lifecycle tests"],
  ["src/utils/secret-redaction.ts - redactSecrets", "durable-engine model-failure evidence redaction imports this helper outside src"],
  ["src/workspace-search.ts - setBackgroundWorkspaceIndexRefreshRequesterForTests", "test-only API for focused workspace-search.ts regression harnesses"],
]);

export function normalizeUnusedExportEntry(entry: string): string {
  const match = entry.match(/^(.*?):\d+\s+-\s+(.*)$/);
  if (!match) return entry;
  const [, filePath, exportName] = match;
  return `${filePath} - ${exportName}`;
}

const NORMALIZED_ALLOWED_UNUSED_EXPORTS = new Set(
  Array.from(ALLOWED_UNUSED_EXPORTS.keys(), (entry) => normalizeUnusedExportEntry(entry))
);

export function parseUnusedExports(tsPruneOutput: string): string[] {
  return tsPruneOutput
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean)
    .filter((line) => !line.includes("(used in module)"))
    .sort();
}

export function getAllowedUnusedExportReason(entry: string): string | undefined {
  return ALLOWED_UNUSED_EXPORTS.get(normalizeUnusedExportEntry(entry));
}

export function findUnexpectedUnusedExports(entries: string[]): string[] {
  return entries
    .filter((entry) => !NORMALIZED_ALLOWED_UNUSED_EXPORTS.has(normalizeUnusedExportEntry(entry)))
    .sort();
}

const REPO_ROOT = fileURLToPath(new URL("../../", import.meta.url));
const CONSUMER_ROOTS = [
  "runtime/test",
  "runtime/extensions",
  "runtime/durable-engine/src",
  "runtime/durable-engine/qualification",
  "qualification/native",
  "scripts",
  "runtime/scripts",
  "skel",
] as const;

type TypeScriptCompiler = typeof import("ts-morph").ts;
type HostExportIndex = ReadonlyMap<string, ReadonlyMap<string, string>>;

let pinnedCompiler: TypeScriptCompiler | undefined;

/** Load ts-morph's compiler from ts-prune's own pinned dependency edge. */
function loadPinnedTypeScriptCompiler(): TypeScriptCompiler {
  if (pinnedCompiler) return pinnedCompiler;

  const requireFromScript = createRequire(import.meta.url);
  const tsPrunePackage = requireFromScript.resolve("ts-prune/package.json");
  const requireFromTsPrune = createRequire(tsPrunePackage);
  const tsMorph = requireFromTsPrune("ts-morph") as { ts?: TypeScriptCompiler };
  if (!tsMorph.ts) throw new Error("ts-prune's ts-morph package does not expose its TypeScript compiler");

  pinnedCompiler = tsMorph.ts;
  return pinnedCompiler;
}

function buildHostExportIndex(entries: readonly string[]): HostExportIndex {
  const index = new Map<string, Map<string, string>>();
  for (const entry of entries) {
    const normalized = normalizeUnusedExportEntry(entry);
    const separator = normalized.indexOf(" - ");
    if (separator < 1) continue;

    const hostPath = `runtime/${normalized.slice(0, separator)}`;
    const exportName = normalized.slice(separator + 3);
    let names = index.get(hostPath);
    if (!names) index.set(hostPath, (names = new Map()));
    names.set(exportName, normalized);
  }
  return index;
}

export function resolveExplicitRelativeHostPath(importerPath: string, specifier: string): string | undefined {
  if (!/^\.\.?\//.test(specifier)) return undefined;

  const basePath = posix.join(posix.dirname(importerPath), specifier);
  let candidate: string;
  if (/\.js$/.test(specifier)) {
    candidate = `${basePath.slice(0, -3)}.ts`;
  } else if (/\.ts$/.test(specifier)) {
    candidate = basePath;
  } else if (!/\.[^/]+$/.test(specifier)) {
    candidate = `${basePath}.ts`;
  } else {
    return undefined;
  }

  return posix.normalize(candidate);
}

export function collectExactNamedImportEvidence(
  source: string,
  importerPath: string,
  hostExports: HostExportIndex,
  resolveTarget: (importer: string, specifier: string) => string | undefined = resolveExplicitRelativeHostPath,
  compiler: TypeScriptCompiler = loadPinnedTypeScriptCompiler(),
): Set<string> {
  const found = new Set<string>();
  const sourceFile = compiler.createSourceFile(
    importerPath,
    source,
    compiler.ScriptTarget.Latest,
    false,
  );
  // createSourceFile recovers malformed declarations; they are not evidence.
  const parsed = sourceFile as typeof sourceFile & { parseDiagnostics?: readonly unknown[] };
  if (!parsed.parseDiagnostics || parsed.parseDiagnostics.length) return found;

  for (const statement of sourceFile.statements) {
    if (!compiler.isImportDeclaration(statement) || !compiler.isStringLiteral(statement.moduleSpecifier)) continue;

    const targetPath = resolveTarget(importerPath, statement.moduleSpecifier.text);
    const targetNames = targetPath ? hostExports.get(targetPath) : undefined;
    const bindings = statement.importClause?.namedBindings;
    if (!targetNames || !bindings || !compiler.isNamedImports(bindings)) continue;

    for (const binding of bindings.elements) {
      const importedName = (binding.propertyName ?? binding.name).text;
      const normalizedEntry = targetNames.get(importedName);
      if (normalizedEntry) found.add(normalizedEntry);
    }
  }

  return found;
}

export function resolveTrackedHostImport(root: string, importer: string, specifier: string, isExactTrackedFile: (path: string) => boolean): string | undefined {
  const expected = resolveExplicitRelativeHostPath(importer, specifier);
  if (!expected || !isExactTrackedFile(expected)) return undefined;
  // Bun and TypeScript can prefer different siblings. Exclude an exact
  // JavaScript shadow even if Bun would pick the TypeScript substitution.
  if (specifier.endsWith('.js')) {
    try { lstatSync(join(root, posix.dirname(importer), specifier)); return undefined; }
    catch (error) { if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error; }
  }
  // Use the actual Bun resolver. If it picks another target, keep the finding.
  let actual: string;
  try { actual = Bun.resolveSync(specifier, join(root, posix.dirname(importer))); }
  catch { return undefined; }
  return relative(root, actual) === join(expected) ? expected : undefined;
}

export function findUnresolvedUnusedExports(
  entries: readonly string[],
  exactNamedImportEvidence: ReadonlySet<string>,
): string[] {
  return findUnexpectedUnusedExports([...entries]).filter(
    (entry) => !exactNamedImportEvidence.has(normalizeUnusedExportEntry(entry)),
  );
}

async function findConsumerImportEvidence(entries: readonly string[]): Promise<Set<string>> {
  if (entries.length === 0) return new Set();

  const tracked = spawnSync(["git", "ls-files", "--stage", "-z", "--", "runtime/src", "runtime/public", ...CONSUMER_ROOTS], {
    cwd: REPO_ROOT,
    stdout: "pipe",
    stderr: "pipe",
  });
  if (tracked.exitCode !== 0) {
    throw new Error(`[unused-exports] git ls-files failed: ${tracked.stderr.toString().trim()}`);
  }

  const compiler = loadPinnedTypeScriptCompiler();
  const hostExports = buildHostExportIndex(entries);
  const found = new Set<string>();
  const ignoredPath = /(^|\/)(?:node_modules|vendor|generated|dist|deps)\//;
  const regular = new Set(tracked.stdout.toString().split("\0").flatMap(row => {
    const path = /^100(?:644|755) [\da-f]+ 0\t([\s\S]+)$/.exec(row)?.[1];
    return path && !ignoredPath.test(path) && /\.[cm]?tsx?$/.test(path) ? [path] : [];
  }));
  const root = realpathSync(REPO_ROOT);
  function isExactTrackedFile(path: string) {
    if (!regular.has(path)) return false;
    const absolute = join(root, path);
    try { return lstatSync(absolute).isFile() && realpathSync(absolute) === absolute; }
    catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ENOENT") return false;
      throw error;
    }
  }
  const resolved = (importer: string, specifier: string) => resolveTrackedHostImport(root, importer, specifier,
    path => hostExports.has(path) && isExactTrackedFile(path));
  for (const relativePath of regular) {
    if (!CONSUMER_ROOTS.some(prefix => relativePath.startsWith(`${prefix}/`)) || !isExactTrackedFile(relativePath)) continue;
    const source = await Bun.file(join(root, relativePath)).text();
    if (!source.includes("import")) continue;
    for (const entry of collectExactNamedImportEvidence(source, relativePath, hostExports, resolved, compiler)) {
      found.add(entry);
    }
  }

  return found;
}

if (import.meta.main) {
  const bin = createRequire(import.meta.url).resolve("ts-prune/lib/index.js");
  const proc = spawnSync([process.execPath, bin, "-p", "tsconfig.json"], {
    cwd: join(REPO_ROOT, "runtime"),
    stdout: "pipe",
    stderr: "pipe",
  });

  if (proc.exitCode !== 0) {
    console.error("[unused-exports] ts-prune failed:");
    console.error(proc.stderr.toString());
    process.exit(proc.exitCode ?? 1);
  }

  const entries = parseUnusedExports(proc.stdout.toString());
  const unexpected = findUnexpectedUnusedExports(entries);
  let exactNamedImportEvidence: Set<string>;
  try {
    exactNamedImportEvidence = await findConsumerImportEvidence(unexpected);
  } catch (error) {
    console.error(`[unused-exports] scoped consumer scan failed: ${String(error)}`);
    process.exit(1);
  }

  const unresolved = findUnresolvedUnusedExports(entries, exactNamedImportEvidence);
  if (unresolved.length > 0) {
    console.error("[unused-exports] unexpected unused exports detected:");
    for (const entry of unresolved) {
      console.error(` - ${entry}`);
    }
    process.exit(1);
  }

  console.log(
    `[unused-exports] ok (${entries.length} findings resolved; ${exactNamedImportEvidence.size} by exact scoped named imports)`,
  );
}
