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

export type ProviderExtensionSource = Readonly<{
  name: string; version: string; packageDir: string; entries: readonly string[]; manifest: string; files: string;
}>;

/** Inspect data only. This fingerprint detects changed local package bytes; it
 * is not a signature, nor does the extension API sandbox trusted JS. */
export function inspectProviderExtension(name: string, directory: string, version?: string): ProviderExtensionSource {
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
  const declared = pkg.pi?.extensions;
  const entries = resolveAddonPackageEntries(packageDir, declared);
  if (!Array.isArray(declared) || entries.length === 0 || entries.length !== declared.length || new Set(entries).size !== entries.length ||
    entries.some(entry => realpathSync(entry) !== entry || !/\.(?:[cm]?[jt]s|tsx)$/.test(entry)))
    throw Error("Declare existing, distinct package files in pi.extensions");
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
  return Object.freeze({ name, version: pkg.version, packageDir, entries: Object.freeze(entries), manifest, files: hash.digest("hex") });
}
