import { assertHostToolDeclaration } from "./host-tools.js";
import { readToolCallSummary, type ToolCallSummary } from "../../src/tool-call-summary.js";
import { InstalledAddonSourceChanged } from "./host-model-failure.js";
import { installedAddonProfiles, type InstalledAddonProfile } from "./host-installed-addon-profiles.js";
import { DefaultResourceLoader, type LoadExtensionsResult, type SettingsManager, type ToolDefinition, type RegisteredCommand } from "../../src/durable-legacy-sdk.js";
import { getInstalledAddonExtensionPaths, resolveAddonPackageEntries, resolveActiveAddonEntries, isRetiredCoreAddonPackage, listInstalledAddonPackageDirs, readInstalledAddonPackage } from "../../src/addons/package-entries.js";
import { checkAddonCoreCompatibility, readDeclaredCompatibleVersions } from "../../src/addons/core-compatibility.js";
import { inspectProviderExtension, isAddonPackageName, isDirectlyInstalledExtension } from "../../src/addons/provider-extension-manifest.js";
import { basename, join, resolve, relative, isAbsolute, sep } from "node:path";
import { existsSync, lstatSync, readFileSync, readdirSync, realpathSync } from "node:fs";
import { createHash } from "node:crypto";
import { createLogger } from "../../src/utils/logger.js";
import { assertPreparedAddonModulesCurrent, importPreparedAddonModule, prepareCompiledAddonModules, preparedAddonModulePath } from "../../src/addons/compiled-module-loader.js";
import type { CodeReviewNativeExports } from "./host-code-review-tool.js";
import type { EditableTableNativeExports } from "./host-editable-table-tool.js";
import type { DrawioNativeExports } from "./host-drawio-tool.js";

const log = createLogger("durable.addon-catalog");
// Native binding contracts. Admission is decided by each package's declared
// piclaw.compatibleVersions range; Core does not pin add-on versions or digests.
const profiles = {
  observability: { label: "Observability", name: "@rcarmo/piclaw-addon-observability",
    events: ["resources_discover", "session_start", "before_agent_start"] },
  restic: { label: "Restic", name: "@rcarmo/piclaw-addon-restic", events: [] as readonly string[] },
  open_drawio_editor: { label: "Draw.io", name: "@rcarmo/piclaw-addon-drawio-editor", events: [] as readonly string[] },
  open_office_viewer: { label: "Office Viewer", name: "@rcarmo/piclaw-addon-office-viewer", events: [] as readonly string[] },
  editable_table: { label: "Editable Table", name: "@rcarmo/piclaw-addon-editable-table", events: ["resources_discover"] },
  code_review: { label: "Code Review", name: "@rcarmo/piclaw-addon-code-review", events: ["resources_discover"] },
} as const;
type Profile = keyof typeof profiles;
export const applicationAddonSourceProfiles = { ...profiles, ...installedAddonProfiles };
const sourceProfiles = applicationAddonSourceProfiles;
type SourceProfile = keyof typeof sourceProfiles;
export const hasPrivilegedAddonBinding = (name: string) => name === "piclaw-addon-eml-viewer" ||
  Object.values(sourceProfiles).some(profile => profile.name === name) || isRetiredCoreAddonPackage({ name });
type Extension = LoadExtensionsResult["extensions"][number];
/** Snapshot of the installed source observed before evaluation. `files` is a
 * change-detection fingerprint (loader cache provenance), not an approval pin. */
type InstalledSource = Readonly<{ cwd: string; packageDir: string; entry: string; version: string; compatibleVersions: string; manifest: string; files: string; sourceFiles: ReadonlySet<string> }>;
type InstalledRegistration = Readonly<{
  source: InstalledSource;
  definition: NonNullable<ReturnType<Extension["tools"]["get"]>>["definition"] | undefined;
  execute: NonNullable<ReturnType<Extension["tools"]["get"]>>["definition"]["execute"] | undefined;
  declaration: string | undefined;
  handlerMap: Extension["handlers"];
  handlers: ReadonlyMap<string, readonly unknown[]>;
  tools: readonly { name: string; definition: ToolDefinition; execute: unknown; summary: ToolCallSummary; declaration: string }[];
  commands: readonly { name: string; command: RegisteredCommand; handler: RegisteredCommand["handler"]; completions: RegisteredCommand["getArgumentCompletions"]; declaration: string }[];
}>;
const loadedProfileSources = new WeakMap<LoadExtensionsResult, ReadonlyMap<SourceProfile, InstalledSource>>();
const loadedInstalledSources = new WeakMap<LoadExtensionsResult, ReadonlyMap<Extension, InstalledRegistration>>();
// DefaultResourceLoader's first reload may reuse a process-wide factory cache.
// The SDK root does not export its cache clear API. Remember the source BEFORE
// every application load (including rejected/failed loads), never just successful
// qualification. An unsupported first attempt permanently poisons this path for
// this process; restored bytes cannot prove which cached factory would run.
// This is cache provenance metadata, not durable ownership/adoption authority.
const attemptedInstalledSources = new Map<string, InstalledSource | undefined>();

// Backend sources that can execute in-process. Browser bundles, vendor payloads,
// skills, assets and tests are excluded, as they were from the former pin set.
const SOURCE_EXCLUDED_DIRECTORIES = new Set(["node_modules", "web", "vendor", ".git", ".artifacts", "tests", "skills", "assets"]);
const SOURCE_FILE = /\.(?:[cm]?[jt]s|json)$/;
const TEST_FILE = /\.(?:test|spec)\.[cm]?[jt]s$/;
function fingerprintPackageSources(packageDir: string): { files: string; sourceFiles: ReadonlySet<string> } {
  const lines: string[] = [], sourceFiles = new Set<string>();
  const walk = (relativeDir: string) => {
    for (const entry of readdirSync(join(packageDir, relativeDir), { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
      const file = relativeDir ? `${relativeDir}/${entry.name}` : entry.name;
      const path = join(packageDir, file);
      if (entry.isDirectory()) { if (!SOURCE_EXCLUDED_DIRECTORIES.has(entry.name)) walk(file); continue; }
      if (entry.isSymbolicLink() && entry.name !== "node_modules") {
        throw Error(`Installed add-on source must not be a symbolic link: ${file}`);
      }
      if (!SOURCE_FILE.test(entry.name) || TEST_FILE.test(entry.name)) continue;
      if (!entry.isFile()) throw Error(`Installed add-on source must be a regular file: ${file}`);
      sourceFiles.add(file);
      lines.push(JSON.stringify([file, createHash("sha256").update(readFileSync(path)).digest("hex")]));
    }
  };
  walk("");
  return { files: lines.join("\n"), sourceFiles };
}

type SourceInspection = { source: InstalledSource; problem?: undefined } | { source?: undefined; problem: string };
function captureApprovedSource(cwd: string, installedEntries: readonly string[], kind: SourceProfile): InstalledSource | undefined {
  return inspectInstalledSource(cwd, installedEntries, kind).source;
}
function inspectInstalledSource(cwd: string, installedEntries: readonly string[], kind: SourceProfile): SourceInspection {
  try {
    const profile = sourceProfiles[kind];
    const workspace = realpathSync(cwd);
    const candidates = [profile.name, ...(kind === "eml-viewer" ? ["piclaw-addon-eml-viewer"] : [])]
      .map(name => join(workspace, ".pi/extensions/node_modules", name)).filter(path => existsSync(path));
    if (!candidates.length) return { problem: `${profile.label} is not installed` };
    if (candidates.length !== 1) return { problem: `Ambiguous installed ${profile.label} packages: ${candidates.join(", ")}` };
    return inspectInstalledPackage(workspace, candidates[0]!, installedEntries, kind);
  } catch (error) { return { problem: `Installed ${sourceProfiles[kind].label} could not be inspected: ${(error as Error).message}` }; }
}
function inspectInstalledPackage(workspace: string, packageDir: string, installedEntries: readonly string[], kind: SourceProfile): SourceInspection {
  const profile = sourceProfiles[kind];
  try {
    // A symlink out of the installed namespace does not identify the package.
    if (realpathSync(packageDir) !== packageDir) return { problem: `${profile.label} package directory is a link: ${packageDir}` };
    const manifestPath = join(packageDir, "package.json");
    const inside = relative(packageDir, realpathSync(manifestPath));
    if (inside === ".." || inside.startsWith(`..${sep}`) || isAbsolute(inside)) return { problem: `${profile.label} package.json escapes its package` };
    const manifest = readFileSync(manifestPath, "utf8");
    const pkg = JSON.parse(manifest);
    if (pkg.name !== profile.name) return { problem: `${packageDir} is ${JSON.stringify(pkg.name)}, not ${profile.name}` };
    if (pkg.type !== "module") return { problem: `${profile.label} must be an ES module package` };
    if (typeof pkg.version !== "string" || !pkg.version) return { problem: `${profile.label} package version missing` };
    const compatibility = checkAddonCoreCompatibility(`${profile.label} ${pkg.version}`, readDeclaredCompatibleVersions(pkg));
    if (!compatibility.compatible) return { problem: compatibility.problem };
    const entries = resolveAddonPackageEntries(packageDir, pkg.pi?.extensions);
    const entryFile = "entry" in profile ? profile.entry : "index.ts";
    const entry = join(packageDir, entryFile || "package.json");
    if (entryFile ? entries.length !== 1 || realpathSync(entries[0]!) !== entry || !installedEntries.some(path => resolve(path) === entry) : entries.length !== 0)
      return { problem: `${profile.label} must declare exactly ${entryFile ? `pi.extensions ["${entryFile}"]` : "no pi.extensions"}` };
    if (kind === "open_drawio_editor" && Array.isArray(pkg.files) && pkg.files.includes("vendor")) {
      // The loose-file package cannot fall back to the legacy archive. Check
      // its declared layout instead of pinning the package version.
      const index = join(packageDir, "vendor/index.html");
      const stat = lstatSync(index, { throwIfNoEntry: false });
      if (!stat?.isFile() || !stat.size || realpathSync(index) !== index)
        return { problem: "Draw.io is missing its installed vendor files. Update the add-on." };
    }
    const { files, sourceFiles } = fingerprintPackageSources(packageDir);
    if ("resourceEntry" in profile && !sourceFiles.has(profile.resourceEntry))
      return { problem: `${profile.label} is missing the required native resource descriptor ${profile.resourceEntry}. Update the add-on.` };
    if ("nativeExports" in profile) {
      for (const file of Object.keys(profile.nativeExports)) {
        if (!sourceFiles.has(file)) return { problem: `${profile.label} is missing the required native source ${file}. Update the add-on.` };
      }
    }
    return { source: Object.freeze({ cwd: workspace, packageDir, entry, version: pkg.version, compatibleVersions: compatibility.range, manifest, files, sourceFiles }) };
  } catch (error) { return { problem: `Installed ${profile.label} could not be inspected: ${(error as Error).message}` }; }
}
/** Read-only install preflight. Compatibility is the add-on's declared Core
 * range (from the catalog entry or the downloaded package); there is no version
 * or source pin. No factory evaluation or registration qualification occurs. */
export function inspectAddonInstall(name: string, version?: string, directory?: string, compatibleVersions?: string): { supportedVersion: string | null; problem?: string } {
  if (name === "@rcarmo/piclaw-addon-plan-sidebar") return { supportedVersion: "built-in", problem: "Plan is built into Core. The retired Plan Sidebar add-on is not loaded and need not be installed." };
  if (name === "@rcarmo/piclaw-addon-delegate") return { supportedVersion: "built-in", problem: "Delegate is built into Core. The retired add-on is not loaded and need not be installed." };
  if (name === "@rcarmo/piclaw-addon-goal") return { supportedVersion: "built-in", problem: "Goal is built into Core. The retired Goal add-on is not loaded and need not be installed." };
  const match = Object.entries(sourceProfiles).find(([, profile]) => profile.name === name);
  if (!match) {
    try {
      if (!isAddonPackageName(name)) throw Error("Invalid extension package name");
      if (directory) return { supportedVersion: inspectProviderExtension(name, directory, version).version };
      if (compatibleVersions !== undefined) {
        const compatibility = checkAddonCoreCompatibility(name, compatibleVersions);
        if (!compatibility.compatible) throw Error(compatibility.problem);
      }
      return { supportedVersion: version ?? "unspecified" };
    } catch (error) {
      return { supportedVersion: null, problem: `${(error as Error).message}. The installed add-on has not been changed.` };
    }
  }
  const [key, profile] = match, kind = key as SourceProfile;
  const label = version ? `${profile.label} ${version}` : profile.label;
  const unchanged = " The installed add-on has not been changed.";
  if (directory) {
    const manifest = readInstalledAddonPackage(directory)?.manifest;
    if (version && (manifest as { version?: unknown } | undefined)?.version !== version) return { supportedVersion: null, problem: `${label} package version does not match.${unchanged}` };
    const entries = resolveAddonPackageEntries(directory, manifest?.pi?.extensions);
    const inspected = inspectInstalledPackage(directory, resolve(directory), entries, kind);
    return inspected.source ? { supportedVersion: inspected.source.version } : { supportedVersion: null, problem: `${inspected.problem}${unchanged}` };
  }
  // Catalog listing: decide only when the catalog republishes the declared range;
  // otherwise the downloaded package.json decides before anything is replaced.
  if (compatibleVersions === undefined) return { supportedVersion: version ?? "unspecified" };
  const compatibility = checkAddonCoreCompatibility(label, compatibleVersions);
  return compatibility.compatible ? { supportedVersion: version ?? "unspecified" } : { supportedVersion: null, problem: `${compatibility.problem} Update Core before installing it.${unchanged}` };
}
function sameSource(a: InstalledSource | undefined, b: InstalledSource | undefined): boolean {
  return !!a && !!b && a.cwd === b.cwd && a.packageDir === b.packageDir && a.entry === b.entry && a.manifest === b.manifest && a.files === b.files;
}

function applicationModuleFiles(kind: SourceProfile, source: InstalledSource): string[] {
  const profile = sourceProfiles[kind];
  const manifest = JSON.parse(source.manifest) as { pi?: { runtime?: { entries?: string[] } } };
  const relativeFiles = new Set<string>();
  const entry = "entry" in profile ? profile.entry : "index.ts";
  if (entry) relativeFiles.add(entry);
  if ("nativeExports" in profile) for (const file of Object.keys(profile.nativeExports)) relativeFiles.add(file);
  if ("resourceEntry" in profile && profile.resourceEntry) relativeFiles.add(profile.resourceEntry);
  for (const file of resolveActiveAddonEntries(source.packageDir, JSON.parse(source.manifest), manifest.pi?.runtime?.entries))
    relativeFiles.add(relative(source.packageDir, file).split(sep).join("/"));
  for (const file of relativeFiles) if (!source.sourceFiles.has(file)) throw Error(`Qualified add-on source missing compiled module: ${file}`);
  return [...relativeFiles].sort().map(file => join(source.packageDir, file));
}

/** Only a pre-evaluation snapshot bound to this exact loaded registration can
 * qualify. Never infer what ran from a subsequently edited manifest. */
function qualifyInstalled(catalog: LoadExtensionsResult, cwd: string, kind: Profile) {
  const sources = loadedInstalledSources.get(catalog);
  if (!sources?.size) return undefined;
  const profile = profiles[kind];
  const current = captureApprovedSource(cwd, getInstalledAddonExtensionPaths(cwd), kind);
  if (!current) return undefined;
  const candidates = [...sources].filter(([extension, { source }]) => catalog.extensions.includes(extension) && sameSource(source, current));
  if (!candidates.length) return undefined;
  if (candidates.length !== 1) throw Error(`Ambiguous installed ${profile.label} package`);
  const [extension, { source, definition, execute, declaration, handlerMap, handlers, tools, commands }] = candidates[0]!;
  const assertCurrent = () => {
    assertPreparedAddonModulesCurrent(source);
    if (!catalog.extensions.includes(extension) || resolve(extension.resolvedPath) !== preparedAddonModulePath(source, source.entry) ||
      !sameSource(source, captureApprovedSource(cwd, getInstalledAddonExtensionPaths(cwd), kind))) throw new InstalledAddonSourceChanged(profile.label, source.version);
    const names = kind === "observability" ? [] : [kind];
    if (definition?.name !== names[0] || extension.tools.size !== names.length || tools.length !== names.length ||
      names.some(name => !tools.some(prior => prior.name === name && extension.tools.get(name)?.definition === prior.definition && prior.definition.execute === prior.execute && readToolCallSummary(prior.definition) === prior.summary && JSON.stringify(prior.definition) === prior.declaration)) ||
      definition?.execute !== execute || JSON.stringify(definition) !== declaration || extension.handlers !== handlerMap ||
      extension.handlers.size !== profile.events.length || (profile.events as readonly string[]).some(event => {
        const current = extension.handlers.get(event) ?? [], prior = handlers.get(event) ?? [];
        return !prior.length || current.length !== prior.length || current.some((handler, i) => handler !== prior[i]);
      }) || extension.commands.size !== 0 || commands.length !== 0 || extension.shortcuts.size) throw Error(`Unqualified ${profile.label} capabilities`);
  };
  assertCurrent();
  return Object.freeze({ extension, source, definition, assertCurrent });
}
function qualifyInstalledTool(catalog: LoadExtensionsResult, cwd: string, kind: Exclude<Profile, "observability">) {
  const qualified = qualifyInstalled(catalog, cwd, kind);
  if (!qualified) return undefined;
  if (!qualified.definition) throw Error("Installed native tool declaration required");
  return Object.freeze({ ...qualified, definition: qualified.definition });
}
export async function qualifyInstalledCodeReview(catalog: LoadExtensionsResult, cwd: string) {
  const qualified = qualifyInstalledTool(catalog, cwd, "code_review");
  if (!qualified) return undefined;
  // Native import is the same canonical runtime module used by startup and the
  // direct add-on API. Legacy loader execute is never called by the native port.
  const exports = await importPreparedAddonModule<Partial<CodeReviewNativeExports>>(qualified.source, qualified.source.entry);
  qualified.assertCurrent();
  const names = ["createCodeReviewTool", "reviewService", "prepareReviewService", "setReviewDatabaseSource", "closeReviewServices"] as const;
  if (names.some(name => typeof exports[name] !== "function")) throw Error("Code Review public native exports required");
  const addon = Object.freeze(Object.fromEntries(names.map(name => [name, exports[name]]))) as unknown as CodeReviewNativeExports;
  const native = addon.createCodeReviewTool({ async resolve() { throw Error("Invocation-local review scope required"); } });
  const declaration = (value: Pick<typeof native, "name" | "label" | "description" | "parameters">) => JSON.stringify({ name: value.name, label: value.label, description: value.description, parameters: value.parameters });
  if (!readToolCallSummary(native) || declaration(native) !== declaration(qualified.definition)) throw Error("Code Review native/legacy declarations differ");
  const assertCurrent = () => {
    qualified.assertCurrent();
    if (names.some(name => exports[name] !== addon[name])) throw Error("Code Review public exports changed");
  };
  return Object.freeze({ ...qualified, assertCurrent, addon });
}

export async function qualifyInstalledDrawio(catalog: LoadExtensionsResult, cwd: string) {
  const qualified = qualifyInstalledTool(catalog, cwd, "open_drawio_editor");
  if (!qualified) return undefined;
  const exports = await importPreparedAddonModule<Partial<DrawioNativeExports>>(qualified.source, qualified.source.entry);
  qualified.assertCurrent();
  const names = ["createDrawioEditorTool", "bindDrawioVendorHost", "getDrawioVendorCacheDir", "handleRoute"] as const;
  if (names.some(name => typeof exports[name] !== "function")) throw Error("Draw.io public native exports required");
  const addon = Object.freeze(Object.fromEntries(names.map(name => [name, exports[name]]))) as unknown as DrawioNativeExports;
  const declaration = (tool: Pick<ReturnType<DrawioNativeExports["createDrawioEditorTool"]>, "name" | "label" | "description" | "parameters">) => JSON.stringify({ name: tool.name, label: tool.label, description: tool.description, parameters: tool.parameters });
  const native = addon.createDrawioEditorTool();
  if (!readToolCallSummary(native) || declaration(native) !== declaration(qualified.definition)) throw Error("Draw.io native/legacy declarations differ");
  return Object.freeze({ ...qualified, addon, assertCurrent() {
    qualified.assertCurrent();
    if (names.some(name => exports[name] !== addon[name])) throw Error("Draw.io public exports changed");
  } });
}

export function qualifyInstalledOfficeViewer(catalog: LoadExtensionsResult, cwd: string) {
  return qualifyInstalledTool(catalog, cwd, "open_office_viewer");
}

export async function qualifyInstalledEditableTable(catalog: LoadExtensionsResult, cwd: string) {
  const qualified = qualifyInstalledTool(catalog, cwd, "editable_table");
  if (!qualified) return undefined;
  const exports = await importPreparedAddonModule<Partial<EditableTableNativeExports>>(qualified.source, qualified.source.entry);
  qualified.assertCurrent();
  if (typeof exports.createEditableTableTool !== "function") throw Error("Editable table public factory required");
  const factory = exports.createEditableTableTool;
  const native = factory();
  const declaration = (tool: typeof native) => JSON.stringify({ name: tool.name, label: tool.label, description: tool.description, parameters: tool.parameters });
  if (!readToolCallSummary(native) || declaration(native) !== declaration(qualified.definition as typeof native)) throw Error("Editable table native/legacy declarations differ");
  return Object.freeze({ ...qualified, addon: Object.freeze({ createEditableTableTool: factory }), assertCurrent() { qualified.assertCurrent(); if (exports.createEditableTableTool !== factory) throw Error("Editable table factory changed"); } });
}

function captureApplicationSources(cwd: string) {
  const installedEntries = getInstalledAddonExtensionPaths(cwd);
  const snapshots = (Object.keys(sourceProfiles) as SourceProfile[]).map(kind => {
    const { source: before, problem } = inspectInstalledSource(cwd, installedEntries, kind);
    const profile = sourceProfiles[kind];
    const packageDir = before?.packageDir ?? join(realpathSync(cwd), ".pi/extensions/node_modules", kind === "eml-viewer" && existsSync(join(cwd, ".pi/extensions/node_modules/piclaw-addon-eml-viewer")) ? "piclaw-addon-eml-viewer" : profile.name);
    const entry = before?.entry ?? join(packageDir, "entry" in profile ? profile.entry || "package.json" : "index.ts");
    return { kind, before, entry, packageDir, problem };
  });
  return {installedEntries,snapshots};
}
function unapprovedApplicationSources(cwd: string, {installedEntries,snapshots}: ReturnType<typeof captureApplicationSources>, auditProviders = false): string[] {
  // Classification MUST precede loader.reload(): package code can run at
  // import time. Direct provider installs have their own narrower loader.
  const workspace = realpathSync(cwd);
  const installedRoot = join(workspace, ".pi/extensions/node_modules");
  const providerEntries = new Set<string>();
  const approvedPackages = new Set(snapshots.flatMap(snapshot => snapshot.before ? [snapshot.before.packageDir] : []));
  const reasons = new Map(snapshots.flatMap(snapshot => !snapshot.before && snapshot.problem ? [[snapshot.packageDir, snapshot.problem] as const] : []));
  const problems: string[] = [];
  for (const packageDir of listInstalledAddonPackageDirs(installedRoot)) {
    const manifest = readInstalledAddonPackage(packageDir)?.manifest;
    if (approvedPackages.has(packageDir) || (manifest && isRetiredCoreAddonPackage(manifest))) continue;
    const name = relative(installedRoot, packageDir).split(sep).join("/");
    let reason = reasons.get(packageDir);
    if (!hasPrivilegedAddonBinding(name) && !(manifest?.name && hasPrivilegedAddonBinding(manifest.name)) && manifest?.pi?.extensions) {
      try {
        if (auditProviders && !isDirectlyInstalledExtension(workspace, name)) throw Error("extension was not installed directly in this workspace");
        const entries = auditProviders ? inspectProviderExtension(name, packageDir).entries : resolveActiveAddonEntries(packageDir, manifest, manifest.pi.extensions);
        for (const entry of entries) providerEntries.add(entry);
        continue;
      } catch (error) { reason = (error as Error).message; }
    }
    if (basename(packageDir).startsWith("piclaw-addon-") || (typeof manifest?.name === "string" && manifest.name.includes("piclaw-addon-")) || manifest?.pi)
      problems.push(`Unqualified installed add-on package before evaluation: ${packageDir} (${reason ?? "no supported native extension declaration"})`);
  }
  const approvedEntries = new Set(snapshots.filter(snapshot => snapshot.before).map(snapshot => snapshot.entry));
  for (const entry of installedEntries) {
    if (!approvedEntries.has(resolve(entry)) && !providerEntries.has(resolve(entry))) problems.push(`Unqualified installed extension source before evaluation: ${entry}`);
  }
  return problems;
}

/** Same read-only pre-evaluation gate used by the actual loader; never evaluates
 * factories, donates qualification receipts, or mutates loader cache provenance. */
export function auditInstalledApplicationAddonSources(cwd: string) {
  const captured=captureApplicationSources(cwd);
  const problems = unapprovedApplicationSources(cwd, captured, true);
  if (problems.length) throw Error(problems[0]);
  return {expectedProfiles:Object.values(sourceProfiles).map(({name})=>({name})),profiles:captured.snapshots.flatMap(({kind,before,entry})=>before?[{kind,name:sourceProfiles[kind].name,version:before.version,compatibleVersions:before.compatibleVersions,sourceSha256:createHash("sha256").update(before.files).digest("hex"),packageDir:before.packageDir,entry}]:[])};
}

/** The public Pi registry, not a second registerTool implementation. Factories
 * run once at application startup, without AgentSession or SessionManager.
 * No action stubs are rebound and no native extension context is fabricated. */
export async function loadApplicationExtensionCatalog(options: {
  cwd: string;
  agentDir: string;
  settingsManager: SettingsManager;
}): Promise<LoadExtensionsResult> {
  const captured = captureApplicationSources(options.cwd);
  const problems = unapprovedApplicationSources(options.cwd, captured);
  const snapshots = captured.snapshots.filter(({ kind, before, entry }) => {
    if (attemptedInstalledSources.has(entry) && !sameSource(attemptedInstalledSources.get(entry), before)) {
      attemptedInstalledSources.set(entry, undefined);
      problems.push(`Installed ${sourceProfiles[kind].label} loader cache provenance changed; process restart required`);
      return false;
    }
    if (existsSync(entry)) attemptedInstalledSources.set(entry, before);
    return !!before;
  });
  const admittedSnapshots = [] as typeof snapshots;
  for (const snapshot of snapshots) {
    try { await prepareCompiledAddonModules(snapshot.before!, snapshot.before!.packageDir, applicationModuleFiles(snapshot.kind, snapshot.before!)); admittedSnapshots.push(snapshot); }
    catch (error) {
      attemptedInstalledSources.set(snapshot.entry, undefined);
      log.warn("Installed add-on left inactive", { operation: "native.addon_inactive", addon: sourceProfiles[snapshot.kind].name, err: error });
    }
  }
  snapshots.splice(0, snapshots.length, ...admittedSnapshots);
  for (const reason of problems) log.warn("Installed add-on left inactive", { operation: "native.addon_inactive", reason });
  const admittedEntries = new Set(snapshots.map(({ entry }) => entry));
  const loader = new DefaultResourceLoader({ ...options,
    additionalExtensionPaths: captured.installedEntries.filter(entry => admittedEntries.has(resolve(entry))).map(entry => {
      const snapshot = snapshots.find(({ entry: original }) => original === resolve(entry));
      return snapshot?.before ? preparedAddonModulePath(snapshot.before, entry) : entry;
    }), noExtensions: true,
    noSkills: true, noPromptTemplates: true, noThemes: true, noContextFiles: true,
  });
  const verified = new Set<SourceProfile>();
  try {
    await loader.reload();
  } finally {
    // Fresh discovery after evaluation; do not rescan all package manifests
    // separately for each profile. The following capture has no async gap.
    let afterEntries: string[];
    try { afterEntries = getInstalledAddonExtensionPaths(options.cwd); }
    catch (error) {
      for (const { entry } of snapshots) if (attemptedInstalledSources.has(entry)) attemptedInstalledSources.set(entry, undefined);
      throw error;
    }
    for (const { kind, before, entry } of snapshots) if (existsSync(entry) || attemptedInstalledSources.has(entry)) {
      if (sameSource(before, captureApprovedSource(options.cwd, afterEntries, kind))) verified.add(kind);
      else attemptedInstalledSources.set(entry, undefined);
    }
  }
  const catalog = loader.getExtensions();
  const sources = new Map<Extension, InstalledRegistration>();
  for (const { kind, before } of snapshots) if (before && verified.has(kind)) {
    for (const extension of catalog.extensions) {
      const definition = extension.tools.get(kind)?.definition;
      if (resolve(extension.resolvedPath) === preparedAddonModulePath(before, before.entry) && (definition || kind === "observability" || kind in installedAddonProfiles)) sources.set(extension, Object.freeze({
        source: before, definition, execute: definition?.execute, declaration: JSON.stringify(definition), handlerMap: extension.handlers,
        tools: [...extension.tools].map(([name, { definition }]) => {
          const summary = readToolCallSummary(definition);
          if (!summary) throw Error(`Add-on tool requires a synchronous callSummary provider: ${name}`);
          return Object.freeze({ name, definition, execute: definition.execute, summary, declaration: JSON.stringify(definition) });
        }),
        commands: [...extension.commands].map(([name, command]) => Object.freeze({ name, command, handler: command.handler, completions: command.getArgumentCompletions, declaration: JSON.stringify(command) })),
        handlers: new Map([...extension.handlers].map(([event, handlers]) => [event, Object.freeze([...handlers])])),
      }));
    }
  }
  loadedInstalledSources.set(catalog, sources);
  loadedProfileSources.set(catalog, new Map(snapshots.flatMap(({ kind, before }) => before && verified.has(kind) ? [[kind, before] as const] : [])));
  return catalog;
}

/** Secondary discovery can use only packages admitted at this startup; the
 * legacy runtime/config imports must also be backend sources observed then. */
export function applicationAddonDiscovery(catalog: LoadExtensionsResult, assertOwner: () => void) {
  const sources = new Map(Array.from(loadedProfileSources.get(catalog) ?? [], ([kind, source]) => [source.packageDir, { kind, source }] as const));
  const check = (packageDir: string, executable?: string): boolean => {
    assertOwner();
    const candidate = sources.get(resolve(packageDir));
    if (!candidate) return false;
    const { kind, source } = candidate;
    assertPreparedAddonModulesCurrent(source);
    if (executable && !source.sourceFiles.has(relative(source.packageDir, executable).split(sep).join("/"))) return false;
    return sameSource(source, captureApprovedSource(source.cwd, [source.entry], kind));
  };
  const resolveExecutable = (packageDir: string, executable: string): string => {
    if (!check(packageDir, executable)) throw Error(`Installed add-on module is not admitted: ${executable}`);
    return preparedAddonModulePath(sources.get(resolve(packageDir))!.source, executable);
  };
  return Object.freeze(Object.assign(check, { check, resolve: resolveExecutable }));
}

export async function qualifyInstalledRestic(catalog: LoadExtensionsResult, cwd: string) {
  const qualified = qualifyInstalledTool(catalog, cwd, "restic");
  if (!qualified) return undefined;
  const exports = await importPreparedAddonModule<Partial<import("./host-restic-tool.js").ResticNativeExports>>(qualified.source, qualified.source.entry);
  qualified.assertCurrent();
  if (typeof exports.createResticTool !== "function") throw Error("Restic native factory required");
  const factory = exports.createResticTool;
  const native = factory(() => { throw Error("Invocation-local Restic authority required"); });
  if (!readToolCallSummary(native) || JSON.stringify(native) !== JSON.stringify(qualified.definition)) throw Error("Restic native/legacy declarations differ");
  return Object.freeze({ ...qualified, addon: Object.freeze({ createResticTool: factory }), assertCurrent() {
    qualified.assertCurrent(); if (exports.createResticTool !== factory) throw Error("Restic public factory changed");
  } });
}
export async function qualifyInstalledObservability(catalog: LoadExtensionsResult, cwd: string) {
  const qualified = qualifyInstalled(catalog, cwd, "observability");
  if (!qualified) return undefined;
  const exports = await importPreparedAddonModule<Partial<import("./host-observability.js").ObservabilityNativeExports>>(qualified.source, qualified.source.entry);
  qualified.assertCurrent();
  if (typeof exports.createNativeTelemetryContext !== "function" || typeof exports.shutdownObservabilityRuntime !== "function" || typeof exports.bindObservabilityConfiguration !== "function" || typeof exports.prepareObservabilityRuntime !== "function" || typeof exports.buildObservabilitySystemPrompt !== "function") throw Error("Observability native lifecycle exports required");
  const addon = Object.freeze({ createNativeTelemetryContext: exports.createNativeTelemetryContext, shutdownObservabilityRuntime: exports.shutdownObservabilityRuntime, bindObservabilityConfiguration: exports.bindObservabilityConfiguration, prepareObservabilityRuntime: exports.prepareObservabilityRuntime, buildObservabilitySystemPrompt: exports.buildObservabilitySystemPrompt });
  return Object.freeze({ ...qualified, addon, assertCurrent() {
    qualified.assertCurrent();
    if (exports.createNativeTelemetryContext !== addon.createNativeTelemetryContext || exports.shutdownObservabilityRuntime !== addon.shutdownObservabilityRuntime || exports.bindObservabilityConfiguration !== addon.bindObservabilityConfiguration || exports.prepareObservabilityRuntime !== addon.prepareObservabilityRuntime || exports.buildObservabilitySystemPrompt !== addon.buildObservabilitySystemPrompt) throw Error("Observability public exports changed");
  } });
}

/** Fail closed until a real invocation-local, operation-owned effect port is
 * supplied by the application host. A readOnlyHint, tool name, factory capture,
 * or pre/post execute check is not such a port. In particular, do not run tool
 * hooks through a fabricated AgentSession context. Keep all diagnostics so a
 * successful startup can never silently mean missing installed capabilities.
 */
export function assertApplicationExtensionCatalogSupported(catalog: LoadExtensionsResult, codeReview?: Awaited<ReturnType<typeof qualifyInstalledCodeReview>>, editableTable?: Awaited<ReturnType<typeof qualifyInstalledEditableTable>>, officeViewer?: ReturnType<typeof qualifyInstalledOfficeViewer>, drawio?: Awaited<ReturnType<typeof qualifyInstalledDrawio>>, observability?: Awaited<ReturnType<typeof qualifyInstalledObservability>>, restic?: Awaited<ReturnType<typeof qualifyInstalledRestic>>, receipts: readonly InstalledAddonBindingReceipt[] = []): void {
  const bindings = receipts.map(receipt => validateInstalledAddonReceipt(catalog, receipt));
  observability?.assertCurrent(); restic?.assertCurrent(); codeReview?.assertCurrent(); editableTable?.assertCurrent(); officeViewer?.assertCurrent(); drawio?.assertCurrent();
  const blocked: string[] = catalog.errors.map(error => `${error.path}: extension load failed`);
  for (const [kind, source] of loadedProfileSources.get(catalog) ?? []) {
    if (!sameSource(source, captureApprovedSource(source.cwd, getInstalledAddonExtensionPaths(source.cwd), kind)))
      blocked.push(`${kind}: installed source changed`);
    if (kind in installedAddonProfiles && installedAddonProfiles[kind as InstalledAddonProfile].requiresNativeBinding && !bindings.some(binding => binding.qualified.kind === kind))
      blocked.push(`${kind}: native capabilities require explicit application binding (source qualification is not binding proof)`);
  }
  for (const extension of catalog.extensions) {
    for (const { definition } of extension.tools.values()) {
      if (bindings.some(binding => binding.qualified.extension === extension && binding.qualified.capabilities.tools.includes(definition.name))) continue;
      if (extension === restic?.extension && definition === restic.definition) continue;
      if (extension === codeReview?.extension && definition === codeReview.definition) continue;
      if (extension === editableTable?.extension && definition === editableTable.definition) continue;
      if (extension === officeViewer?.extension && definition === officeViewer.definition) continue;
      if (extension === drawio?.extension && definition === drawio.definition) continue;
      blocked.push(`${definition.name}: no operation-owned host effect port`);
    }
    for (const event of extension.handlers.keys()) {
      if (bindings.some(binding => binding.qualified.extension === extension && binding.qualified.capabilities.events.includes(event))) continue;
      if (extension === observability?.extension && (profiles.observability.events as readonly string[]).includes(event)) continue; // Native request hook, process startup and static skill metadata.
      // Static skill discovery only: no session lifecycle or fabricated context.
      if (extension === codeReview?.extension && event === "resources_discover") continue;
      if (extension === editableTable?.extension && event === "resources_discover") continue;
      blocked.push(`${extension.path}: ${event} lifecycle not bound to durable host`);
    }
    if ((extension.commands.size || extension.shortcuts.size) && !bindings.some(binding => binding.qualified.extension === extension && !extension.shortcuts.size)) {
      blocked.push(`${extension.path}: session commands/shortcuts not bound to durable host`);
    }
  }
  // Queued provider/MCP/action registrations must not disappear merely because
  // this application lifetime has no ExtensionRunner.bindCore/session_start.
  const runtime = catalog.runtime;
  if ([...runtime.pendingProviderRegistrations, ...runtime.pendingNativeProviderRegistrations, ...runtime.pendingVirtualModelRegistrations].some(registration => !bindings.some(binding => binding.providerRegistrations.includes(registration))) || runtime.mcpServers.list().length) {
    blocked.push("extension provider/MCP registrations not bound to durable host");
  }
  if (blocked.length) throw new Error(`Durable extension qualification required:\n${blocked.join("\n")}`);
}

/** Source/export qualification is NOT a host binding receipt. In particular Codex
 * provider registration remains pending until the physical dispatch owner binds
 * it. The application support assertion deliberately grants no new exemptions.
 */
export function assertInstalledNativeExports(exports: Record<string, unknown>, names: readonly string[], label: string): void {
  if (names.some(name => typeof exports[name] !== "function")) throw Error(`Installed ${label} native exports required`);
}
export async function qualifyInstalledAddon(catalog: LoadExtensionsResult, cwd: string, kind: InstalledAddonProfile) {
  const profile = installedAddonProfiles[kind];
  const source = loadedProfileSources.get(catalog)?.get(kind);
  if (!source) return undefined;
  const extension = catalog.extensions.find(extension => resolve(extension.resolvedPath) === preparedAddonModulePath(source, source.entry));
  if (profile.entry && !extension) throw Error(`Installed ${kind} registration missing`);
  const prior = extension && loadedInstalledSources.get(catalog)?.get(extension);
  const modules: { file: string; exports: Record<string, unknown>; functions: Readonly<Record<string, unknown>> }[] = [];
  const assertCurrent = () => {
    assertPreparedAddonModulesCurrent(source);
    if (!sameSource(source, captureApprovedSource(cwd, getInstalledAddonExtensionPaths(cwd), kind))) throw new InstalledAddonSourceChanged(profile.label, source.version);
    if (extension) {
      if (!prior || !catalog.extensions.includes(extension) || extension.handlers !== prior.handlerMap ||
        extension.tools.size !== prior.tools.length || extension.commands.size !== prior.commands.length || extension.shortcuts.size ||
        prior.tools.some(tool => extension.tools.get(tool.name)?.definition !== tool.definition || tool.definition.execute !== tool.execute || readToolCallSummary(tool.definition) !== tool.summary || JSON.stringify(tool.definition) !== tool.declaration) ||
        prior.commands.some(command => extension.commands.get(command.name) !== command.command || command.command.handler !== command.handler || command.command.getArgumentCompletions !== command.completions || JSON.stringify(command.command) !== command.declaration) ||
        extension.handlers.size !== prior.handlers.size || [...prior.handlers].some(([event, handlers]) => {
          const current = extension.handlers.get(event);
          return !current || current.length !== handlers.length || current.some((handler, index) => handler !== handlers[index]);
        })) throw Error(`Installed ${kind} capabilities changed`);
    }
    for (const module of modules) for (const [name, fn] of Object.entries(module.functions))
      if (module.exports[name] !== fn) throw Error(`Installed ${kind} native export changed: ${name}`);
  };
  assertCurrent();
  for (const [file, names] of Object.entries(profile.nativeExports)) {
    const exports = await importPreparedAddonModule<Record<string, unknown>>(source, join(source.packageDir, file));
    assertCurrent();
    assertInstalledNativeExports(exports, names, `${kind}: ${file}`);
    modules.push({ file, exports, functions: Object.freeze(Object.fromEntries((names as readonly string[]).map(name => [name, exports[name]]))) });
  }
  assertCurrent();
  const qualified = Object.freeze({
    kind, source, extension, assertCurrent,
    nativeExports: Object.freeze(Object.fromEntries(modules.map(module => [module.file, module.functions]))),
    // Explicit package paths; never call resources_discover with fake events.
    skillPaths: Object.freeze(profile.skillPaths.map(file => join(source.packageDir, file))),
    capabilities: Object.freeze({
      tools: Object.freeze(prior?.tools.map(tool => tool.name) ?? []),
      commands: Object.freeze(prior?.commands.map(command => command.name) ?? []),
      events: Object.freeze([...(prior?.handlers.keys() ?? [])]),
      routes: profile.routes,
      configActions: profile.configActions,
      nativeBinding: "unbound" as const,
      providerBinding: kind === "codex-conversion" ? "required-unbound" as const : "not-applicable" as const,
    }),
  });
  qualifiedAddonCatalogs.set(qualified, catalog);
  return qualified;
}

type QualifiedInstalledAddon = NonNullable<Awaited<ReturnType<typeof qualifyInstalledAddon>>>;
const qualifiedAddonCatalogs = new WeakMap<object, LoadExtensionsResult>();
declare const receiptBrand: unique symbol;
export type InstalledAddonBindingReceipt = Readonly<{ [receiptBrand]: true }>;
export interface InstalledAddonBindings {
  tools: readonly object[];
  lifecycle: Readonly<Record<string, (...args: any[]) => unknown>>;
  commands: Readonly<Record<string, (...args: any[]) => unknown>>;
  provider?: { assertCurrent(): void; registrations: readonly object[] };
  resources?: { assertCurrent(): void };
}
const addonBindingReceipts = new WeakMap<object, { qualified: QualifiedInstalledAddon; assertCurrent(): void; providerRegistrations: readonly object[] }>();
/** Trusted application composition-root API. The root supplies real native host
 * hooks/instances, never legacy handlers. This proves bridge identity and complete
 * wiring, NOT the semantics/safety of arbitrary callbacks (qualified factory tests
 * own that proof). Keep this constructor out of untrusted extension APIs.
 */
export function bindInstalledAddon(qualified: QualifiedInstalledAddon, binding: InstalledAddonBindings): InstalledAddonBindingReceipt {
  const catalog = qualifiedAddonCatalogs.get(qualified);
  if (!catalog) throw Error("Qualified installed add-on identity required");
  const prior = qualified.extension && loadedInstalledSources.get(catalog)?.get(qualified.extension);
  const tools = [...binding.tools], lifecycle = { ...binding.lifecycle }, commands = { ...binding.commands };
  const provider = binding.provider, resources = binding.resources;
  const providerAssertion = provider?.assertCurrent, resourceAssertion = resources?.assertCurrent;
  const providerRegistrations = Object.freeze([...(provider?.registrations ?? [])]);
  const exact = (actual: Record<string, unknown>, expected: readonly string[]) => {
    if (Object.keys(actual).length !== expected.length || expected.some(key => typeof actual[key] !== "function")) throw Error("Incomplete native capability binding");
  };
  const assertCurrent = () => {
    qualified.assertCurrent();
    if (tools.length !== (prior?.tools.length ?? 0) || new Set(tools).size !== tools.length) throw Error("Incomplete native tool binding");
    (prior?.tools ?? []).forEach((tool, index) => assertHostToolDeclaration(tools[index]!, tool.definition));
    exact(lifecycle, qualified.capabilities.events); exact(commands, qualified.capabilities.commands);
    const legacy = [...(prior?.handlers.values() ?? [])].flat();
    if ([...Object.values(lifecycle), ...Object.values(commands)].some(fn => legacy.includes(fn) || prior?.commands.some(command => command.handler === fn))) throw Error("Legacy handler is not a native binding");
    if (qualified.capabilities.providerBinding === "required-unbound" && (!provider || !providerRegistrations.length)) throw Error("Native provider binding required");
    if (provider) {
      if (provider.assertCurrent !== providerAssertion || provider.registrations.length !== providerRegistrations.length || provider.registrations.some((item, index) => item !== providerRegistrations[index])) throw Error("Provider binding changed");
      const pending = [...catalog.runtime.pendingProviderRegistrations, ...catalog.runtime.pendingNativeProviderRegistrations, ...catalog.runtime.pendingVirtualModelRegistrations];
      if (providerRegistrations.some(item => !pending.includes(item as never))) throw Error("Foreign provider registration");
      provider.assertCurrent();
    }
    if (qualified.kind === "session-dashboard" && !resources) throw Error("Dashboard native resources required");
    if (resources) { if (resources.assertCurrent !== resourceAssertion) throw Error("Resource binding changed"); resources.assertCurrent(); }
  };
  assertCurrent();
  const receipt = Object.freeze({}) as InstalledAddonBindingReceipt;
  addonBindingReceipts.set(receipt, { qualified, assertCurrent, providerRegistrations });
  return receipt;
}
function validateInstalledAddonReceipt(catalog: LoadExtensionsResult, receipt: InstalledAddonBindingReceipt) {
  const binding = addonBindingReceipts.get(receipt);
  if (!binding || qualifiedAddonCatalogs.get(binding.qualified) !== catalog || !Object.isFrozen(receipt)) throw Error("Native receipt catalog identity required");
  binding.assertCurrent();
  return binding;
}
