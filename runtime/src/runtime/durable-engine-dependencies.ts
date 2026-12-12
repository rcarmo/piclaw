import { createHash } from "node:crypto";
import { existsSync, readFileSync, realpathSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { compiledBuildIdentity } from "./compiled-build-identity.js";

const APP_DIRECTORY = fileURLToPath(new URL("../../../", import.meta.url));
export const DURABLE_ENGINE_SDK_PACKAGES = ["chord", "pi-ai", "pi-codemode", "pi-durable", "pi-mcp", "pi-telemetry"] as const;
const sdkVersion = "1.10.0";
const patchWitnesses = {
  "pi-ai": ["dist/api/openai-codex-responses.js", "8d81156cd89c3b2172d1a61cab2526736ec4a91a8717b00725f580b8412e1ff0"],
  "pi-durable": ["dist/harness/harness.js", "89eb2532380f4b71ad9ba9003c0c566a8f2e13b4cab383ffae488c6f367cde5b"],
} as const;

/** Verify the exact shared SDK before importing the engine or opening native storage. */
export function assertDurableEngineDependencies(app = APP_DIRECTORY): void {
  const compiled = compiledBuildIdentity();
  if (compiled) {
    if (compiled.sdkVersion !== sdkVersion || compiled.codexSha256 !== patchWitnesses["pi-ai"][1] ||
      compiled.erasureSha256 !== patchWitnesses["pi-durable"][1]) {
      throw Error("Compiled PiClaw SDK or patch identity does not match the pinned build contract");
    }
    return;
  }
  try {
    const engine = join(app, "runtime/durable-engine");
    if (existsSync(join(engine, "node_modules/@earendil-works"))) throw Error("A retired private Earendil install is still present");
    const manifestAt = (name: string, anchor: string) => realpathSync(Bun.resolveSync(`${name}/package.json`, anchor));
    const codingName = "@earendil-works/pi-coding-agent";
    const cliManifest = manifestAt(codingName, app);
    const cli = dirname(cliManifest);
    if (JSON.parse(readFileSync(cliManifest, "utf8")).version !== sdkVersion) throw Error(`Expected ${codingName}@${sdkVersion}`);
    for (const short of DURABLE_ENGINE_SDK_PACKAGES) {
      const name = `@earendil-works/${short}`;
      const shared = manifestAt(name, app);
      if (manifestAt(name, engine) !== shared || manifestAt(name, cli) !== shared) throw Error(`Duplicate SDK package: ${name}`);
      const installed = JSON.parse(readFileSync(shared, "utf8"));
      if (installed.name !== name || installed.version !== sdkVersion) throw Error(`Expected ${name}@${sdkVersion}`);
      const witness = short in patchWitnesses ? patchWitnesses[short as keyof typeof patchWitnesses] : undefined;
      if (witness && createHash("sha256").update(readFileSync(join(dirname(shared), witness[0]))).digest("hex") !== witness[1]) {
        throw Error(`Missing or unrecognised PiClaw patch on ${name}`);
      }
    }
  } catch (cause) {
    throw new Error("Shared Earendil dependencies are missing or incompatible. Reinstall PiClaw from the supported install root; legacy fallback is disabled.", { cause });
  }
}
