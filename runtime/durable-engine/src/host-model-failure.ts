import { isRetryableAssistantError, type AssistantMessage } from "@earendil-works/pi-ai";
import { isProxy } from "node:util/types";
import { CREDENTIAL_STORAGE_FULL_MESSAGE } from "../../src/agent-pool/credential-storage-full.js";
import { readSocketErrorCode } from "../../src/utils/network-error-code.js";
const phases = ["validation", "source", "admission", "provider", "conversion", "accounting"] as const;
const categories = ["aborted", "timeout", "authentication", "rate_limit", "quota", "budget", "context_limit", "transport", "unavailable", "goal_lifecycle", "scheduled_source_lost", "message_source_lost", "source_integrity", "local_disk_full", "unknown"] as const;
export type ModelFailurePhase = typeof phases[number];
export interface ModelFailure {
  phase: ModelFailurePhase;
  category: typeof categories[number];
  httpStatus?: number;
  evidenceId?: string;
  /** Bounded, redacted provider explanation. Encoded on the SDK wire, never retry wording. */
  upstreamMessage?: string;
}

/** Expected policy denial for one SDK request, never application ownership loss. */
export class GoalRequestDenied extends Error {
  readonly code = "goal_request_denied";
  constructor(message: string) { super(message); this.name = "GoalRequestDenied"; }
}

/** A scheduled invocation no longer has a current source. Not PID or store ownership loss. */
export class ScheduledSourceLost extends Error {
  constructor() { super("Scheduled source authority unavailable"); this.name = "ScheduledSourceLost"; }
}

/** One native message no longer has current source authority. The runtime still owns its store. */
export class NativeMessageSourceLost extends Error {
  constructor() { super("Native accepted message changed"); this.name = "NativeMessageSourceLost"; }
}

/** A loaded add-on lost its source identity. Never infer this from provider text. */
export class InstalledAddonSourceChanged extends Error {
  constructor(label: string, version?: string) { super(`Installed ${label} source changed${version ? `. This Core release supports ${label} ${version}.` : ""}`); this.name = "InstalledAddonSourceChanged"; }
}

/** Inspect private errors, but export only fixed categories and an HTTP status.
 * Never retain exception text, headers, URLs, partial output or abort reasons. */
export function classifyModelFailure(phase: ModelFailurePhase, error: unknown): ModelFailure {
  // A local, invocation-bound Goal denial is not a provider error. Never accept
  // provider wording or a forged code as authority for this classification.
  if (phase === "source" && error && typeof error === "object" && !isProxy(error) && error instanceof GoalRequestDenied)
    return { phase, category: "goal_lifecycle" };
  if (phase === "source" && error && typeof error === "object" && !isProxy(error) && error instanceof ScheduledSourceLost)
    return { phase, category: "scheduled_source_lost" };
  if (phase === "source" && error && typeof error === "object" && !isProxy(error) && error instanceof NativeMessageSourceLost)
    return { phase, category: "message_source_lost" };
  if (phase === "source" && error && typeof error === "object" && !isProxy(error) && error instanceof InstalledAddonSourceChanged)
    return { phase, category: "source_integrity" };
  const parts: string[] = [], seen = new Set<object>();
  let status: unknown, aborted = false, node = error;
  for (let depth = 0; depth < 4; depth++) {
    if (typeof node === "string") { parts.push(node); break; }
    if (!node || typeof node !== "object" || seen.has(node)) break;
    seen.add(node);
    const value = node as Record<string, unknown>;
    const read = (key: string): unknown => { try { return value[key]; } catch { return undefined; } };
    for (const key of ["errorMessage", "message", "code", "name"]) {
      const field = read(key); if (typeof field === "string" && !parts.includes(field)) parts.push(field);
    }
    aborted ||= read("name") === "AbortError" || read("stopReason") === "aborted";
    status ??= read("status") ?? read("statusCode");
    node = read("cause");
  }
  if (aborted) return { phase, category: "aborted" };
  // An omitted suffix may contain a hard quota/billing stop. Fail closed rather
  // than retrying a transient-looking prefix of an oversized diagnostic.
  if (parts.some(value => value.length > 8192) || parts.reduce((n, value) => n + value.length, 0) > 8192) return { phase, category: "unknown" };
  const text = parts.join(" ");
  if (typeof status === "string" && /^[45]\d\d$/.test(status)) status = Number(status);
  if (status === undefined) status = Number(text.match(/\bHTTP\s*:?\s*([45]\d\d)\b/i)?.[1]);
  const httpStatus = typeof status === "number" && Number.isInteger(status) && status >= 400 && status <= 599 ? status : undefined;
  const socketCode = phase === "provider" ? readSocketErrorCode(error) : undefined;
  const category = /\baborted\b/i.test(text) ? "aborted"
    : /GoUsageLimitError|FreeUsageLimitError|monthly usage limit reached|(?:ChatGPT|Codex) usage limit|usage_limit_reached|available balance|insufficient_quota|out of budget|quota exceeded|billing|subscription_sharing_(?:workplace_individual_)?usage_limit_exceeded/i.test(text) ? "quota"
    : httpStatus === 401 || httpStatus === 403 || /unauthori[sz]ed|authentication|invalid.api.key|not logged in/i.test(text) ? "authentication"
    : httpStatus === 408 || httpStatus === 504 || /timed?\s*out|timeout|ETIMEDOUT/i.test(text) ? "timeout"
    : httpStatus === 429 || /rate.?limit|too many requests/i.test(text) ? "rate_limit"
    : httpStatus === 413 || /context.length|context.window|maximum context|too many tokens|prompt (?:is )?too long/i.test(text) ? "context_limit"
    : socketCode === "ENODATA" && httpStatus === undefined ? "unknown"
    : (socketCode !== undefined && socketCode !== "ENODATA") || /ECONNRESET|ECONNREFUSED|ENOTFOUND|fetch failed|socket|connection.*(?:closed|reset)/i.test(text) ? "transport"
    : httpStatus !== undefined && isRetryableAssistantError({ stopReason: "error", errorMessage: "HTTP " + httpStatus } as AssistantMessage) ? "unavailable"
    // Reuse the pinned SDK's transient wording, but never let incidental numeric
    // identifiers match its broad bare-HTTP-code alternatives.
    : isRetryableAssistantError({ stopReason: "error", errorMessage: text.replace(/\d{3,}/g, "") } as AssistantMessage) ? "unavailable" : "unknown";
  return { phase, category, ...(httpStatus === undefined ? {} : { httpStatus }) };
}

export function modelFailureDetail(failure: ModelFailure): string {
  const evidence = failure.evidenceId;
  if (evidence !== undefined && (typeof evidence !== "string" || !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(evidence))) throw Error("Invalid model failure evidence ID");
  // The SDK scans the entire diagnostic for bare codes such as 503. Byte/code
  // separators keep metadata from authorising retries. The parser restores the
  // ordinary HTTP status and UUID for public notices; old receipts still parse.
  const wireEvidence = evidence?.replace(/-/g, "").match(/.{2}/g)?.join(":");
  const http = failure.httpStatus === undefined ? "" : "; http=" + String(failure.httpStatus).split("").join(":");
  const retry = failure.category === "quota" || failure.category === 'budget' ? "; retry=insufficient_quota"
    : failure.category === "transport" ? "; retry=connection error"
    : failure.category === "rate_limit" ? "; retry=rate limit"
    : failure.category === "unavailable" ? "; retry=service unavailable" : "";
  const context = failure.category === "context_limit" ? "; context=maximum context length exceeded" : "";
  const upstream = failure.upstreamMessage;
  if (upstream !== undefined && (typeof upstream !== "string" || !upstream.trim() || Buffer.byteLength(upstream, "utf8") > 528)) throw Error("Invalid upstream model failure message");
  // Byte separators prevent provider text (including incidental HTTP-like digits
  // or "try again") from entering the SDK's retry/overflow classifier.
  const wireUpstream = upstream === undefined ? "" : "; upstream=hex:" + Buffer.from(upstream, "utf8").toString("hex").match(/.{2}/g)!.join(":");
  return `Host model request failed [phase=${failure.phase}; category=${failure.category}${http}${wireEvidence ? `; evidence=hex:${wireEvidence}` : ""}${retry}${context}${wireUpstream}]`;
}

/** Only our exact, bounded format is eligible for a public explanation. */
export function parseModelFailure(detail: unknown): ModelFailure | undefined {
  if (typeof detail !== "string") return;
  // Pinned SDK blocking compaction wraps its bounded host model error twice.
  // Accept that exact envelope once; never search arbitrary provider text.
  const compactionPrefix='Compaction failed: Summarization failed: ';
  const body=detail.startsWith(compactionPrefix)?detail.slice(compactionPrefix.length):detail;
  const match = body.match(/^Host model request failed \[phase=(\w+); category=(\w+)(?:; http=([45](?:\d\d|:\d:\d)))?(?:; evidence=([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}|hex:(?:[0-9a-f]{2}:){15}[0-9a-f]{2}))?(?:; retry=(connection error|rate limit|service unavailable|insufficient_quota))?(?:; context=(maximum context length exceeded))?(?:; upstream=hex:((?:[0-9a-f]{2}:){0,527}[0-9a-f]{2}))?\]$/);
  if (!match || !phases.includes(match[1] as ModelFailurePhase) || !categories.includes(match[2] as ModelFailure["category"])) return;
  if ((match[2] === "goal_lifecycle" || match[2] === "scheduled_source_lost" || match[2] === "message_source_lost" || match[2] === "source_integrity") && match[1] !== "source") return;
  if (match[5] && (match[5] === "insufficient_quota" ? match[2] !== "quota" && match[2] !== 'budget'
    : match[5] === "connection error" ? match[2] !== "transport"
    : match[5] === "rate limit" ? match[2] !== "rate_limit"
    : match[2] !== "unavailable")) return;
  if (match[6] && match[2] !== "context_limit") return;
  if (match[2] === "local_disk_full" && (match[1] !== "provider" || match[3] || match[7])) return;
  const hex = match[4]?.startsWith("hex:") ? match[4].slice(4).replace(/:/g, "") : undefined;
  const evidenceId = hex ? [hex.slice(0,8),hex.slice(8,12),hex.slice(12,16),hex.slice(16,20),hex.slice(20)].join("-") : match[4];
  let upstreamMessage: string | undefined;
  if (match[7]) {
    try { upstreamMessage = new TextDecoder("utf-8", { fatal: true }).decode(Buffer.from(match[7].replace(/:/g, ""), "hex")); }
    catch { return; }
    if (!upstreamMessage.trim() || /[\u0000-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069]/.test(upstreamMessage)) return;
  }
  return { phase: match[1] as ModelFailurePhase, category: match[2] as ModelFailure["category"], ...(match[3] ? { httpStatus: Number(match[3].replace(/:/g, "")) } : {}), ...(evidenceId ? { evidenceId } : {}), ...(upstreamMessage ? { upstreamMessage } : {}) };
}

export function modelFailureNotice(detail: unknown, submissionId: number): string {
  const failure = parseModelFailure(detail);
  if (failure?.category === "goal_lifecycle") return `**Goal continuation skipped**\n\nThis Goal continuation could not finish because the Goal changed, for example because it was cleared, paused or replaced. Piclaw stopped the continuation locally.\n\nEarlier tool actions are not undone. This input will not be replayed automatically.\n\nReference: native submission ${submissionId}.${failure.evidenceId ? `\n\nFailure details retained: ${failure.evidenceId}.` : ""}`;
  const reasons: Record<ModelFailure["category"], string> = {
    aborted: "The model request was interrupted.", timeout: "The model request timed out.",
    authentication: "Model authentication or access was rejected.", rate_limit: "The model provider rate-limited the request.",
    quota: "The provider rejected a quota, billing or subscription limit; automatic retry cannot resolve this limit.",
    budget: 'The model request was blocked by budget policy or could not be accounted safely.',
    context_limit: "The request exceeded the model's context or input limit.", transport: "The model connection failed.",
    goal_lifecycle: "The Goal input lifecycle changed.",
    scheduled_source_lost: "This scheduled run no longer had a valid lease or current task source. Piclaw stopped only this run, not other turns.",
    message_source_lost: "An accepted message was deleted or no longer matched its saved source. PiClaw stopped this turn; the session remains available.",
    source_integrity: "A local integrity check stopped this turn because an installed add-on changed after it was loaded. This is a local installation problem, not a model-provider rejection.",
    local_disk_full: CREDENTIAL_STORAGE_FULL_MESSAGE,
    unavailable: "The model provider was unavailable.", unknown: "The model request failed or was denied.",
  };
  const reason = failure?.category === 'budget' ? reasons.budget : failure?.phase === "accounting" ? "The model request could not be reconciled safely; its outcome may be uncertain."
    : failure?.phase === "conversion" ? "The model response could not be processed safely."
    : failure?.phase === "source" && failure.category === "unknown" && !failure.upstreamMessage && failure.httpStatus === undefined ? "A local request-safety check failed. The available diagnostic does not establish a model-provider failure."
    : failure?.phase === "validation" && failure.category === "unknown" ? "The request could not be validated locally."
    : failure?.phase === "admission" && failure.category === "unknown" ? "The request could not be admitted locally."
    : failure ? reasons[failure.category] : "The turn failed; the underlying reason was not recorded.";
  const retained = failure?.evidenceId ? `\n\nFailure details retained: ${failure.evidenceId}.` : "";
  const classified = failure?.phase === "accounting" ? ` Provider failure category: ${failure.category}.` : "";
  const upstream = failure?.upstreamMessage ? `\n\n${failure.category === "source_integrity" ? "Local check" : "Upstream error"} (redacted): ${failure.upstreamMessage.replace(/[\\`*_{}\[\]<>#!|]/g, "\\$&")}` : "";
  const recovery = failure?.category === "source_integrity" ? "\n\nRestore the add-on version supported by this Core release, then safely reload the application to revalidate it. Continue from recorded progress after checking earlier tool results. Other inputs in the same active turn may share this failure reference." : "";
  const http = failure?.httpStatus ? ` HTTP ${failure.httpStatus}.` : "";
  const retryable = failure?.phase === "provider" && ["timeout", "transport", "unavailable", "rate_limit"].includes(failure.category);
  const retryNote = retryable
    ? " Automatic retries are exhausted. The next attempt can continue safely only after checking the completed tool results."
    : " This turn will not be retried automatically.";
  return `**Turn failed**\n\n${reason}${classified}${http}${upstream}${recovery}\n\nTool actions may already have completed. Check their results before continuing; resending the whole request could repeat them.${retryNote}\n\nReference: native submission ${submissionId}.${retained}`;
}
