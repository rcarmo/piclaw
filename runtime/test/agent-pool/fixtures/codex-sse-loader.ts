// Executed in its own Bun process because module loaders are process-wide.
import assert from "node:assert/strict";
import { copyFileSync, mkdtempSync, readFileSync, realpathSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { pathToFileURL } from "node:url";
import { zstdDecompressSync } from "node:zlib";

assert.equal(process.env.PICLAW_TEST_FS_ISOLATION_ACTIVE, "1");
const app = realpathSync(Bun.argv[2]);
const sdk = Bun.resolveSync("@earendil-works/pi-coding-agent", app);
const specifier = "@earendil-works/pi-ai/api/openai-codex-responses";
const providerPath = realpathSync(Bun.resolveSync(specifier, dirname(sdk)));
assert.equal(providerPath, realpathSync(Bun.resolveSync(specifier, app)));
const source = pathToFileURL(providerPath).href;
const { packages } = await Bun.file(new URL("../../../../qualification/native/provenance-1.9.0.json", import.meta.url)).json();
const stock = packages.find((pkg: { name: string }) => pkg.name === "@earendil-works/pi-ai")?.files["dist/api/openai-codex-responses.js"];
assert.match(stock, /^[a-f0-9]{64}$/);
const hash = () => new Bun.CryptoHasher("sha256").update(readFileSync(new URL(source))).digest("hex");
assert.equal(hash(), stock);
const { installCodexSseLoader, patchCodexSseSource } = await import(join(app, "runtime/src/runtime/codex-sse-loader.ts"));
assert.equal(patchCodexSseSource(readFileSync(new URL(source), "utf8") + "\n"), undefined);
const encoderPath = join(app, "runtime/src/runtime/codex-sse-json-bytes.js");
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
installCodexSseLoader();
installCodexSseLoader();
const codec = await import(["piclaw-codex-sse", "encoder"].join(":"));
assert.notEqual(codec.tryEncodeExplicitSseJson, tryEncodeExplicitSseJson);
assert.equal(codec.tryEncodeExplicitSseJson({ n: 7 }, explicit).bytes.toString(), '{"n":7}');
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
const model = runtime.getModels("openai-codex")[0];
assert.equal(model?.api, "openai-codex-responses");
const zlib = process.getBuiltinModule!("node:zlib")!;
const original = zlib.zstdCompressSync;
let json: string | undefined;
let hooks = 0, compressions = 0, sends = 0;
try {
  zlib.zstdCompressSync = ((value: Buffer, opts?: Parameters<typeof original>[1]) => {
    compressions++;
    assert.ok(Buffer.isBuffer(value));
    assert.equal(value.toString(), json);
    return original(value, opts);
  }) as typeof original;
  const result = await runtime.streamSimple(model, { messages: [{ role:"user", content:"UTF-8 probe 🧪", timestamp:1 }] }, {
    apiKey: token, transport:"sse", maxRetries:0,
    onPayload(body: unknown) { hooks++; json = JSON.stringify(body); return body; },
    fetch: (async (_url: unknown, init: RequestInit) => {
      sends++;
      assert.equal(init.method, "POST");
      assert.equal(new Headers(init.headers).get("content-encoding"), "zstd");
      assert.ok(init.body instanceof Uint8Array);
      assert.equal(zstdDecompressSync(init.body).toString(), json);
      return new Response("synthetic expected refusal", { status: 400 });
    }) as typeof fetch,
  } as Parameters<typeof runtime.streamSimple>[2]).result();
  assert.equal(result.stopReason, "error");
  assert.match(result.errorMessage ?? "", /synthetic expected refusal/);
  assert.deepEqual([hooks, compressions, sends], [1, 1, 1]);
  assert.equal(hash(), stock);
} finally { zlib.zstdCompressSync = original; }

// A real failed upgrade must follow stock auto fallback, even when transport
// was explicitly SSE until a timeout getter ran.
const provider = await import(source) as typeof import("@earendil-works/pi-ai/api/openai-codex-responses");
const privateDirectory = join(app, "runtime/durable-engine");
const privatePath = realpathSync(Bun.resolveSync(specifier, privateDirectory));
assert.equal(privatePath, realpathSync(join(privateDirectory,
  "node_modules/@earendil-works/pi-ai/dist/api/openai-codex-responses.js")));
assert.notEqual(privatePath, providerPath);
const privateProvider = await import(pathToFileURL(privatePath).href) as typeof provider;
assert.equal(typeof privateProvider.streamSimple, "function");
assert.notEqual(privateProvider.streamSimple, provider.streamSimple);
let upgrades = 0, fallback = 0, observed = 0;
const refusal = Bun.serve({ hostname: "127.0.0.1", port: 0, fetch(request) {
  assert.equal(request.headers.get("upgrade"), "websocket");
  upgrades++;
  return new Response("synthetic upgrade refusal", { status: 426 });
}});
try {
  zlib.zstdCompressSync = ((value: string, opts?: Parameters<typeof original>[1]) => {
    assert.equal(typeof value, "string");
    fallback++;
    return original(value, opts);
  }) as typeof original;
  const options = {
    apiKey: token, transport: "sse" as "sse" | "auto", websocketConnectTimeoutMs: 1000, maxRetries: 0,
    get timeoutMs() { observed++; this.transport = "auto"; return undefined; },
    fetch: (async () => new Response("synthetic expected refusal", { status: 400 })) as typeof fetch,
  };
  const result = await provider.stream({ ...model, api: "openai-codex-responses", baseUrl: new URL("/backend-api", refusal.url).href }, {
    messages: [{ role:"user", content:"Observe stock fallback", timestamp:1 }],
  }, options).result();
  assert.match(result.errorMessage ?? "", /synthetic expected refusal/);
  assert.deepEqual([observed, upgrades, fallback], [1, 1, 1]);
} finally {
  zlib.zstdCompressSync = original;
  await refusal.stop(true);
}
const decoder = globalThis.TextDecoder;
let uncompressedSends = 0;
try {
  // Simulator for a compressor that cannot produce bytes. The SDK must send
  // the JSON snapshot as a string without introducing an ambient decoder.
  zlib.zstdCompressSync = ((value: Buffer) => {
    assert.ok(Buffer.isBuffer(value));
    value.fill(0);
    throw Error("Synthetic compressor refusal");
  }) as typeof original;
  globalThis.TextDecoder = (function () { throw Error("Unexpected ambient decoder"); }) as unknown as typeof TextDecoder;
  const result = await provider.stream({ ...model, api: "openai-codex-responses" }, {
    messages: [{ role:"user", content:"No decoder 🧪", timestamp:1 }],
  }, {
    apiKey: token, transport: "sse", maxRetries: 0,
    onPayload(body: unknown) { json = JSON.stringify(body); return body; },
    fetch: (async (_url: unknown, init: RequestInit) => {
      uncompressedSends++;
      assert.equal(new Headers(init.headers).get("content-encoding"), null);
      assert.equal(init.body, json);
      return new Response("synthetic expected refusal", { status: 400 });
    }) as typeof fetch,
  }).result();
  assert.match(result.errorMessage ?? "", /synthetic expected refusal/);
  assert.equal(uncompressedSends, 1);
} finally { zlib.zstdCompressSync = original; globalThis.TextDecoder = decoder; }
console.log("Built-in Codex used the verified UTF-8 SSE loader; installed SDK file unchanged");
