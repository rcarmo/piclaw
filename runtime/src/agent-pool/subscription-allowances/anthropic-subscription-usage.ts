import { Type } from "typebox";
import { Value } from "typebox/value";
import { readSubscriptionUsageJson, parseSubscriptionUsageDate, requestSubscriptionUsage, usageRetryAfter, SubscriptionUsageError, type Fetcher, type SubscriptionUsage } from "./subscription-usage.js";
type UsageWindow = SubscriptionUsage["windows"][number];

const accountWindowSchema = Type.Object({
  // Null for a bucket the plan has but doesn't meter; it can pass 100 once exhausted.
  utilization: Type.Optional(Type.Union([Type.Number({ minimum: 0 }), Type.Null()])),
  resets_at: Type.Optional(Type.Union([Type.String(), Type.Null()])),
});
/** Newer responses list model-scoped weekly limits here, e.g. a promotional model's own allowance. */
const scopedLimitSchema = Type.Object({
  kind: Type.Literal("weekly_scoped"),
  group: Type.Literal("weekly"),
  percent: Type.Number({ minimum: 0 }),
  resets_at: Type.Optional(Type.Union([Type.String(), Type.Null()])),
  scope: Type.Object({ model: Type.Object({ id: Type.Optional(Type.Union([Type.String(), Type.Null()])), display_name: Type.String({ minLength: 1 }) }) }),
});
const unrecognizedAccountUsageMessage = "Anthropic returned an unrecognized usage response.";
const unrecognizedAccountUsage = () => new SubscriptionUsageError(unrecognizedAccountUsageMessage);
const unitSeconds = new Map([["hour", 3600], ["day", 86400]]);
/** "oi", overage included, is Fable's weekly cap; the headers never name the model. */
const fableFeatures = new Set(["oi", "overage_included"]);
/** Names for the features Anthropic's window names abbreviate. */
const featureNames = new Map([...[...fableFeatures].map((feature) => [feature, "Fable"] as const), ["opus", "Opus"], ["sonnet", "Sonnet"]]);
const numberWords = new Map(["one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten"].map((word, index) => [word, index + 1]));

/** Anthropic names each window by its length and, for a metered feature, a suffix:
 * "5h" or "7d_opus" in headers, "five_hour" or "seven_day_opus" from the account
 * endpoint. The shortest reported window is the primary one. Windows whose names
 * don't state a length can't be paced, so they are left out. */
function namedWindows(reported: Array<{ count: number; unit: string; feature: string | undefined; label?: string; usedPercent: number; resetsAt: string | null; limitReached?: true }>): UsageWindow[] {
  const windows = reported.map(({ count, unit, feature, label, usedPercent, resetsAt, limitReached }) => ({
    limitName: label ?? (feature ? featureNames.get(feature) ?? feature.replaceAll("_", " ").replace(/^./, (first) => first.toUpperCase()) : "Claude"),
    meteredFeature: feature ?? null,
    usedPercent,
    durationSeconds: count * unitSeconds.get(unit)!,
    resetsAt,
    ...(limitReached && { limitReached }),
  }));
  const shortest = Math.min(...windows.map((window) => window.durationSeconds));
  return windows.map((window) => ({ ...window, kind: window.durationSeconds === shortest ? "primary" : "secondary" }));
}

async function requestAnthropic(url: string, accessToken: string, init: { method?: string; headers?: Record<string, string>; body?: string }, fetcher: Fetcher): Promise<Response> {
  const headers = { ...init.headers, Authorization: `Bearer ${accessToken}`, "anthropic-beta": "oauth-2025-04-20", Accept: "application/json" };
  return await requestSubscriptionUsage(url, { ...init, headers }, "Could not reach Anthropic to check subscription usage. Try again.", fetcher);
}

function anthropicHttpError(response: Response): SubscriptionUsageError {
  if (response.status === 401) return new SubscriptionUsageError("Anthropic rejected the credentials. Reconnect Anthropic.");
  if (response.status === 403) return new SubscriptionUsageError("Anthropic denied subscription usage access (HTTP 403). Reconnect Anthropic with subscription OAuth sign-in.");
  return new SubscriptionUsageError(`Anthropic usage is unavailable (HTTP ${response.status}). Try again later.`, usageRetryAfter(response));
}

/** Claude's OAuth account endpoint. Not a public, versioned API, and heavily rate limited
 * (429 can carry a long Retry-After). Never send inference just to populate the HUD.
 * Entries without a length in their name, such as monetary extra_usage, aren't windows. */
export async function fetchAnthropicSubscriptionUsage(accessToken: string, fetcher: Fetcher = fetch): Promise<SubscriptionUsage> {
  const response = await requestAnthropic("https://api.anthropic.com/api/oauth/usage", accessToken, {}, fetcher);
  if (!response.ok) throw anthropicHttpError(response);
  const payload = await readSubscriptionUsageJson(response, Type.Record(Type.String(), Type.Unknown()), {
    invalid: "Anthropic returned an invalid usage response.",
    unrecognized: unrecognizedAccountUsageMessage,
  });
  const resetTime = (value: string | null | undefined) => parseSubscriptionUsageDate(value, unrecognizedAccountUsageMessage)?.toISOString() ?? null;
  const named = Object.entries(payload).flatMap(([key, window]) => {
    const name = key.match(/^([a-z]+)_(hour|day)(?:_(.+))?$/);
    const count = name && numberWords.get(name[1]!);
    // A null bucket is one the account doesn't have.
    if (!count || window === null) return [];
    if (!Value.Check(accountWindowSchema, window)) throw unrecognizedAccountUsage();
    if (window.utilization == null) return [];
    return [{ count, unit: name[2]!, feature: name[3], usedPercent: window.utilization, resetsAt: resetTime(window.resets_at) }];
  });
  // Entries of other kinds repeat the windows above, so only model-scoped ones add anything.
  const scoped = (Array.isArray(payload.limits) ? payload.limits : []).flatMap((limit) => {
    if (!Value.Check(scopedLimitSchema, limit)) return [];
    const label = limit.scope.model.display_name.trim();
    const feature = label.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, "_").replace(/^_|_$/g, "");
    const modelID = (limit.scope.model.id ?? "").toLowerCase().replace(/[^a-z0-9]+/g, "_");
    if (!feature || feature === "all_models" || modelID === "all_models" || modelID.endsWith("_all_models")) return [];
    let reset: Date | null;
    try { reset = parseSubscriptionUsageDate(limit.resets_at, unrecognizedAccountUsageMessage); }
    catch (error) { if (error instanceof SubscriptionUsageError) return []; throw error; }
    return [{ count: 7, unit: "day", feature, label, usedPercent: limit.percent, resetsAt: reset?.toISOString() ?? null }];
  });
  const windows = namedWindows([...named, ...scoped].map(window => window.feature !== undefined && window.usedPercent >= 100 ? { ...window, limitReached: true as const } : window));
  const reached = new Map(windows.filter(window => window.limitReached).map(window => [windowName(window), window]));
  const unique = uniqueWindows(windows).map(window => {
    const exhausted = reached.get(windowName(window));
    return exhausted ? { ...window, limitReached: true, resetsAt: window.resetsAt ?? exhausted.resetsAt } : window;
  });
  const extra = payload.extra_usage;
  const details = extra && typeof extra === "object" && "is_enabled" in extra && typeof extra.is_enabled === "boolean"
    ? [{ label: "Extra usage", value: extra.is_enabled ? "On" : "Off" }] : undefined;
  return { plan: null, checkedAt: new Date().toISOString(), allowed: null, limitReached: null, windows: unique, details };
}

const windowName = (window: UsageWindow) => `${window.durationSeconds} ${window.meteredFeature === null ? "" : window.limitName}`;

/** Keeps the first of each named window; earlier sources are the more current ones. */
function uniqueWindows(windows: UsageWindow[]): UsageWindow[] {
  const seen = new Set<string>();
  return windows.filter((window) => {
    const name = windowName(window);
    if (seen.has(name)) return false;
    seen.add(name);
    return true;
  });
}
