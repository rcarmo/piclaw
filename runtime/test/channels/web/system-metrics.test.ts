import { expect, test } from "bun:test";
import { parseLinuxRamMeminfo, parseLinuxSwapMeminfo, readSystemMetricsSnapshot, readWorkspaceStorage, SystemMetricsSampler } from "../../../src/channels/web/agent/system-metrics.js";
import { WORKSPACE_DIR } from "../../../src/core/config.js";
import { CpuMetricsHistory, type CpuTotals } from '../../../src/channels/web/agent/cpu-metrics-history.js';

import type { GpuObservation, GpuVramUsageSnapshot } from "../../../src/channels/web/agent/gpu-metrics-cache.js";

function sampleReader(read: () => (GpuVramUsageSnapshot & { sampleTimeMs?: number }) | null) {
  const history: GpuObservation[] = [];
  return () => {
    const sample = read();
    if (!sample) return null;
    const timestampMs = sample.sampleTimeMs ?? history.length + 1;
    if (history.at(-1)?.timestampMs !== timestampMs) history.push({ timestampMs, snapshot: { ...sample } });
    return { state: "fresh" as const, device: { provider: sample.provider, totalBytes: sample.totalBytes }, current: sample, history };
  };
}

test("system metrics reads shared GPU cache but can opt out for general UI polling", () => {
  let reads = 0;
  const gpu = { read: () => { reads++; return []; } };
  let nvmlReads = 0;
  const sampler = new SystemMetricsSampler(2, 2000, sampleReader(() => { nvmlReads++; return { usedBytes: 25, totalBytes: 100, percent: 25, provider: "nvml" }; }));
  const a = readSystemMetricsSnapshot(sampler, gpu);
  expect(a.gpus).toEqual([]);
  expect(reads).toBe(1);
  expect(nvmlReads).toBe(1);
  expect(a.vram_percent).toBe(25);
  const b = readSystemMetricsSnapshot(sampler, null);
  expect(b.gpus).toEqual([]);
  expect(b.vram_percent).toBeNull();
  expect(reads).toBe(1);
  expect(nvmlReads).toBe(1);
  expect(b.vram_series).toEqual([]);
  const c = readSystemMetricsSnapshot(sampler, gpu);
  expect(c.vram_series).toEqual([25, 25]);
  expect(reads).toBe(2);
  expect(nvmlReads).toBe(2);
});

test("parseLinuxRamMeminfo uses MemAvailable instead of MemFree for usage", () => {
  expect(parseLinuxRamMeminfo([
    "MemTotal:        7864320 kB",
    "MemFree:         3879731 kB",
    "MemAvailable:    6396313 kB",
    "Buffers:          123456 kB",
    "Cached:          2500000 kB",
    "SReclaimable:      400000 kB",
    "Shmem:             100000 kB",
  ].join("\n"))).toEqual({
    totalBytes: 7864320 * 1024,
    usedBytes: (7864320 - 6396313) * 1024,
    percent: 18.7,
    bufferCacheBytes: (123456 + 2500000 + 400000 - 100000) * 1024,
  });

  expect(parseLinuxRamMeminfo("MemTotal:       16384256 kB\nMemFree:         1024000 kB")).toBeNull();
});

test("parseLinuxSwapMeminfo parses swap totals and usage from /proc/meminfo text", () => {
  expect(parseLinuxSwapMeminfo([
    "MemTotal:       16384256 kB",
    "MemFree:         1024000 kB",
    "SwapTotal:       2097148 kB",
    "SwapFree:        1048574 kB",
  ].join("\n"))).toEqual({
    totalBytes: 2097148 * 1024,
    usedBytes: (2097148 - 1048574) * 1024,
    percent: 50,
  });

  expect(parseLinuxSwapMeminfo("SwapTotal:             0 kB\nSwapFree:              0 kB")).toBeNull();
});

test('CPU follows server ticks through interleaved status reads, GPU waits and late HUD polls', async () => {
  const interval = 1000;
  let now = 0, totals: CpuTotals | null = { idle: 20, total: 40 };
  const reads: number[] = [];
  let tick: { at: number; run: () => void } | undefined;
  const cpu = new CpuMetricsHistory(interval, 5, () => { reads.push(now); return totals; }, {
    now: () => now,
    schedule(run, delay) { expect(tick).toBeUndefined(); tick = { at: now + delay, run }; },
  });
  const advance = (at: number, counters = totals) => {
    now = at;
    totals = counters;
    if (tick && now >= tick.at) { const scheduled = tick; tick = undefined; scheduled.run(); }
  };
  const sampler = new SystemMetricsSampler(5, interval, () => null, () => null, () => null, cpu);
  const status = () => readSystemMetricsSnapshot(sampler, null);
  const hud = () => sampler.readHudSnapshot([], async () => null);
  expect(status()).toMatchObject({ cpu_percent: null, cpu_series: [], sample_interval_ms: interval });
  expect(reads).toEqual([]);
  expect(await hud()).toMatchObject({ cpu_percent: null, cpu_series: [] });
  advance(300);
  expect(status().cpu_series).toEqual([]);
  const gpu = Promise.withResolvers<null>();
  const waiting = sampler.readHudSnapshot([], () => gpu.promise);
  advance(1000, { idle: 95, total: 140 });
  expect(status()).toMatchObject({ cpu_percent: 25, cpu_series: [25] });
  gpu.resolve(null);
  expect((await waiting).cpu_series).toEqual([25]);
  advance(1350);
  expect((await hud()).cpu_series).toEqual([25]);
  advance(2000, { idle: 195, total: 240 });
  advance(3000, { idle: 245, total: 340 });
  advance(3400);
  expect((await hud()).cpu_series).toEqual([25, 0, 50]);
  expect(reads).toEqual([0, 1000, 2000, 3000]);

  // A delayed server timer can't attribute the aggregate delta to either slot.
  advance(5100, { idle: 350, total: 540 });
  expect(status()).toMatchObject({ cpu_percent: null, cpu_series: [25, 0, 50, null, null] });
  advance(6000, { idle: 385, total: 640 });
  expect(status()).toMatchObject({ cpu_percent: 65, cpu_series: [0, 50, null, null, 65] });
  advance(7000, { idle: 385, total: 640 });
  expect(status()).toMatchObject({ cpu_percent: null, cpu_series: [50, null, null, 65, null] });
  advance(8500);
  expect(status().cpu_series).toEqual([]);
  expect(tick).toBeUndefined();
  expect((await hud()).cpu_series).toEqual([]);
  advance(9500, { idle: 460, total: 740 });
  expect(status()).toMatchObject({ cpu_percent: 25, cpu_series: [25] });
});

test("SystemMetricsSampler returns bounded memory payloads without sampling CPU on status reads", () => {
  const sampler = new SystemMetricsSampler(3, 1500, () => null);

  const first = sampler.readSnapshot();
  const second = sampler.readSnapshot();
  const third = sampler.readSnapshot();
  const fourth = sampler.readSnapshot();

  for (const sample of [first, second, third, fourth]) {
    expect(sample.process_memory.rss_bytes).toBeGreaterThan(0);
    expect(sample.process_memory.heap_total_bytes).toBeGreaterThan(0);
    expect(sample.process_memory.heap_used_bytes).toBeGreaterThanOrEqual(0);
    expect(sample.process_memory.external_bytes).toBeGreaterThanOrEqual(0);
    expect(sample.process_memory.array_buffers_bytes).toBeGreaterThanOrEqual(0);
    expect(sample.buffer_cache_bytes === null || sample.buffer_cache_bytes >= 0).toBe(true);
    expect(Array.isArray(sample.buffer_cache_series_bytes)).toBe(true);
    expect(Array.isArray(sample.process_rss_series_bytes)).toBe(true);
    expect(Array.isArray(sample.process_heap_used_series_bytes)).toBe(true);
    expect(sample.process_rss_series_bytes.length).toBeLessThanOrEqual(3);
    expect(sample.process_heap_used_series_bytes.length).toBeLessThanOrEqual(3);
    expect(sample.buffer_cache_series_bytes.length).toBeLessThanOrEqual(3);
    expect(sample.runtime_memory).toBeNull();
    expect(sample.cpu_percent).toBeNull();
    expect(sample.ram_percent).toBeGreaterThanOrEqual(0);
    expect(sample.ram_percent).toBeLessThanOrEqual(100);
    expect(sample.sample_interval_ms).toBe(1500);
    expect(Array.isArray(sample.cpu_series)).toBe(true);
    expect(Array.isArray(sample.ram_series)).toBe(true);
    expect(Array.isArray(sample.swap_series)).toBe(true);
    expect(sample.vram_percent).toBeNull();
    expect(sample.vram_total_bytes).toBe(0);
    expect(sample.vram_used_bytes).toBe(0);
    expect(sample.gpu_provider).toBeNull();
    expect(sample.vram_series).toEqual([]);
    expect(sample.cpu_series.length).toBeLessThanOrEqual(3);
    expect(sample.ram_series.length).toBeLessThanOrEqual(3);
    expect(sample.swap_series.length).toBeLessThanOrEqual(3);
    if (sample.swap_percent !== null) {
      expect(sample.swap_percent).toBeGreaterThanOrEqual(0);
      expect(sample.swap_percent).toBeLessThanOrEqual(100);
      expect(sample.swap_total_bytes).toBeGreaterThan(0);
      expect(sample.swap_used_bytes).toBeGreaterThanOrEqual(0);
    }
  }

  expect(fourth.cpu_series).toEqual([]);
  expect(fourth.ram_series.length).toBe(3);
  if (fourth.buffer_cache_bytes !== null) {
    expect(fourth.buffer_cache_series_bytes.length).toBe(3);
  }
  expect(fourth.process_rss_series_bytes.length).toBe(3);
  expect(fourth.process_heap_used_series_bytes.length).toBe(3);
});

test("workspace capacity uses the configured path, available blocks and the accounting block size", () => {
  expect(readWorkspaceStorage(undefined, path => {
    expect(path).toBe(WORKSPACE_DIR);
    return { blocks: 100n, bfree: 30n, bavail: 20n, bsize: 4096n, frsize: 1024n };
  })).toEqual({ availableBytes: 20 * 1024, totalBytes: 100 * 1024 });
  expect(readWorkspaceStorage(WORKSPACE_DIR, () => ({ blocks: 100n, bavail: 0n, bsize: 4096n })))
    .toEqual({ availableBytes: 0, totalBytes: 100 * 4096 });
  expect(readWorkspaceStorage(WORKSPACE_DIR, () => { throw Error("statfs unavailable"); })).toBeNull();
  for (const [blocks, bavail, bsize] of [[0n, 0n, 4096n], [100n, -1n, 4096n], [100n, 101n, 4096n], [100n, 10n, 0n]]) {
    expect(readWorkspaceStorage(WORKSPACE_DIR, () => ({ blocks, bavail, bsize }))).toBeNull();
  }
});

test("workspace history is bounded and restarts after missing readings or capacity changes", async () => {
  let storage: ReturnType<typeof readWorkspaceStorage> = { availableBytes: 20, totalBytes: 100 };
  const sampler = new SystemMetricsSampler(2, 2000, () => null, () => null, () => storage);
  expect(sampler.readSnapshot()).toMatchObject({ workspace_storage_available_bytes: 20, workspace_storage_total_bytes: 100, workspace_storage_available_percent_series: [20] });
  storage.availableBytes = 10;
  expect(sampler.readSnapshot().workspace_storage_available_percent_series).toEqual([20, 10]);
  storage.availableBytes = 0;
  expect(await sampler.readHudSnapshot([], async () => null)).toMatchObject({ workspace_storage_available_bytes: 0, workspace_storage_total_bytes: 100, workspace_storage_available_percent_series: [10, 0] });
  storage = null;
  expect(sampler.readSnapshot()).toMatchObject({ workspace_storage_available_bytes: null, workspace_storage_total_bytes: null, workspace_storage_available_percent_series: [] });
  storage = { availableBytes: 80, totalBytes: 200 };
  expect(sampler.readSnapshot().workspace_storage_available_percent_series).toEqual([40]);
  storage.totalBytes = 400;
  expect(sampler.readSnapshot().workspace_storage_available_percent_series).toEqual([20]);
});

test("SystemMetricsSampler includes optional bounded VRAM payloads when GPU telemetry is available", () => {
  const samples = [
    { usedBytes: 1 * 1024 * 1024 * 1024, totalBytes: 4 * 1024 * 1024 * 1024, percent: 25, provider: "nvml" },
    { usedBytes: 2 * 1024 * 1024 * 1024, totalBytes: 4 * 1024 * 1024 * 1024, percent: 50, provider: "nvml" },
    { usedBytes: 3 * 1024 * 1024 * 1024, totalBytes: 4 * 1024 * 1024 * 1024, percent: 75, provider: "nvml" },
  ];
  const sampler = new SystemMetricsSampler(2, 1500, sampleReader(() => samples.shift() ?? null));

  sampler.readSnapshot();
  const second = sampler.readSnapshot();
  const third = sampler.readSnapshot();

  expect(second.vram_percent).toBe(50);
  expect(second.vram_series).toEqual([25, 50]);
  expect(third.vram_percent).toBe(75);
  expect(third.vram_series).toEqual([50, 75]);
  expect(third.vram_total_bytes).toBe(4 * 1024 * 1024 * 1024);
  expect(third.vram_used_bytes).toBe(3 * 1024 * 1024 * 1024);
  expect(third.gpu_provider).toBe("nvml");
});

test("readSystemMetricsSnapshot cannot revive retired resident counters", () => {
  const sampler = new SystemMetricsSampler(2, 1000, () => null);
  const stale = {
    cachedMainSessions: 2,
    cachedSideSessions: 1,
    activeForkBaseLeaves: 3,
    activeChats: 4,
    sessionResources: {
      sessionEntries: 15,
      activeMessages: 16,
      persistedSessionBytes: 17,
      loadedSkills: 18,
      loadedExtensions: 19,
      registeredTools: 20,
    },
    sessionManager: {
      branchSeedRealizationsInFlight: 5,
      createInFlight: 6,
      invalidDeferredSeedErrors: 7,
    },
  };
  expect(readSystemMetricsSnapshot(sampler, null).runtime_memory).toBeNull();
  expect(sampler.readSnapshot(stale, [], false).runtime_memory).toBeNull();
});

test('optional GPU activity has nullable history and survives memory-only telemetry',()=>{
 let value:any={totalBytes:100,usedBytes:25,percent:25,provider:'nvml',busyPercent:0,sampleTimeMs:1};
 const sampler=new SystemMetricsSampler(3,2000,sampleReader(()=>value));
 expect(sampler.readSnapshot()).toMatchObject({gpu_busy_percent:0,gpu_busy_series:[0],vram_percent:25});
 value.sampleTimeMs=2;value.busyPercent=60;expect(sampler.readSnapshot().gpu_busy_series).toEqual([0,60]);
 value.sampleTimeMs=3;value.busyPercent=null;expect(sampler.readSnapshot()).toMatchObject({gpu_busy_percent:null,gpu_busy_series:[0,60,null],vram_percent:25});
 expect(sampler.readSnapshot(null,[],false)).toMatchObject({gpu_busy_percent:null,gpu_busy_series:[],vram_percent:null});
 value.sampleTimeMs=4;value.busyPercent=100;expect(sampler.readSnapshot().gpu_busy_series).toEqual([60,null,100]);
});

test('GPU activity samples once per shared observation and carries gap identities',()=>{
 let value:any={totalBytes:100,usedBytes:25,percent:25,provider:'nvml',busyPercent:20,sampleTimeMs:10000};const sampler=new SystemMetricsSampler(30,2000,sampleReader(()=>value));
 for(let i=0;i<40;i++)sampler.readSnapshot();expect(sampler.readSnapshot().gpu_busy_series).toEqual([20]);
 value={...value,busyPercent:null,sampleTimeMs:12000};sampler.readSnapshot();value={...value,busyPercent:50,sampleTimeMs:14000};const next=sampler.readSnapshot();expect(next.gpu_busy_series).toEqual([20,null,50]);expect(next.gpu_sample_times).toEqual([10000,12000,14000]);
});
