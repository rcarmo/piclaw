import { createHash } from "node:crypto";
import { lstatSync, readFileSync, readdirSync, realpathSync } from "node:fs";
import { dirname, join, relative, sep } from "node:path";
import { compiledBuildIdentity, isCompiledCore } from "./compiled-build-identity.js";

export const COMPANION_DIR = "piclaw-assets";
export const COMPANION_MANIFEST = "manifest.json";
export type CompanionFile = { path: string; sha256: string };

let verifiedRoot: string | undefined;

/** Resolve only beside the actual executable, never against cwd or workspace. */
export function compiledCompanionPath(path: string): string | undefined {
  if (!isCompiledCore()) return undefined;
  assertCompiledCompanion();
  return join(verifiedRoot!, path);
}

export function companionSha256(bytes: Uint8Array): string {
  return createHash("sha256").update(bytes).digest("hex");
}

export function listCompanionFiles(root: string): string[] {
  function walk(dir: string): string[] {
    return readdirSync(dir, { withFileTypes: true }).flatMap(entry => {
      const path = join(dir, entry.name);
      if (entry.isDirectory()) return walk(path);
      if (entry.isFile()) return [relative(root, path).split(sep).join("/")];
      throw Error(`Not a regular companion file: ${relative(root, path)}`);
    });
  }
  if (!lstatSync(root).isDirectory()) throw Error("Companion root must be a directory, not a symlink");
  return walk(root).sort();
}

/** Validate the entire installed tree before opening HTTP or the store. */
export function verifyCompanion(root: string, expectedSha256: string | undefined): void {
  try {
    const files = new Set(listCompanionFiles(root));
    if (!files.delete(COMPANION_MANIFEST)) throw Error(`Missing ${COMPANION_MANIFEST}`);
    const manifestBytes = readFileSync(join(root, COMPANION_MANIFEST));
    if (expectedSha256 !== companionSha256(manifestBytes)) throw Error("Manifest does not match executable");
    const entries = JSON.parse(manifestBytes.toString()) as CompanionFile[];
    for (const { path, sha256 } of entries) {
      if (!files.delete(path)) throw Error(`Missing or duplicate file: ${path}`);
      if (companionSha256(readFileSync(join(root, path))) !== sha256) throw Error(`Digest mismatch: ${path}`);
    }
    if (files.size) throw Error(`Unexpected file: ${files.values().next().value}`);
  } catch (error) {
    throw Error(`Compiled companion ${root}: ${error instanceof Error ? error.message : String(error)}. Reinstall the matching executable and ${COMPANION_DIR} directory together.`);
  }
}

export function assertCompiledCompanion(): void {
  if (!isCompiledCore() || verifiedRoot !== undefined) return;
  const root = join(dirname(realpathSync(process.execPath)), COMPANION_DIR);
  verifyCompanion(root, compiledBuildIdentity()?.companionSha256);
  verifiedRoot = root;
}
