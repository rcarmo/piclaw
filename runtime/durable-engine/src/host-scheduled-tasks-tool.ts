import type { Database } from "bun:sqlite";
import { defineTool, type ConversationId, type TaskId, type ToolExecutionResult } from "@earendil-works/pi-durable";
import { readAccessConfig } from "../../src/core/config-access.js";
import { captureHostDatabaseBinding } from "../../src/db/connection.js";
import { admitSqliteWrite } from "../../src/db/sqlite-async-admission.js";
import { executeScheduledTasks, ScheduleTaskSchema, ScheduledTaskToolSchema } from "../../src/extensions/scheduled-tasks.js";
import type { HostConversationRuntime } from "./host-runtime.js";

/** The S07 scheduler accepts chat-scoped work, not a caller-supplied owner or destination. */
export function createHostScheduledTaskTools(options: {
  root: Database;
  assertOwner(): void;
  runtime(): Pick<HostConversationRuntime, "captureToolSource" | "assertCapturedSourceCurrent">;
}) {
  const assertBinding = captureHostDatabaseBinding(options.root);
  async function execute(args: Parameters<typeof executeScheduledTasks>[0],
    api: { conversationId: ConversationId; taskId: TaskId; callId: string },
    signal?: AbortSignal): Promise<ToolExecutionResult> {
    const checkAccess = () => {
      options.assertOwner(); assertBinding(); signal?.throwIfAborted();
      if (readAccessConfig().mode !== "single-user") throw Error("Scheduling requires single-user authority");
    };
    checkAccess();
    const runtime = options.runtime();
    const captured = await runtime.captureToolSource(api.conversationId, api.taskId, api.callId);
    const primary = captured.inputs.find(input => input.sourceSeq === captured.operation.primarySourceSeq);
    const native = captured.native;
    const chat = captured.operation.chatJid;
    if (!primary || !native || captured.delegateModel || !chat ||
        captured.inputs.some(input => input.chatJid !== chat || input.branchId !== primary.branchId)) {
      throw Error("An accepted foreground session is required for scheduling");
    }
    const check = () => { checkAccess(); native.assertCurrent(); runtime.assertCapturedSourceCurrent(captured.inputs); };
    const action = args.action ?? "list";
    const run = () => executeScheduledTasks(args, chat);
    check();
    const result = action === "get" || action === "list"
      ? run()
      : await admitSqliteWrite(options.root, run, check, signal, undefined, assertBinding);
    return { output: result.content, details: JSON.parse(JSON.stringify(result.details)),
      ...(result.details.ok === false || result.details.found === false ? { isError: true } : {}) };
  }
  return [
    defineTool<typeof ScheduledTaskToolSchema>({
      name: "scheduled_tasks", description: "Create, list, inspect, pause, resume, mute/unmute push, or delete scheduled tasks in the current session.",
      parameters: ScheduledTaskToolSchema, callers: ["model"], replay: "unsafe", executionMode: "sequential",
      execute: (args, api, context) => execute(args, api, context.abortSignal),
    }),
    defineTool<typeof ScheduleTaskSchema>({
      name: "schedule_task", description: "Create a one-time, interval or cron task in the current session. Compatibility alias for scheduled_tasks create.",
      parameters: ScheduleTaskSchema, callers: ["model"], replay: "unsafe", executionMode: "sequential",
      execute: (args, api, context) => execute({ ...args, action: "create" }, api, context.abortSignal),
    }),
  ];
}
