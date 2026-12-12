/**
 * task-scheduler.ts – Polls for due scheduled tasks and executes them.
 *
 * Runs a periodic loop (every SCHEDULER_POLL_INTERVAL ms) that queries the
 * database for active tasks whose `next_run` is in the past. Public pi-durable
 * executes native agent work directly; AgentQueue places other work.
 *
 * AI work executes only through an admitted S07 occurrence and native port.
 * Model overrides and history isolation belong to its private native context.
 * Host shell/internal maintenance remain separate. Results/recurrence commit
 * with the claimed occurrence; public model/tree restoration is retired.
 *
 * Consumers:
 *   - runtime.ts calls startSchedulerLoop() at startup.
 *   - AgentQueue (queue.ts) places non-agent work, including scheduled shell tasks.
 */

import { waitForSqliteContention, admitSqliteWrite, type SyncSqliteOperation } from "./db/sqlite-async-admission.js";
import { randomUUID,createHash } from "node:crypto";
import { nativeBackgroundSourceId } from './agent-pool/background-operation-contract.js';
import { hostname } from "node:os";
import Database from "bun:sqlite";

import { WORKSPACE_DIR, getRuntimeTimingConfig } from "./core/config.js";
import { readAccessConfig } from "./core/config-access.js";
import { getExecutionIdentity } from "./core/execution-context.js";
import { formatRecoverySummary } from "./agent-pool/recovery-summary.js";
import { DREAM_TASK_ID, parseDreamPromptToken, runDreamAgentTurn, runDreamMaintenance } from "./dream.js";
import { computeNextRun } from "./task-scheduler-utils.js";
import type { AgentPool } from "./agent-pool.js";
import { getDb, getTaskById } from "./db.js";
import { captureHostDatabaseBinding, getDatabaseBinding } from "./db/connection.js";
import { openSqliteRole } from "./db/sqlite-role-policy.js";
import { registerSqliteCheckpoint } from "./db/sqlite-checkpoint.js";
import { RuntimeStartupCleanupError } from "./runtime/startup-cleanup-error.js";
import { AgentQueue } from "./queue.js";
import { detectChannel, formatOutbound } from "./router.js";
import type {
  ScheduledRunLease,
  ScheduledRunReclaimAuthority,
  ScheduledRunStore,
  InterruptedScheduledRunReconciler,
  ReconcileInterruptedScheduledRunRequest,
} from "./service-effects/contracts/scheduled-run-store.js";
import { hashCanonicalRequest, type CanonicalJsonValue, type EffectIdentity } from "./service-effects/contracts/common.js";
import { createCurrentPiclawScheduledRunStore } from "./service-effects/current-piclaw/scheduled-run-store.js";
import { hashScheduledLeaseToken } from './service-effects/current-piclaw/scheduled-run-values.js';
import { addCanonicalDuration } from "./service-effects/current-piclaw/scheduled-run-values.js";
import { scheduledResultRef } from "./service-effects/current-piclaw/scheduled-history-projection.js";
import type { ScheduledTask } from "./types.js";
import { createTrackedBashOperations } from "./tools/tracked-bash.js";
import { createLogger } from "./utils/logger.js";
import { buildPiSessionEnv } from "./utils/pi-session-env.js";
import { redactSecrets } from "./utils/secret-redaction.js";
import { validateShellCommand, validateShellCwd } from "./utils/task-validation.js";

const log = createLogger("scheduler");

/** Legacy task records cannot authorise multi-user work. No caller identity can enable it. */
function canRunLegacyScheduledWork(): boolean {
  try {
    const mode = readAccessConfig().mode;
    const identity = getExecutionIdentity();
    return mode === "single-user" && (!identity || identity.mode === "single-user");
  } catch {
    log.warn("Scheduled work denied because access configuration is invalid", { operation: "scheduler.access_denied" });
    return false;
  }
}

function unsupportedScheduledRun(): ScheduledTaskRunOutcome {
  return { status: "skipped", result: null, error: "Scheduled work requires valid single-user configuration and context.", durationMs: 0 };
}

/**
 * Dependency injection interface provided by runtime.ts.
 * Keeps the scheduler decoupled from concrete channel implementations.
 */
export interface SchedulerDeps {
  /** Shared placement queue for non-agent work; not a native agent execution owner. */
  queue: AgentQueue;
  /** The agent pool for running agent turns. */
  agentPool: AgentPool;
  /** Send a text message to a chat. */
  sendMessage: (jid: string, text: string, options?: {
    forceRoot?: boolean;
    threadId?: number | null;
    source?: string;
    notifyOnComplete?: boolean;
    mediaIds?: number[];
    contentBlocks?: Array<Record<string, unknown>>;
  }) => Promise<void>;
  /** Send a push notification nudge (optional). */
  sendNudge?: (text: string) => Promise<void>;
}

/** Lightweight runtime metrics for scheduler observability. */
export { computeNextRun } from "./task-scheduler-utils.js";

export interface SchedulerMetrics {
  polls: number;
  tasksEnqueued: number;
  taskRunsStarted: number;
  taskRunsSucceeded: number;
  taskRunsFailed: number;
  lastPollAt: string | null;
}

const schedulerMetrics: SchedulerMetrics = {
  polls: 0,
  tasksEnqueued: 0,
  taskRunsStarted: 0,
  taskRunsSucceeded: 0,
  taskRunsFailed: 0,
  lastPollAt: null,
};

/** Return an immutable snapshot of scheduler metrics counters. */
export function getSchedulerMetrics(): SchedulerMetrics {
  return { ...schedulerMetrics };
}

/** Reset scheduler metrics (used by tests to isolate assertions). */
export function resetSchedulerMetricsForTests(): void {
  schedulerMetrics.polls = 0;
  schedulerMetrics.tasksEnqueued = 0;
  schedulerMetrics.taskRunsStarted = 0;
  schedulerMetrics.taskRunsSucceeded = 0;
  schedulerMetrics.taskRunsFailed = 0;
  schedulerMetrics.lastPollAt = null;
}

const MAX_SHELL_OUTPUT_CHARS = 8000;

function scheduledDreamInvocationId(runId:string):string{
  const hex=createHash('sha256').update('scheduled-dream:'+runId).digest('hex').slice(0,32);
  return[hex.slice(0,8),hex.slice(8,12),hex.slice(12,16),hex.slice(16,20),hex.slice(20)].join('-');
}

async function runInternalTask(task: ScheduledTask, deps: SchedulerDeps,nativeAuthority?:{invocationId:string;assertCurrent():void},signal?:AbortSignal): Promise<{ result: string | null; error: string | null; notify: boolean }> {
  const action = (task.prompt || "").trim().toLowerCase();
  const dreamToken = parseDreamPromptToken(action);

  if (dreamToken.matched && task.id === DREAM_TASK_ID) {
    try {
      const result = await runDreamAgentTurn({
        chatJid: task.chat_jid,
        days: dreamToken.days,
        mode: "auto",
        model: task.model,
        agentPool: deps.agentPool,nativeAuthority,signal,
      });
      return {
        result: result.result,
        error: null,
        notify: false,
      };
    } catch (error) {
      return {
        result: null,
        error: error instanceof Error ? error.message : String(error),
        notify: false,
      };
    }
  }

  if (dreamToken.matched) {
    try {
      const result = await runDreamMaintenance({
        chatJid: task.chat_jid,
        days: dreamToken.days,
        mode: dreamToken.mode,
      });
      return {
        result: result.skipped
          ? `${result.mode === "auto" ? "AutoDream" : "Dream"} skipped: ${result.skip_reason}`
          : `${result.mode === "auto" ? "AutoDream" : "Dream"} updated ${result.memory_path} (${result.complete_days} complete, ${result.partial_days} partial, ${result.unsummarised_days} unsummarised).`,
        error: null,
        notify: false,
      };
    } catch (error) {
      return {
        result: null,
        error: error instanceof Error ? error.message : String(error),
        notify: false,
      };
    }
  }

  return { result: null, error: `Unknown internal task: ${task.prompt || "(empty)"}`, notify: false };
}

async function runShellTask(task: ScheduledTask, signal?: AbortSignal): Promise<{ result: string | null; error: string | null; notify: boolean }> {
  const validated = validateShellCommand(task.command);
  if (!validated.ok) return { result: null, error: validated.error || "Invalid command.", notify: false };

  const cwdResult = validateShellCwd(task.cwd);
  if (!cwdResult.ok) return { result: null, error: cwdResult.error || "Invalid cwd.", notify: false };

  const exec = createTrackedBashOperations();
  let output = "";
  let outputChars = 0;
  let previewChars = 0;
  let truncated = false;
  const decoder = new TextDecoder();

  const appendDecodedText = (text: string) => {
    for (const char of text) {
      outputChars += 1;
      if (previewChars < MAX_SHELL_OUTPUT_CHARS) {
        output += char;
        previewChars += 1;
      } else {
        truncated = true;
      }
    }
  };

  try {
    const res = await exec.exec(validated.command!, cwdResult.cwd || WORKSPACE_DIR, {
      onData: (chunk: Buffer) => {
        appendDecodedText(decoder.decode(chunk, { stream: true }));
      },
      timeout: task.timeout_sec ?? undefined,
      signal,
      env: buildPiSessionEnv({
        sessionId: task.id,
        modelLabel: task.model,
      }),
    });
    appendDecodedText(decoder.decode());

    const trimmed = output.trim();
    const summary = trimmed ? trimmed : "(no output)";
    const suffix = truncated ? `\n…(truncated; ${outputChars} characters total)` : "";
    const formatted = `\`\`\`\n${summary}${suffix}\n\`\`\``;

    if (res.exitCode && res.exitCode !== 0) {
      return { result: null, error: `Command failed (exit ${res.exitCode}).\n${formatted}`, notify: false };
    }
    return { result: formatted, error: null, notify: Boolean(trimmed || truncated) };
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    return { result: null, error: `Command error: ${message}`, notify: false };
  }
}

/** Publish a concise preview; keep the full diagnostic in the committed run log. */
function scheduledFailureNotice(taskId: string, error: string): string {
  const redacted = String(redactSecrets(error)).replace(/[\u0000-\u0008\u000b-\u001f\u007f]/g, " ");
  const characters = Array.from(redacted);
  const preview = characters.length > 1600 ? `${characters.slice(0, 1600).join("")}\n… (truncated; see run history)` : redacted;
  // Indent the diagnostic so shell output can't break out of a Markdown code fence.
  const detail = preview.split("\n").filter(line => line !== "```").map(line => `    ${line}`).join("\n");
  return `Scheduled task failed: ${taskId}\n\n${detail}`;
}

interface ScheduledTaskRunOutcome {
  status: "success" | "error" | "skipped";
  result: string | null;
  error: string | null;
  durationMs: number;
  /** Presentation only; S07 result/history commits before delivery. */
  deliveryText?: string;
}

async function executeScheduledTask(
  task: ScheduledTask,
  deps: SchedulerDeps,
  claimActive: () => boolean,
  scheduledLease: ScheduledRunLease,
  leaseSignal?: AbortSignal,
): Promise<ScheduledTaskRunOutcome> {
  if (!canRunLegacyScheduledWork()) return unsupportedScheduledRun();
  // Once denied, finally/catch paths must not restore models or persist results.
  let allowed = true;
  const mayContinue = () => allowed && (allowed = claimActive() && canRunLegacyScheduledWork());
  // Re-check task status (may have been paused/cancelled while queued).
  const fresh = getTaskById(task.id);
  if (!fresh || fresh.status !== "active" || fresh.revision !== task.revision) {
    return { status: "skipped", result: null, error: null, durationMs: 0 };
  }


  const appendRecoverySummary = (text: string | null, recoverySummary: string | null): string | null => {
    const normalizedText = typeof text === "string" && text.trim() ? text.trim() : "";
    const normalizedSummary = typeof recoverySummary === "string" && recoverySummary.trim() ? recoverySummary.trim() : "";
    if (normalizedText && normalizedSummary) return `${normalizedText}\n\n${normalizedSummary}`;
    if (normalizedText) return normalizedText;
    if (normalizedSummary) return normalizedSummary;
    return null;
  };

  const start = Date.now();
  schedulerMetrics.taskRunsStarted += 1;
  let result: string | null = null;
  let error: string | null = null;
  let deliveryText: string | undefined;
  let loggedResult: string | null = null;
  let loggedError: string | null = null;
  try {
    const kind = task.task_kind === "internal"
      ? "internal"
      : task.task_kind === "shell" || task.command
        ? "shell"
        : "agent";

    if (kind === "internal") {
      const nativeDream=deps.agentPool.isDurableRuntime?.()===true&&task.id===DREAM_TASK_ID&&parseDreamPromptToken(task.prompt).matched;
      let nativeAuthority:{invocationId:string;assertCurrent():void}|undefined;
      if(nativeDream){
        const lease=scheduledLease,db=getDb(),tokenHash=hashScheduledLeaseToken(lease.leaseToken);
        nativeAuthority={invocationId:scheduledDreamInvocationId(lease.record.runId),assertCurrent(){
          if(!mayContinue()||getDb()!==db||!db.query(`SELECT 1 FROM service_effect_s07_occurrences r
            JOIN service_effect_s07_tasks h ON h.task_id=r.task_id AND h.current_revision=r.task_revision AND h.status='active' AND h.next_run_at=r.scheduled_for
            JOIN service_effect_s07_task_revisions v ON v.task_id=r.task_id AND v.revision=r.task_revision
            WHERE r.run_id=? AND r.task_id=? AND r.task_revision=? AND r.attempt=? AND r.worker_id=? AND r.lease_token_hash=?
              AND r.state='claimed' AND r.lease_expires_at>? AND v.config_hash=?`).get(lease.record.runId,task.id,lease.record.taskRevision,lease.record.attempt,lease.record.workerId,tokenHash,new Date().toISOString(),lease.task.configHash)){
            allowed=false;throw Error('Scheduled Dream occurrence authority changed');
          }
        }};
      }
      const out = await runInternalTask(task, deps, nativeAuthority, leaseSignal);
      if (!mayContinue()) return unsupportedScheduledRun();
      if (out.error) error=out.error; else result=out.result;
    } else if (kind === "shell") {
      const out = await runShellTask(task, leaseSignal);
      if (!mayContinue()) return unsupportedScheduledRun();
      if (out.error) {
        error = out.error;
      } else if (out.result) {
        result = out.result;
        if (out.notify) deliveryText = result;
      }
    } else {
      if (!mayContinue()) return unsupportedScheduledRun();
      if(!deps.agentPool.dispatchScheduledAgent)throw Error('Native scheduled dispatcher unavailable');
      // Once entered, join the admitted occurrence even if its lease is revoked.
      const dispatched=deps.agentPool.dispatchScheduledAgent(scheduledLease, { signal: leaseSignal });
      if(!dispatched)throw Error('Native scheduled dispatcher unavailable');
      const out=await dispatched;
      if (!mayContinue()) return unsupportedScheduledRun();
      const recoverySummary = formatRecoverySummary(out.recovery);
      if (out.status === "error") {
        error = out.error || "Unknown";
        loggedError = appendRecoverySummary(error, recoverySummary);
      } else {
        loggedResult = appendRecoverySummary(out.result, recoverySummary);
        if (out.result) {
          result = out.result;
          deliveryText = result;
        }
      }
    }
  } catch (e) {
    error = (e instanceof Error ? e.message : String(e)) || "Unknown error";
  }

  if (!mayContinue()) return unsupportedScheduledRun();
  if (error) schedulerMetrics.taskRunsFailed += 1;
  else schedulerMetrics.taskRunsSucceeded += 1;

  const effectiveResult = loggedResult ?? result;
  const effectiveError = loggedError ?? error;
  const durationMs = Date.now() - start;
  return {
    status: error ? "error" : "success",
    result: effectiveResult,
    error: effectiveError,
    durationMs,
    deliveryText,
  };
}

const SCHEDULED_LEASE_DURATION_MS = 60_000;
const SCHEDULED_LEASE_RENEW_MS = 20_000;
const schedulerWorkerPrefix = `scheduler:${hostname()}:`;
const schedulerWorkerId = `${schedulerWorkerPrefix}${process.pid}:${randomUUID()}`;

function previousSchedulerHasExited(workerId: string): boolean {
  if (!workerId.startsWith(schedulerWorkerPrefix)) return false;
  const match = /^([1-9]\d*):[0-9a-f-]{36}$/.exec(workerId.slice(schedulerWorkerPrefix.length));
  const pid = Number(match?.[1]);
  if (!Number.isSafeInteger(pid) || pid > 0x7fffffff || pid === process.pid) return false;
  try { process.kill(pid, 0); return false; }
  catch (error) { return (error as NodeJS.ErrnoException).code === 'ESRCH'; }
}
let claimSequence = 0;

function scheduledEffect(
  idempotencyKey: string,
  operationId: string | null,
  sourceSeq: number | null,
  provenanceRef: string,
): EffectIdentity {
  return {
    idempotencyKey,
    requestHash: "",
    operationId,
    sourceSeq,
    provenanceRef,
    redactionClass: "private" as const,
  };
}

function sealScheduledEffect<T extends { effect: EffectIdentity }>(request: T): T {
  (request.effect as { requestHash: string }).requestHash = hashCanonicalRequest(request as unknown as CanonicalJsonValue);
  return request;
}

const primaryStores = new WeakMap<Database, { users: number; foreignKeysWereEnabled: boolean }>();

function productionScheduledRunStore(mayClaim: () => boolean, deps: SchedulerDeps): { store: ScheduledRunStore & InterruptedScheduledRunReconciler; close: () => void | Promise<void> } {
  const primary = getDb();
  const assertBinding = captureHostDatabaseBinding(primary);
  const databaseRow = primary.query("PRAGMA database_list").all() as Array<{ name: string; file: string }>;
  const filename = databaseRow.find((row) => row.name === "main")?.file || "";
  let database: Database;
  let primaryState = primaryStores.get(primary);
  if (filename) {
    const binding = getDatabaseBinding();
    if (!binding) throw Error("Scheduler requires the root database file binding");
    database = openSqliteRole(filename, { role: "scheduler", create: false,
      expectedIdentity: binding.identity, expectedPath: binding.path });
  } else {
    if (!primaryState) {
      primaryState = { users: 0, foreignKeysWereEnabled: (primary.query("PRAGMA foreign_keys").get() as { foreign_keys?: number } | undefined)?.foreign_keys === 1 };
      primaryStores.set(primary, primaryState);
    }
    primaryState.users++;
    database = primary;
  }
  let stopCheckpoint: (() => void | Promise<void>) | undefined;
  let closed = false, closing: Promise<void> | undefined;
  const close = (): void | Promise<void> => {
    if (closed) return closing;
    closed = true;
    const finish = () => {
      if (filename) database.close();
      else if (primaryState && --primaryState.users === 0) {
        primaryStores.delete(primary);
        if (!primaryState.foreignKeysWereEnabled) primary.exec("PRAGMA foreign_keys=OFF");
      }
    };
    const released = stopCheckpoint?.();
    if (released) return closing = released.then(finish);
    finish();
  };
  try {
    if (!filename) primary.exec("PRAGMA foreign_keys=ON");
    const built = createCurrentPiclawScheduledRunStore(database, {
      hitFault: () => false,
      recordTrace: () => undefined,
      liveRenewalNow: () => new Date().toISOString(),
      canReconcileUnsubmitted: workerId => {
        assertBinding();
        return mayClaim() && canRunLegacyScheduledWork() && previousSchedulerHasExited(workerId);
      },
      prepareInterruptedHarness: async identity => {
        const check = () => { assertBinding(); if (!mayClaim() || !canRunLegacyScheduledWork()) throw Error("Scheduled reconciliation owner revoked"); };
        check();
        const fence = await deps.agentPool.prepareInterruptedScheduledHarness(identity);
        return fence ? () => { check(); fence(); } : undefined;
      },
      assertClaimCurrent: () => {
        assertBinding();
        if (!mayClaim() || !canRunLegacyScheduledWork()) throw Error("Scheduled poll claim revoked");
      },
    });
    if (!built.ok) throw new Error(`Scheduled run store unavailable: ${built.error._tag}`);
    if (filename) stopCheckpoint = registerSqliteCheckpoint(database, filename);
    return { store: built.value, close };
  } catch (error) {
    try { close(); }
    catch (cleanupError) { throw new RuntimeStartupCleanupError([error, cleanupError], "Scheduler store cleanup uncertain"); }
    throw error;
  }
}

/** Recheck the captured owner before acquisition attempts and before/after SQL. */
async function scheduledSourceWrite<T>(database: Database, operation: SyncSqliteOperation<T>, mayWrite: () => boolean = canRunLegacyScheduledWork): Promise<T> {
  const assertBinding = captureHostDatabaseBinding(database);
  const check = () => {
    assertBinding();
    if (!mayWrite()) throw Error("Scheduled source write revoked");
  };
  return admitSqliteWrite<T>(database, operation, check, undefined, undefined, check);
}

/** Repair only exact canonical completion receipts; never reclaim/execute work
 * or fabricate a lease. Native-owned/cancelled operations keep their own owner. */
async function reconcileCompletedScheduledAgentSources(store: ScheduledRunStore, mayPoll: () => boolean): Promise<void> {
  const db = getDb();
  const proof = `FROM service_effect_s01_operations o
    JOIN service_effect_s01_sources s ON s.chat_jid=o.chat_jid AND s.source_seq=o.primary_source_seq AND s.kind='scheduled_agent'
    JOIN service_effect_s07_occurrences r ON r.run_id=s.source_id AND r.operation_id=o.operation_id AND r.accepted_source_seq=s.source_seq
    JOIN service_effect_s07_source_bindings b ON b.run_id=r.run_id AND b.operation_id=o.operation_id AND b.source_seq=s.source_seq AND b.chat_jid=o.chat_jid
    WHERE r.state='completed' AND o.phase IN ('claimed','executing') AND s.state NOT IN ('consumed','disposed')
      AND o.cancellation_source_seq IS NULL AND o.harness_session_id IS NULL AND o.harness_operation_id IS NULL`;
  const rows = db.query(`SELECT o.operation_id,o.chat_jid,o.primary_source_seq,o.version,r.run_id ${proof} ORDER BY r.settled_at,r.run_id LIMIT 100`)
    .all() as { operation_id: string; chat_jid: string; primary_source_seq: number; version: number; run_id: string }[];
  for (const row of rows) {
    if (!mayPoll() || getDb() !== db) return;
    const observed = await store.get(row.run_id);
    if (!mayPoll() || getDb() !== db) return;
    if (!observed.ok || observed.value?.state !== "completed" || !observed.value.settledAt
      || (observed.value.status !== "success" && observed.value.status !== "error")
      || observed.value.operationId !== row.operation_id || observed.value.acceptedSourceSeq !== row.primary_source_seq) continue;
    const record = observed.value;
    await scheduledSourceWrite(db, () => {
      if (!db.query(`SELECT 1 ${proof} AND o.operation_id=? AND o.version=? AND r.run_id=? AND r.result_status=? AND r.settled_at=?`)
        .get(row.operation_id, row.version, row.run_id, record.status, record.settledAt)) return;
      settleScheduledAgentSource(row.chat_jid, { operationId: row.operation_id, sourceSeq: row.primary_source_seq },
        record.status!, record.settledAt!, record.errorCode ?? "scheduled_task_failed");
    }, mayPoll);
  }
}

async function reconcileExpiredScheduledAgentSources(now: string, mayPoll: () => boolean): Promise<void> {
  const db = getDb();
  const candidates = db.query(
    `SELECT o.operation_id,o.chat_jid,o.primary_source_seq
     FROM service_effect_s01_operations o
     JOIN service_effect_s01_sources s
       ON s.chat_jid=o.chat_jid AND s.source_seq=o.primary_source_seq AND s.kind='scheduled_agent'
     JOIN service_effect_s07_occurrences r ON r.run_id=s.source_id
     WHERE o.phase<>'terminal' AND r.state<>'completed' AND (r.state='abandoned' OR r.lease_expires_at<=?)`,
  );
  if (!candidates.get(now)) return;
  await scheduledSourceWrite(db, () => {
    // Recheck under admission; completed or renewed runs never become interruptions.
    for (const row of candidates.all(now) as { operation_id: string; chat_jid: string; primary_source_seq: number }[]) {
      db.query("UPDATE service_effect_s01_chats SET active_operation_id=NULL WHERE chat_jid=? AND active_operation_id=?").run(row.chat_jid, row.operation_id);
      db.query(
        `UPDATE service_effect_s01_operations
         SET version=version+1,phase='terminal',terminal_disposition='failed',terminal_error_code='scheduled_run_interrupted',terminal_committed_at=?
         WHERE operation_id=? AND phase<>'terminal'`,
      ).run(now, row.operation_id);
      db.query(
        `UPDATE service_effect_s01_sources SET state='disposed',disposition_reason='scheduled_run_interrupted'
         WHERE chat_jid=? AND source_seq=? AND state NOT IN ('consumed','disposed')`,
      ).run(row.chat_jid, row.primary_source_seq);
    }
  }, mayPoll);
}

/** Settle proven interrupted sources without reclaiming them or replaying cron backlog. */
async function reconcileInterruptedScheduledAgentRuns(store: ScheduledRunStore & Partial<InterruptedScheduledRunReconciler>,now:string):Promise<void>{
  const reconcile=store.reconcileInterruptedAgentSource?.bind(store);
  if(!reconcile)return;
  const rows=getDb().query(`SELECT r.run_id,r.attempt,r.task_revision,r.lease_expires_at,r.operation_id,r.accepted_source_seq,o.version
    FROM service_effect_s07_occurrences r JOIN service_effect_s01_operations o ON o.operation_id=r.operation_id
    JOIN service_effect_s01_sources s ON s.chat_jid=o.chat_jid AND s.source_seq=r.accepted_source_seq
    WHERE r.state='source_bound' AND r.lease_expires_at<=? AND o.phase='terminal' AND o.terminal_disposition='failed'
    AND o.terminal_error_code='scheduled_run_interrupted' AND s.state='disposed' AND s.disposition_reason='scheduled_run_interrupted'
    ORDER BY r.scheduled_for,r.run_id LIMIT 100`).all(now) as Array<{run_id:string;attempt:number;task_revision:number;lease_expires_at:string;operation_id:string;accepted_source_seq:number;version:number}>;
  for(const row of rows){
    const request=sealScheduledEffect<ReconcileInterruptedScheduledRunRequest>({effect:{idempotencyKey: `scheduled-interrupted:${row.run_id}:${row.attempt}:${row.version}`,requestHash:'',operationId:row.operation_id,sourceSeq:row.accepted_source_seq,provenanceRef:row.run_id,redactionClass:'private'},runId:row.run_id,expectedAttempt:row.attempt,expectedTaskRevision:row.task_revision,expectedOperationVersion:row.version,expectedLeaseExpiresAt:row.lease_expires_at,now});
    const result=await reconcile(request);
    if(!result.ok)log.warn('Interrupted scheduled source reconciliation refused',{operation:'scheduler.reconcile_interrupted',runId:row.run_id,errorTag:result.error._tag});
  }
}

function scheduledReclaimAuthorities(now: string): ScheduledRunReclaimAuthority[] {
  const db = getDb();
  const rows = db.query(
    `SELECT r.run_id,r.attempt,v.snapshot_json
     FROM service_effect_s07_occurrences r
     JOIN service_effect_s07_task_revisions v
       ON v.task_id=r.task_id AND v.revision=r.task_revision
     WHERE r.state IN ('claimed','source_bound') AND r.lease_expires_at<=?
     ORDER BY r.scheduled_for,r.task_id,r.run_id`,
  ).all(now) as Array<{ run_id: string; attempt: number; snapshot_json: string }>;
  const authorities: ScheduledRunReclaimAuthority[] = [];
  for (const row of rows) {
    if (authorities.length === 100) break;
    let snapshot: { executionRepeatability?: string; chatJid?: string;taskId?:string;kind?:string };
    try { snapshot = JSON.parse(row.snapshot_json); } catch { continue; }
    if (snapshot.executionRepeatability === "agent_source" && typeof snapshot.chatJid === "string") {
      const accepted = db.query(
        "SELECT 1 FROM service_effect_s01_sources WHERE chat_jid=? AND source_id=? AND kind='scheduled_agent'",
      ).get(snapshot.chatJid, row.run_id);
      if (!accepted) {
        authorities.push({
          runId: row.run_id,
          expectedAttempt: row.attempt,
          kind: "agent_reconciled_absent",
          reconciliationRef: `scheduled_source_absent:${row.run_id}:attempt:${row.attempt}`,
        });
      }
    } else if (snapshot.executionRepeatability === "repeatable") {
      if(snapshot.taskId===DREAM_TASK_ID&&snapshot.kind==='internal'&&typeof snapshot.chatJid==='string'){
        const sourceId=nativeBackgroundSourceId({kind:'dream',invocationId:scheduledDreamInvocationId(row.run_id),chatJid:snapshot.chatJid,mode:'auto'});
        if(db.query("SELECT 1 FROM service_effect_s01_sources WHERE source_id=? AND kind='internal'").get(sourceId))continue; // Accepted native effects are never repeatable authority.
      }
      authorities.push({ runId: row.run_id, expectedAttempt: row.attempt, kind: "repeatable", reconciliationRef: null });
    }
  }
  return authorities;
}

interface ScheduledAgentSource {
  sourceSeq: number;
  operationId: string;
}

function acceptScheduledAgentSource(lease: ScheduledRunLease, acceptedAt: string): ScheduledAgentSource {
  const db = getDb();
  const runId = lease.record.runId;
  const existing = db.query(
    `SELECT s.source_seq,o.operation_id
     FROM service_effect_s01_sources s
     JOIN service_effect_s01_operation_sources os ON os.chat_jid=s.chat_jid AND os.source_seq=s.source_seq
     JOIN service_effect_s01_operations o ON o.chat_jid=os.chat_jid AND o.operation_id=os.operation_id
     WHERE s.chat_jid=? AND s.source_id=? AND s.kind='scheduled_agent'`,
  ).get(lease.task.chatJid, runId) as { source_seq: number; operation_id: string } | undefined;
  if (existing) return { sourceSeq: existing.source_seq, operationId: existing.operation_id };

  const operationId = `native-scheduled:${runId}`;
  const sourceHash = hashCanonicalRequest({
    chatJid: lease.task.chatJid,
    sourceId: runId,
    kind: "scheduled_agent",
    payloadRef: lease.task.payloadRef,
  });
    db.query(
      "INSERT OR IGNORE INTO service_effect_s01_chats(chat_jid,next_source_seq,consumed_through_source_seq,active_operation_id) VALUES(?,1,0,NULL)",
    ).run(lease.task.chatJid);
    const chat = db.query(
      "SELECT next_source_seq,active_operation_id FROM service_effect_s01_chats WHERE chat_jid=?",
    ).get(lease.task.chatJid) as { next_source_seq: number; active_operation_id: string | null };
    const sourceSeq = chat.next_source_seq;
    db.query("UPDATE service_effect_s01_chats SET next_source_seq=next_source_seq+1 WHERE chat_jid=? AND next_source_seq=?").run(lease.task.chatJid, sourceSeq);
    db.query(
      `INSERT INTO service_effect_s01_sources(
         chat_jid,source_seq,source_id,source_hash,kind,state,payload_ref,target_operation_id,parent_source_seq,
         accepted_at,disposition_reason,provenance_ref,create_wake_intent
       ) VALUES(?,?,?,?,'scheduled_agent','claimed',?,NULL,NULL,?,NULL,?,0)`,
    ).run(lease.task.chatJid, sourceSeq, runId, sourceHash, lease.task.payloadRef, acceptedAt, `scheduled_run:${runId}`);
    db.query(
      "INSERT INTO service_effect_s01_operations(operation_id,chat_jid,version,phase,primary_source_seq) VALUES(?,?,1,'claimed',?)",
    ).run(operationId, lease.task.chatJid, sourceSeq);
    db.query(
      "INSERT INTO service_effect_s01_operation_sources(chat_jid,operation_id,source_seq) VALUES(?,?,?)",
    ).run(lease.task.chatJid, operationId, sourceSeq);
  return { sourceSeq, operationId };
}

function settleScheduledAgentSource(
  chatJid: string,
  source: ScheduledAgentSource,
  status: "success" | "error",
  settledAt: string,
  errorCode = "scheduled_task_failed",
): void {
  const db = getDb();
    db.query("UPDATE service_effect_s01_chats SET active_operation_id=NULL WHERE chat_jid=? AND active_operation_id=?").run(chatJid, source.operationId);
    db.query(
      `UPDATE service_effect_s01_operations
       SET version=version+1,phase='terminal',terminal_disposition=?,terminal_error_code=?,terminal_committed_at=?
       WHERE operation_id=? AND phase<>'terminal'`,
    ).run(status === "success" ? "completed" : "failed", status === "success" ? null : errorCode, settledAt, source.operationId);
    db.query(
      `UPDATE service_effect_s01_sources SET state=?,disposition_reason=?
       WHERE chat_jid=? AND source_seq=?`,
    ).run(status === "success" ? "consumed" : "disposed", status === "success" ? null : errorCode, chatJid, source.sourceSeq);
    if (status === "success") {
      db.query(
        `UPDATE service_effect_s01_chats SET consumed_through_source_seq=COALESCE((SELECT MIN(source_seq)-1 FROM service_effect_s01_sources WHERE chat_jid=? AND state NOT IN ('consumed','disposed')),next_source_seq-1) WHERE chat_jid=?`,
      ).run(chatJid, chatJid);
    }
}

interface LeaseController {
  lease: ScheduledRunLease;
  valid: boolean;
  signal: AbortSignal;
  timer: ReturnType<typeof setTimeout> | null;
  stop: () => void;
}

function mayContinueClaim(controller: LeaseController): boolean {
  if (!canRunLegacyScheduledWork() || Date.now() >= Date.parse(controller.lease.record.leaseExpiresAt)) controller.stop();
  return controller.valid;
}

function startLeaseController(store: ScheduledRunStore, initial: ScheduledRunLease): LeaseController {
  const lifetime = new AbortController(), assertBinding = captureHostDatabaseBinding(getDb());
  const controller: LeaseController = {
    lease: initial,
    signal: lifetime.signal,
    valid: true,
    timer: null,
    stop: () => {
      controller.valid = false;
      lifetime.abort();
      if (controller.timer) clearTimeout(controller.timer);
      controller.timer = null;
    },
  };
  const schedule = () => {
    if (!controller.valid) return;
    controller.timer = setTimeout(async () => {
      if (!mayContinueClaim(controller)) return;
      const now = new Date().toISOString();
      const leaseExpiresAt = addCanonicalDuration(now, SCHEDULED_LEASE_DURATION_MS);
      if (!leaseExpiresAt) { controller.stop(); return; }
      const request = Object.freeze({
        runId: controller.lease.record.runId,
        workerId: controller.lease.record.workerId,
        expectedAttempt: controller.lease.record.attempt,
        expectedTaskRevision: controller.lease.record.taskRevision,
        leaseToken: controller.lease.leaseToken,
        now, leaseExpiresAt,
      });
      const assertCurrent = () => {
        assertBinding();
        const head = mayContinueClaim(controller) ? getTaskById(controller.lease.record.taskId) : null;
        if (!head || head.status !== 'active' || head.revision !== request.expectedTaskRevision || head.next_run !== controller.lease.record.scheduledFor) {
          controller.stop(); throw Error('Scheduled renewal source revoked');
        }
      };
      // This same controller owns expiry while acquisition is yielding. A
      // retry renews only this exact request; it never repeats task execution.
      controller.timer = setTimeout(controller.stop, Math.max(0, Date.parse(controller.lease.record.leaseExpiresAt) - Date.now()));
      controller.timer.unref?.();
      try {
        while (mayContinueClaim(controller)) {
          const renewed = await store.renew(request, { signal: controller.signal, assertCurrent });
          if (renewed.ok) {
            if (!controller.valid) return; // Never revive an expiry/revocation fence.
            controller.lease = renewed.value;
            if (!mayContinueClaim(controller)) return;
            break;
          }
          if (!mayContinueClaim(controller)) return;
          if (renewed.error._tag !== 'storage_unavailable' || !renewed.error.retryable) {
            log.warn('Scheduled run lease renewal failed', {operation:'renew_scheduled_run',runId:request.runId,errorTag:renewed.error._tag});
            controller.stop(); return;
          }
          await waitForSqliteContention(performance.now() + 25, controller.signal);
        }
      } catch (error) {
        const expired = controller.signal.aborted;
        controller.stop();
        if (!expired && canRunLegacyScheduledWork()) log.warn('Scheduled run lease renewal threw', {operation:'renew_scheduled_run',err:error});
        return;
      }
      if (!controller.valid) return;
      if (controller.timer) clearTimeout(controller.timer);
      controller.timer = null;
      schedule();
    }, SCHEDULED_LEASE_RENEW_MS);
    controller.timer.unref?.();
  };
  schedule();
  return controller;
}

async function abandonClaimedRun(
  store: ScheduledRunStore,
  controller: LeaseController,
  reasonTag: string,
  source: ScheduledAgentSource | null = null,
): Promise<void> {
  if (!mayContinueClaim(controller)) return;
  const lease = controller.lease;
  controller.stop();
  const now = new Date().toISOString();
  const effect = scheduledEffect(`abandon:${lease.record.runId}:attempt:${lease.record.attempt}`, source?.operationId ?? null, source?.sourceSeq ?? null, `scheduled_run:${lease.record.runId}`);
  const abandonRequest = sealScheduledEffect({
    effect,
    runId: lease.record.runId,
    workerId: lease.record.workerId,
    expectedAttempt: lease.record.attempt,
    expectedTaskRevision: lease.record.taskRevision,
    leaseToken: lease.leaseToken,
    now,
    reasonTag,
    abandonedAt: now,
    retryAt: null,
  });
  const abandoned = await store.abandon(abandonRequest);
  if (!canRunLegacyScheduledWork()) return;
  if (!abandoned.ok) log.error("Failed to abandon scheduled run", { operation: "abandon_scheduled_run", runId: lease.record.runId, errorTag: abandoned.error._tag });
  else if (source) await scheduledSourceWrite(getDb(), () => settleScheduledAgentSource(lease.task.chatJid, source!, "error", now));
}

async function runClaimedScheduledTask(
  store: ScheduledRunStore,
  controller: LeaseController,
  deps: SchedulerDeps,
): Promise<void> {
  let source: ScheduledAgentSource | null = null;
  try {
    if (!mayContinueClaim(controller)) return;
    const lease = controller.lease;
    const task = getTaskById(lease.record.taskId);
    if (!task || task.status !== "active" || task.revision !== lease.record.taskRevision || task.next_run !== lease.record.scheduledFor) {
      log.info("Scheduled occurrence no longer matches its task head", {
        operation: "skip_stale_scheduled_run",
        runId: lease.record.runId,
        taskId: lease.record.taskId,
        expectedRevision: lease.record.taskRevision,
        observedRevision: task?.revision ?? null,
        expectedScheduledFor: lease.record.scheduledFor,
        observedNextRun: task?.next_run ?? null,
        observedStatus: task?.status ?? null,
      });
      await abandonClaimedRun(store, controller, "task_inactive_before_execution");
      return;
    }

    if (lease.task.kind === "agent") {
      let acceptedAt = "";
      source = await scheduledSourceWrite(getDb(), () => {
        const head = getTaskById(lease.record.taskId);
        if (!head || head.status !== "active" || head.revision !== lease.record.taskRevision || head.next_run !== lease.record.scheduledFor)
          throw Error("Scheduled task head changed before source allocation");
        acceptedAt = new Date().toISOString();
        return acceptScheduledAgentSource(lease, acceptedAt);
      }, () => mayContinueClaim(controller));
      const effect = scheduledEffect(`bind:${lease.record.runId}:attempt:${lease.record.attempt}`, source.operationId, source.sourceSeq, `scheduled_run:${lease.record.runId}`);
      const bindRequest = sealScheduledEffect({
        effect,
        runId: lease.record.runId,
        workerId: lease.record.workerId,
        expectedAttempt: lease.record.attempt,
        expectedTaskRevision: lease.record.taskRevision,
        leaseToken: lease.leaseToken,
        now: acceptedAt,
        sourceSeq: source.sourceSeq,
        operationId: source.operationId,
        boundAt: acceptedAt,
      });
      const bound = await store.bindAcceptedSource(bindRequest);
      if (!mayContinueClaim(controller)) return;
      if (!bound.ok) {
        await abandonClaimedRun(store, controller, "source_binding_failed", source);
        return;
      }
    }

    const outcome = await executeScheduledTask(task, deps, () => controller.valid, controller.lease, controller.signal);
    if (outcome.status === "skipped" && outcome.error !== null) { controller.stop(); return; }
    if (!mayContinueClaim(controller)) return;
    if (outcome.status === "skipped") {
      await abandonClaimedRun(store, controller, "task_inactive_before_execution", source);
      return;
    }
    if (!controller.valid) return;
    const finalLease = controller.lease;
    controller.stop();
    const completedAt = new Date().toISOString();
    const effect = scheduledEffect(
      `complete:${finalLease.record.runId}:attempt:${finalLease.record.attempt}`,
      source?.operationId ?? null,
      source?.sourceSeq ?? null,
      `scheduled_run:${finalLease.record.runId}`,
    );
    const completeRequest = sealScheduledEffect({
      effect,
      runId: finalLease.record.runId,
      workerId: finalLease.record.workerId,
      expectedAttempt: finalLease.record.attempt,
      expectedTaskRevision: finalLease.record.taskRevision,
      leaseToken: finalLease.leaseToken,
      now: completedAt,
      status: outcome.status,
      durationMs: outcome.durationMs,
      resultRef: outcome.status === "success" ? scheduledResultRef(finalLease.record.runId) : null,
      resultPayload: { version: 1 as const, result: outcome.result, error: outcome.error },
      errorCode: outcome.status === "error" ? "scheduled_task_failed" : null,
      completedAt,
      outboxIntents: [],
    });
    let completed = await store.complete(completeRequest);
    // Retry only completion persistence; retain uncertainty from either attempt.
    let completionMayHaveCommitted = !completed.ok && completed.error.certainty === "unknown";
    if (!completed.ok && completed.error.retryable) log.warn("Scheduled execution finished; completion persistence is pending", {
      operation: "scheduler.completion_pending", runId: finalLease.record.runId,
      taskId: finalLease.record.taskId, attempt: finalLease.record.attempt,
    });
    while (!completed.ok && completed.error.retryable && canRunLegacyScheduledWork()) {
      // Retry this sealed SQL decision, never the successful execution. Keep the
      // admitted store/result owner alive through repeated acquisition outages.
      await waitForSqliteContention(performance.now() + 25);
      completed = await store.complete(completeRequest);
      completionMayHaveCommitted ||= !completed.ok && completed.error.certainty === "unknown";
      // Once either attempt is uncertain, preserve the original read-back
      // boundary before another mutation attempt or terminal classification.
      if (completionMayHaveCommitted) break;
    }
    if (!completed.ok && completionMayHaveCommitted && canRunLegacyScheduledWork()) {
      const observed = await store.get(finalLease.record.runId);
      if (observed.ok && observed.value?.state === "completed" && observed.value.attempt === finalLease.record.attempt
        && observed.value.taskRevision === finalLease.record.taskRevision && observed.value.status === completeRequest.status
        && observed.value.durationMs === completeRequest.durationMs && observed.value.settledAt === completeRequest.completedAt
        && observed.value.resultRef === completeRequest.resultRef && observed.value.errorCode === completeRequest.errorCode) {
        completed = { ok: true, value: observed.value };
      } else if (completed.error.retryable) {
        // A failed observer is not proof of a failed commit. Re-observe the
        // exact durable decision through its idempotent completion API.
        completed = await store.complete(completeRequest);
        completionMayHaveCommitted ||= !completed.ok && completed.error.certainty === 'unknown';
      }
    }
    if (!canRunLegacyScheduledWork()) return;
    if (!completed.ok) {
      log.error("Failed to settle scheduled run", {
        operation: "complete_scheduled_run",
        runId: finalLease.record.runId,
        taskId: finalLease.record.taskId,
        taskRevision: finalLease.record.taskRevision,
        attempt: finalLease.record.attempt,
        errorTag: completed.error._tag,
        certainty: completionMayHaveCommitted ? "unknown" : completed.error.certainty,
      });
      if (source && !completionMayHaveCommitted) await scheduledSourceWrite(getDb(), () => settleScheduledAgentSource(finalLease.task.chatJid, source!, "error", completedAt));
      return;
    }
    const terminalSource = source, terminalStatus = outcome.status;
    if (terminalSource) await scheduledSourceWrite(getDb(), () => {
      if (terminalSource) settleScheduledAgentSource(finalLease.task.chatJid, terminalSource, terminalStatus, completedAt);
    });
    log.info("Scheduled run settled", {
      operation: "complete_scheduled_run",
      runId: finalLease.record.runId,
      taskId: finalLease.record.taskId,
      taskRevision: finalLease.record.taskRevision,
      scheduledFor: finalLease.record.scheduledFor,
      attempt: finalLease.record.attempt,
      status: outcome.status,
      headDisposition: completed.value.headDisposition,
    });
    const deliveryText = outcome.status === "error"
      ? scheduledFailureNotice(finalLease.task.taskId, outcome.error ?? "Unknown error")
      : outcome.deliveryText;
    if (deliveryText && canRunLegacyScheduledWork()) {
      const text = formatOutbound(deliveryText, detectChannel(finalLease.task.chatJid));
      try {
        if (text) {
          await deps.sendMessage(finalLease.task.chatJid, text, {
            forceRoot: true, source: 'scheduled', notifyOnComplete: finalLease.task.notifyOnComplete,
          });
          if (finalLease.task.notifyOnComplete && canRunLegacyScheduledWork()) await deps.sendNudge?.(text);
        }
      } catch (error) {
        log.warn('Scheduled result delivery failed after settlement', {operation:'scheduler.delivery_failed',runId:finalLease.record.runId,err:error});
      }
    }

  } catch (error) {
    if (!canRunLegacyScheduledWork()) { controller.stop(); return; }
    log.error("Claimed scheduled run failed before settlement", {
      operation: "run_claimed_scheduled_task",
      runId: controller.lease.record.runId,
      taskId: controller.lease.record.taskId,
      taskRevision: controller.lease.record.taskRevision,
      attempt: controller.lease.record.attempt,
      err: error,
    });
    await abandonClaimedRun(store, controller, "pre_effect_failure", source);
  }
}

export async function pollScheduledRunsOnce(deps: SchedulerDeps, store: ScheduledRunStore & Partial<InterruptedScheduledRunReconciler>): Promise<void> {
  await runSchedulerPoll(deps, store, () => true);
}

async function runSchedulerPoll(deps: SchedulerDeps, store: ScheduledRunStore & Partial<InterruptedScheduledRunReconciler>, isCurrent: () => boolean, ownTask: (run: () => Promise<void>) => () => Promise<void> = run => run): Promise<void> {
  const mayPoll = () => isCurrent() && canRunLegacyScheduledWork();
  if (!mayPoll()) return;
  schedulerMetrics.polls += 1;
  if (!mayPoll()) return;
  const now = new Date().toISOString();
  schedulerMetrics.lastPollAt = now;
  await reconcileCompletedScheduledAgentSources(store, mayPoll);
  if (!mayPoll()) return;
  await reconcileExpiredScheduledAgentSources(now, mayPoll);
  if (!mayPoll()) return;
  await reconcileInterruptedScheduledAgentRuns(store,now);
  if (!mayPoll()) return;
  const reclaimAuthorities = scheduledReclaimAuthorities(now);
  if (!reclaimAuthorities.length && !getDb().query(
    `SELECT 1 FROM service_effect_s07_tasks t WHERE t.status='active' AND t.next_run_at IS NOT NULL AND t.next_run_at<=?
     AND NOT EXISTS (SELECT 1 FROM service_effect_s07_occurrences r WHERE r.task_id=t.task_id AND r.task_revision=t.current_revision AND r.scheduled_for=t.next_run_at)
     AND NOT EXISTS (SELECT 1 FROM service_effect_s07_tombstones r WHERE r.task_id=t.task_id AND r.task_revision=t.current_revision AND r.scheduled_for=t.next_run_at) LIMIT 1`,
  ).get(now)) return;
  claimSequence += 1;
  const claimed = await store.claimDue({
    now,
    limit: 100,
    workerId: schedulerWorkerId,
    leaseTokenPrefix: `scheduler_claim:${process.pid}:${claimSequence}:${randomUUID()}`,
    leaseDurationMs: SCHEDULED_LEASE_DURATION_MS,
    reclaimAuthorities,
  });
  if (!mayPoll()) return;
  if (!claimed.ok) throw new Error(`claimDue failed: ${claimed.error._tag}`);
  for (const lease of claimed.value) {
    if (!mayPoll()) return;
    const controller = startLeaseController(store, lease);
    const run=ownTask(()=>runClaimedScheduledTask(store,controller,deps));
    if(lease.task.kind==='agent'&&deps.agentPool.isDurableRuntime?.()===true){
      // SDK scheduling owns admitted agent execution. Host lanes remain only
      // for shell/internal work; this promise joins result persistence.
      void run().catch(error=>log.error('Scheduled completion continuation failed',{operation:'scheduler.continuation_failed',runId:lease.record.runId,err:error}));
    }else deps.queue.enqueueTask(lease.record.runId,run,lease.task.kind==='shell'&&deps.agentPool.isDurableRuntime?.()===true?`scheduled-shell:${lease.task.chatJid}`:`chat:${lease.task.chatJid}`);
    schedulerMetrics.tasksEnqueued += 1;
    log.info("Scheduled occurrence claimed", {
      operation: "claim_scheduled_run",
      runId: lease.record.runId,
      taskId: lease.record.taskId,
      taskRevision: lease.record.taskRevision,
      scheduledFor: lease.record.scheduledFor,
      attempt: lease.record.attempt,
      leaseExpiresAt: lease.record.leaseExpiresAt,
    });
  }
}

/** One polling generation owns admission; accepted work retains its store. */
interface SchedulerLoop {
  stopped: boolean;
  timer: ReturnType<typeof setTimeout> | null;
  active: Promise<void>;
  stop: () => Promise<void>;
}
let schedulerLoop: SchedulerLoop | null = null;
const stoppedScheduler = Promise.resolve();

/** Poll admission has joined; only releasing its store failed. */
export class SchedulerStoreReleaseError extends Error {
  constructor(cause: unknown) {
    super("Scheduler store release failed after poll join", { cause });
  }
}

/**
 * Start the scheduler polling loop. Checks for due tasks every
 * SCHEDULER_POLL_INTERVAL ms; the SDK places agents, AgentQueue places other work.
 *
 * Called once by runtime.ts during startup.
 */
export function startSchedulerLoop(deps: SchedulerDeps): () => Promise<void> {
  if (schedulerLoop) return schedulerLoop.stop;
  if (!canRunLegacyScheduledWork()) return () => stoppedScheduler;
  const resource = productionScheduledRunStore(isCurrent, deps);
  let pendingTasks = 0;
  let pollJoined = false;
  let closed = false;
  const releaseStore = () => {
    if (!closed && pollJoined && pendingTasks === 0) {
      closed = true;
      return resource.close();
    }
  };
  // Accepted work retains this SQL store, independently of polling or SDK
  // task placement. No second agent execution queue or lifecycle owner.
  const ownTask=(run:()=>Promise<void>)=>{
    pendingTasks++;
    return async()=>{try{await run();}finally{pendingTasks--;await releaseStore();}};
  };
  let stopPromise: Promise<void> | null = null;
  const instance: SchedulerLoop = {
    stopped: false,
    timer: null,
    active: stoppedScheduler,
    stop: () => {
      if (stopPromise) return stopPromise;
      instance.stopped = true;
      if (instance.timer) clearTimeout(instance.timer);
      instance.timer = null;
      stopPromise = instance.active.then(async () => {
        pollJoined = true;
        try {
          await releaseStore();
        } catch (error) {
          throw new SchedulerStoreReleaseError(error);
        } finally {
          if (schedulerLoop === instance) schedulerLoop = null;
        }
      });
      // Observe legacy fire-and-forget callers without changing their promise.
      void stopPromise.catch((error) => {
        log.error("Scheduler stop failed", { operation: "stop_scheduler_loop", err: error });
      });
      return stopPromise;
    },
  };
  schedulerLoop = instance;
  function isCurrent(): boolean { return schedulerLoop === instance && !instance.stopped; }
  log.info("Scheduler loop started", { operation: "start_scheduler_loop", workerId: schedulerWorkerId });
  const loop = (): Promise<void> => {
    if (!isCurrent()) return stoppedScheduler;
    instance.timer = null;
    instance.active = (async () => {
      try {
        await runSchedulerPoll(deps, resource.store, isCurrent, ownTask);
      } catch (e) {
        log.error("Scheduler poll failed", { operation: "start_scheduler_loop.poll", err: e });
      }
      if (!isCurrent()) return;
      if (!canRunLegacyScheduledWork()) {
        void instance.stop();
        return;
      }
      instance.timer = setTimeout(loop, getRuntimeTimingConfig().schedulerPollIntervalMs);
    })();
    return instance.active;
  };
  void loop();
  return instance.stop;
}

/** Stop new admission and join the active poll, not already admitted execution. */
export function stopSchedulerLoop(): Promise<void> {
  return schedulerLoop?.stop() ?? stoppedScheduler;
}
