import { readFileSync, realpathSync } from "node:fs";
import { dirname } from "node:path";
import { fileURLToPath } from "node:url";
// Load the encoder's builtin before optional runtime extensions can install
// observation hooks. Provider and encoder evaluation remain lazy.
import "node:vm";

const codexProvider = "@earendil-works/pi-ai/api/openai-codex-responses";
const root = fileURLToPath(new URL("../../../", import.meta.url));
const encoder = new URL("./codex-sse-json-bytes.js", import.meta.url);
const sha256 = (contents: string | Uint8Array) => new Bun.CryptoHasher("sha256").update(contents).digest("hex");
const stockHash = "8bcfc825f0304c77b2d13c6bbe4502987c75c3e88c53fc87fea07d8f2c6e71ce";
const providerHash = "8d81156cd89c3b2172d1a61cab2526736ec4a91a8717b00725f580b8412e1ff0";
const encoderHash = "2ebeec0b277593badf2d958b462a4bcefc4006e962e20528b13289b0084f4ee8";
const measuredImport = '"./openai-codex-json-bytes.js"';
let installed = false;

function replaceOnce(source: string, from: string, to: string): string {
  const start = source.indexOf(from);
  if (start < 0 || source.indexOf(from, start + from.length) !== -1) throw Error("Codex SSE source anchor changed");
  return source.slice(0, start) + to + source.slice(start + from.length);
}

/** Apply the same four replacements as the private SDK patch. */
export function patchCodexSseSource(source: string): string | undefined {
  if (sha256(source) !== stockHash) return undefined;
  let result = `import { tryEncodeExplicitSseJson } from ${measuredImport};\n${source}`;
  result = replaceOnce(result, "const bodyJson = JSON.stringify(body);",
    "let snapshot = tryEncodeExplicitSseJson(body, options);\n            const bodyJson = snapshot === undefined ? JSON.stringify(body) : undefined;");
  result = replaceOnce(result, "requestBytes: new TextEncoder().encode(bodyJson).byteLength,",
    "requestBytes: snapshot?.bytes.byteLength ?? new TextEncoder().encode(bodyJson).byteLength,");
  result = replaceOnce(result, "const compressedBody = compressRequestBodyZstd(bodyJson);",
    "const compressedBody = compressRequestBodyZstd(snapshot?.bytes ?? bodyJson);");
  result = replaceOnce(result, "const sseBody = compressedBody ?? bodyJson;",
    "const sseBody = compressedBody ?? (snapshot === undefined ? bodyJson : snapshot.uncompressed());\n            snapshot = undefined;");
  if (sha256(result) !== providerHash) throw Error("Codex SSE transform differs from the qualified provider");
  return result;
}

/** Keep Bun's Git dependency metadata stock. Intercept only the Root provider
 * used by the coding agent, at its existing module identity. No installed files
 * change and the private engine continues to use its own frozen SDK patch. */
export function installCodexSseLoader(): void {
  if (installed) return;
  // Bun's two-argument import.meta.resolve treats escaped file URLs as paths.
  // Use native directory paths so portable installs can live under spaces.
  const sdk = Bun.resolveSync("@earendil-works/pi-coding-agent", root);
  const target = realpathSync(Bun.resolveSync(codexProvider, dirname(sdk)));
  // Resolve the transform before the runtime loads extensions. The lazy loader
  // never reads files, stringifies, or invokes ambient string helpers.
  const source = patchCodexSseSource(readFileSync(target, "utf8"));
  if (source !== undefined) {
    const encoderPath = realpathSync(fileURLToPath(encoder));
    const encoderSource = readFileSync(encoderPath, "utf8");
    if (sha256(encoderSource) !== encoderHash) throw Error("Codex SSE encoder differs from the qualified bytes");
    const contents = replaceOnce(source, measuredImport, '"piclaw-codex-sse:encoder"');
    // Bun requires a result for a matched onLoad. Match the exact Root path
    // here so the private package's provider never enters this hook.
    const providerFilter = new RegExp(`^${target.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}$`);
    Bun.plugin({ name: "piclaw-codex-sse", setup(build) {
      // A virtual import has no disk fallback or symlink resolution at dispatch.
      build.onLoad({ namespace: "piclaw-codex-sse", filter: /^encoder$/ }, () => ({ contents: encoderSource, loader: "js" }));
      build.onLoad({ filter: providerFilter }, () => ({ contents, loader: "js" }));
    }});
  }
  installed = true;
}
