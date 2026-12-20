import * as PiAi from "@earendil-works/pi-ai";
import * as PiAiCompat from "@earendil-works/pi-ai/compat";
import * as PiAiEstimate from "@earendil-works/pi-ai/utils/estimate";
import * as PiCodingAgent from "@earendil-works/pi-coding-agent";
import * as PiTelemetry from "@earendil-works/pi-telemetry";
import * as PiTui from "@earendil-works/pi-tui";
import * as Typebox from "typebox";
import { createHash } from "node:crypto";
import { existsSync, lstatSync, mkdirSync, readFileSync, readdirSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from "node:path";
import { isBuiltin } from "node:module";
import { pathToFileURL } from "node:url";
import satisfies from "semver/functions/satisfies.js";
import { getDataDir } from "../core/config.js";
import { compiledBuildIdentity, isCompiledCore } from "../runtime/compiled-build-identity.js";

const PEER_BRIDGE_KEY = Symbol.for("piclaw.compiled-addon-peers.v1");
const peerModules = new Map<string, Readonly<Record<string, unknown>>>([
  ["@earendil-works/pi-ai", freezeModule(PiAi)],
  ["@earendil-works/pi-ai/compat", freezeModule(PiAiCompat)],
  ["@earendil-works/pi-ai/utils/estimate", freezeModule(PiAiEstimate)],
  ["@earendil-works/pi-coding-agent", freezeModule(PiCodingAgent)],
  ["@earendil-works/pi-telemetry", freezeModule(PiTelemetry)],
  ["@earendil-works/pi-tui", freezeModule(PiTui)],
  ["typebox", freezeModule(Typebox)],
]);
const peers = Object.freeze({
  get(specifier: string): Readonly<Record<string, unknown>> | undefined { return peerModules.get(specifier); },
});
Object.defineProperty(globalThis, PEER_BRIDGE_KEY, { configurable: false, enumerable: false, writable: false, value: peers });

function freezeModule(value: object): Readonly<Record<string, unknown>> {
  return Object.freeze({ ...value });
}

export interface CompiledAddonSource {
  readonly packageDir: string;
  readonly manifest: string;
  readonly files: string;
}

type PreparedModules = Readonly<{
  entries: ReadonlyMap<string, string>;
  hashes: ReadonlyMap<string, string>;
  links: ReadonlyMap<string, string>;
}>;
const preparedSources = new WeakMap<object, PreparedModules>();
const preparedSourceKeys = new Map<string, PreparedModules>();
const sha256 = (bytes: Uint8Array) => createHash("sha256").update(bytes).digest("hex");
const sourceKey = (source: CompiledAddonSource) => sha256(Buffer.from(JSON.stringify([source.packageDir, source.manifest, source.files])));

function within(root: string, path: string): boolean {
  const rel = relative(root, path);
  return rel === "" || (!isAbsolute(rel) && rel !== ".." && !rel.startsWith(`..${sep}`));
}

function peerPackageName(specifier: string): string | undefined {
  if (specifier === "typebox" || specifier.startsWith("typebox/")) return "typebox";
  for (const name of ["@earendil-works/pi-coding-agent", "@earendil-works/pi-telemetry", "@earendil-works/pi-tui", "@earendil-works/pi-ai"]) {
    if (specifier === name || specifier.startsWith(`${name}/`)) return name;
  }
  return undefined;
}

function hostPeerVersions(): Readonly<Record<string, string>> {
  const identity = compiledBuildIdentity();
  if (!identity?.addonPeers) throw Error("Compiled Core has no verified add-on peer identity");
  return identity.addonPeers;
}

function assertPeerDeclaration(packageDir: string, manifest: Record<string, unknown>, specifier: string): void {
  const packageName = peerPackageName(specifier);
  if (!packageName) return;
  if (!peers.get(specifier)) throw Error(`Unsupported Core peer import: ${specifier}`);
  const peerDependencies = manifest.peerDependencies && typeof manifest.peerDependencies === "object" && !Array.isArray(manifest.peerDependencies)
    ? manifest.peerDependencies as Record<string, unknown> : {};
  const range = peerDependencies[packageName];
  if (typeof range !== "string" || !range.trim()) throw Error(`Add-on must declare ${packageName} as a peer dependency`);
  const version = hostPeerVersions()[packageName];
  if (!version || !satisfies(version, range, { includePrerelease: true })) {
    throw Error(`Add-on peer ${packageName} range ${JSON.stringify(range)} excludes the compiled Core ${version ?? "unknown"}`);
  }
  const shadow = join(packageDir, "node_modules", ...packageName.split("/"));
  if (existsSync(shadow)) throw Error(`Shadowed Core peer package is forbidden: ${shadow}`);
}

function bridgeCode(specifier: string): string {
  const module = peers.get(specifier);
  if (!module) throw Error(`Unsupported Core peer import: ${specifier}`);
  const key = JSON.stringify(specifier), reference = 'globalThis[Symbol.for("piclaw.compiled-addon-peers.v1")]';
  const names = Object.keys(module).filter(name => name === "default" || /^[$A-Z_a-z][$\w]*$/.test(name));
  const lines = [`const module = ${reference}.get(${key});`];
  names.forEach((name, index) => {
    lines.push(`const peerExport_${index} = module[${JSON.stringify(name)}];`);
    lines.push(`export { peerExport_${index} as ${name === "default" ? "default" : name} };`);
  });
  return lines.join("\n");
}

function moduleOutputPath(outputDir: string, packageDir: string, source: string): string {
  const rel = relative(packageDir, source);
  return join(outputDir, rel.replace(/\.(?:[cm]?[jt]s|tsx)$/i, ".mjs"));
}

type NativePackage = Readonly<{ packageDir: string; manifestPath: string; entry: string; manifest: Record<string, unknown> }>;

function packageName(specifier: string): string | undefined {
  const parts = specifier.split("/");
  return specifier.startsWith("@") && parts.length > 1 ? `${parts[0]}/${parts[1]}` : parts[0] || undefined;
}

function resolveNativePackage(specifier: string, importer: string, installedNodeModules: string): NativePackage | undefined {
  const name = packageName(specifier);
  if (!name || specifier.startsWith(".") || isBuiltin(specifier)) return;
  let entry: string;
  try { entry = realpathSync(Bun.resolveSync(specifier, dirname(importer))); }
  catch { return; }
  let directory = dirname(entry);
  while (within(installedNodeModules, directory)) {
    const manifestPath = join(directory, "package.json");
    if (existsSync(manifestPath)) {
      const manifest = JSON.parse(readFileSync(manifestPath, "utf8")) as Record<string, unknown>;
      if (manifest.name === name && manifest.napi && typeof manifest.napi === "object") return { packageDir: directory, manifestPath, entry, manifest };
    }
    if (dirname(directory) === directory) break;
    directory = dirname(directory);
  }
}

function nativeBridge(entry: string): string {
  return `const { createRequire } = require("node:module");\nmodule.exports = createRequire(__filename)(${JSON.stringify(entry)});\n`;
}

function resolveDeclaredNativePackage(name: string, packageDir: string, installedNodeModules: string): NativePackage | undefined {
  const candidates = [join(packageDir, "node_modules", ...name.split("/")), join(installedNodeModules, ...name.split("/"))];
  for (const candidate of candidates) {
    const manifestPath = join(candidate, "package.json");
    if (!existsSync(manifestPath)) continue;
    const manifest = JSON.parse(readFileSync(manifestPath, "utf8")) as Record<string, unknown>;
    if (manifest.name !== name || !manifest.napi || typeof manifest.napi !== "object") continue;
    const entry = typeof manifest.main === "string" && existsSync(join(candidate, manifest.main))
      ? realpathSync(join(candidate, manifest.main))
      : existsSync(join(candidate, "index.js")) ? realpathSync(join(candidate, "index.js")) : manifestPath;
    return { packageDir: realpathSync(candidate), manifestPath: realpathSync(manifestPath), entry, manifest };
  }
}

function validateOutput(outputRoot: string, packageDir: string, sourceFiles: readonly string[], outputs: readonly Bun.BuildArtifact[]): Readonly<PreparedModules> {
  const entries = new Map<string, string>(), hashes = new Map<string, string>();
  for (const source of sourceFiles) {
    const expected = moduleOutputPath(outputRoot, packageDir, source);
    if (!outputs.some(output => resolve(output.path) === resolve(expected))) throw Error(`Compiled add-on entry missing: ${relative(packageDir, source)}`);
    const bytes = readFileSync(expected);
    entries.set(resolve(source), resolve(expected)); hashes.set(resolve(expected), sha256(bytes));
  }
  for (const output of outputs) hashes.set(resolve(output.path), sha256(readFileSync(output.path)));
  return Object.freeze({ entries, hashes, links: new Map() });
}

async function buildModules(source: CompiledAddonSource, packageDir: string, moduleFiles: readonly string[]): Promise<Readonly<PreparedModules>> {
  const manifest = JSON.parse(source.manifest) as Record<string, unknown>;
  const realPackageDir = realpathSync(packageDir);
  if (realPackageDir !== resolve(packageDir)) throw Error("Installed add-on package directory must not be a link");
  let installedNodeModules = realPackageDir;
  while (basename(installedNodeModules) !== "node_modules" && dirname(installedNodeModules) !== installedNodeModules)
    installedNodeModules = dirname(installedNodeModules);
  if (basename(installedNodeModules) !== "node_modules") throw Error("Installed add-on package is outside node_modules");
  const files = [...new Set(moduleFiles.map(file => resolve(file)))].sort();
  for (const file of files) {
    if (!within(realPackageDir, file) || !existsSync(file) || !lstatSync(file).isFile()) throw Error(`Compiled add-on module escapes package: ${file}`);
  }
  const declaredPeers = manifest.peerDependencies && typeof manifest.peerDependencies === "object" && !Array.isArray(manifest.peerDependencies)
    ? Object.keys(manifest.peerDependencies as object) : [];
  for (const peer of declaredPeers) assertPeerDeclaration(packageDir, manifest, peer);
  if (!files.length) {
    const empty = Object.freeze<PreparedModules>({ entries: new Map(), hashes: new Map(), links: new Map() });
    preparedSources.set(source, empty); preparedSourceKeys.set(sourceKey(source), empty);
    return empty;
  }
  const identity = compiledBuildIdentity();
  if (!identity?.addonLoaderSha256) throw Error("Compiled add-on loading requires verified loader identity");
  const key = sha256(Buffer.from(JSON.stringify({ files: source.files, modules: files.map(file => relative(packageDir, file)), peers: identity.addonPeers, loader: identity.addonLoaderSha256 })));
  const cacheRoot = join(getDataDir(), "addon-module-cache", key);
  const receiptPath = join(cacheRoot, "receipt.json");
  if (existsSync(receiptPath)) {
    try {
      const receipt = JSON.parse(readFileSync(receiptPath, "utf8")) as { entries: Record<string, string>; hashes: Record<string, string>; links: Record<string, string> };
      const entries = new Map(Object.entries(receipt.entries)), hashes = new Map(Object.entries(receipt.hashes));
      const links = new Map(Object.entries(receipt.links ?? {}));
      for (const [path, hash] of hashes) if (sha256(readFileSync(path)) !== hash) throw Error(`Prepared add-on module changed: ${path}`);
      for (const [path, target] of links) if (lstatSync(path).isSymbolicLink() !== true || realpathSync(path) !== target) throw Error(`Prepared add-on link changed: ${path}`);
      for (const file of files) if (!entries.has(file)) throw Error(`Prepared add-on entry missing: ${file}`);
      const prepared = Object.freeze({ entries, hashes, links });
      preparedSources.set(source, prepared); preparedSourceKeys.set(sourceKey(source), prepared);
      return prepared;
    } catch { rmSync(cacheRoot, { recursive: true, force: true }); }
  }
  mkdirSync(cacheRoot, { recursive: true, mode: 0o700 });
  const outputRoot = join(cacheRoot, "modules"), peerRoot = join(cacheRoot, "peers");
  mkdirSync(peerRoot, { recursive: true, mode: 0o700 });
  const importedPeers = new Set<string>();
  const nativePackages = new Map<string, NativePackage>();
  const nativeBridges = new Set<string>();
  const declaredDependencies = manifest.dependencies && typeof manifest.dependencies === "object" && !Array.isArray(manifest.dependencies)
    ? Object.keys(manifest.dependencies as object) : [];
  for (const dependency of declaredDependencies) {
    const native = resolveDeclaredNativePackage(dependency, packageDir, installedNodeModules);
    if (native) nativePackages.set(dependency, native);
  }
  const externalRoot = join(outputRoot, "node_modules");
  mkdirSync(externalRoot, { recursive: true, mode: 0o700 });
  for (const [name, native] of nativePackages) {
    const link = join(externalRoot, ...name.split("/"));
    mkdirSync(dirname(link), { recursive: true, mode: 0o700 });
    symlinkSync(native.packageDir, link, "dir");
  }
  try {
    const result = await Bun.build({
      entrypoints: files,
      root: packageDir,
      outdir: outputRoot,
      target: "bun",
      format: "esm",
      splitting: true,
      sourcemap: "none",
      metafile: true,
      naming: { entry: "[dir]/[name].mjs", chunk: "chunks/[hash].mjs", asset: "assets/[name]-[hash].[ext]" },
      plugins: [{ name: "piclaw-compiled-addon-peers", setup(builder) {
        builder.onResolve({ filter: /./ }, args => {
          const peer = peerPackageName(args.path);
          if (peer) {
            assertPeerDeclaration(packageDir, manifest, args.path);
            importedPeers.add(args.path);
            const bridge = join(peerRoot, `${sha256(Buffer.from(args.path)).slice(0, 16)}.mjs`);
            writeFileSync(bridge, bridgeCode(args.path), { mode: 0o600 });
            return { path: pathToFileURL(bridge).href, external: true };
          }
          if (!args.importer) return undefined;
          if (!args.path.startsWith(".")) {
            const native = resolveNativePackage(args.path, args.importer, installedNodeModules);
            if (!native) return undefined;
            nativePackages.set(args.path, native);
            nativeBridges.add(args.path);
            const bridge = join(peerRoot, `${sha256(Buffer.from(`native:${args.path}`)).slice(0, 16)}.cjs`);
            writeFileSync(bridge, nativeBridge(native.entry), { mode: 0o600 });
            return { path: pathToFileURL(bridge).href, external: true };
          }
          try {
            const resolved = Bun.resolveSync(args.path, dirname(args.importer));
            if (!within(installedNodeModules, resolved)) return undefined;
            return { path: resolved };
          } catch { return undefined; }
        });
      } }],
    });
    if (!result.success) throw Error(`Installed add-on compilation failed: ${result.logs.map(log => log.message).join("; ")}`);
    const bridgeFiles = new Set<string>();
    for (const peer of importedPeers) bridgeFiles.add(pathToFileURL(join(peerRoot, `${sha256(Buffer.from(peer)).slice(0, 16)}.mjs`)).href);
    for (const specifier of nativeBridges) bridgeFiles.add(pathToFileURL(join(peerRoot, `${sha256(Buffer.from(`native:${specifier}`)).slice(0, 16)}.cjs`)).href);
    // Input graphs include unused export-condition branches and Bun's generated
    // code-split entry points, which are not runtime imports. Validate only the
    // actual output graph so installed dependencies remain self-contained.
    for (const output of Object.values(result.metafile?.outputs ?? {})) for (const dependency of output.imports as Array<{ path: string; external?: boolean }>) {
      if (!dependency.external) continue;
      if (!bridgeFiles.has(dependency.path) && !isBuiltin(dependency.path)) throw Error(`Unverified add-on external import: ${dependency.path}`);
    }
    const prepared = validateOutput(outputRoot, packageDir, files, result.outputs);
    const hashes = new Map(prepared.hashes);
    for (const peer of importedPeers) {
      const bridge = join(peerRoot, `${sha256(Buffer.from(peer)).slice(0, 16)}.mjs`);
      hashes.set(bridge, sha256(readFileSync(bridge)));
    }
    for (const [specifier, native] of nativePackages) {
      if (nativeBridges.has(specifier)) {
        const bridge = join(peerRoot, `${sha256(Buffer.from(`native:${specifier}`)).slice(0, 16)}.cjs`);
        hashes.set(bridge, sha256(readFileSync(bridge)));
      }
      hashes.set(native.entry, sha256(readFileSync(native.entry)));
      hashes.set(native.manifestPath, sha256(readFileSync(native.manifestPath)));
      const optional = native.manifest.optionalDependencies && typeof native.manifest.optionalDependencies === "object"
        ? Object.keys(native.manifest.optionalDependencies as object) : [];
      for (const dependency of optional) {
        const nativeDir = join(installedNodeModules, ...dependency.split("/"));
        if (!existsSync(nativeDir)) continue;
        const manifestPath = join(nativeDir, "package.json");
        if (existsSync(manifestPath)) hashes.set(manifestPath, sha256(readFileSync(manifestPath)));
        for (const file of readdirSync(nativeDir, { withFileTypes: true })) {
          const path = join(nativeDir, file.name);
          if (file.isFile() && file.name.endsWith(".node")) hashes.set(path, sha256(readFileSync(path)));
        }
      }
    }
    const links = new Map<string, string>();
    for (const [name, native] of nativePackages) links.set(join(externalRoot, ...name.split("/")), native.packageDir);
    const final = Object.freeze({ entries: prepared.entries, hashes, links });
    writeFileSync(receiptPath, JSON.stringify({
      entries: Object.fromEntries(final.entries), hashes: Object.fromEntries(final.hashes), links: Object.fromEntries(final.links), importedPeers: [...importedPeers].sort(),
    }), { mode: 0o600 });
    preparedSources.set(source, final); preparedSourceKeys.set(sourceKey(source), final);
    return final;
  } catch (error) {
    rmSync(cacheRoot, { recursive: true, force: true });
    throw error;
  }
}

export async function prepareCompiledAddonModules(source: CompiledAddonSource, packageDir: string, moduleFiles: readonly string[]): Promise<void> {
  if (!isCompiledCore()) return;
  await buildModules(source, packageDir, moduleFiles);
}

export function preparedAddonModulePath(source: CompiledAddonSource, sourcePath: string): string {
  const path = resolve(sourcePath);
  if (!isCompiledCore()) return path;
  const prepared = preparedSources.get(source) ?? preparedSourceKeys.get(sourceKey(source));
  if (!prepared) throw Error(`Installed add-on modules are not prepared for ${relative(source.packageDir, path)}`);
  const output = prepared.entries.get(path);
  if (!output) throw Error(`Installed add-on module is not prepared: ${relative(source.packageDir, path)}`);
  const expected = prepared.hashes.get(output);
  if (!expected || sha256(readFileSync(output)) !== expected) throw Error(`Prepared add-on module changed: ${output}`);
  return output;
}

export async function importPreparedAddonModule<T extends Record<string, unknown>>(source: CompiledAddonSource, sourcePath: string): Promise<T> {
  const path = preparedAddonModulePath(source, sourcePath);
  return await import(pathToFileURL(path).href) as T;
}

export function assertPreparedAddonModulesCurrent(source: CompiledAddonSource): void {
  if (!isCompiledCore()) return;
  const prepared = preparedSources.get(source) ?? preparedSourceKeys.get(sourceKey(source));
  if (!prepared) throw Error("Installed add-on modules are not prepared");
  for (const [path, hash] of prepared.hashes) if (sha256(readFileSync(path)) !== hash) throw Error(`Prepared add-on module changed: ${path}`);
  for (const [path, target] of prepared.links) if (lstatSync(path).isSymbolicLink() !== true || realpathSync(path) !== target) throw Error(`Prepared add-on link changed: ${path}`);
}
