import {
  existsSync,
  readFileSync,
  readdirSync,
  realpathSync,
  statSync,
} from "node:fs";
import { isAbsolute, join, posix, relative, resolve, sep } from "node:path";

export type AddonPackageManifest = {
  name?: string;
  pi?: Record<string, unknown>;
  agents?: Record<string, unknown>;
};

export interface InstalledAddonPackage {
  packageDir: string;
  manifest: AddonPackageManifest;
}

// The native backend lends its qualified startup selection to secondary
// discovery. Raw discovery remains available to the release/source audit.
type InstalledAddonAdmission = (packageDir: string, executable?: string) => boolean;
type InstalledAddonResolver = (packageDir: string, executable: string) => string;
let admission: InstalledAddonAdmission | null | undefined;
let executableResolver: InstalledAddonResolver | null | undefined;
export function bindInstalledAddonDiscovery(check: InstalledAddonAdmission, resolveExecutable?: InstalledAddonResolver): () => void {
  if (admission) throw Error("Installed add-on discovery is already bound");
  admission = check;
  executableResolver = resolveExecutable ?? null;
  // Closing a native owner never re-enables legacy discovery between backends.
  return () => { if (admission === check) { admission = null; executableResolver = null; } };
}
export function isInstalledAddonAdmitted(packageDir: string, executable?: string): boolean {
  return admission === undefined || (admission?.(packageDir, executable) ?? false);
}

export function resolveInstalledAddonExecutable(packageDir: string, executable: string): string {
  if (!isInstalledAddonAdmitted(packageDir, executable)) throw Error(`Installed add-on module is not admitted: ${executable}`);
  return executableResolver ? executableResolver(packageDir, executable) : executable;
}

function isInside(root: string, candidate: string): boolean {
  const path = relative(root, candidate);
  return path === "" || (!isAbsolute(path) && path !== ".." && !path.startsWith(`..${sep}`));
}

/** List installed scoped and unscoped add-on package roots in directory order. */
export function listInstalledAddonPackageDirs(addonsNodeModulesDir: string): string[] {
  if (!existsSync(addonsNodeModulesDir)) return [];
  const results: string[] = [];
  for (const entry of readdirSync(addonsNodeModulesDir, { withFileTypes: true })) {
    if (!entry.isDirectory() && !entry.isSymbolicLink()) continue;
    const entryPath = join(addonsNodeModulesDir, entry.name);
    if (!existsSync(entryPath)) continue;
    if (entry.name.startsWith("@")) {
      try {
        for (const scoped of readdirSync(entryPath, { withFileTypes: true })) {
          if (!scoped.isDirectory() && !scoped.isSymbolicLink()) continue;
          const scopedPath = join(entryPath, scoped.name);
          if (existsSync(scopedPath)) results.push(scopedPath);
        }
      } catch {
        continue;
      }
      continue;
    }
    results.push(entryPath);
  }
  return results.sort();
}

/** Shared installed extension discovery for session and application lifetimes. */
export function getInstalledAddonExtensionPaths(workspaceDir: string): string[] {
  const paths: string[] = [];
  for (const packageDir of listInstalledAddonPackageDirs(join(workspaceDir, ".pi", "extensions", "node_modules"))) {
    const addon = readInstalledAddonPackage(packageDir);
    if (addon) paths.push(...resolveActiveAddonEntries(packageDir, addon.manifest, addon.manifest.pi?.extensions));
  }
  return paths;
}

/** Read one installed package manifest, or null when absent/malformed. */
export function readInstalledAddonPackage(packageDir: string): InstalledAddonPackage | null {
  const packageJsonPath = join(packageDir, "package.json");
  if (!existsSync(packageJsonPath)) return null;
  try {
    const manifest = JSON.parse(readFileSync(packageJsonPath, "utf8")) as AddonPackageManifest;
    if (!manifest || typeof manifest !== "object" || Array.isArray(manifest)) return null;
    return { packageDir, manifest };
  } catch {
    return null;
  }
}

/**
 * Resolve declared package files using lexical and realpath containment.
 * Declaration order and duplicates are preserved.
 */
export function resolveAddonPackageEntries(packageDir: string, declared: unknown): string[] {
  if (!Array.isArray(declared)) return [];

  let realPackageDir: string;
  try {
    realPackageDir = realpathSync(packageDir);
  } catch {
    return [];
  }

  const entries: string[] = [];
  for (const value of declared) {
    if (typeof value !== "string") continue;
    const relativePath = value.trim();
    if (!relativePath || isAbsolute(relativePath)) continue;

    const fullPath = resolve(packageDir, relativePath);
    if (!isInside(resolve(packageDir), fullPath)) continue;
    try {
      if (!statSync(fullPath).isFile()) continue;
      const realEntryPath = realpathSync(fullPath);
      if (!isInside(realPackageDir, realEntryPath)) continue;
      entries.push(fullPath);
    } catch {
      continue;
    }
  }
  return entries;
}

const RETIRED_CORE_ADDON_NAMES = new Set([
  "@rcarmo/piclaw-addon-plan-sidebar",
  "@rcarmo/piclaw-addon-delegate",
  "@rcarmo/piclaw-addon-goal",
]);
const RETIRED_AGGREGATE_ADDON_SLUGS = ["plan-sidebar", "delegate", "goal"];

export function isRetiredCoreAddon(name: unknown): boolean {
  return typeof name === "string" && RETIRED_CORE_ADDON_NAMES.has(name);
}

/** Whether a package-relative asset belongs to an add-on retired into Core. */
export function isRetiredCoreAddonPackage(manifest: AddonPackageManifest): boolean {
  if (isRetiredCoreAddon(manifest.name)) return true;
  if (manifest.name !== "@rcarmo/piclaw-addons" || !manifest.pi || typeof manifest.pi !== "object") return false;
  const pi = manifest.pi as Record<string, unknown>;
  const runtime = pi.runtime && typeof pi.runtime === "object" ? pi.runtime as Record<string, unknown> : {};
  const web = pi.web && typeof pi.web === "object" ? pi.web as Record<string, unknown> : {};
  const declared = [pi.extensions, runtime.entries, web.entries].flatMap(value => Array.isArray(value) ? value : []);
  return declared.length > 0 && declared.every(path => typeof path === "string" && isRetiredCoreAddonEntry(manifest.name, path));
}

export function isRetiredCoreAddonEntry(packageName: unknown, relativePath: string): boolean {
  if (isRetiredCoreAddon(packageName)) return true;
  if (packageName !== "@rcarmo/piclaw-addons") return false;
  const normalized = posix.normalize(relativePath.replaceAll("\\", "/"));
  return RETIRED_AGGREGATE_ADDON_SLUGS.some(slug =>
    normalized === `addons/${slug}` || normalized.startsWith(`addons/${slug}/`));
}

/** Core owns Plan, Delegate and Goal. Filter retired entries before evaluation (including
 * old aggregate installs), not after their import-time hooks/API have registered. */
export function resolveActiveAddonEntries(packageDir: string, manifest: AddonPackageManifest, declared: unknown): string[] {
  if (isRetiredCoreAddon(manifest.name)) return [];
  return resolveAddonPackageEntries(packageDir, declared).filter(entry => {
    const relativePath = relative(packageDir, entry).replaceAll("\\", "/");
    return (manifest.name !== "@rcarmo/piclaw-addons" || relativePath.startsWith("addons/"))
      && !isRetiredCoreAddonEntry(manifest.name, relativePath);
  });
}
