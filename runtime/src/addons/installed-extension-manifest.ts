import { createHash } from "node:crypto";
import { lstatSync, readFileSync, readdirSync, realpathSync } from "node:fs";
import { join, relative, resolve, sep } from "node:path";
import { valid } from "semver";
import { checkAddonCoreCompatibility, readDeclaredCompatibleVersions } from "./core-compatibility.js";
import { resolveAddonPackageEntries } from "./package-entries.js";

export function isAddonPackageName(name: unknown): name is string {
  return typeof name === "string" && name.length <= 214 && /^(?:@[a-z0-9][a-z0-9._-]*\/)?[a-z0-9][a-z0-9._-]*$/.test(name);
}

/** A direct install into the operator's extensions project is approval. Do not
 * infer approval from a package's own manifest, a dependency, or a catalog. */
export function isDirectlyInstalledExtension(workspace: string, name: string): boolean {
  try {
    const path = join(workspace, ".pi/extensions/package.json");
    if (!lstatSync(path).isFile() || realpathSync(path) !== path) return false;
    const { dependencies } = JSON.parse(readFileSync(path, "utf8"));
    return !!dependencies && Object.hasOwn(dependencies, name) && typeof dependencies[name] === "string" && !!dependencies[name].trim();
  } catch { return false; }
}

export type InstalledExtensionSource = Readonly<{
  name: string; version: string; packageDir: string; entries: readonly string[]; runtimeEntries: readonly string[];
  webEntries: readonly string[]; skillPaths: readonly string[]; unavailableResources: readonly string[];
  manifest: string; files: string;
}>;

/** Inspect data only. This fingerprint detects changed local package bytes; it
 * is not a signature, nor does the extension API sandbox trusted JS. */
export function inspectInstalledExtension(name: string, directory: string, version?: string): InstalledExtensionSource {
  const packageDir = resolve(directory);
  if (!isAddonPackageName(name) || realpathSync(packageDir) !== packageDir) throw Error("Invalid extension package directory");
  const path = join(packageDir, "package.json");
  if (!lstatSync(path).isFile()) throw Error("Extension package.json must be a regular file");
  const manifest = readFileSync(path, "utf8");
  const pkg = JSON.parse(manifest);
  if (pkg?.name !== name || typeof pkg.version !== "string" || !valid(pkg.version) || (version && pkg.version !== version))
    throw Error("Extension package name or version does not match");
  const range = readDeclaredCompatibleVersions(pkg);
  if (range !== undefined) {
    const compatibility = checkAddonCoreCompatibility(name, range);
    if (!compatibility.compatible) throw Error(compatibility.problem);
  }
  const entryFiles = (label: string, declared: unknown, executable = true) => {
    if (declared === undefined) return [];
    const entries = resolveAddonPackageEntries(packageDir, declared);
    if (!Array.isArray(declared) || entries.length !== declared.length || new Set(entries).size !== entries.length ||
      entries.some(entry => realpathSync(entry) !== entry || (executable && !/\.(?:[cm]?[jt]s|tsx)$/.test(entry))))
      throw Error(`Declare existing, distinct package files in ${label}`);
    return entries;
  };
  const entries = entryFiles("pi.extensions", pkg.pi?.extensions);
  const runtimeEntries = entryFiles("pi.runtime.entries", pkg.pi?.runtime?.entries);
  const webEntries = entryFiles("pi.web.entries", pkg.pi?.web?.entries, false);
  const skillPaths = (declared: unknown) => {
    if (declared === undefined) return [];
    if (!Array.isArray(declared)) throw Error("Declare package skill paths in pi.skills");
    return declared.map((value: unknown) => {
      if (typeof value !== "string") throw Error("Invalid package skill path");
      const path = resolve(packageDir, value);
      if (!path.startsWith(`${packageDir}${sep}`) || realpathSync(path) !== path) throw Error("Package skill path escapes its package");
      const stat = lstatSync(path);
      if (!stat.isDirectory() && !stat.isFile()) throw Error("Invalid package skill path");
      return path;
    });
  };
  const skills = [...new Set([...skillPaths(pkg.pi?.skills),
    ...skillPaths(Array.isArray(pkg.agents?.skills) ? pkg.agents.skills.map((skill: { path?: unknown }) => skill?.path) : undefined)])];
  const unavailableResources = ["prompts", "themes"].filter(kind => Array.isArray(pkg.pi?.[kind]) && pkg.pi[kind].length);
  if (!entries.length && !runtimeEntries.length && !webEntries.length && !skills.length && !unavailableResources.length)
    throw Error("Package does not declare Pi extension entries or resources");
  const hash = createHash("sha256");
  const walk = (dir: string) => {
    for (const item of readdirSync(dir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
      if (item.name === "node_modules" || item.name === ".git") continue;
      const file = join(dir, item.name);
      if (item.isDirectory()) walk(file);
      else {
        if (!item.isFile()) throw Error("Extension package files must be regular files");
        hash.update(JSON.stringify([relative(packageDir, file).split(sep).join("/"), createHash("sha256").update(readFileSync(file)).digest("hex")]));
      }
    }
  };
  walk(packageDir);
  return { name, version: pkg.version, packageDir, entries, runtimeEntries, webEntries, skillPaths: skills, unavailableResources, manifest, files: hash.digest("hex") };
}
