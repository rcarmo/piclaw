/**
 * web/agent/system-metrics.ts – Lightweight host and workspace metrics for the web HUD.
 */

import fs from "node:fs";
import os from "node:os";
import { WORKSPACE_DIR } from "../../../core/config.js";
import { IntelGpuMetrics } from "./intel-gpu-metrics.js";
import type { IntelGpuSnapshot } from "./intel-gpu-accounting.js";
import { readGpuVramUsage, readGpuVramUsageForHud } from "./gpu-metrics.js";
import type { GpuMetricsRead, GpuSamplingState } from "./gpu-metrics-cache.js";

import type { AgentPoolMemoryInstrumentationSnapshot } from "../../../agent-pool.js";
import { createLogger, debugSuppressedError } from "../../../utils/logger.js";

const log = createLogger("web-system-metrics");

export interface ProcessMemorySnapshot {
  rss_bytes: number;
  heap_total_bytes: number;
  heap_used_bytes: number;
  external_bytes: number;
  array_buffers_bytes: number;
  vm_rss_bytes: number | null;
  vm_hwm_bytes: number | null;
  rss_anon_bytes: number | null;
  rss_file_bytes: number | null;
  rss_shmem_bytes: number | null;
  pss_bytes: number | null;
  private_clean_bytes: number | null;
  private_dirty_bytes: number | null;
  shared_clean_bytes: number | null;
  shared_dirty_bytes: number | null;
  cgroup_memory_current_bytes: number | null;
  threads: number | null;
}

export interface RuntimeMemorySnapshot {
  cached_main_sessions: number;
  cached_side_sessions: number;
  active_fork_base_leaves: number;
  active_chats: number;
  session_entries: number;
  active_messages: number;
  persisted_session_bytes: number;
  loaded_skills: number;
  loaded_extensions: number;
  registered_tools: number;
  create_in_flight: number;
  branch_seed_realizations_in_flight: number;
  invalid_deferred_seed_errors: number;
}

export interface SystemMetricsSnapshot {
  cpu_percent: number;
  ram_percent: number;
  swap_percent: number | null;
  io_pressure_some_percent: number | null;
  io_pressure_full_percent: number | null;
  io_pressure_some_series: number[];
  io_pressure_full_series: number[];
  cpu_series: number[];
  ram_series: number[];
  swap_series: number[];
  workspace_storage_available_bytes: number | null;
  workspace_storage_total_bytes: number | null;
  workspace_storage_available_percent_series: number[];
  buffer_cache_bytes: number | null;
  buffer_cache_series_bytes: number[];
  process_rss_series_bytes: number[];
  process_heap_used_series_bytes: number[];
  swap_total_bytes: number;
  swap_used_bytes: number;
  sample_interval_ms: number;
  platform: NodeJS.Platform;
  process_memory: ProcessMemorySnapshot;
  runtime_memory: RuntimeMemorySnapshot | null;
  gpu_sampling_state: GpuSamplingState | null;
  gpu_busy_percent: number | null;
  gpu_busy_series: Array<number | null>;
  gpu_sample_times: number[];
  gpu_resident_series: Array<number | null>;
  vram_percent: number | null;
  vram_series: Array<number | null>;
  vram_total_bytes: number;
  vram_used_bytes: number | null;
  gpu_provider: string | null;
  gpus: IntelGpuSnapshot[];
}

type CpuTotals = {
  idle: number;
  total: number;
};

interface MemoryUsageSnapshot {
  totalBytes: number;
  usedBytes: number;
  percent: number;
  bufferCacheBytes: number | null;
}

interface SwapUsageSnapshot {
  totalBytes: number;
  usedBytes: number;
  percent: number;
}

interface WorkspaceStorageSnapshot {
  availableBytes: number;
  totalBytes: number;
}

type StorageBlocks = Pick<fs.BigIntStatsFs, "bsize" | "blocks" | "bavail"> & { frsize?: bigint };

/** Read the filesystem containing the configured workspace, not the process CWD. */
export function readWorkspaceStorage(
  path = WORKSPACE_DIR,
  stat: (path: string) => StorageBlocks = path => fs.statfsSync(path, { bigint: true }),
): WorkspaceStorageSnapshot | null {
  try {
    const { blocks, bavail, bsize, frsize } = stat(path);
    // Use the accounting block size and exclude blocks reserved for privileged writers.
    const blockSize = frsize && frsize > 0n ? frsize : bsize;
    if (blockSize <= 0n || blocks <= 0n || bavail < 0n || bavail > blocks) return null;
    const availableBytes = Number(bavail * blockSize);
    const totalBytes = Number(blocks * blockSize);
    return Number.isFinite(totalBytes) ? { availableBytes, totalBytes } : null;
  } catch {
    // An unsupported or unmounted filesystem is not a full disk.
    return null;
  }
}

interface ProcStatusSnapshot {
  vmRssBytes: number | null;
  vmHwmBytes: number | null;
  rssAnonBytes: number | null;
  rssFileBytes: number | null;
  rssShmemBytes: number | null;
  threads: number | null;
}

interface ProcSmapsRollupSnapshot {
  pssBytes: number | null;
  privateCleanBytes: number | null;
  privateDirtyBytes: number | null;
  sharedCleanBytes: number | null;
  sharedDirtyBytes: number | null;
}

function readCpuTotals(): CpuTotals {
  let idle = 0;
  let total = 0;
  for (const cpu of os.cpus()) {
    const times = cpu?.times;
    if (!times) continue;
    idle += times.idle;
    total += times.user + times.nice + times.sys + times.idle + times.irq;
  }
  return { idle, total };
}

function roundPercent(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.max(0, Math.min(100, Math.round(value * 10) / 10));
}

function pushSample(series: number[], value: number, maxSamples: number): number[] {
  const next = [...series, value];
  return next.length > maxSamples ? next.slice(next.length - maxSamples) : next;
}

export function parseLinuxRamMeminfo(text: string): MemoryUsageSnapshot | null {
  const normalized = typeof text === "string" ? text : "";
  const totalBytes = parseKbLine(normalized, "MemTotal");
  const availableBytes = parseKbLine(normalized, "MemAvailable");
  if (!totalBytes || availableBytes === null || totalBytes <= 0) return null;

  const buffersBytes = parseKbLine(normalized, "Buffers") ?? 0;
  const cachedBytes = parseKbLine(normalized, "Cached") ?? 0;
  const sreclaimableBytes = parseKbLine(normalized, "SReclaimable") ?? 0;
  const shmemBytes = parseKbLine(normalized, "Shmem") ?? 0;
  const bufferCacheBytes = Math.max(0, buffersBytes + cachedBytes + sreclaimableBytes - shmemBytes);

  const usedBytes = Math.max(0, totalBytes - Math.min(availableBytes, totalBytes));
  const percent = totalBytes > 0 ? (usedBytes / totalBytes) * 100 : 0;
  return { totalBytes, usedBytes, percent: roundPercent(percent), bufferCacheBytes };
}

export function parseLinuxSwapMeminfo(text: string): SwapUsageSnapshot | null {
  const normalized = typeof text === "string" ? text : "";
  const totalBytes = parseKbLine(normalized, "SwapTotal");
  const freeBytes = parseKbLine(normalized, "SwapFree");
  if (!totalBytes || freeBytes === null || totalBytes <= 0) return null;

  const usedBytes = Math.max(0, totalBytes - Math.min(freeBytes, totalBytes));
  const percent = totalBytes > 0 ? (usedBytes / totalBytes) * 100 : 0;
  return { totalBytes, usedBytes, percent: roundPercent(percent) };
}

export interface LinuxIoPressureSnapshot {
  somePercent: number;
  fullPercent: number | null;
}

/** PSI avg10 is stall time as a percentage, not disk utilisation or throughput. */
export function parseLinuxIoPressure(text: string): LinuxIoPressureSnapshot | null {
  const lines = text.split("\n");
  const read = (kind: string): number | null => {
    const line = lines.find(line => line.startsWith(`${kind} `));
    const raw = line?.match(/(?:^|\s)avg10=(\d+(?:\.\d+)?)(?=\s|$)/)?.[1];
    const value = raw === undefined ? NaN : Number(raw);
    return Number.isFinite(value) && value <= 100 ? value : null;
  };
  const somePercent = read("some");
  return somePercent === null ? null : { somePercent, fullPercent: read("full") };
}

export function readLinuxIoPressure(
  platform: NodeJS.Platform = process.platform,
  readText: () => string = () => fs.readFileSync("/proc/pressure/io", "utf8"),
): LinuxIoPressureSnapshot | null {
  if (platform !== "linux") return null;
  try {
    return parseLinuxIoPressure(readText());
  } catch {
    return null;
  }
}

function parseKbLine(text: string, label: string): number | null {
  const match = text.match(new RegExp(`^${label}:\\s+(\\d+)\\s+kB$`, "m"));
  if (!match) return null;
  const kb = Number(match[1]);
  return Number.isFinite(kb) && kb >= 0 ? kb * 1024 : null;
}

function parseIntLine(text: string, label: string): number | null {
  const match = text.match(new RegExp(`^${label}:\\s+(\\d+)$`, "m"));
  if (!match) return null;
  const value = Number(match[1]);
  return Number.isFinite(value) && value >= 0 ? value : null;
}

function readRamUsage(): MemoryUsageSnapshot {
  if (process.platform === "linux") {
    try {
      const meminfo = fs.readFileSync("/proc/meminfo", "utf8");
      const usage = parseLinuxRamMeminfo(meminfo);
      if (usage) return usage;
    } catch (error) {
      debugSuppressedError(log, "Failed to read /proc/meminfo; falling back to os memory counters.", error, {});
    }
  }

  const totalBytes = os.totalmem();
  const freeBytes = os.freemem();
  const usedBytes = Math.max(0, totalBytes - freeBytes);
  const percent = totalBytes > 0 ? (usedBytes / totalBytes) * 100 : 0;
  return { totalBytes, usedBytes, percent: roundPercent(percent), bufferCacheBytes: null };
}

function readSwapUsage(): SwapUsageSnapshot | null {
  if (process.platform !== "linux") return null;
  try {
    const meminfo = fs.readFileSync("/proc/meminfo", "utf8");
    return parseLinuxSwapMeminfo(meminfo);
  } catch {
    return null;
  }
}

function readProcStatus(): ProcStatusSnapshot {
  try {
    const text = fs.readFileSync("/proc/self/status", "utf8");
    return {
      vmRssBytes: parseKbLine(text, "VmRSS"),
      vmHwmBytes: parseKbLine(text, "VmHWM"),
      rssAnonBytes: parseKbLine(text, "RssAnon"),
      rssFileBytes: parseKbLine(text, "RssFile"),
      rssShmemBytes: parseKbLine(text, "RssShmem"),
      threads: parseIntLine(text, "Threads"),
    };
  } catch {
    return {
      vmRssBytes: null,
      vmHwmBytes: null,
      rssAnonBytes: null,
      rssFileBytes: null,
      rssShmemBytes: null,
      threads: null,
    };
  }
}

function readProcSmapsRollup(): ProcSmapsRollupSnapshot {
  if (process.platform !== "linux") {
    return {
      pssBytes: null,
      privateCleanBytes: null,
      privateDirtyBytes: null,
      sharedCleanBytes: null,
      sharedDirtyBytes: null,
    };
  }
  try {
    const text = fs.readFileSync("/proc/self/smaps_rollup", "utf8");
    return {
      pssBytes: parseKbLine(text, "Pss"),
      privateCleanBytes: parseKbLine(text, "Private_Clean"),
      privateDirtyBytes: parseKbLine(text, "Private_Dirty"),
      sharedCleanBytes: parseKbLine(text, "Shared_Clean"),
      sharedDirtyBytes: parseKbLine(text, "Shared_Dirty"),
    };
  } catch {
    return {
      pssBytes: null,
      privateCleanBytes: null,
      privateDirtyBytes: null,
      sharedCleanBytes: null,
      sharedDirtyBytes: null,
    };
  }
}

function readCgroupMemoryCurrent(): number | null {
  if (process.platform !== "linux") return null;
  try {
    const text = fs.readFileSync("/proc/self/cgroup", "utf8");
    const line = text.split("\n").find((entry) => entry.startsWith("0::"));
    if (!line) return null;
    const relativePath = line.slice(3).trim();
    const fullPath = relativePath && relativePath !== "/"
      ? `/sys/fs/cgroup${relativePath}/memory.current`
      : "/sys/fs/cgroup/memory.current";
    const raw = fs.readFileSync(fullPath, "utf8").trim();
    const value = Number(raw);
    return Number.isFinite(value) && value >= 0 ? value : null;
  } catch {
    return null;
  }
}


export class SystemMetricsSampler {
  private lastCpuTotals: CpuTotals | null = null;
  private cpuSeries: number[] = [];
  private ramSeries: number[] = [];
  private swapSeries: number[] = [];
  private workspaceStorageSeries: number[] = [];
  private workspaceStorageTotal: number | null = null;
  private ioPressureSomeSeries: number[] = [];
  private ioPressureFullSeries: number[] = [];
  private bufferCacheSeriesBytes: number[] = [];
  private processRssSeriesBytes: number[] = [];
  private processHeapUsedSeriesBytes: number[] = [];

  constructor(
    private readonly maxSamples = 30,
    private readonly sampleIntervalMs = 2000,
    private readonly gpuVramReader: () => GpuMetricsRead | null = readGpuVramUsage,
    private readonly ioPressureReader: () => LinuxIoPressureSnapshot | null = readLinuxIoPressure,
    private readonly workspaceStorageReader: () => WorkspaceStorageSnapshot | null = readWorkspaceStorage,
  ) {}

  readSnapshot(_runtimeMemorySnapshot?: AgentPoolMemoryInstrumentationSnapshot | null, gpus: IntelGpuSnapshot[] = [], collectGpu = true): SystemMetricsSnapshot {
    return this.collect(gpus, collectGpu ? this.gpuVramReader() : null);
  }

  async readHudSnapshot(gpus: IntelGpuSnapshot[], readGpu = readGpuVramUsageForHud): Promise<SystemMetricsSnapshot> {
    // Take CPU and memory readings once the current GPU observation (or its deadline) arrives.
    return this.collect(gpus, await readGpu());
  }

  private collect(gpus: IntelGpuSnapshot[], gpu: GpuMetricsRead | null): SystemMetricsSnapshot {
    const currentCpuTotals = readCpuTotals();
    let cpuPercent = 0;
    if (this.lastCpuTotals) {
      const deltaIdle = currentCpuTotals.idle - this.lastCpuTotals.idle;
      const deltaTotal = currentCpuTotals.total - this.lastCpuTotals.total;
      cpuPercent = deltaTotal > 0 ? ((deltaTotal - deltaIdle) / deltaTotal) * 100 : 0;
    }
    this.lastCpuTotals = currentCpuTotals;

    const ramUsage = readRamUsage();
    const swapUsage = readSwapUsage();
    const workspaceStorage = this.workspaceStorageReader();
    const workspaceStorageTotal = workspaceStorage?.totalBytes ?? null;
    if (workspaceStorageTotal !== this.workspaceStorageTotal) this.workspaceStorageSeries = [];
    this.workspaceStorageTotal = workspaceStorageTotal;
    if (workspaceStorage) {
      this.workspaceStorageSeries = pushSample(this.workspaceStorageSeries,
        workspaceStorage.availableBytes / workspaceStorage.totalBytes * 100, this.maxSamples);
    }
    const ioPressure = this.ioPressureReader();
    this.ioPressureSomeSeries = ioPressure === null ? [] : pushSample(this.ioPressureSomeSeries, ioPressure.somePercent, this.maxSamples);
    this.ioPressureFullSeries = ioPressure?.fullPercent == null ? [] : pushSample(this.ioPressureFullSeries, ioPressure.fullPercent, this.maxSamples);
    const gpuVramUsage = gpu?.current;
    const gpuHistory = gpu?.history.slice(-this.maxSamples) ?? [];
    const cpuValue = roundPercent(cpuPercent);
    const ramValue = ramUsage.percent;
    const swapValue = swapUsage ? roundPercent(swapUsage.percent) : null;
    const vramValue = gpuVramUsage ? roundPercent(gpuVramUsage.percent) : null;
    this.cpuSeries = pushSample(this.cpuSeries, cpuValue, this.maxSamples);
    this.ramSeries = pushSample(this.ramSeries, ramValue, this.maxSamples);
    this.swapSeries = swapValue === null ? [] : pushSample(this.swapSeries, swapValue, this.maxSamples);
    this.bufferCacheSeriesBytes = ramUsage.bufferCacheBytes === null
      ? []
      : pushSample(this.bufferCacheSeriesBytes, ramUsage.bufferCacheBytes, this.maxSamples);

    const processMemoryUsage = process.memoryUsage();
    const procStatus = readProcStatus();
    const procSmapsRollup = readProcSmapsRollup();
    const cgroupMemoryCurrentBytes = readCgroupMemoryCurrent();
    this.processRssSeriesBytes = pushSample(this.processRssSeriesBytes, processMemoryUsage.rss, this.maxSamples);
    this.processHeapUsedSeriesBytes = pushSample(this.processHeapUsedSeriesBytes, processMemoryUsage.heapUsed, this.maxSamples);

    return {
      cpu_percent: cpuValue,
      ram_percent: ramValue,
      swap_percent: swapValue,
      io_pressure_some_percent: ioPressure?.somePercent ?? null,
      io_pressure_full_percent: ioPressure?.fullPercent ?? null,
      io_pressure_some_series: [...this.ioPressureSomeSeries],
      io_pressure_full_series: [...this.ioPressureFullSeries],
      cpu_series: [...this.cpuSeries],
      ram_series: [...this.ramSeries],
      swap_series: [...this.swapSeries],
      workspace_storage_available_bytes: workspaceStorage?.availableBytes ?? null,
      workspace_storage_total_bytes: workspaceStorageTotal,
      workspace_storage_available_percent_series: [...this.workspaceStorageSeries],
      gpu_sampling_state: gpu?.state ?? null,
      gpu_busy_percent: gpuVramUsage?.busyPercent ?? null,
      gpu_busy_series: gpuHistory.map(row => row.snapshot?.busyPercent ?? null),
      gpu_sample_times: gpuHistory.map(row => row.timestampMs),
      gpu_resident_series: gpuHistory.map(row => row.snapshot?.usedBytes ?? null),
      vram_percent: vramValue,
      vram_series: gpuHistory.map(row => row.snapshot ? roundPercent(row.snapshot.percent) : null),
      vram_total_bytes: gpu?.device?.totalBytes ?? 0,
      vram_used_bytes: gpuVramUsage?.usedBytes ?? (gpu?.device ? null : 0),
      gpu_provider: gpu?.device?.provider ?? null,
      gpus,
      buffer_cache_bytes: ramUsage.bufferCacheBytes,
      buffer_cache_series_bytes: [...this.bufferCacheSeriesBytes],
      process_rss_series_bytes: [...this.processRssSeriesBytes],
      process_heap_used_series_bytes: [...this.processHeapUsedSeriesBytes],
      swap_total_bytes: swapUsage?.totalBytes ?? 0,
      swap_used_bytes: swapUsage?.usedBytes ?? 0,
      sample_interval_ms: this.sampleIntervalMs,
      platform: process.platform,
      process_memory: {
        rss_bytes: processMemoryUsage.rss,
        heap_total_bytes: processMemoryUsage.heapTotal,
        heap_used_bytes: processMemoryUsage.heapUsed,
        external_bytes: processMemoryUsage.external,
        array_buffers_bytes: processMemoryUsage.arrayBuffers,
        vm_rss_bytes: procStatus.vmRssBytes,
        vm_hwm_bytes: procStatus.vmHwmBytes,
        rss_anon_bytes: procStatus.rssAnonBytes,
        rss_file_bytes: procStatus.rssFileBytes,
        rss_shmem_bytes: procStatus.rssShmemBytes,
        pss_bytes: procSmapsRollup.pssBytes,
        private_clean_bytes: procSmapsRollup.privateCleanBytes,
        private_dirty_bytes: procSmapsRollup.privateDirtyBytes,
        shared_clean_bytes: procSmapsRollup.sharedCleanBytes,
        shared_dirty_bytes: procSmapsRollup.sharedDirtyBytes,
        cgroup_memory_current_bytes: cgroupMemoryCurrentBytes,
        threads: procStatus.threads,
      },
      runtime_memory: null, // The retired resident pool has no current metric producer.
    };
  }
}

const defaultSampler = new SystemMetricsSampler();
const defaultIntelGpuMetrics = new IntelGpuMetrics();
let hudSnapshot: Promise<SystemMetricsSnapshot> | undefined;

export function readSystemMetricsForHud(): Promise<SystemMetricsSnapshot> {
  // Clients that join the same GPU wait also share one CPU delta and history entry.
  return hudSnapshot ??= defaultSampler.readHudSnapshot(defaultIntelGpuMetrics.read())
    .finally(() => { hudSnapshot = undefined; });
}

export function readSystemMetricsSnapshot(
  sampler: SystemMetricsSampler = defaultSampler,
  gpuMetrics: Pick<IntelGpuMetrics, "read"> | null = defaultIntelGpuMetrics,
): SystemMetricsSnapshot {
  return sampler.readSnapshot(null, gpuMetrics?.read() ?? [], gpuMetrics !== null);
}
