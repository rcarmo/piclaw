#!/usr/bin/env bash
# supervisor/run-piclaw.sh – Wrapper script that launches piclaw under supervisord.
#
# Sets up the operator and AOT binary paths, sources .bashrc for env vars, and
# execs the Piclaw binary. Used as the command in supervisor/conf.d/piclaw.conf.
set -euo pipefail

export HOME="/home/agent"
export TMPDIR="${TMPDIR:-/tmp}"
export PATH="/home/linuxbrew/.linuxbrew/bin:/usr/local/bin:$PATH"

# Ensure login environment matches interactive shell
if [ -f "$HOME/.bashrc" ]; then
  # shellcheck source=/dev/null
  source "$HOME/.bashrc" >/dev/null 2>&1 || true
fi

if [ -f "/workspace/.env.sh" ]; then
  # shellcheck source=/dev/null
  source "/workspace/.env.sh" >/dev/null 2>&1 || true
fi

if [ "${PICLAW_AUTOSTART:-1}" != "1" ]; then
  echo "[run-piclaw] PICLAW_AUTOSTART=0; supervisor service is idle."
  tail -f /dev/null &
  IDLE_CHILD_PID=$!
  trap 'kill "$IDLE_CHILD_PID" 2>/dev/null || true; wait "$IDLE_CHILD_PID" 2>/dev/null || true; exit 0' TERM INT
  wait "$IDLE_CHILD_PID"
  exit 0
fi

PORT="${PICLAW_WEB_PORT:-8080}"
WORKDIR="${PICLAW_WORKSPACE:-/workspace}"
PICLAW_BIN="${PICLAW_BIN:-$(command -v piclaw 2>/dev/null || echo /usr/local/bin/piclaw)}"

if [ ! -x "$PICLAW_BIN" ]; then
  echo "[run-piclaw] Unable to find piclaw binary at $PICLAW_BIN" >&2
  exit 1
fi

cd "$WORKDIR" 2>/dev/null || cd "$HOME"
echo "[run-piclaw] Starting piclaw from ${PICLAW_BIN} (port ${PORT}) in $(pwd)"
exec "$PICLAW_BIN" --port "$PORT"
