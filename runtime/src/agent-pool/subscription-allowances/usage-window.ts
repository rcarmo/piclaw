import type { SubscriptionUsage } from "./subscription-usage.js";

export type UsageWindowTiming = {
  state: "unknown";
  startsAt: null;
  elapsedPercent: null;
  paceDifferencePoints: null;
  paceDifferenceSeconds: null;
} | {
  /** Inferred from the provider's reset timestamp minus its window duration. */
  startsAt: string;
  elapsedPercent: number;
  state: "not-started" | "active" | "reset-due";
  /** Usage minus elapsed time, in percentage points. Not meaningful outside the active window. */
  paceDifferencePoints: number | null;
  /** Signed distance along the linear allowance schedule; positive means consumption is ahead. */
  paceDifferenceSeconds: number | null;
}

/** A linear pacing reference, not a prediction of provider allowance consumption. */
export function usageWindowTiming(window: SubscriptionUsage["windows"][number], at: Date): UsageWindowTiming {
  const unknown = { state: "unknown", startsAt: null, elapsedPercent: null, paceDifferencePoints: null, paceDifferenceSeconds: null } as const;
  if (window.resetsAt === null || window.durationSeconds === null) return unknown;
  const reset = new Date(window.resetsAt).getTime();
  const duration = window.durationSeconds * 1000;
  const start = reset - duration;
  if (duration <= 0 || !Number.isFinite(new Date(start).getTime())) return unknown;
  const elapsedPercent = Math.max(0, Math.min(100, (at.getTime() - start) / duration * 100));
  const state = at.getTime() < start ? "not-started" : at.getTime() >= reset ? "reset-due" : "active";
  const paceDifferencePoints = state === "active" ? window.usedPercent - elapsedPercent : null;
  const scheduleDistance = paceDifferencePoints === null ? null : paceDifferencePoints / 100 * window.durationSeconds;
  return { startsAt: new Date(start).toISOString(), elapsedPercent, state, paceDifferencePoints, paceDifferenceSeconds: scheduleDistance !== null && Number.isFinite(scheduleDistance) ? scheduleDistance : null };
}

export interface PacedUsageWindow {
  reported: SubscriptionUsage["windows"][number];
  timing: UsageWindowTiming;
}

/** Forecast at the average consumption rate since this window began.
 * Infinity means no projected allowance exhaustion before the next reset (or no usable rate).
 * Does not project consumption through resets. */
export function estimatedTimeToHitLimitSeconds({ reported, timing }: PacedUsageWindow): number {
  if (timing.state !== "active" || reported.durationSeconds === null) return Infinity;
  if (reported.usedPercent >= 100) return 0;
  if (reported.usedPercent === 0 || timing.elapsedPercent === 0) return Infinity;
  // Usage at or below elapsed time reaches 100% at or after the reset.
  if (reported.usedPercent <= timing.elapsedPercent) return Infinity;
  const elapsedSeconds = timing.elapsedPercent / 100 * reported.durationSeconds;
  return (100 - reported.usedPercent) / reported.usedPercent * elapsedSeconds;
}

/** Surface the active allowance with the shortest projected time to exhaustion.
 * Ties prefer higher usage. When all are unused, show the main allowance. */
export function selectPacingWindow(windows: readonly PacedUsageWindow[]): PacedUsageWindow | undefined {
  const active = windows.filter((window) => window.timing.state === "active");
  const used = active.filter((window) => window.reported.usedPercent > 0);
  if (!used.length) return active.find((window) => window.reported.meteredFeature === null) ?? active[0];
  return used.reduce((selected, window) => {
    const estimatedSeconds = estimatedTimeToHitLimitSeconds(window);
    const selectedEstimatedTimeToHitLimitSeconds = estimatedTimeToHitLimitSeconds(selected);
    return estimatedSeconds < selectedEstimatedTimeToHitLimitSeconds || (estimatedSeconds === selectedEstimatedTimeToHitLimitSeconds && window.reported.usedPercent > selected.reported.usedPercent) ? window : selected;
  });
}

/** For monthly allowances whose provider reports a reset but no period start, such as Copilot
 * (https://docs.github.com/en/copilot/reference/copilot-billing/request-based-billing-legacy/copilot-requests)
 * and Codex workspace credits. Most reset on the 1st, but billing-anniversary resets are monthly too. */
export function monthlyDurationSeconds(reset: Date | null): number | null {
  if (!reset) return null;
  const start = new Date(reset);
  // Move from the 1st to avoid rolling March 31 into March again when subtracting a month.
  start.setUTCDate(1);
  start.setUTCMonth(start.getUTCMonth() - 1);
  const lastDay = new Date(start);
  lastDay.setUTCMonth(lastDay.getUTCMonth() + 1, 0);
  start.setUTCDate(Math.min(reset.getUTCDate(), lastDay.getUTCDate()));
  return (reset.getTime() - start.getTime()) / 1000;
}
