import {runAdmittedScheduledTask} from "./helpers/admitted-scheduled-task.js";
/**
 * test/task-scheduler-shell.test.ts – Scheduled shell task execution.
 */
import { beforeEach, afterEach, expect, test, setDefaultTimeout } from "bun:test";
import { getTestWorkspace, importFresh, setEnv } from "./helpers.js";

setDefaultTimeout(15_000);

const sentMessages: Array<{ jid: string; text: string; notifyOnComplete?: boolean }> = [];
const sentNudges: string[] = [];
let restoreEnv: (() => void) | null = null;
let db: typeof import("../src/db.js") | null = null;

afterEach(() => {
  sentMessages.length = 0;
  sentNudges.length = 0;
  restoreEnv?.();
  restoreEnv = null;
  try { db?.getDb().close(); } catch (_error) { void _error; }
  db = null;
});

beforeEach(async () => {
  const ws = getTestWorkspace();
  restoreEnv = setEnv({
    PICLAW_WORKSPACE: ws.workspace,
    PICLAW_STORE: ws.store,
    PICLAW_DATA: ws.data,
  });
  db = await importFresh("../src/db.js");
  db.initDatabase();
});

test("admitted scheduled task executes shell command and sends output", async () => {
  const taskId = `task-shell-${Date.now()}`;
  db!.createTask({
    id: taskId,
    chat_jid: "web:default",
    prompt: "echo hi",
    model: null,
    task_kind: "shell",
    command: "echo hi",
    cwd: ".",
    timeout_sec: 10,
    schedule_type: "once",
    schedule_value: new Date().toISOString(),
    next_run: new Date().toISOString(),
    status: "active",
    created_at: new Date().toISOString(),
  });

  const task = db!.getTaskById(taskId);
  expect(task?.task_kind).toBe("shell");

  await runAdmittedScheduledTask(task!, {
    queue: {} as any,
    agentPool: {} as any,
    sendMessage: async (jid, text, options) => { sentMessages.push({ jid, text, notifyOnComplete: options?.notifyOnComplete }); },
    sendNudge: async (text) => { sentNudges.push(text); },
  });

  expect(sentMessages.length).toBe(1);
  expect(sentMessages[0].notifyOnComplete).toBe(true);
  expect(sentMessages[0].text).toContain("```");
  expect(sentMessages[0].text).toContain("hi");
  expect(sentNudges).toEqual([sentMessages[0].text]);
});

test("admitted scheduled task injects upstream-compatible PI metadata for shell tasks", async () => {
  const taskId = `task-shell-env-${Date.now()}`;
  db!.createTask({
    id: taskId,
    chat_jid: "web:default",
    prompt: "print env",
    model: "openrouter/moonshotai/kimi-k2.6",
    task_kind: "shell",
    command: "printf '%s %s %s' \"$PI_SESSION_ID\" \"$PI_PROVIDER\" \"$PI_MODEL\"",
    cwd: ".",
    timeout_sec: 10,
    schedule_type: "once",
    schedule_value: new Date().toISOString(),
    next_run: new Date().toISOString(),
    status: "active",
    created_at: new Date().toISOString(),
  });

  const task = db!.getTaskById(taskId)!;
  await runAdmittedScheduledTask(task, {
    queue: {} as any,
    agentPool: {} as any,
    sendMessage: async (jid, text) => { sentMessages.push({ jid, text }); },
    sendNudge: async (text) => { sentNudges.push(text); },
  });

  expect(sentMessages.length).toBe(1);
  expect(sentMessages[0].text).toContain(`${taskId} openrouter moonshotai/kimi-k2.6`);
});

test("admitted scheduled task can suppress Pushover nudges for shell output", async () => {
  const taskId = `task-shell-muted-${Date.now()}`;
  db!.createTask({
    id: taskId,
    chat_jid: "web:default",
    prompt: "echo hi",
    model: null,
    task_kind: "shell",
    command: "echo hi",
    cwd: ".",
    timeout_sec: 10,
    notify_on_complete: false,
    schedule_type: "once",
    schedule_value: new Date().toISOString(),
    next_run: new Date().toISOString(),
    status: "active",
    created_at: new Date().toISOString(),
  });

  const task = db!.getTaskById(taskId)!;
  await runAdmittedScheduledTask(task, {
    queue: {} as any,
    agentPool: {} as any,
    sendMessage: async (jid, text, options) => { sentMessages.push({ jid, text, notifyOnComplete: options?.notifyOnComplete }); },
    sendNudge: async (text) => { sentNudges.push(text); },
  });

  expect(sentMessages.length).toBe(1);
  expect(sentMessages[0].notifyOnComplete).toBe(false);
  expect(sentMessages[0].text).toContain("hi");
  expect(sentNudges).toEqual([]);
});

test("admitted scheduled task keeps empty shell output silent", async () => {
  const taskId = `task-shell-empty-${Date.now()}`;
  db!.createTask({
    id: taskId,
    chat_jid: "web:default",
    prompt: "true",
    model: null,
    task_kind: "shell",
    command: "true",
    cwd: ".",
    timeout_sec: 10,
    schedule_type: "once",
    schedule_value: new Date().toISOString(),
    next_run: new Date().toISOString(),
    status: "active",
    created_at: new Date().toISOString(),
  });

  const task = db!.getTaskById(taskId);
  expect(task?.task_kind).toBe("shell");

  await runAdmittedScheduledTask(task!, {
    queue: {} as any,
    agentPool: {} as any,
    sendMessage: async (jid, text) => { sentMessages.push({ jid, text }); },
  });

  expect(sentMessages.length).toBe(0);
  expect(db!.getTaskById(taskId)?.last_result).toBe("```\n(no output)\n```");
});

test("admitted scheduled task truncates shell output on code-point boundaries", async () => {
  const taskId = `task-shell-unicode-${Date.now()}`;
  db!.createTask({
    id: taskId,
    chat_jid: "web:default",
    prompt: "unicode",
    model: null,
    task_kind: "shell",
    command: "bun -e 'process.stdout.write(\"🙂\".repeat(9000))'",
    cwd: ".",
    timeout_sec: 10,
    schedule_type: "once",
    schedule_value: new Date().toISOString(),
    next_run: new Date().toISOString(),
    status: "active",
    created_at: new Date().toISOString(),
  });

  const task = db!.getTaskById(taskId);
  expect(task?.task_kind).toBe("shell");

  await runAdmittedScheduledTask(task!, {
    queue: {} as any,
    agentPool: {} as any,
    sendMessage: async (jid, text) => { sentMessages.push({ jid, text }); },
  });

  expect(sentMessages.length).toBe(1);
  expect(sentMessages[0].text).toContain("…(truncated; 9000 characters total)");
  expect(sentMessages[0].text).not.toContain("\uFFFD");
});

for (const kind of ["shell", "agent", "internal"] as const) {
  test(`${kind} failure notice follows committed S07 history and honours push policy`, async () => {
    const id = `failure-${kind}`;
    const due = new Date(Date.now() - 1000).toISOString();
    const signature = { shell: "Command failed (exit 7)", agent: "Synthetic model failure", internal: "Unknown internal task" }[kind];
    const notify = kind !== "shell";
    const command = kind === "shell" ? `printf 'diagnostic preview\\n'; bun -e 'process.stdout.write("🙂".repeat(9000))'; exit 7` : null;
    db!.createTask({ id, chat_jid: "web:failure-test", task_kind: kind, prompt: "synthetic failure", command,
      notify_on_complete: notify, schedule_type: "once", schedule_value: due, next_run: due, status: "active", created_at: due });
    let committedAtDelivery: unknown;
    const log = await runAdmittedScheduledTask(db!.getTaskById(id)!, {
      queue: {} as any,
      agentPool: { dispatchScheduledAgent: async () => ({ status: "error", result: null, error: signature }) } as any,
      sendMessage: async (jid, text, options) => {
        committedAtDelivery = db!.getDb().query("SELECT status FROM task_run_logs WHERE task_id=?").get(id);
        sentMessages.push({ jid, text, notifyOnComplete: options?.notifyOnComplete });
        if (kind === "internal") throw new Error("Synthetic delivery failure");
      },
      sendNudge: async (text) => { sentNudges.push(text); },
    });
    expect(log).toMatchObject({ status: "error" });
    expect(committedAtDelivery).toEqual({ status: "error" });
    expect(sentMessages).toHaveLength(1);
    expect(sentMessages[0]).toMatchObject({ jid: "web:failure-test", notifyOnComplete: notify });
    expect(sentMessages[0].text).toContain(`Scheduled task failed: ${id}`);
    expect(sentMessages[0].text).toContain(signature);
    if (kind === "shell") {
      expect(sentMessages[0].text).toContain("diagnostic preview");
      expect(sentMessages[0].text).toContain("truncated; see run history");
      expect(sentMessages[0].text).not.toContain("\uFFFD");
      expect(sentMessages[0].text.length).toBeLessThan(3500);
    }
    expect(sentNudges).toEqual(kind === "agent" ? [sentMessages[0].text] : []);
    expect(db!.getTaskRunLogs(id)).toHaveLength(1);
  });
}
