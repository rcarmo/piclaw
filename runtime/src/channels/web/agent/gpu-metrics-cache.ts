/** One demand-driven worker and cache for all HUD clients; no native calls on the HTTP thread. */
import { createLogger, debugSuppressedError } from "../../../utils/logger.js";
const log = createLogger("gpu-metrics-cache");
export interface GpuVramUsageSnapshot {
  totalBytes: number;
  usedBytes: number;
  percent: number;
  provider: string;
  busyPercent?: number | null;
}

export interface GpuMetricsWorker {
  postMessage(message: unknown): void;
  onmessage: ((event: MessageEvent) => void) | null;
  onerror: ((event: ErrorEvent) => void) | null;
}

const SAMPLE_MS = 2000;
const STALE_MS = 5000;
const RETRY_MS = 60000;
const HISTORY_LIMIT = 30;
const DEMAND_MS = HISTORY_LIMIT * SAMPLE_MS;
// Browser and worker clocks run independently; only wait near a worker tick.
const HUD_LOOKAHEAD_MS = 200;
const HUD_WAIT_MS = 250;

export type GpuSamplingState = "initialising" | "refreshing" | "idle" | "fresh" | "stale" | "unavailable";
export type GpuObservation = Readonly<{ timestampMs: number; snapshot: Readonly<GpuVramUsageSnapshot> | null }>;
export interface GpuMetricsRead {
  state: GpuSamplingState;
  current: Readonly<GpuVramUsageSnapshot> | null;
  device: { provider: string; totalBytes: number } | null;
  history: readonly GpuObservation[];
}

interface SamplingClock {
  now(): number;
  wallNow(): number;
  /** Schedule a one-shot callback and return its cancellation function. */
  schedule(callback: () => void, delayMs: number): () => void;
}
const defaultClock: SamplingClock = {
  now: () => performance.now(),
  wallNow: Date.now,
  schedule(callback, delayMs) {
    const timer = setTimeout(callback, delayMs);
    timer.unref();
    return () => clearTimeout(timer);
  },
};

export function validGpuSnapshot(value: unknown): value is GpuVramUsageSnapshot {
  if (!value || typeof value !== "object") return false;
  const s = value as GpuVramUsageSnapshot;
  return Number.isSafeInteger(s.totalBytes) && s.totalBytes > 0 &&
    Number.isSafeInteger(s.usedBytes) && s.usedBytes >= 0 && s.usedBytes <= s.totalBytes &&
    Number.isFinite(s.percent) && s.percent >= 0 && s.percent <= 100 &&
    Math.abs(s.percent - (s.usedBytes / s.totalBytes) * 100) <= 0.051 &&
    (s.provider === "nvml" || s.provider === "nvml-v1");
}

export class GpuMetricsCache {
  private worker: GpuMetricsWorker | null = null;
  private snapshot: Readonly<GpuVramUsageSnapshot> | null = null;
  private device: GpuMetricsRead["device"] = null;
  private history: readonly GpuObservation[] = [];
  private capturedAt = -Infinity;
  private nextAt = -Infinity;
  private demandUntil = -Infinity;
  private pending: { id: number; startedAt: number } | null = null;
  private cancelTimer: (() => void) | null = null;
  private hudWait: { promise: Promise<void>; finish: () => void } | null = null;
  private sequence = 0;
  private disabled = false;
  private failed = false;
  private resumedAt: number | null = null;
  private readonly wallOffset: number;

  constructor(
    private readonly createWorker: () => GpuMetricsWorker,
    private readonly clock: SamplingClock = defaultClock,
  ) { this.wallOffset = clock.wallNow() - clock.now(); }

  read(): GpuMetricsRead {
    const now = this.clock.now();
    // Capture the closed demand window before renewing it. The first request
    // on return cannot advertise a sample from the previous window as live.
    const resumed = now >= this.demandUntil;
    if (resumed && this.device && !this.failed) {
      this.capturedAt = -Infinity;
      this.resumedAt = now;
    }
    if (!this.disabled) {
      this.demandUntil = now + DEMAND_MS;
      this.pump();
    }
    return this.snapshotAt(now, resumed);
  }

  /** Prefer an imminent observation without moving the worker cadence or waiting indefinitely. */
  async readForHud(): Promise<GpuMetricsRead> {
    const cached = this.read();
    const now = this.clock.now();
    if (this.failed || this.disabled || (this.pending
      ? now - this.pending.startedAt >= HUD_WAIT_MS
      : this.nextAt - now > HUD_LOOKAHEAD_MS)) return cached;
    if (!this.hudWait) {
      const { promise, resolve } = Promise.withResolvers<void>();
      const finish = () => { cancel(); this.hudWait = null; resolve(); };
      const cancel = this.clock.schedule(finish, HUD_WAIT_MS);
      this.hudWait = { promise, finish };
    }
    await this.hudWait.promise;
    return this.snapshotAt(this.clock.now(), cached.state === "idle");
  }

  private snapshotAt(now: number, resumed: boolean): GpuMetricsRead {
    const current = !this.failed && !this.disabled && now - this.capturedAt < STALE_MS ? this.snapshot : null;
    const state = this.disabled || this.failed ? "unavailable" :
      current ? this.pending ? "refreshing" : "fresh" :
        this.pending && now - this.pending.startedAt >= STALE_MS ? "stale" :
          this.device ? resumed ? "idle" : "stale" : "initialising";
    return { state, current, device: this.device, history: this.history };
  }

  private pump(): void {
    if (this.disabled || this.pending) return;
    const now = this.clock.now();
    if (now >= this.demandUntil || this.nextAt >= this.demandUntil) return;
    if (now < this.nextAt) {
      if (!this.cancelTimer) this.cancelTimer = this.clock.schedule(() => {
        this.cancelTimer = null;
        this.pump();
      }, this.nextAt - now);
      return;
    }
    this.cancelTimer?.();
    this.cancelTimer = null;
    try {
      if (!this.worker) {
        const worker = this.worker = this.createWorker();
        worker.onmessage = event => {
          if (this.worker !== worker || !this.pending || event.data?.id !== this.pending.id) return;
          this.complete(event.data.snapshot);
        };
        worker.onerror = event => {
          event.preventDefault?.();
          this.recordFailure(this.clock.now());
          // Do not repeatedly replace a faulty native worker.
          this.dispose();
        };
      }
      this.pending = { id: ++this.sequence, startedAt: now };
      this.worker.postMessage({ type: "sample", id: this.sequence });
    } catch (error) {
      debugSuppressedError(log, "GPU worker could not start a sample.", error, {});
      this.recordFailure(now);
      if (this.worker) this.dispose();
      else this.pump();
    }
  }

  private append(timestampMs: number, snapshot: GpuObservation["snapshot"]): void {
    this.history = Object.freeze([...this.history, Object.freeze({ timestampMs, snapshot })].slice(-HISTORY_LIMIT));
  }

  private recordFailure(now: number): void {
    const last = this.history.at(-1);
    if (last?.snapshot) this.append(Math.max(last.timestampMs + 1, Math.round(this.wallOffset + now)), null);
    this.failed = true;
    this.pending = null;
    this.nextAt = now + RETRY_MS;
    this.hudWait?.finish();
  }

  private complete(value: unknown): void {
    const received = this.clock.now();
    const started = this.pending!.startedAt;
    this.pending = null;
    if (received - started >= STALE_MS || !validGpuSnapshot(value)) {
      this.recordFailure(received);
    } else {
      const busy = value.busyPercent;
      const sample = Object.freeze({ ...value, busyPercent: typeof busy === "number" && Number.isFinite(busy) && busy >= 0 && busy <= 100 ? busy : null });
      if (!this.device || this.device.provider !== sample.provider || this.device.totalBytes !== sample.totalBytes) {
        this.device = Object.freeze({ provider: sample.provider, totalBytes: sample.totalBytes });
        this.history = [];
      }
      const last = this.history.at(-1);
      const timestamp = Math.max(last ? last.timestampMs + 1 : 0, Math.round(this.wallOffset + received));
      // A reply from before demand resumed still belongs to the old window.
      // Inside one window, plot late samples at their actual times.
      if (this.resumedAt !== null && started >= this.resumedAt) {
        if (last?.snapshot && timestamp - last.timestampMs > SAMPLE_MS) this.append(last.timestampMs + SAMPLE_MS, null);
        this.resumedAt = null;
      }
      this.snapshot = sample;
      this.capturedAt = received;
      this.failed = false;
      this.append(timestamp, sample);
      this.nextAt = started + SAMPLE_MS;
      this.hudWait?.finish();
    }
    this.pump();
  }

  dispose(): void {
    this.disabled = true;
    this.cancelTimer?.();
    this.cancelTimer = null;
    this.snapshot = null;
    this.pending = null;
    this.hudWait?.finish();
    const worker = this.worker;
    this.worker = null;
    if (worker) {
      worker.onmessage = null;
      worker.onerror = null;
      try { worker.postMessage({ type: "close" }); } catch (error) { debugSuppressedError(log, "GPU worker already stopped during disposal.", error, {}); }
      // Do not force-terminate a worker inside a native call. It is unreferenced and closes when the call returns.
    }
  }
}
