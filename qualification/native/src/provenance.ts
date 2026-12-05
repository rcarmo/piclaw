import { createHash } from "node:crypto";
import { mkdtemp, readdir, readFile, rm } from "node:fs/promises";
import { join, resolve } from "node:path";
import { tmpdir } from "node:os";

const base = resolve(import.meta.dir, "..");
const manifestPath = join(base, "provenance-1.7.0.json");
const overlayPath = join(base, "provenance-piclaw-erasure-1.7.0.json");
const overlayPackage = "@earendil-works/pi-durable@1.7.0";
const overlayPatch = "patches/pi-durable@1.7.0.piclaw-session-erase.patch";
const engine = resolve(base, "../../runtime/durable-engine");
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
        // Bun uses an install-specific empty cache marker for patched packages.
        // Admit no other sidecar or changed payload, and only at package root.
        if (allowBunPatchMarker && !relative && /^\.bun-tag-[a-f0-9]{16}$/.test(entry.name) && bytes.length === 0 && !markerSeen) markerSeen = true;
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
export async function verifyProvenance() {
  const upstream = await readFile(manifestPath);
  const evidence: Evidence = JSON.parse(upstream.toString("utf8"));
  const overlay = await Bun.file(overlayPath).json() as {
    version: number; package: string; upstreamManifestSha256: string;
    patch: string; patchSha256: string; files: Record<string, string>;
  };
  const lock = Bun.JSON5.parse(await Bun.file(join(engine, "bun.lock")).text()) as {
    packages: Record<string, unknown[]>; patchedDependencies?: Record<string, string>;
  };
  const localManifest = await Bun.file(join(engine, "package.json")).json();
  equal(overlay.version, 1, "local overlay receipt version");
  equal(overlay.package, overlayPackage, "local overlay package");
  equal(overlay.patch, overlayPatch, "local overlay path");
  equal(overlay.upstreamManifestSha256, digest(upstream), "local overlay upstream manifest");
  equal(lock.patchedDependencies, { [overlayPackage]: overlayPatch }, "local overlay lock selection");
  equal(localManifest.patchedDependencies, lock.patchedDependencies, "local overlay manifest selection");
  const patch = await readFile(join(engine, overlayPatch));
  equal(digest(patch), overlay.patchSha256, "local overlay patch bytes");
  const patchText = patch.toString("utf8");
  const changedPaths = [...patchText.matchAll(/^diff --git a\/(\S+) b\/\1$/gm)].map(match => match[1]).sort();
  const addedPaths = new Set([...patchText.matchAll(/^diff --git a\/(\S+) b\/\1\nnew file mode 100644\n(?:index [^\n]+\n)?--- \/dev\/null\n\+\+\+ b\/\1$/gm)].map(match => match[1]));
  equal(changedPaths, Object.keys(overlay.files).sort(), "local overlay file set");
  equal(evidence.packages.map(p => p.name), names.map(n => `@earendil-works/${n}`), "package closure");
  for (const pkg of evidence.packages) {
    equal(pkg.version, "1.7.0", pkg.name);
    equal(lock.packages[pkg.name]?.at(-1), pkg.integrity, `${pkg.name} lock integrity`);
    // Package paths are keys, not object properties with inherited setters.
    const expected: Record<string, string> = Object.assign(Object.create(null), pkg.files);
    const patched = `${pkg.name}@${pkg.version}` === overlayPackage;
    if (patched) {
      for (const [path, hash] of Object.entries(overlay.files)) {
        if (Object.hasOwn(expected, path) === addedPaths.has(path) || !/^[a-f0-9]{64}$/.test(hash) || expected[path] === hash) {
          throw Error(`Invalid local overlay file receipt: ${path}`);
        }
        expected[path] = hash;
      }
    }
    equal(await filesAt(join(engine, "node_modules", pkg.name), patched),
      Object.fromEntries(Object.entries(expected).sort(([a], [b]) => a.localeCompare(b))), `${pkg.name} installed bytes`);
  }
  return { ...evidence, localOverlay: overlay };
}

// Explicit acquisition only; never called by normal tests. No subprocess inherits credentials.
if (import.meta.main) {
  if (process.argv[2] !== "--record") throw new Error("Use --record for explicit registry acquisition");
  const scratch = await mkdtemp(join(tmpdir(), "native-sdk-provenance-"));
  try {
    const evidence: Evidence = { registry: "https://registry.npmjs.org", recordedAt: new Date().toISOString(), packages: [] };
    for (const name of names) {
      const fullName = `@earendil-works/${name}`;
      const response = await fetch(`${evidence.registry}/${fullName}/1.7.0`);
      if (!response.ok) throw new Error(`Registry metadata HTTP ${response.status}`);
      const metadata = await response.json() as { name: string; version: string; dist: { tarball: string; shasum: string; integrity: string } };
      equal(metadata.name, fullName, "registry name"); equal(metadata.version, "1.7.0", "registry version");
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
      const files = await filesAt(join(scratch, "package"));
      equal(await filesAt(join(engine, "node_modules", fullName)), files, `${name} extracted vs installed all files`);
      evidence.packages.push({ name: fullName, version: metadata.version, tarball: metadata.dist.tarball, sha1: metadata.dist.shasum, integrity: metadata.dist.integrity, files });
      await rm(join(scratch, "package"), { recursive: true });
      console.log(`${fullName}@1.7.0: verified ${Object.keys(files).length} files; SHA1 ${metadata.dist.shasum}; ${metadata.dist.integrity}`);
    }
    await Bun.write(manifestPath, JSON.stringify(evidence, null, 2) + "\n");
    await verifyProvenance();
  } finally { await rm(scratch, { recursive: true, force: true }); }
}
