#!/usr/bin/env bash
# Verify a packaged checkout can be installed into an isolated global prefix.
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
TMP_ROOT="$(mktemp -d)"
trap 'rm -rf "$TMP_ROOT"' EXIT

GLOBAL_DIR="$TMP_ROOT/global"
GLOBAL_BIN="$TMP_ROOT/bin"
CACHE_DIR="$TMP_ROOT/cache"
HOME_DIR="$TMP_ROOT/home"

mkdir -p "$GLOBAL_DIR" "$GLOBAL_BIN" "$CACHE_DIR" "$HOME_DIR" "$TMP_ROOT/pack"

export HOME="$HOME_DIR"
export PICLAW_WORKSPACE="$TMP_ROOT/workspace"
export PICLAW_STORE="$TMP_ROOT/store"
export PICLAW_DATA="$TMP_ROOT/data"
export PICLAW_PI_AGENT_DIR="$HOME_DIR/.pi/agent"
export PI_CODING_AGENT_DIR="$PICLAW_PI_AGENT_DIR"
unset PICLAW_RUNTIME_ROOT PICLAW_KEYCHAIN_KEY PICLAW_KEYCHAIN_KEY_FILE
mkdir -p "$PICLAW_WORKSPACE" "$PICLAW_STORE" "$PICLAW_DATA" "$PICLAW_PI_AGENT_DIR"
export BUN_INSTALL="$TMP_ROOT/bun"
export BUN_INSTALL_GLOBAL_DIR="$GLOBAL_DIR"
export BUN_INSTALL_BIN="$GLOBAL_BIN"
export BUN_INSTALL_CACHE_DIR="$CACHE_DIR"

# Bun applies overrides and patches only at the install root, not in a Git dependency.
cd "$ROOT_DIR"
bun pm pack --quiet --destination "$TMP_ROOT/pack"
SOURCE_TGZ="$TMP_ROOT/pack/piclaw-$(jq -er .version package.json).tgz"
INSTALL_TGZ="$TMP_ROOT/piclaw.tgz"
bun run scripts/prepare-local-install.ts "$SOURCE_TGZ" "$TMP_ROOT/stage" "$INSTALL_TGZ" \
  "$TMP_ROOT/patches" "$GLOBAL_DIR/package.json" "$(jq -er '.dependencies["@earendil-works/pi-coding-agent"]' package.json)"
cp -R "$TMP_ROOT/patches"/. "$GLOBAL_DIR"/
# Install once at the staged root so Bun applies the SDK patches.
bun add -g --no-cache --trust "$INSTALL_TGZ"

test -e "$GLOBAL_BIN/piclaw"
test -f "$GLOBAL_DIR/node_modules/piclaw/package.json"
jq -e 'has("patchedDependencies") | not' "$GLOBAL_DIR/node_modules/piclaw/package.json" >/dev/null
"$GLOBAL_BIN/piclaw" --help >/dev/null

test -e "$GLOBAL_BIN/pi"
bun -e 'const fs = require("node:fs"); if (fs.realpathSync(process.argv[1]) !== fs.realpathSync(process.argv[2])) throw Error("Pi did not link to Piclaw’s Bun launcher");' \
  "$GLOBAL_BIN/pi" "$GLOBAL_DIR/node_modules/piclaw/runtime/scripts/pi-cli.ts"
mkdir -p "$TMP_ROOT/node-guard"
printf '#!/bin/sh\necho NODE_MUST_NOT_RUN >&2\nexit 91\n' > "$TMP_ROOT/node-guard/node"
chmod 755 "$TMP_ROOT/node-guard/node"
export PATH="$TMP_ROOT/node-guard:$PATH"
EXPECTED_PI_VERSION="$(jq -r '.dependencies["@earendil-works/pi-coding-agent"]' "$GLOBAL_DIR/node_modules/piclaw/package.json")"
test "$("$GLOBAL_BIN/pi" --version)" = "$EXPECTED_PI_VERSION"
"$GLOBAL_BIN/pi" --help >/dev/null

# Resolve and exercise the real built-in provider from the installed graph.
# The fixture blocks ambient fetch and uses an inert credential and response.
(
  cd "$GLOBAL_DIR/node_modules/piclaw"
  test ! -d runtime/durable-engine/node_modules
  bun -e 'import { version } from "zod/package.json"; import { compileA2uiExpress } from "./runtime/src/channels/web/a2ui/express.ts"; if (version !== "4.6.7" || compileA2uiExpress("root = Text(\"Hello\")", "smoke").length !== 1) throw Error("A2UI/Zod package smoke failed");'
  bun "$ROOT_DIR/runtime/scripts/local-test-priority.ts" -- bun --no-env-file "$ROOT_DIR/runtime/test/agent-pool/fixtures/shared-sdk-codex-sse.ts" "$PWD"
  bun "$ROOT_DIR/runtime/scripts/local-test-priority.ts" -- bun --no-env-file "$ROOT_DIR/runtime/test/agent-pool/fixtures/installed-piclaw-startup.ts" "$GLOBAL_BIN/piclaw"
)

printf '%s\n' "[repo-install-smoke] Packaged global install, A2UI validation and Piclaw/Pi CLI help passed under Bun"
