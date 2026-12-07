import { createHash } from "node:crypto";
import { patchCodexSseSource } from "../../../runtime/src/runtime/codex-sse-loader.js";
import { mkdtemp, readdir, readFile, rm, stat } from "node:fs/promises";
import { join, resolve } from "node:path";
import { tmpdir } from "node:os";

const base = resolve(import.meta.dir, "..");
const manifestPath = join(base, "provenance-1.8.0.json");
const erasurePackage = "@earendil-works/pi-durable@1.8.0";
const erasurePatch = "patches/pi-durable@1.8.0.piclaw-session-erase.patch";
const ssePackage = "@earendil-works/pi-ai@1.8.0";
const ssePatch = "patches/pi-ai@1.8.0.direct-utf8-sse.patch";
const root = resolve(base, "../..");
const engine = join(root, "runtime/durable-engine");
const names = ["chord", "pi-ai", "pi-codemode", "pi-durable", "pi-mcp", "pi-telemetry"];
type PackageEvidence = { name: string; version: string; tarball: string; sha1: string; integrity: string; files: Record<string, string> };
type Evidence = { registry: string; recordedAt: string; packages: PackageEvidence[] };
const digest = (bytes: Uint8Array, algorithm = "sha256", encoding: "hex" | "base64" = "hex") => createHash(algorithm).update(bytes).digest(encoding);
async function filesAt(dir: string, allowBunPatchMarker = false): Promise<Record<string, string>> {
  const files: Record<string, string> = Object.create(null);
  let markerSeen = false;
  async function walk(relative: string) {
    for (const entry of await readdir(join(dir, relative), { withFileTypes: true })) {
      // Nested dependency installations are not published package payload.
      if (entry.isDirectory() && entry.name === "node_modules") continue;
      const path = join(relative, entry.name);
      if (entry.isDirectory()) await walk(path);
      else if (entry.isFile()) {
        const bytes = await readFile(join(dir, path));
        // Bun uses an install-specific unpadded hexadecimal empty cache marker for patched packages.
        // Admit no other sidecar or changed payload, and only at package root.
        if (allowBunPatchMarker && !relative && /^\.bun-tag-[a-f0-9]{1,16}$/.test(entry.name) && bytes.length === 0 && !markerSeen) markerSeen = true;
        else files[path] = digest(bytes);
      } else throw new Error(`Unexpected non-file package entry: ${path}`);
    }
  }
  await walk("");
  return Object.fromEntries(Object.entries(files).sort(([a], [b]) => a.localeCompare(b)));
}
function equal(actual: unknown, expected: unknown, label: string) {
  if (JSON.stringify(actual) !== JSON.stringify(expected)) throw new Error(`Provenance mismatch: ${label}`);
}
async function verifyOverlay(path: string, pkg: string, patchPath: string, upstream: Uint8Array) {
  const receipt = await Bun.file(join(base, path)).json() as {
    version: number; package: string; upstreamManifestSha256: string;
    patch: string; patchSha256: string; files: Record<string, string>;
  };
  equal(receipt.version, 1, `${pkg} overlay receipt version`);
  equal(receipt.package, pkg, `${pkg} overlay package`);
  equal(receipt.patch, patchPath, `${pkg} overlay path`);
  equal(receipt.upstreamManifestSha256, digest(upstream), `${pkg} overlay upstream manifest`);
  const patch = await readFile(join(engine, patchPath));
  equal(digest(patch), receipt.patchSha256, `${pkg} overlay patch bytes`);
  const patchText = patch.toString("utf8");
  const changedPaths = [...patchText.matchAll(/^diff --git a\/(\S+) b\/\1$/gm)].map(match => match[1]).sort();
  const addedPaths = new Set([...patchText.matchAll(/^diff --git a\/(\S+) b\/\1\nnew file mode 100644\n(?:index [^\n]+\n)?--- \/dev\/null\n\+\+\+ b\/\1$/gm)].map(match => match[1]));
  equal(changedPaths, Object.keys(receipt.files).sort(), `${pkg} overlay file set`);
  return { receipt, addedPaths };
}

async function verifySelection(dir: string, selection?: Record<string, string>) {
  const lock = Bun.JSON5.parse(await Bun.file(join(dir, "bun.lock")).text()) as {
    packages: Record<string, unknown[]>; patchedDependencies?: Record<string, string>;
  };
  const manifest = await Bun.file(join(dir, "package.json")).json();
  equal(lock.patchedDependencies, selection, `${dir} overlay lock selection`);
  equal(manifest.patchedDependencies, selection, `${dir} overlay manifest selection`);
  return lock.packages;
}

export async function verifyProvenance() {
  const upstream = await readFile(manifestPath);
  const evidence: Evidence = JSON.parse(upstream.toString("utf8"));
  const erasure = await verifyOverlay("provenance-piclaw-erasure-1.8.0.json", erasurePackage, erasurePatch, upstream);
  const sse = await verifyOverlay("provenance-piclaw-codex-sse-1.8.0.json", ssePackage, ssePatch, upstream);
  const privatePackages = await verifySelection(engine, { [ssePackage]: ssePatch, [erasurePackage]: erasurePatch });
  // The Root A2UI compatibility patch must never patch the Root SDK itself.
  const rootPackages = await verifySelection(root, { "@a2ui/web_core@0.15.0": "patches/@a2ui%2Fweb_core@0.15.0.patch" });
  equal(evidence.packages.map(p => p.name), names.map(n => `@earendil-works/${n}`), "package closure");
  for (const pkg of evidence.packages) {
    equal(pkg.version, "1.8.0", pkg.name);
    equal(privatePackages[pkg.name]?.at(-1), pkg.integrity, `${pkg.name} lock integrity`);
    const key = `${pkg.name}@${pkg.version}`;
    const overlay = key === erasurePackage ? erasure : key === ssePackage ? sse : undefined;
    // Package paths are keys, not object properties with inherited setters.
    const expected: Record<string, string> = Object.assign(Object.create(null), pkg.files);
    if (overlay) {
      for (const [path, hash] of Object.entries(overlay.receipt.files)) {
        if (Object.hasOwn(expected, path) === overlay.addedPaths.has(path) || !/^[a-f0-9]{64}$/.test(hash) || expected[path] === hash) {
          throw Error(`Invalid local overlay file receipt: ${path}`);
        }
        expected[path] = hash;
      }
    }
    const payload = Object.fromEntries(Object.entries(expected).sort(([a], [b]) => a.localeCompare(b)));
    const privatePackage = join(engine, "node_modules", pkg.name);
    equal(await filesAt(privatePackage, !!overlay), payload, `${pkg.name} installed private bytes`);
    if (overlay === sse) {
      equal(rootPackages[pkg.name]?.at(-1), pkg.integrity, `${pkg.name} Root lock integrity`);
      const rootPackage = join(root, "node_modules", pkg.name);
      equal(await filesAt(rootPackage), Object.fromEntries(Object.entries(pkg.files).sort(([a], [b]) => a.localeCompare(b))), `${pkg.name} stock Root bytes`);
      const provider = "dist/api/openai-codex-responses.js";
      const [rootFile, privateFile] = await Promise.all([stat(join(rootPackage, provider)), stat(join(privatePackage, provider))]);
      if (rootFile.dev === privateFile.dev && rootFile.ino === privateFile.ino) throw Error("Root and private Codex providers share a physical file");
      const transformed = patchCodexSseSource(await readFile(join(rootPackage, provider), "utf8"));
      if (transformed === undefined) throw Error("Root Codex source is not qualified for the transform");
      equal(digest(Buffer.from(transformed)), sse.receipt.files[provider], "Root in-memory provider bytes");
      const encoder = await readFile(join(root, "runtime/src/runtime/codex-sse-json-bytes.js"));
      equal(digest(encoder), sse.receipt.files["dist/api/openai-codex-json-bytes.js"], "Root packaged encoder bytes");
    }
  }
  return { ...evidence, localOverlay: erasure.receipt, sseOverlay: sse.receipt };
}

// Explicit acquisition only; never called by normal tests. No subprocess inherits credentials.
if (import.meta.main) {
  if (process.argv[2] !== "--record") throw new Error("Use --record for explicit registry acquisition");
  const scratch = await mkdtemp(join(tmpdir(), "native-sdk-provenance-"));
  try {
    const overlays = new Map([
      [erasurePackage, { patch: erasurePatch, filename: "provenance-piclaw-erasure-1.8.0.json" }],
      [ssePackage, { patch: ssePatch, filename: "provenance-piclaw-codex-sse-1.8.0.json" }],
    ]);
    const receipts = [];
    const evidence: Evidence = { registry: "https://registry.npmjs.org", recordedAt: new Date().toISOString(), packages: [] };
    for (const name of names) {
      const fullName = `@earendil-works/${name}`;
      const response = await fetch(`${evidence.registry}/${fullName}/1.8.0`);
      if (!response.ok) throw new Error(`Registry metadata HTTP ${response.status}`);
      const metadata = await response.json() as { name: string; version: string; dist: { tarball: string; shasum: string; integrity: string } };
      equal(metadata.name, fullName, "registry name"); equal(metadata.version, "1.8.0", "registry version");
      if (!metadata.dist.tarball.startsWith(`${evidence.registry}/`)) throw new Error("Non-registry tarball");
      const archiveResponse = await fetch(metadata.dist.tarball);
      if (!archiveResponse.ok) throw new Error(`Registry archive HTTP ${archiveResponse.status}`);
      const archive = new Uint8Array(await archiveResponse.arrayBuffer());
      equal(digest(archive, "sha1"), metadata.dist.shasum, `${name} archive SHA1`);
      equal(`sha512-${digest(archive, "sha512", "base64")}`, metadata.dist.integrity, `${name} archive SHA512`);
      const archivePath = join(scratch, "candidate.tgz");
      await Bun.write(archivePath, archive);
      const child = Bun.spawn(["tar", "-xzf", archivePath, "-C", scratch], { env: { PATH: "/usr/bin:/bin" }, stdout: "ignore", stderr: "pipe" });
      if (await child.exited !== 0) throw new Error("Registry archive extraction failed");
      const extracted = join(scratch, "package");
      const files = await filesAt(extracted);
      const pkg = `${fullName}@${metadata.version}`;
      const overlay = overlays.get(pkg);
      let expected = files;
      if (overlay) {
        const patchFile = join(engine, overlay.patch);
        const patch = await readFile(patchFile);
        const applied = Bun.spawnSync(["git", "apply", patchFile], { cwd: extracted, env: { PATH: "/usr/bin:/bin" } });
        if (applied.exitCode !== 0) throw new Error(`Cannot apply ${overlay.patch}: ${applied.stderr}`);
        expected = await filesAt(extracted);
        const changed = Object.fromEntries(Object.entries(expected).filter(([path, hash]) => files[path] !== hash));
        receipts.push({ filename: overlay.filename, package: pkg, patch: overlay.patch, patchSha256: digest(patch), files: changed });
      }
      equal(await filesAt(join(engine, "node_modules", fullName), !!overlay), expected, `${name} extracted vs installed all files`);
      evidence.packages.push({ name: fullName, version: metadata.version, tarball: metadata.dist.tarball, sha1: metadata.dist.shasum, integrity: metadata.dist.integrity, files });
      await rm(extracted, { recursive: true });
      console.log(`${fullName}@1.8.0: verified ${Object.keys(files).length} files; SHA1 ${metadata.dist.shasum}; ${metadata.dist.integrity}`);
    }
    const manifest = JSON.stringify(evidence, null, 2) + "\n";
    await Bun.write(manifestPath, manifest);
    const upstreamManifestSha256 = digest(Buffer.from(manifest));
    for (const { filename, ...receipt } of receipts) {
      await Bun.write(join(base, filename), JSON.stringify({ version: 1, upstreamManifestSha256, ...receipt }, null, 2) + "\n");
    }
    await verifyProvenance();
  } finally { await rm(scratch, { recursive: true, force: true }); }
}
