---
name: schedule
description: Schedule a task to run later or on a recurring basis. Prefer the scheduled_tasks tool; use the schedule_task compatibility alias or IPC fallback only if needed.
distribution: public
---

# Schedule a Task

Prefer the built-in scheduling tool.

## Preferred method

Use `scheduled_tasks` with `action: "create"`.

Example:

```text
scheduled_tasks({
  action: "create",
  schedule_type: "once",
  schedule_value: "2026-03-09T09:00:00Z",
  task_kind: "agent",
  prompt: "Post a reminder to review the deployment"
})
```

Compatibility note: `schedule_task(...)` is the older alias if the structured tool is unavailable.

## Key fields

- `schedule_type`: `once` | `cron` | `interval`
- `schedule_value`:
  - `once`: ISO timestamp (UTC recommended)
  - `cron`: cron expression
  - `interval`: milliseconds
- `timezone`: cron only. Pass `"UTC"` for a fixed UTC time or an IANA zone such as `"Europe/Lisbon"` for local time with daylight saving. If omitted, the current server zone is saved with the task.
- `task_kind`: `agent` or `shell`
- `prompt` for agent tasks
- `command` for shell tasks
- optional `cwd`, `timeout_sec`, `model`

## IPC fallback

On a single-user installation, operators can write an IPC JSON file to `$PICLAW_DATA/ipc/tasks/`:

```bash
cat > "$PICLAW_DATA/ipc/tasks/schedule_$(date +%s)_$$.json" <<EOF
{
  "type": "schedule_task",
  "chatJid": "$PICLAW_CHAT_JID",
  "task_kind": "agent",
  "prompt": "Describe what should happen when this task fires",
  "schedule_type": "once",
  "schedule_value": "2026-03-09T09:00:00Z"
}
EOF
```

For a shell task, keep the same envelope and change only the task-specific fields:

```json
{
  "task_kind": "shell",
  "command": "ls -la /workspace",
  "cwd": ".",
  "timeout_sec": 30,
  "schedule_type": "interval",
  "schedule_value": "3600000"
}
```

Cron IPC requests also accept `"timezone"`. An `update_task` request keeps the saved zone unless it explicitly sets a new one or switches away from cron.

## Verify it was scheduled

- Use `scheduled_tasks` with `action: "list"` to list tasks in this session.
- Use `action: "get"`, the task `id`, and `include_run_logs: true` to inspect the saved schedule, next run and recent history.
- Use `pause`, `resume`, `mute`, `unmute` or `delete` with the task ID. Muting suppresses push, not chat output or failure notices.

## Response requirements

After creating a schedule, respond with:

- task ID
- schedule type
- schedule value
- cron timezone, if applicable
- next run time, with its timezone

## Notes

- Shell tasks are pre-validated: no newlines, no destructive patterns, and `cwd` must stay inside `/workspace`.
- Ask which timezone the user means if the requested wall-clock time is ambiguous.

## Environment

- `PICLAW_DATA` — piclaw data directory (contains `ipc/`, `sessions/`)
- `PICLAW_CHAT_JID` — JID of the triggering chat
