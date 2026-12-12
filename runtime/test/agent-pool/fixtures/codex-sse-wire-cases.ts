import assert from "node:assert/strict";
import { zstdDecompressSync } from "node:zlib";
import type { ModelRuntime } from "@earendil-works/pi-coding-agent";

/** Compare the patched wire with the SDK's fallback paths using synthetic I/O. */
export async function exerciseCodexWire(
  runtime: ModelRuntime,
  loadProvider: () => Promise<typeof import("@earendil-works/pi-ai/api/openai-codex-responses")>,
  normalizeContext: typeof import("@earendil-works/pi-ai")["normalizeContext"],
  token: string,
) {
  const model = runtime.getModels("openai-codex")[0];
  assert.ok(model && model.api === "openai-codex-responses");
  const syntheticFetch = (send: (init: RequestInit) => Response): typeof fetch => Object.assign(
    async (_url: RequestInfo | URL, init?: RequestInit) => send(init ?? {}),
    { preconnect() { throw Error("No preconnect in this fixture"); } },
  );
  const zlib = process.getBuiltinModule!("node:zlib")!;
  const original = zlib.zstdCompressSync;
  let json: string | undefined;
  let hooks = 0, compressions = 0, sends = 0;
  try {
    zlib.zstdCompressSync = ((value: Parameters<typeof original>[0], opts?: Parameters<typeof original>[1]) => {
      compressions++;
      assert.ok(Buffer.isBuffer(value));
      assert.equal(value.toString(), json);
      return original(value, opts);
    }) as typeof original;
    const result = await runtime.streamSimple(model, { messages: [{ role:"user", content:"UTF-8 probe 🧪", timestamp:1 }] }, {
      apiKey: token, transport:"sse", maxRetries:0,
      onPayload(body: unknown) { hooks++; json = JSON.stringify(body); return body; },
      fetch: syntheticFetch(init => {
        sends++;
        assert.equal(init.method, "POST");
        assert.equal(new Headers(init.headers).get("content-encoding"), "zstd");
        assert.ok(init.body instanceof Uint8Array);
        assert.equal(zstdDecompressSync(init.body).toString(), json);
        return new Response("synthetic expected refusal", { status: 400 });
      }),
    } as Parameters<typeof runtime.streamSimple>[2]).result();
    assert.equal(result.stopReason, "error");
    assert.match(result.errorMessage ?? "", /synthetic expected refusal/);
    assert.deepEqual([hooks, compressions, sends], [1, 1, 1]);
  } finally { zlib.zstdCompressSync = original; }

  // A real failed upgrade must follow stock auto fallback, even when transport
  // was explicitly SSE until a timeout getter ran.
  const provider = await loadProvider();
  let upgrades = 0, fallback = 0, observed = 0;
  const refusal = Bun.serve({ hostname: "127.0.0.1", port: 0, fetch(request) {
    assert.equal(request.headers.get("upgrade"), "websocket");
    upgrades++;
    return new Response("synthetic upgrade refusal", { status: 426 });
  }});
  try {
    zlib.zstdCompressSync = ((value: Parameters<typeof original>[0], opts?: Parameters<typeof original>[1]) => {
      assert.equal(typeof value, "string");
      fallback++;
      return original(value, opts);
    }) as typeof original;
    const options = {
      apiKey: token, transport: "sse" as "sse" | "auto", websocketConnectTimeoutMs: 1000, maxRetries: 0,
      get timeoutMs() { observed++; this.transport = "auto"; return undefined; },
      fetch: syntheticFetch(() => new Response("synthetic expected refusal", { status: 400 })),
    };
    const result = await provider.stream({ ...model, api: "openai-codex-responses", baseUrl: new URL("/backend-api", refusal.url).href }, normalizeContext({
      messages: [{ role:"user", content:"Observe stock fallback", timestamp:1 }],
    }), options).result();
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
    zlib.zstdCompressSync = ((value: Parameters<typeof original>[0]) => {
      assert.ok(Buffer.isBuffer(value));
      value.fill(0);
      throw Error("Synthetic compressor refusal");
    }) as typeof original;
    globalThis.TextDecoder = (function () { throw Error("Unexpected ambient decoder"); }) as unknown as typeof TextDecoder;
    const result = await provider.stream({ ...model, api: "openai-codex-responses" }, normalizeContext({
      messages: [{ role:"user", content:"No decoder 🧪", timestamp:1 }],
    }), {
      apiKey: token, transport: "sse", maxRetries: 0,
      onPayload(body: unknown) { json = JSON.stringify(body); return body; },
      fetch: syntheticFetch(init => {
        uncompressedSends++;
        assert.equal(new Headers(init.headers).get("content-encoding"), null);
        assert.equal(init.body, json);
        return new Response("synthetic expected refusal", { status: 400 });
      }),
    }).result();
    assert.match(result.errorMessage ?? "", /synthetic expected refusal/);
    assert.equal(uncompressedSends, 1);
  } finally { zlib.zstdCompressSync = original; globalThis.TextDecoder = decoder; }
}
