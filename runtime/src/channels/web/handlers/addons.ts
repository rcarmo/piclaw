/**
 * web/handlers/addons.ts — Backend add-on management endpoints.
 *
 * GET  /agent/addons           — fetch one or more catalogs + local install state
 * POST /agent/addons/install   — install an addon by slug
 * POST /agent/addons/uninstall — uninstall an addon by slug
 *
 * IMPORTANT: first-party piclaw add-ons must install from public GitHub-hosted
 * tarball URLs (the catalog's install.spec), never from npmjs.org and never from
 * authenticated GitHub Packages registry entries. GitHub Packages npm reads still
 * require auth and caused regressions in add-on install/remove flows.
 *
 * Preferred flow: install from the catalog's public tarball URL.
 * Repo-tree / GitHub API fallback is intentionally unsupported now.
 * Explicit non-tarball package specs remain available for third-party catalogs.
 */

import { createWriteStream, existsSync, lstatSync, readFileSync, readdirSync, rmSync, mkdirSync, unlinkSync, writeFileSync, renameSync, symlinkSync, realpathSync } from "fs";
import { pipeline } from "node:stream/promises";
import { join, dirname, extname, resolve, relative } from "path";
import type { WebChannelLike } from "../core/web-channel-contracts.js";
import { getWorkspaceDir as getConfiguredWorkspaceDir } from "../../../core/config.js";
import { requestGracefulShutdown } from "../../../runtime/shutdown-registry.js";
import { isCompiledCore } from "../../../runtime/compiled-build-identity.js";
import { isAddonPackageName } from "../../../addons/installed-extension-manifest.js";
import { createLogger } from "../../../utils/logger.js";
import { handleRegisteredAddonConfigApiRequest } from "./addon-config-api.js";
import {
  isInstalledAddonAdmitted,
  isRetiredCoreAddonEntry,
  listInstalledAddonPackageDirs,
  readInstalledAddonPackage,
  resolveActiveAddonEntries,
} from "../../../addons/package-entries.js";
import {
  recordAddonApiFailure,
  recordAddonApiSuccess,
  recordAddonApiTransportSelection,
  type AddonConfigApiTransport,
} from "../../../addons/addon-api-health.js";

const DEFAULT_CATALOG_URL = "https://raw.githubusercontent.com/rcarmo/piclaw-addons/main/catalog.json";
const DEFAULT_CATALOG_URLS = [DEFAULT_CATALOG_URL] as const;
const CATALOG_CACHE_MS = 5 * 60 * 1000;
export const WEB_RESTART_DELAY_MS = 150;

const catalogCache = new Map<string, { data: unknown; ts: number }>();

type BunCommandResult = { ok: boolean; exitCode: number; stdout: string; stderr: string };
type AddonInstallTestHooks = {
  runBunCommand?: (args: string[], cwd: string) => Promise<BunCommandResult>;
  downloadUrlToFile?: (url: string, destPath: string) => Promise<void>;
};

let addonInstallTestHooks: AddonInstallTestHooks | null = null;

export function setAddonInstallTestHooksForTests(hooks: AddonInstallTestHooks | null): void {
  addonInstallTestHooks = hooks;
}

interface CatalogAddonInstall {
  kind?: string;
  spec?: string;
  piSource?: string;
}

interface CatalogAddon {
  slug: string;
  name: string;
  version?: string;
  type?: string;
  description?: string;
  path?: string;
  homepage?: string;
  tags?: string[];
  skills?: string[];
  install?: CatalogAddonInstall;
  /** Core versions the add-on declares support for (semver range from its package.json). */
  compatibleVersions?: string;
}

interface CatalogData {
  version?: number;
  source?: string;
  addons: CatalogAddon[];
}

interface AddonPackageManifest {
  name?: string;
  version?: string;
  main?: string;
  dependencies?: Record<string, string>;
  peerDependencies?: Record<string, string>;
  pi?: {
    extensions?: string[];
    web?: {
      entries?: string[];
    };
  };
}

interface InstalledAddonWebEntry {
  packageName: string;
  entry: string;
  url: string;
}

interface SlashCommandInvoker {
  applySlashCommand(chatJid: string, rawText: string): Promise<{
    status: string;
    message?: string;
    messages?: Array<{ text?: string; customType?: string }>;
  }>;
}

function getWorkspaceDir(): string {
  return getConfiguredWorkspaceDir();
}

function getAddonsDir(workspaceDir = getWorkspaceDir()): string {
  return join(workspaceDir, ".pi", "extensions");
}

function ensureAddonsDir(): string {
  const addonsDir = getAddonsDir();
  const pkgJson = join(addonsDir, "package.json");
  if (!existsSync(pkgJson)) {
    mkdirSync(addonsDir, { recursive: true });
    writeFileSync(pkgJson, JSON.stringify({
      name: "piclaw-local-addons",
      private: true,
      dependencies: {},
    }, null, 2));
  }
  return addonsDir;
}

const addonLog = createLogger("web.handlers.addons");

/**
 * Remove a stale node_modules symlink (created by the session extension-link
 * helper) so that `bun add` can create a real node_modules directory.
 *
 * The session bootstrap symlinks `.pi/extensions/node_modules` → the bundled
 * (read-only) node_modules so that jiti can resolve framework packages from
 * user-written workspace extensions.  When addons are installed the directory
 * must be a real writable tree, not a symlink; otherwise every `bun add` and
 * the legacy mkdir fallback both fail with EACCES.
 */
function removeNodeModulesSymlinkIfPresent(addonsDir: string): void {
  const nodeModulesPath = join(addonsDir, "node_modules");
  try {
    const stat = lstatSync(nodeModulesPath);
    if (stat.isSymbolicLink()) {
      unlinkSync(nodeModulesPath);
    }
  } catch (e) {
    // Not found or inaccessible — nothing to remove.
    void e;
  }
}

function ensureWritableAddonsNodeModulesDir(addonsDir: string): void {
  removeNodeModulesSymlinkIfPresent(addonsDir);
  mkdirSync(join(addonsDir, "node_modules"), { recursive: true });
}

function readAddonManifest(manifestPath: string): AddonPackageManifest | null {
  try {
    if (!existsSync(manifestPath)) return null;
    return JSON.parse(readFileSync(manifestPath, "utf-8")) as AddonPackageManifest;
  } catch {
    return null;
  }
}

function hasAddonRuntimeDependencies(manifest: AddonPackageManifest | null | undefined): boolean {
  const dependencies = manifest?.dependencies;
  return !!dependencies && typeof dependencies === "object" && Object.keys(dependencies).length > 0;
}

function findBundledNodeModulesDir(startDir = __dirname): string | null {
  let dir = startDir;
  for (let i = 0; i < 10; i++) {
    const candidate = join(dir, "node_modules");
    if (existsSync(join(candidate, "@earendil-works", "pi-ai"))) return candidate;
    const parent = dirname(dir);
    if (parent === dir) break;
    dir = parent;
  }

  const globalCandidate = "/usr/local/lib/bun/install/global/node_modules";
  return existsSync(join(globalCandidate, "@earendil-works", "pi-ai")) ? globalCandidate : null;
}

function linkBundledNodeModulesIntoAddon(addonDir: string): void {
  if (isCompiledCore()) return;
  const bundledNodeModulesDir = findBundledNodeModulesDir();
  if (!bundledNodeModulesDir) return;
  const addonNodeModulesDir = join(addonDir, "node_modules");
  if (existsSync(addonNodeModulesDir)) return;
  try {
    symlinkSync(bundledNodeModulesDir, addonNodeModulesDir);
  } catch (error) {
    void error;
  }
}

function getInstalledVersion(packageName: string): string | null {
  const workspaceDir = getWorkspaceDir();
  for (const dir of [getAddonsDir(workspaceDir)]) {
    const pkgJsonPath = join(dir, "node_modules", packageName, "package.json");
    try {
      if (!existsSync(pkgJsonPath)) continue;
      const raw = readFileSync(pkgJsonPath, "utf-8");
      const pkg = JSON.parse(raw);
      if (typeof pkg.version === "string") return pkg.version;
    } catch (e) { /* package.json unreadable — skip */ void e; }
  }
  return null;
}

function getInstalledAddonPackageDir(packageName: string, workspaceDir = getWorkspaceDir()): string | null {
  const addonsNodeModulesDir = join(workspaceDir, '.pi', 'extensions', 'node_modules');
  const packageDir = join(addonsNodeModulesDir, packageName);
  return existsSync(packageDir) ? packageDir : null;
}

export function getInstalledAddonWebEntries(workspaceDir = getWorkspaceDir()): InstalledAddonWebEntry[] {
  const addonsNodeModulesDir = join(workspaceDir, '.pi', 'extensions', 'node_modules');
  const entries: InstalledAddonWebEntry[] = [];
  for (const packageDir of listInstalledAddonPackageDirs(addonsNodeModulesDir)) {
    if (!isInstalledAddonAdmitted(packageDir)) continue;
    const addonPackage = readInstalledAddonPackage(packageDir);
    if (!addonPackage) continue;
    const manifest = addonPackage.manifest as AddonPackageManifest;
    const packageName = typeof manifest.name === 'string' ? manifest.name.trim() : '';
    if (!packageName) continue;
    for (const fullPath of resolveActiveAddonEntries(packageDir, manifest, manifest.pi?.web?.entries)) {
      const normalizedEntry = fullPath.slice(packageDir.length + 1).split('\\').join('/');
      entries.push({
        packageName,
        entry: normalizedEntry,
        url: `/agent/addons/assets/${encodeURIComponent(packageName)}/${normalizedEntry.split('/').map((segment) => encodeURIComponent(segment)).join('/')}`,
      });
    }
  }
  return entries;
}

function parseAddonAssetRequestPath(pathname: string): { packageName: string; relativePath: string } | null {
  const prefix = '/agent/addons/assets/';
  if (!pathname.startsWith(prefix)) return null;
  const rest = pathname.slice(prefix.length).split('/').filter(Boolean).map((segment) => decodeURIComponent(segment));
  if (rest.length < 2) return null;
  const packageName = rest[0].startsWith('@')
    ? rest[0].includes('/')
      ? rest[0]
      : rest.length >= 3
        ? `${rest[0]}/${rest[1]}`
        : ''
    : rest[0];
  const relativeSegments = rest[0].startsWith('@')
    ? rest[0].includes('/')
      ? rest.slice(1)
      : rest.slice(2)
    : rest.slice(1);
  const relativePath = relativeSegments.join('/');
  if (!packageName || !relativePath) return null;
  return { packageName, relativePath };
}

function getAddonAssetMimeType(assetPath: string): string {
  switch (extname(assetPath).toLowerCase()) {
    case '.ts':
    case '.tsx':
    case '.js':
    case '.jsx':
    case '.mjs':
    case '.cjs':
      return 'text/javascript; charset=utf-8';
    case '.json':
      return 'application/json; charset=utf-8';
    case '.css':
      return 'text/css; charset=utf-8';
    case '.svg':
      return 'image/svg+xml';
    case '.html':
      return 'text/html; charset=utf-8';
    default:
      return 'application/octet-stream';
  }
}

export function parseCatalogUrlList(values: Array<string | null | undefined>): string[] {
  const urls: string[] = [];
  const seen = new Set<string>();
  for (const value of values) {
    const parts = String(value || "")
      .split(/[\r\n,]+/)
      .map((part) => part.trim())
      .filter(Boolean);
    for (const part of parts) {
      if (seen.has(part)) continue;
      seen.add(part);
      urls.push(part);
    }
  }
  return urls;
}

export function resolveRequestedCatalogUrls(url?: URL): string[] {
  const requested = parseCatalogUrlList(url?.searchParams.getAll("catalog_url") || []);
  if (requested.length === 0) return [...DEFAULT_CATALOG_URLS];
  // Always include the default catalog; additional URLs are merged on top.
  const merged: string[] = [...DEFAULT_CATALOG_URLS];
  for (const u of requested) {
    if (!merged.includes(u)) merged.push(u);
  }
  return merged;
}

async function fetchCatalog(catalogUrl: string): Promise<CatalogData | null> {
  const url = String(catalogUrl || "").trim();
  if (!url) return null;
  const now = Date.now();
  const cached = catalogCache.get(url);
  if (cached && now - cached.ts < CATALOG_CACHE_MS) {
    return cached.data as CatalogData;
  }
  try {
    const response = await fetch(url, { signal: AbortSignal.timeout(8000) });
    if (!response.ok) return null;
    const data = await response.json();
    catalogCache.set(url, { data, ts: now });
    return data as CatalogData;
  } catch {
    return (catalogCache.get(url)?.data as CatalogData | undefined) ?? null;
  }
}

export function mergeCatalogs(catalogs: CatalogData[]): CatalogData | null {
  const validCatalogs = catalogs.filter((catalog) => catalog && Array.isArray(catalog.addons));
  if (validCatalogs.length === 0) return null;
  const addons: CatalogAddon[] = [];
  const seenKeys = new Set<string>();
  const sources: string[] = [];
  let version = 0;

  for (const catalog of validCatalogs) {
    version = Math.max(version, Number(catalog.version) || 0);
    const source = typeof catalog.source === "string" ? catalog.source.trim() : "";
    if (source && !sources.includes(source)) sources.push(source);
    for (const addon of catalog.addons) {
      if (typeof addon?.slug !== "string" || !addon.slug.trim() || !isAddonPackageName(addon.name)) continue;
      const slug = addon.slug.trim();
      if (seenKeys.has(slug)) continue;
      seenKeys.add(slug);
      addons.push(addon);
    }
  }

  return {
    version: version || undefined,
    source: sources.join(", "),
    addons,
  };
}

async function fetchMergedCatalog(catalogUrls: string[]): Promise<{ catalog: CatalogData | null; urls: string[]; failedUrls: string[] }> {
  const urls = parseCatalogUrlList(catalogUrls);
  const results = await Promise.all(urls.map(async (catalogUrl) => ({
    url: catalogUrl,
    catalog: await fetchCatalog(catalogUrl),
  })));
  const catalogs = results
    .map((result) => result.catalog)
    .filter((catalog): catalog is CatalogData => Boolean(catalog && Array.isArray(catalog.addons)));
  const failedUrls = results.filter((result) => !result.catalog || !Array.isArray(result.catalog.addons)).map((result) => result.url);
  return {
    catalog: mergeCatalogs(catalogs),
    urls,
    failedUrls,
  };
}

export function resolveAddonInstallSpec(addon: Pick<CatalogAddon, "name" | "version" | "install">): { kind: string; spec: string; piSource?: string } {
  const install = addon.install;
  const explicitSpec = typeof install?.spec === 'string' ? install.spec.trim() : '';
  if (explicitSpec) {
    return {
      kind: (typeof install?.kind === 'string' && install.kind.trim()) || "tarball",
      spec: explicitSpec,
      piSource: (typeof install?.piSource === 'string' && install.piSource.trim()) || undefined,
    };
  }
  // Catalogs should provide an explicit install spec. If they do not, surface the
  // package name as a best-effort bun add target rather than falling back to any
  // repo-tree or GitHub API download path.
  return {
    kind: "package",
    spec: addon.name,
  };
}

function summarizeBunRemoveFailure(detail: string): string {
  const text = String(detail || "");
  const resolutionFailures = (text.match(/failed to resolve error/gi) || []).length;
  const http404s = (text.match(/\b404 error\b/gi) || []).length;
  const failureCount = resolutionFailures || http404s;
  const suffix = failureCount > 0
    ? ` (${failureCount} dependency resolution error${failureCount === 1 ? "" : "s"})`
    : "";
  return `bun remove failed first${suffix}; package files were removed manually. See server logs for full resolver output.`;
}

async function runBunCommand(args: string[], cwd: string): Promise<BunCommandResult> {
  try {
    const proc = Bun.spawn(args, {
      cwd,
      stdout: "pipe",
      stderr: "pipe",
      env: {
        ...process.env,
        BUN_INSTALL: undefined,
        // Use a writable cache dir to avoid EACCES errors on system bun cache
        BUN_INSTALL_CACHE_DIR: process.env.BUN_INSTALL_CACHE_DIR || join(cwd, ".cache"),
      },
    });
    const [exitCode, stdout, stderr] = await Promise.all([
      proc.exited,
      new Response(proc.stdout).text(),
      new Response(proc.stderr).text(),
    ]);
    return {
      ok: exitCode === 0,
      exitCode,
      stdout: stdout.trim(),
      stderr: stderr.trim(),
    };
  } catch (error) {
    return {
      ok: false,
      exitCode: -1,
      stdout: "",
      stderr: String((error as { message?: string })?.message || error),
    };
  }
}

function getRuntimePlatform(): NodeJS.Platform {
  return process.platform;
}

export function isAddonFsLockError(error: unknown): boolean {
  const code = String((error as { code?: string })?.code || '').toUpperCase();
  const message = String((error as { message?: string })?.message || error || '').toLowerCase();
  return code === 'EBUSY'
    || code === 'EPERM'
    || code === 'ENOTEMPTY'
    || message.includes('resource busy')
    || message.includes('operation not permitted')
    || message.includes('permission denied')
    || message.includes('access is denied')
    || message.includes('directory not empty');
}

type AddonFsOps = {
  existsSync?: typeof existsSync;
  rmSync?: typeof rmSync;
  mkdirSync?: typeof mkdirSync;
  renameSync?: typeof renameSync;
  sleep?: (ms: number) => Promise<unknown>;
  now?: () => number;
  platform?: NodeJS.Platform;
};

export async function removeAddonDirRobustly(
  targetDir: string,
  addonsDir: string,
  ops: AddonFsOps = {},
): Promise<{ removed: boolean; deferred: boolean; movedTo?: string }> {
  const pathExists = ops.existsSync || existsSync;
  const removePath = ops.rmSync || rmSync;
  const makeDir = ops.mkdirSync || mkdirSync;
  const renamePath = ops.renameSync || renameSync;
  const sleep = ops.sleep || ((ms: number) => Bun.sleep(ms));
  const now = ops.now || (() => Date.now());
  const platform = ops.platform || getRuntimePlatform();

  if (!pathExists(targetDir)) {
    return { removed: false, deferred: false };
  }

  const delays = [40, 120, 260];
  let lastError: unknown = null;
  for (let attempt = 0; attempt <= delays.length; attempt++) {
    try {
      removePath(targetDir, { recursive: true, force: true });
      return { removed: true, deferred: false };
    } catch (error) {
      lastError = error;
      if (!(platform === 'win32' && isAddonFsLockError(error)) || attempt === delays.length) break;
      await sleep(delays[attempt]!);
    }
  }

  if (platform === 'win32' && lastError && isAddonFsLockError(lastError) && pathExists(targetDir)) {
    const quarantineDir = join(addonsDir, '.trash');
    makeDir(quarantineDir, { recursive: true });
    const movedTo = join(quarantineDir, `${getPathLeaf(targetDir)}-${now()}`);
    renamePath(targetDir, movedTo);
    return { removed: true, deferred: true, movedTo };
  }

  throw lastError;
}

function getPathLeaf(input: string): string {
  return String(input || '').split(/[\\/]+/).filter(Boolean).at(-1) || 'addon';
}

function cleanupAddonDependencyRecord(addonsDir: string, addonName: string): { cleaned: boolean; error?: string } {
  const pkgJsonPath = join(addonsDir, 'package.json');
  try {
    const pkg = JSON.parse(readFileSync(pkgJsonPath, 'utf-8'));
    if (!pkg.dependencies || !(addonName in pkg.dependencies)) return { cleaned: false };
    delete pkg.dependencies[addonName];
    writeFileSync(pkgJsonPath, JSON.stringify(pkg, null, 2));
    return { cleaned: true };
  } catch (error) {
    return { cleaned: false, error: String((error as { message?: string })?.message || error) };
  }
}

function setAddonDependencyRecord(addonsDir: string, addonName: string, spec: string): { updated: boolean; error?: string } {
  const pkgJsonPath = join(addonsDir, 'package.json');
  try {
    const pkg = JSON.parse(readFileSync(pkgJsonPath, 'utf-8'));
    if (!pkg.dependencies) pkg.dependencies = {};
    if (pkg.dependencies[addonName] === spec) return { updated: false };
    pkg.dependencies[addonName] = spec;
    writeFileSync(pkgJsonPath, JSON.stringify(pkg, null, 2));
    return { updated: true };
  } catch (error) {
    return { updated: false, error: String((error as { message?: string })?.message || error) };
  }
}

function describeAddonOperationFailure(action: 'install' | 'uninstall', error: unknown): string {
  const message = String((error as { message?: string })?.message || error || 'unknown error');
  if (getRuntimePlatform() === 'win32' && isAddonFsLockError(error)) {
    const verb = action === 'install' ? 'install' : 'remove';
    return `Windows file locking blocked the add-on ${verb}. Restart piclaw (or close panes using the add-on) and try again. Raw error: ${message}`;
  }
  return message;
}

async function downloadUrlToFile(url: string, destPath: string): Promise<void> {
  const signal = AbortSignal.timeout(30_000);
  const resp = await fetch(url, { signal });
  if (!resp.ok || !resp.body) {
    await resp.body?.cancel();
    throw new Error(`Failed to download ${url}: ${resp.status}`);
  }
  mkdirSync(dirname(destPath), { recursive: true });
  await pipeline(resp.body, createWriteStream(destPath, { flags: 'wx' }), { signal });
}

function resolveExtractedAddonRoot(stagingDir: string): string {
  if (existsSync(join(stagingDir, "package.json"))) return stagingDir;

  const npmPackRoot = join(stagingDir, "package");
  if (existsSync(join(npmPackRoot, "package.json"))) return npmPackRoot;

  for (const entry of readdirSync(stagingDir, { withFileTypes: true })) {
    if (!entry.isDirectory()) continue;
    const candidate = join(stagingDir, entry.name);
    if (existsSync(join(candidate, "package.json"))) return candidate;
  }

  throw new Error("Downloaded tarball did not contain a package.json at its root");
}

async function extractTarballToDir(archivePath: string, destDir: string): Promise<void> {
  const result = await runBunCommand(["tar", "xzf", archivePath, "-C", destDir], getWorkspaceDir());
  if (result.ok) return;
  const detail = result.stderr || result.stdout || `tar exited ${result.exitCode}`;
  throw new Error(`Failed to extract add-on tarball: ${detail}`);
}

class AddonInstallCompatibilityError extends Error {
  constructor(message: string, readonly status: 409 | 503 = 409) { super(message); }
}
function readAddonInstallCompatibility(inspect: WebChannelLike["inspectAddonInstall"], name: string, version?: string, directory?: string, compatibleVersions?: string, installed?: boolean) {
  if (!inspect) return undefined;
  try {
    const result = inspect(name, version, directory, compatibleVersions, installed);
    if (!result || (!result.supportedVersion && !result.problem)) throw Error('Native add-on compatibility check returned no decision');
    return result;
  } catch (error) {
    addonLog.warn("Native add-on compatibility check unavailable", { operation: "addons.install.compatibility_unavailable", addon: name, err: error });
    throw new AddonInstallCompatibilityError("Add-on compatibility could not be verified. Wait for the native runtime to be available, then try again. The installed add-on has not been changed.", 503);
  }
}

function checkAddonInstall(inspect: WebChannelLike["inspectAddonInstall"], name: string, version?: string, directory?: string, compatibleVersions?: string) {
  const result = readAddonInstallCompatibility(inspect, name, version, directory, compatibleVersions);
  if (result?.problem) throw new AddonInstallCompatibilityError(result.problem);
  return result;
}

function catalogCompatibleVersions(addon: CatalogAddon): string | undefined {
  return typeof addon.compatibleVersions === "string" && addon.compatibleVersions.trim() ? addon.compatibleVersions.trim() : undefined;
}

function isPublicTarball(plan: ReturnType<typeof resolveAddonInstallSpec>): boolean {
  return plan.kind === 'tarball' && /^https?:\/\//.test(plan.spec) && URL.canParse(plan.spec);
}
const nativeTarballRequired = "This native add-on requires a verified public tarball. The installed add-on has not been changed.";

async function installAddonFromTarball(
  addonsDir: string,
  destDir: string,
  addon: CatalogAddon,
  installPlan: { kind: string; spec: string },
  inspect?: WebChannelLike["inspectAddonInstall"],
): Promise<{ installedVersion: string | null; warning?: string; peerOnly: boolean }> {
  const stagingRoot = join(addonsDir, ".staging");
  const stagingLeaf = `${addon.name.replace(/[\\/]+/g, "__")}-${Date.now()}`;
  const stagingDir = join(stagingRoot, stagingLeaf);
  const archivePath = join(stagingRoot, `${stagingLeaf}.tgz`);
  mkdirSync(stagingRoot, { recursive: true });
  mkdirSync(stagingDir, { recursive: true });

  try {
    await (addonInstallTestHooks?.downloadUrlToFile || downloadUrlToFile)(installPlan.spec, archivePath);
    await extractTarballToDir(archivePath, stagingDir);

    const installRoot = resolveExtractedAddonRoot(stagingDir);
    const manifest = readAddonManifest(join(installRoot, "package.json"));
    if (!manifest?.name) throw new Error("Downloaded tarball did not contain a valid package.json");
    if (manifest.name !== addon.name) {
      throw new Error(`Downloaded tarball package mismatch: expected ${addon.name}, got ${manifest.name}`);
    }

    checkAddonInstall(inspect, manifest.name, manifest.version, installRoot);
    if (addon.version && manifest.version !== addon.version) throw new AddonInstallCompatibilityError("Downloaded add-on version does not match the catalog. The installed add-on has not been changed.");
    const peerOnly = !hasAddonRuntimeDependencies(manifest);
    if (!peerOnly) {
      const nestedInstall = await (addonInstallTestHooks?.runBunCommand || runBunCommand)(["bun", "install", "--force", "--omit=peer"], installRoot);
      if (!nestedInstall.ok) {
        const detail = nestedInstall.stderr || nestedInstall.stdout || `bun install exited ${nestedInstall.exitCode}`;
        throw new Error(`Add-on dependency install failed: ${detail}`);
      }
    }

    checkAddonInstall(inspect, manifest.name, manifest.version, installRoot);
    ensureWritableAddonsNodeModulesDir(addonsDir);
    const cleanup = await removeAddonDirRobustly(destDir, addonsDir);
    mkdirSync(dirname(destDir), { recursive: true });
    renameSync(installRoot, destDir);
    if (peerOnly) linkBundledNodeModulesIntoAddon(destDir);
    const record = setAddonDependencyRecord(addonsDir, addon.name, installPlan.spec);
    const warnings = [cleanup.deferred ? "Existing files were moved aside for cleanup on restart." : "",
      record.error ? "The files were installed, but PiClaw could not save the installation in the workspace extensions project." : ""].filter(Boolean);
    return {
      installedVersion: getInstalledVersion(addon.name),
      ...(warnings.length ? { warning: warnings.join(" ") } : {}),
      peerOnly,
    };
  } finally {
    try {
      if (existsSync(archivePath)) rmSync(archivePath, { force: true });
      if (existsSync(stagingDir)) rmSync(stagingDir, { recursive: true, force: true });
    } catch (e) { void e; /* staging cleanup is best-effort */ }
  }
}

export async function handleGetAddons(
  json: (body: unknown, status?: number) => Response,
  url?: URL,
  inspect?: WebChannelLike["inspectAddonInstall"],
): Promise<Response> {
  const { catalog, urls, failedUrls } = await fetchMergedCatalog(resolveRequestedCatalogUrls(url));
  const catalogAddons = catalog?.addons ?? [];
  const known = new Set(catalogAddons.map(addon => addon.name));
  const localAddons = listInstalledAddonPackageDirs(join(getAddonsDir(), "node_modules")).flatMap(directory => {
    const pkg = readInstalledAddonPackage(directory)?.manifest;
    if (!isAddonPackageName(pkg?.name) || (!pkg.pi && !pkg.agents) || known.has(pkg.name) || getInstalledAddonPackageDir(pkg.name) !== directory) return [];
    return [{ slug: pkg.name, name: pkg.name, type: "extension", description: "Installed in the workspace extensions project.", local: true }];
  });
  if (!catalog && !localAddons.length) return json({ error: "Failed to fetch add-on catalog" }, 502);
  const addons = [...catalogAddons, ...localAddons].flatMap((addon: CatalogAddon & { local?: boolean }) => {
    const installedVersion = getInstalledVersion(addon.name);
    const plan = resolveAddonInstallSpec(addon);
    let installProblem: string | undefined, installedProblem: string | undefined, active: boolean | undefined;
    try {
      if (!addon.local) {
        const compatibility = readAddonInstallCompatibility(inspect, addon.name, addon.version, undefined, catalogCompatibleVersions(addon));
        installProblem = compatibility?.problem || (compatibility && !isPublicTarball(plan) ? nativeTarballRequired : undefined);
      }
    } catch (error) {
      if (!(error instanceof AddonInstallCompatibilityError)) throw error;
      installProblem = error.message;
    }
    if (inspect && installedVersion) {
      const directory = getInstalledAddonPackageDir(addon.name);
      if (directory) try {
        const result = readAddonInstallCompatibility(inspect, addon.name, installedVersion, directory, undefined, true);
        const problem = result?.problem ?? result?.activationProblem;
        active = result?.problem ? false : result?.active;
        if (problem) installedProblem = active ? problem : `The installed add-on is inactive: ${problem}`;
      } catch (error) {
        if (!(error instanceof AddonInstallCompatibilityError)) throw error;
        installedProblem = "The installed add-on's compatibility could not be verified.";
      }
    }
    if (installProblem && !installedVersion) return [];
    const hasUpdate = !installProblem && installedVersion && addon.version && installedVersion !== addon.version;
    return [{
      slug: addon.slug,
      name: addon.name,
      version: addon.version || null,
      type: addon.type || "extension",
      description: addon.description || "",
      path: addon.path || "",
      homepage: addon.homepage || "",
      tags: addon.tags || [],
      skills: addon.skills || [],
      installed: Boolean(installedVersion),
      installedVersion: installedVersion || null,
      hasUpdate: Boolean(hasUpdate),
      installKind: addon.local ? "local" : plan.kind,
      ...(addon.local ? { local: true } : {}),
      ...(active === undefined ? {} : { active }),
      ...(installProblem ? { installProblem } : {}),
      ...(installedProblem ? { installedProblem } : {}),
    }];
  });

  return json({ addons, source: catalog?.source || "", sources: urls, failed_sources: failedUrls });
}

export async function handleGetAddonWebEntries(
  json: (body: unknown, status?: number) => Response,
): Promise<Response> {
  return json({ entries: getInstalledAddonWebEntries() });
}

function parseAddonConfigApiPath(pathname: string): { addonId: string; action: string } | null {
  const match = /^\/agent\/addons\/api\/([^/]+)\/([a-z0-9-]+)$/i.exec(pathname);
  if (!match) return null;
  const addonId = decodeURIComponent(match[1] || '').trim();
  const action = decodeURIComponent(match[2] || '').trim();
  if (!addonId || !action) return null;
  return { addonId, action };
}

function parseAddonCommandJsonPayload(
  addonId: string,
  result: { message?: string; messages?: Array<{ text?: string; customType?: string }> },
): unknown {
  const candidates = [
    ...(Array.isArray(result.messages) ? result.messages : [])
      .filter((message) => message?.customType === addonId)
      .map((message) => message?.text || ''),
    result.message || '',
  ].map((value) => String(value || '').trim()).filter(Boolean);

  for (const candidate of candidates) {
    try {
      return JSON.parse(candidate);
    } catch {
      continue;
    }
  }
  throw new Error(`Add-on ${addonId} did not return valid JSON.`);
}

function isUnknownAddonCommandMessage(message: unknown): boolean {
  return /unknown extension command/i.test(String(message || ''));
}

function buildAddonSlashCommand(commandName: string, payload?: string): string {
  return payload ? `/${commandName} ${payload}` : `/${commandName}`;
}

async function applyAddonConfigSlashCommand(
  agentPool: SlashCommandInvoker,
  chatJid: string,
  commandBaseName: string,
  payload?: string,
): Promise<{ status: string; message?: string; messages?: Array<{ text?: string; customType?: string }> }> {
  let lastResult: { status: string; message?: string; messages?: Array<{ text?: string; customType?: string }> } | null = null;
  const maxSuffix = 8;

  for (let suffix = 0; suffix <= maxSuffix; suffix += 1) {
    const commandName = suffix === 0 ? commandBaseName : `${commandBaseName}:${suffix}`;
    const result = await agentPool.applySlashCommand(chatJid, buildAddonSlashCommand(commandName, payload));
    if (result.status === 'success') return result;
    lastResult = result;
    if (!isUnknownAddonCommandMessage(result.message)) return result;
  }

  return lastResult ?? { status: 'error', message: 'Add-on command failed' };
}

export async function handleAddonConfigApiRequest(
  req: Request,
  pathname: string,
  json: (body: unknown, status?: number) => Response,
  agentPool: SlashCommandInvoker,
  chatJid = 'web:default',
): Promise<Response | null> {
  const parsed = parseAddonConfigApiPath(pathname);
  if (!parsed) return null;
  if (req.method !== 'GET' && req.method !== 'POST') {
    return json({ error: 'Method not allowed' }, 405);
  }

  const method = req.method.toUpperCase();
  const directResponse = await handleRegisteredAddonConfigApiRequest(req, parsed.addonId, parsed.action, json);
  if (directResponse) {
    const transport: AddonConfigApiTransport = "direct_handler";
    recordAddonApiTransportSelection({ addonId: parsed.addonId, action: parsed.action, chatJid, method, path: pathname, transport });
    if (directResponse.status >= 400) {
      recordAddonApiFailure({
        addonId: parsed.addonId,
        action: parsed.action,
        chatJid,
        method,
        path: pathname,
        transport,
        status: directResponse.status,
        error: `HTTP ${directResponse.status}`,
      });
    } else {
      recordAddonApiSuccess({ addonId: parsed.addonId, action: parsed.action, chatJid, method, path: pathname, transport });
    }
    return directResponse;
  }

  const transport: AddonConfigApiTransport = "legacy_slash_command";
  recordAddonApiTransportSelection({ addonId: parsed.addonId, action: parsed.action, chatJid, method, path: pathname, transport });

  const fail = (body: unknown, status: number, error: unknown): Response => {
    recordAddonApiFailure({
      addonId: parsed.addonId,
      action: parsed.action,
      chatJid,
      method,
      path: pathname,
      transport,
      status,
      error,
    });
    return json(body, status);
  };

  const commandBaseName = `${parsed.addonId}-${parsed.action}-${req.method === 'GET' ? 'get' : 'set'}`;
  const payload = req.method === 'POST'
    ? JSON.stringify(await req.json().catch(() => ({})))
    : undefined;

  let result;
  try {
    result = await applyAddonConfigSlashCommand(agentPool, chatJid, commandBaseName, payload);
  } catch (error) {
    // No registered handler and no command path (native runtime): the add-on API does not exist.
    const message = String((error as Error)?.message || error);
    const missing = /slash command unavailable/i.test(message);
    return fail({ error: missing ? `Unknown add-on API: ${parsed.addonId}/${parsed.action}` : message }, missing ? 404 : 503, error);
  }
  if (result.status !== 'success') {
    const message = String(result.message || 'Add-on command failed');
    return fail({ error: message }, isUnknownAddonCommandMessage(message) ? 404 : 500, message);
  }

  try {
    const payloadJson = parseAddonCommandJsonPayload(parsed.addonId, result);
    recordAddonApiSuccess({ addonId: parsed.addonId, action: parsed.action, chatJid, method, path: pathname, transport });
    return json(payloadJson);
  } catch (error) {
    return fail({ error: String((error as Error)?.message || error) }, 502, error);
  }
}

export async function handleAddonAssetRequest(
  req: Request,
  pathname: string,
): Promise<Response | null> {
  if (req.method !== 'GET' && req.method !== 'HEAD') return null;
  const parsed = parseAddonAssetRequestPath(pathname);
  if (!parsed) return null;
  const packageDir = getInstalledAddonPackageDir(parsed.packageName);
  if (!packageDir || !isInstalledAddonAdmitted(packageDir)) return new Response('Not Found', { status: 404 });
  if (isRetiredCoreAddonEntry(parsed.packageName, parsed.relativePath)) {
    return new Response('Not Found', { status: 404 });
  }

  const resolvedPath = resolve(packageDir, parsed.relativePath);
  const packageRoot = resolve(packageDir);
  const relativeFromRoot = resolvedPath.slice(packageRoot.length);
  const insidePackageRoot = resolvedPath === packageRoot
    || relativeFromRoot.startsWith('/')
    || relativeFromRoot.startsWith('\\');
  if (!insidePackageRoot) {
    return new Response('Not Found', { status: 404 });
  }
  if (!existsSync(resolvedPath)) {
    return new Response('Not Found', { status: 404 });
  }
  const canonicalPackageRoot = realpathSync(packageDir);
  const canonicalPath = realpathSync(resolvedPath);
  const canonicalRelative = relative(canonicalPackageRoot, canonicalPath).replaceAll('\\', '/');
  if (canonicalRelative === '..' || canonicalRelative.startsWith('../') || canonicalRelative.startsWith('/')
      || isRetiredCoreAddonEntry(parsed.packageName, canonicalRelative)) {
    return new Response('Not Found', { status: 404 });
  }

  const mimeType = getAddonAssetMimeType(resolvedPath);
  const headers = {
    'Content-Type': mimeType,
    'Cache-Control': 'no-store',
  } as Record<string, string>;

  if (req.method === 'HEAD') {
    return new Response(null, { headers });
  }

  const extension = extname(resolvedPath).toLowerCase();
  if (extension === '.ts' || extension === '.tsx' || extension === '.jsx') {
    const code = new Bun.Transpiler({ loader: extension.slice(1) as 'ts' | 'tsx' | 'jsx' }).transformSync(readFileSync(resolvedPath, 'utf8'));
    return new Response(code, { headers });
  }
  // Already-built JS and data are browser assets, not server build inputs.
  return new Response(Bun.file(resolvedPath), { headers });
}

export async function handleInstallAddon(
  req: Request,
  json: (body: unknown, status?: number) => Response,
  url?: URL,
  inspect?: WebChannelLike["inspectAddonInstall"],
): Promise<Response> {
  let body: unknown;
  try { body = await req.json(); } catch { return json({ error: "Invalid JSON" }, 400); }

  const rawSlug = (body as Record<string, unknown> | null)?.slug;
  const slug = typeof rawSlug === "string" ? rawSlug.trim() : "";
  if (!slug) return json({ error: "Missing slug" }, 400);

  const { catalog } = await fetchMergedCatalog(resolveRequestedCatalogUrls(url));
  const addon = catalog?.addons?.find((a) => a.slug === slug);
  if (!addon) return json({ error: `Add-on "${slug}" not found in catalog` }, 404);

  const installPlan = resolveAddonInstallSpec(addon);
  const installPlanIsTarballUrl = isPublicTarball(installPlan);

  try {
    const compatibility = checkAddonInstall(inspect, addon.name, addon.version, undefined, catalogCompatibleVersions(addon));
    if (compatibility && !installPlanIsTarballUrl)
      throw new AddonInstallCompatibilityError(nativeTarballRequired);
    const addonsDir = ensureAddonsDir();
    const destDir = join(addonsDir, "node_modules", addon.name);
    if (installPlanIsTarballUrl) {
      addonLog.info("Installing add-on from public tarball URL", {
        operation: "addons.install.tarball",
        slug,
        spec: installPlan.spec,
      });
      const tarballInstall = await installAddonFromTarball(addonsDir, destDir, addon, installPlan, inspect);
      return json({
        ok: true,
        slug,
        name: addon.name,
        installedVersion: tarballInstall.installedVersion,
        installKind: installPlan.kind,
        installSpec: installPlan.spec,
        message: tarballInstall.peerOnly
          ? `Installed ${addon.name}@${tarballInstall.installedVersion || addon.version || "?"} via public tarball without installing redundant peer dependencies. Restart required to load.`
          : `Installed ${addon.name}@${tarballInstall.installedVersion || addon.version || "?"} via public tarball. Restart required to load.`,
        ...(tarballInstall.warning ? { warning: tarballInstall.warning } : {}),
      });
    }

    if (installPlan.kind === 'direct-download') {
      return json({ error: 'Catalog add-on installs must provide a tarball URL or package spec. Direct repo downloads are no longer supported.' }, 400);
    }

    addonLog.info("Installing add-on via explicit package spec", {
      operation: "addons.install.bun_add",
      slug,
      spec: installPlan.spec,
      installKind: installPlan.kind,
    });
    ensureWritableAddonsNodeModulesDir(addonsDir);
    const packageInstall = await (addonInstallTestHooks?.runBunCommand || runBunCommand)(["bun", "add", "--force", installPlan.spec], addonsDir);
    if (packageInstall.ok) {
      const installedVersion = getInstalledVersion(addon.name);
      return json({
        ok: true,
        slug,
        name: addon.name,
        installedVersion,
        installKind: installPlan.kind,
        installSpec: installPlan.spec,
        message: `Installed ${addon.name}@${installedVersion || addon.version || "?"} via ${installPlan.kind}. Restart required to load.`,
      });
    }

    const detail = packageInstall.stderr || packageInstall.stdout || `bun add exited ${packageInstall.exitCode}`;
    return json({ error: `Install failed: ${detail}` }, 500);
  } catch (e) {
    if (e instanceof AddonInstallCompatibilityError) return json({ error: e.message, code: e.status === 409 ? "addon_incompatible" : "addon_compatibility_unavailable" }, e.status);
    return json({ error: `Install failed: ${describeAddonOperationFailure('install', e)}` }, 500);
  }
}

export function handleRestartAddonRuntime(
  json: (body: unknown, status?: number) => Response,
): Response {
  setTimeout(() => {
    requestGracefulShutdown("web addons restart");
  }, WEB_RESTART_DELAY_MS);
  return json({
    ok: true,
    message: "Restarting piclaw… The UI should reconnect automatically.",
  });
}

export async function handleUninstallAddon(
  req: Request,
  json: (body: unknown, status?: number) => Response,
  url?: URL,
): Promise<Response> {
  let body: unknown;
  try { body = await req.json(); } catch { return json({ error: "Invalid JSON" }, 400); }

  const rawSlug = (body as Record<string, unknown> | null)?.slug;
  const slug = typeof rawSlug === "string" ? rawSlug.trim() : "";
  if (!slug) return json({ error: "Missing slug" }, 400);

  const { catalog } = await fetchMergedCatalog(resolveRequestedCatalogUrls(url));
  const addon = catalog?.addons?.find((a) => a.slug === slug);
  if (!addon) return json({ error: `Add-on "${slug}" not found in catalog` }, 404);

  const addonsDir = ensureAddonsDir();
  const uninstallPlan = resolveAddonInstallSpec(addon);
  if (uninstallPlan.kind === 'tarball' && /^https?:\/\//.test(uninstallPlan.spec)) {
    setAddonDependencyRecord(addonsDir, addon.name, uninstallPlan.spec);
  }
  const destDir = join(addonsDir, "node_modules", addon.name);

  try {
    const removal = await (addonInstallTestHooks?.runBunCommand || runBunCommand)(["bun", "remove", addon.name], addonsDir);
    let cleanup = { removed: false, deferred: false };
    let dependencyCleanup: { cleaned: boolean; error?: string } = { cleaned: false };
    if (!removal.ok) {
      cleanup = await removeAddonDirRobustly(destDir, addonsDir);
      dependencyCleanup = cleanupAddonDependencyRecord(addonsDir, addon.name);
    }

    if (!removal.ok && existsSync(destDir)) {
      const detail = removal.stderr || removal.stdout || `bun remove exited ${removal.exitCode}`;
      return json({ error: `Uninstall failed via bun remove: ${detail}` }, 500);
    }

    const warnings: string[] = [];
    if (!removal.ok) {
      const detail = removal.stderr || removal.stdout || `bun remove exited ${removal.exitCode}`;
      addonLog.warn("bun remove failed during addon uninstall; manual cleanup succeeded", {
        operation: "addon_uninstall.bun_remove_fallback",
        addon: addon.name,
        slug,
        exitCode: removal.exitCode,
        detail,
      });
      warnings.push(summarizeBunRemoveFailure(detail));
      if (cleanup.deferred) warnings.push('Locked files were moved aside for cleanup on restart.');
      if (dependencyCleanup.error) warnings.push(`package.json cleanup failed: ${dependencyCleanup.error}`);
    }

    return json({
      ok: true,
      slug,
      name: addon.name,
      message: `Removed ${addon.name}. Restart required to unload.`,
      ...(warnings.length ? { warning: warnings.join(' ') } : {}),
    });
  } catch (e) {
    return json({ error: `Uninstall failed: ${describeAddonOperationFailure('uninstall', e)}` }, 500);
  }
}
