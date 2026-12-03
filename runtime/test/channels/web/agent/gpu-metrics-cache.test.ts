import { expect, test } from "bun:test";
import { GpuMetricsCache, type GpuMetricsWorker } from "../../../../src/channels/web/agent/gpu-metrics-cache.js";
import { SystemMetricsSampler } from "../../../../src/channels/web/agent/system-metrics.js";

const sample = { totalBytes: 1000, usedBytes: 100, percent: 10, provider: "nvml", busyPercent: 0 };
class FakeWorker implements GpuMetricsWorker {
  onmessage: ((event: MessageEvent) => void) | null = null;
  onerror: ((event: ErrorEvent) => void) | null = null;
  requests: number[] = [];
  closes = 0;
  postMessage(message: unknown) {
    const request = message as { type: string; id: number };
    if (request.type === "sample") this.requests.push(request.id);
    else if (request.type === "close") this.closes++;
  }
  reply(snapshot: unknown = sample, id = this.requests.at(-1)) {
    this.onmessage?.({ data: { id, snapshot } } as MessageEvent);
  }
}
function setup(create?: () => GpuMetricsWorker) {
  let now = 0, creations = 0;
  const worker = new FakeWorker(), timers = new Map<() => void, number>();
  const cache = new GpuMetricsCache(() => { creations++; return create ? create() : worker; }, {
    now: () => now, wallNow: () => 1_000_000 + now,
    schedule(callback, ms) { timers.set(callback, now + ms); return () => { timers.delete(callback); }; },
  });
  const advance = (to: number, suspend = false) => {
    if (suspend) now = to;
    for (const [callback, at] of timers) {
      if (at > to) continue;
      now = Math.max(now, at);
      timers.delete(callback);
      callback();
    }
    now = to;
  };
  return { cache, worker, advance, timers, creations: () => creations };
}

test("#2172: a missed HUD poll and 1ms replies never manufacture a gap", () => {
  const h = setup();
  const sampler = new SystemMetricsSampler(30, 2000, () => h.cache.read());
  const read = () => sampler.readSnapshot();
  expect(read()).toMatchObject({ gpu_sampling_state: "initialising", gpu_sample_times: [], vram_percent: null });
  for (let t = 0; t <= 10000; t += 2000) {
    h.advance(t);
    if ([2000, 4000, 6000, 10000].includes(t)) expect(read().gpu_busy_percent).toBe(0);
    expect(h.worker.requests).toHaveLength(t / 2000 + 1);
    h.advance(t + 1); h.worker.reply();
  }
  h.advance(10002);
  expect(read()).toMatchObject({ gpu_sampling_state: "fresh", gpu_busy_series: Array(6).fill(0), gpu_resident_series: Array(6).fill(100),
    gpu_sample_times: [1000001, 1002001, 1004001, 1006001, 1008001, 1010001], vram_series: Array(6).fill(10) });
});

test("jitter and multiple readers share one cadence and never duplicate observations", () => {
  const h = setup();
  for (let i = 0; i < 100; i++) expect(h.cache.read().current).toBeNull();
  expect(h.creations()).toBe(1);
  expect(h.worker.requests).toHaveLength(1);
  h.advance(7); h.worker.reply();
  expect(Object.isFrozen(h.cache.read().current)).toBe(true);
  h.advance(1950); expect(h.cache.read().state).toBe("fresh");
  h.advance(2000); expect(h.cache.read().state).toBe("refreshing");
  h.advance(2103); h.worker.reply();
  h.advance(3230); h.cache.read();
  h.advance(4001); expect(h.worker.requests).toHaveLength(3);
  h.advance(4060); h.worker.reply();
  expect(h.cache.read().history.map(row => row.timestampMs)).toEqual([1000007, 1002103, 1004060]);
});

test("demand expires; resume keeps identity, adds a real gap only after recovery", () => {
  const h = setup();
  h.cache.read();
  for (let t = 0; t < 10000; t += 2000) { h.advance(t + 10); h.worker.reply(); }
  h.advance(24000);
  expect(h.worker.requests).toHaveLength(5);
  expect(h.timers.size).toBe(0);
  const idle = h.cache.read();
  expect(idle).toMatchObject({ state: "idle", current: null, device: { provider: "nvml", totalBytes: 1000 } });
  expect(idle.history).toHaveLength(5);
  h.advance(24008); h.worker.reply();
  expect(h.worker.requests).toHaveLength(6);
  expect(h.cache.read().history.slice(-3).map(row => [row.timestampMs, row.snapshot?.usedBytes ?? null])).toEqual([[1008010, 100], [1010010, null], [1024008, 100]]);
});

test("a delayed scheduler does not replay missed ticks or insert a gap on read", () => {
  const h = setup();
  h.cache.read(); h.worker.reply();
  h.advance(6500, true);
  expect(h.cache.read()).toMatchObject({ state: "stale", current: null, history: [{ timestampMs: 1000000, snapshot: sample }] });
  expect(h.worker.requests).toHaveLength(2);
  h.advance(6503); h.worker.reply();
  expect(h.cache.read().history.map(row => row.snapshot?.usedBytes ?? null)).toEqual([100, null, 100]);
});

test("confirmed driver failure retains capacity and history and backs off before retry", () => {
  const h = setup();
  h.cache.read(); h.worker.reply(); h.advance(2000); h.worker.reply(null);
  expect(h.cache.read()).toMatchObject({ state: "unavailable", current: null, device: { provider: "nvml", totalBytes: 1000 } });
  expect(h.cache.read().history.map(row => row.snapshot?.usedBytes ?? null)).toEqual([100, null]);
  h.advance(61999); h.cache.read(); expect(h.worker.requests).toHaveLength(2);
  h.advance(62000); h.worker.reply();
  expect(h.cache.read().history.map(row => row.snapshot?.usedBytes ?? null)).toEqual([100, null, 100]);
  expect(h.creations()).toBe(1);
});

test("a stuck native call stays single-flight, and a late reply is never shown", () => {
  const h = setup();
  h.cache.read(); h.worker.reply(); h.advance(2000);
  h.advance(7000); expect(h.cache.read().state).toBe("stale");
  h.advance(700000); expect(h.cache.read().current).toBeNull();
  expect(h.worker.requests).toHaveLength(2); expect(h.creations()).toBe(1);
  h.worker.reply(); expect(h.cache.read().state).toBe("unavailable");
  h.advance(760000); h.cache.read(); h.worker.reply(); expect(h.cache.read().current).toMatchObject(sample);
  expect(h.creations()).toBe(1);
});

test("wrong reply IDs, invalid payloads, and construction failures do not publish samples", () => {
  const h = setup(); h.cache.read(); h.worker.reply(sample, 999);
  expect(h.cache.read().history).toHaveLength(0);
  h.worker.reply({ ...sample, percent: 80 });
  expect(h.cache.read()).toMatchObject({ state: "unavailable", history: [], device: null });
  const broken = setup(() => { throw Error("worker unavailable"); });
  for (let i = 0; i < 10; i++) expect(broken.cache.read().state).toBe("unavailable");
  broken.advance(60000); broken.cache.read(); expect(broken.creations()).toBe(2);
});

test("worker error or disposal cancels timers and disregards queued replies", () => {
  const h = setup(); h.cache.read(); h.worker.reply();
  const old = h.worker.onmessage;
  h.worker.onerror?.({ preventDefault() {} } as ErrorEvent);
  old?.({ data: { id: 1, snapshot: sample } } as MessageEvent);
  h.advance(700000);
  expect(h.cache.read()).toMatchObject({ state: "unavailable", current: null });
  expect(h.worker.requests).toHaveLength(1);
  expect(h.timers.size).toBe(0); expect(h.worker.closes).toBe(1);
  h.cache.dispose(); expect(h.worker.closes).toBe(1);
});

test("optional activity does not reject memory; history is bounded and accounting changes reset it", () => {
  const h = setup();
  for (let i = 0; i < 40; i++) {
    h.advance(i * 2000); h.cache.read();
    h.worker.reply({ ...sample, busyPercent: i ? 101 : 0 });
  }
  expect(h.cache.read()).toMatchObject({ current: { busyPercent: null } });
  expect(h.cache.read().history).toHaveLength(30);
  h.advance(80000); h.worker.reply({ ...sample, provider: "nvml-v1" });
  expect(h.cache.read()).toMatchObject({ device: { provider: "nvml-v1" }, history: [{ snapshot: { busyPercent: 0 } }] });
});
