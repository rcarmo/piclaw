import { expect, test } from "bun:test";
import { Database } from "bun:sqlite";

import { observeProviderTransport, observeSqliteQuery, startRuntimeLatencyMetrics } from "../../durable-engine/src/runtime-latency.js";
import { waitFor } from "../helpers.js";

test("runtime latency exports only scoped fetch timing and sampled SQLite outcomes", async () => {
  const points: Array<[string, number]> = [];
  const stop = startRuntimeLatencyMetrics((name, value) => { points.push([name, value]); }, { flushMs: 25, sampleProvider: () => true });
  const db = new Database(":memory:");
  const endpoint = Bun.serve({ hostname: "127.0.0.1", port: 0, fetch(request) {
    return new Response("synthetic private response", { status: new URL(request.url).pathname.endsWith("/error") ? 503 : 200 });
  } });
  const path = (suffix: string) => new URL(`/SYNTHETIC_PRIVATE_PATH/${suffix}`, endpoint.url);
  try {
    const unscoped = await fetch(path("unscoped"));
    expect(unscoped.status).toBe(200);
    await unscoped.text();
    expect(await observeProviderTransport(async () => (await fetch(path("ok"))).text())).toBe("synthetic private response");
    await observeProviderTransport(async () => {
      const error = await fetch(path("error"));
      expect(error.status).toBe(503);
      await error.text();
    });
    const query = db.query("SELECT 'SYNTHETIC_PRIVATE_SQL'");
    for (let i = 0; i < 64; i++) observeSqliteQuery(() => query.get());
    await waitFor(() => points.some(([key]) => key === "runtime_latency.sqlite.ok.mean_ms"));
    const counts = points.filter(([key]) => key.endsWith(".sample_count"));
    expect(counts.sort()).toEqual([
      ["runtime_latency.provider_http.http_error.sample_count", 1],
      ["runtime_latency.provider_http.ok.sample_count", 1],
      ["runtime_latency.sqlite.ok.sample_count", 1],
    ]);
    expect(points.every(([, value]) => Number.isFinite(value) && value >= 0)).toBe(true);
    expect(JSON.stringify(points)).not.toContain("SYNTHETIC_PRIVATE");
    stop();
    const before = points.length;
    await observeProviderTransport(async () => (await fetch(path("after-cleanup"))).text());
    await Bun.sleep(50);
    expect(points).toHaveLength(before);
  } finally {
    stop();
    endpoint.stop(true);
    db.close();
  }
});
