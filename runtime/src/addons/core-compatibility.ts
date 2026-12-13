/**
 * addons/core-compatibility.ts — Core/add-on compatibility by declared range.
 *
 * Add-ons declare the Core releases they support in their own package.json
 * (`piclaw.compatibleVersions`, a semver range) and the catalog republishes it.
 * Core admits an add-on when its running version satisfies that range. Core
 * does not pin add-on versions or source digests.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { satisfies, valid, validRange } from "semver";
import { compiledBuildIdentity } from "../runtime/compiled-build-identity.js";

export type AddonCompatibility = { compatible: true; range: string } | { compatible: false; range?: string; problem: string };

let cachedCoreVersion: string | undefined;

/** Version of the running Core package (repo/release root package.json). */
export function getCoreVersion(): string {
  if (cachedCoreVersion) return cachedCoreVersion;
  const compiled = compiledBuildIdentity();
  if (compiled) return cachedCoreVersion = compiled.version;
  const manifest = JSON.parse(readFileSync(join(import.meta.dir, "..", "..", "..", "package.json"), "utf8")) as { version?: unknown };
  if (typeof manifest.version !== "string" || !valid(manifest.version)) throw Error("Core package version unavailable");
  return (cachedCoreVersion = manifest.version);
}

/** Override for tests only. Pass undefined to restore the package version. */
export function setCoreVersionForTests(version: string | undefined): void {
  cachedCoreVersion = version;
}

/** Reject omitted ranges and empty alternatives; they otherwise mean `*`. */
export function isValidCompatibleVersionsRange(range: unknown): range is string {
  return typeof range === "string" && range.length <= 256
    && range.split("||").every(part => Boolean(part.trim()) && validRange(part) !== null);
}

export function checkAddonCoreCompatibility(label: string, range: unknown, coreVersion = getCoreVersion()): AddonCompatibility {
  if (range === undefined || range === null || range === "")
    return { compatible: false, problem: `${label} does not declare piclaw.compatibleVersions, so Core cannot confirm compatibility.` };
  if (!isValidCompatibleVersionsRange(range))
    return { compatible: false, problem: `${label} declares an invalid piclaw.compatibleVersions range: ${JSON.stringify(range)}.` };
  if (!satisfies(coreVersion, range))
    return { compatible: false, range, problem: `${label} supports Core ${range}; this Core is ${coreVersion}.` };
  return { compatible: true, range };
}

/** Read `piclaw.compatibleVersions` from a parsed add-on manifest. */
export function readDeclaredCompatibleVersions(manifest: unknown): unknown {
  if (!manifest || typeof manifest !== "object") return undefined;
  const piclaw = (manifest as { piclaw?: unknown }).piclaw;
  return piclaw && typeof piclaw === "object" ? (piclaw as { compatibleVersions?: unknown }).compatibleVersions : undefined;
}
