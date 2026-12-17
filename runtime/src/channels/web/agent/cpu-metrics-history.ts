import os from 'node:os';

export type CpuTotals = { idle: number; total: number };

type SamplingClock = {
  now(): number;
  schedule(callback: () => void, delayMs: number): void;
};

const clock: SamplingClock = {
  now: () => performance.now(),
  schedule(callback, delayMs) { setTimeout(callback, delayMs).unref(); },
};

function readCpuTotals(): CpuTotals | null {
  let idle = 0;
  let total = 0;
  for (const cpu of os.cpus()) {
    const times = cpu?.times;
    if (!times) continue;
    idle += times.idle;
    total += times.user + times.nice + times.sys + times.idle + times.irq;
  }
  return Number.isFinite(total) && total > 0 && idle >= 0 && idle <= total ? { idle, total } : null;
}

/** A bounded server-owned series. Only the HUD renews demand; reads never take samples. */
export class CpuMetricsHistory {
  private series: (number | null)[] = [];
  private previous: CpuTotals | null = null;
  private nextAt = 0;
  private demandUntil = -Infinity;
  private timerPending = false;

  constructor(
    private readonly intervalMs: number,
    private readonly maxSamples: number,
    private readonly readTotals = readCpuTotals,
    private readonly timer = clock,
  ) {}

  renew(): void {
    const now = this.timer.now();
    if (now >= this.demandUntil) {
      this.series = [];
      this.previous = this.readTotals();
      this.nextAt = now + this.intervalMs;
    }
    this.demandUntil = now + this.intervalMs * Math.max(2, this.maxSamples);
    this.schedule();
  }

  peek(): { cpu_percent: number | null; cpu_series: (number | null)[] } {
    const samples = this.timer.now() < this.demandUntil ? this.series : [];
    return { cpu_percent: samples.at(-1) ?? null, cpu_series: [...samples] };
  }

  private schedule(): void {
    if (this.timerPending || this.nextAt >= this.demandUntil) return;
    this.timerPending = true;
    this.timer.schedule(() => {
      this.timerPending = false;
      const now = this.timer.now();
      if (now >= this.demandUntil) return;
      if (now >= this.nextAt) {
        const missed = Math.floor((now - this.nextAt) / this.intervalMs);
        const current = this.readTotals();
        let value: number | null = null;
        if (missed === 0 && this.previous && current) {
          const total = current.total - this.previous.total;
          const idle = current.idle - this.previous.idle;
          if (total > 0 && idle >= 0 && idle <= total) value = Math.round((total - idle) / total * 1000) / 10;
        }
        // A multi-slot delta cannot recover any individual missed sample.
        this.series = [...this.series, ...Array<null>(Math.min(missed, this.maxSamples)).fill(null), value].slice(-this.maxSamples);
        this.previous = current;
        this.nextAt += (missed + 1) * this.intervalMs;
      }
      this.schedule();
    }, Math.max(0, Math.ceil(this.nextAt - this.timer.now())));
  }
}
