/**
 * task-scheduler-utils.ts – Shared scheduling utilities used by scheduler and extensions.
 *
 * Kept separate to avoid a static cycle between task-scheduler and extensions:
 * agent-pool -> session -> extensions/index -> scheduled-tasks -> task-scheduler.
 */

import { CronExpressionParser } from "cron-parser";
import { getRuntimeTimingConfig } from "./core/config.js";

/** Freeze the effective default at authoring time. */
export function defaultScheduledTimezone(): string {
  return process.env.TZ || getRuntimeTimingConfig().timezone || "UTC";
}

export function resolveScheduledTimezone(scheduleType: string, value: unknown): string | undefined {
  if (scheduleType !== "cron") {
    if (value !== undefined) throw Error("timezone is only supported for cron schedules.");
    return undefined;
  }
  const timezone = value === undefined ? defaultScheduledTimezone() : value;
  if (typeof timezone !== "string" || timezone.length > 128 || !/^[A-Za-z][A-Za-z0-9_+/-]*$/.test(timezone)) {
    throw Error("Invalid cron timezone; provide an IANA name such as UTC or Europe/Lisbon.");
  }
  try { new Intl.DateTimeFormat("en-US", { timeZone: timezone }); }
  catch { throw Error("Invalid cron timezone; provide an IANA name such as UTC or Europe/Lisbon."); }
  return timezone;
}

export interface ComputeNextRunOptions {
  currentDate?: string | Date | null;
  timezone?: string | null;
}

/**
 * Compute the next execution time for a scheduled task.
 *
 * - cron: parse the cron expression and return the next occurrence.
 * - interval: add the interval (ms) to now.
 * - once: return null (no repeat).
 */
export function computeNextRun(
  scheduleType: string,
  scheduleValue: string,
  options: ComputeNextRunOptions = {},
): string | null {
  if (scheduleType === "cron") {
    try {
      const timezone = options.timezone || defaultScheduledTimezone();
      const currentDate = options.currentDate ? new Date(options.currentDate) : undefined;
      return CronExpressionParser.parse(scheduleValue, {
        tz: timezone,
        ...(currentDate && !Number.isNaN(currentDate.getTime()) ? { currentDate } : {}),
      }).next().toISOString();
    } catch {
      return null;
    }
  }
  if (scheduleType === "interval") {
    const ms = parseInt(scheduleValue, 10);
    if (isNaN(ms) || ms <= 0) return null;
    return new Date(Date.now() + ms).toISOString();
  }
  if (scheduleType === "once") {
    return null;
  }
  return null;
}
