// Exercise the shared installed provider and encoder in an isolated Bun process.
import assert from "node:assert/strict";
import { copyFileSync, mkdtempSync, readFileSync, realpathSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { pathToFileURL } from "node:url";
import { exerciseCodexWire } from "./codex-sse-wire-cases.js";

assert.equal(process.env.PICLAW_TEST_FS_ISOLATION_ACTIVE, "1");
const app = realpathSync(Bun.argv[2]);
const sdk = Bun.resolveSync("@earendil-works/pi-coding-agent", app);
const specifier = "@earendil-works/pi-ai/api/openai-codex-responses";
const providerPath = realpathSync(Bun.resolveSync(specifier, dirname(sdk)));
assert.equal(providerPath, realpathSync(Bun.resolveSync(specifier, app)));
const source = pathToFileURL(providerPath).href;
const overlay = await Bun.file(new URL("../../../../qualification/native/provenance-piclaw-codex-sse-1.11.0.json", import.meta.url)).json();
const expected = overlay.files["dist/api/openai-codex-responses.js"];
const hash = () => new Bun.CryptoHasher("sha256").update(readFileSync(new URL(source))).digest("hex");
assert.equal(hash(), expected);
const encoderPath = join(dirname(providerPath), "openai-codex-json-bytes.js");
assert.equal(new Bun.CryptoHasher("sha256").update(readFileSync(encoderPath)).digest("hex"), overlay.files["dist/api/openai-codex-json-bytes.js"]);
const { resolvePiCli } = await import(join(app, "runtime/scripts/pi-cli.ts"));
assert.equal(realpathSync(Bun.resolveSync(specifier, dirname(resolvePiCli(app)))), providerPath);
assert.equal(realpathSync(Bun.resolveSync(specifier, join(app, "runtime/durable-engine"))), providerPath);
const copies = mkdtempSync(join(tmpdir(), "sse-encoder-fixture-"));
function importFreshEncoder(name: string) {
  const path = join(copies, `${name}.mjs`);
  copyFileSync(encoderPath, path);
  return import(pathToFileURL(path).href);
}
const { tryEncodeExplicitSseJson } = await import(pathToFileURL(encoderPath).href);
const explicit = { transport: "sse" };
assert.equal(tryEncodeExplicitSseJson({ n: 7 }, explicit).bytes.toString(), '{"n":7}');
const weakHas = WeakSet.prototype.has;
try {
  WeakSet.prototype.has = Set.prototype.has;
  assert.equal(tryEncodeExplicitSseJson({ n: 7 }, explicit).bytes.toString(), '{"n":7}');
} finally { WeakSet.prototype.has = weakHas; }
/unchanged/.exec("unchanged");
const withObserver = { escaped: "🧪\n", get tail() { return RegExp.lastMatch; } };
assert.equal(tryEncodeExplicitSseJson(withObserver, explicit), undefined);
assert.equal(JSON.stringify(withObserver), '{"escaped":"🧪\\n","tail":"unchanged"}');
assert.equal(tryEncodeExplicitSseJson(Array(4096).fill(Array(4096).fill(0)), explicit), undefined);
const exotic = join(copies, "namespace.mjs");
// A namespace object may still have an uninitialized option binding.
await Bun.write(exotic, `import * as options from "./namespace.mjs";
import { tryEncodeExplicitSseJson } from ${JSON.stringify(pathToFileURL(encoderPath).href)};
export const transport = "sse";
export const beforeTimeout = tryEncodeExplicitSseJson({ n: 7 }, options) === undefined;
export const timeoutMs = 0;
`);
const namespaceProbe = await import(pathToFileURL(exotic).href);
assert.equal(namespaceProbe.beforeTimeout, true);
const finite = Number.isFinite;
try {
  Number.isFinite = () => false;
  assert.equal(tryEncodeExplicitSseJson({ n: 7 }, explicit), undefined);
  assert.equal(JSON.stringify({ n: 7 }), '{"n":7}');
} finally { Number.isFinite = finite; }
let reads = 0;
const timeoutGetter = { transport: "sse", get timeoutMs() { reads++; this.transport = "auto"; return 10; } };
assert.equal(tryEncodeExplicitSseJson({ n: 7 }, timeoutGetter), undefined);
assert.equal(reads, 0);
const stringify = JSON.stringify;
const observations: unknown[] = [];
try {
  JSON.stringify = ((value: unknown) => { observations.push(value); return stringify(value); }) as typeof JSON.stringify;
  const late = await importFreshEncoder("preexisting-observer");
  const payload = { escaped: "🧪\n", get tail() { reads++; return 7; } };
  assert.equal(late.tryEncodeExplicitSseJson(payload, explicit), undefined);
  assert.equal(JSON.stringify(payload), stringify({ escaped: "🧪\n", tail: 7 }));
  assert.deepEqual(observations, [payload]);
  assert.equal(reads, 1);
} finally { JSON.stringify = stringify; }
// Stock auto fallback must not call reflection wrappers captured before
// the lazy import, even after the wrappers have been restored.
let ambientCalls = 0;
const apply = Reflect.apply;
const describe = Function.prototype.toString;
const descriptor = Object.getOwnPropertyDescriptor;
let unobserved: Awaited<ReturnType<typeof importFreshEncoder>>;
try {
  Reflect.apply = ((...args: Parameters<typeof apply>) => { ambientCalls++; return apply(...args); }) as typeof apply;
  Function.prototype.toString = function (this: Function) { ambientCalls++; return apply(describe, this, []); };
  Object.defineProperty(Object, "getOwnPropertyDescriptor", { configurable: true, get() { ambientCalls++; throw Error("Synthetic reflection observer"); } });
  unobserved = await importFreshEncoder("ambient-observer");
} finally {
  Reflect.apply = apply;
  Function.prototype.toString = describe;
  Object.defineProperty(Object, "getOwnPropertyDescriptor", { configurable: true, writable: true, value: descriptor });
}
assert.equal(unobserved.tryEncodeExplicitSseJson({ n: 7 }, { transport: "auto" }), undefined);
assert.equal(ambientCalls, 0);
const getBuiltinModule = process.getBuiltinModule!;
let vmAttempts = 0;
try {
  process.getBuiltinModule = ((name: string) => {
    if (name === "node:vm") {
      vmAttempts++;
      throw Error("Synthetic VM unavailable");
    }
    return getBuiltinModule(name);
  }) as typeof getBuiltinModule;
  const disabled = await importFreshEncoder("vm-disabled");
  assert.equal(vmAttempts, 0, "Import must not create another realm");
  assert.equal(disabled.tryEncodeExplicitSseJson({ n: 7 }, { transport: "auto" }), undefined);
  assert.equal(disabled.tryEncodeExplicitSseJson({ n: 7 }, { transport: "websocket" }), undefined);
  assert.equal(vmAttempts, 0, "Non-SSE dispatch must not probe VM support");
  assert.equal(disabled.tryEncodeExplicitSseJson({ n: 7 }, explicit).bytes.toString(), '{"n":7}');
  assert.equal(vmAttempts, 0, "Use the imported built-in, not the ambient process hook");
} finally { process.getBuiltinModule = getBuiltinModule; }
const { ModelRuntime } = await import(sdk) as typeof import("@earendil-works/pi-coding-agent");
const deny = () => { throw Error("No ambient credentials or network in this witness"); };
globalThis.fetch = Object.assign(deny, { preconnect: deny }) as typeof fetch;
const token = "e30." + Buffer.from(JSON.stringify({"https://api.openai.com/auth":{chatgpt_account_id:"loopback-fixture"}})).toString("base64url") + ".fixture";
const runtime = await ModelRuntime.create({
  modelsPath: null, allowModelNetwork: false, refreshOnCreate: false,
  credentials: {
    read: async (id) => id === "openai-codex" ? { type: "oauth", access: token, refresh: "fixture-inert", expires: Date.now() + 3_600_000 } : undefined,
    list: async () => [{ providerId: "openai-codex", type: "oauth" }], modify: deny, delete: deny,
  },
});
const { normalizeContext } = await import(Bun.resolveSync("@earendil-works/pi-ai", app)) as typeof import("@earendil-works/pi-ai");
await exerciseCodexWire(runtime, () => import(source), normalizeContext, token);
assert.equal(hash(), expected);
console.log("Piclaw, Durable and Pi resolve the same patched SDK; Codex used the verified UTF-8 SSE encoder");
