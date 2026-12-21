# Install from the GitHub repository

The Bun repository install is for development and tagged-source workflows. [Docker](../README.md#quick-start-with-docker) is the recommended deployment; [AOT releases](getting-started.md#aot-releases) provide Docker-free server executables.

Use the Bun version pinned in [BUN_VERSION](../BUN_VERSION) for a source checkout (1.5.0 for this revision). Bun 1.3 cannot read its version 2 lockfile. Check the chosen release's requirements before installing or downgrading Bun.

Install from a tagged checkout with Bun. Replace `vX.Y.Z` below with an existing tag from [GitHub Releases](https://github.com/rcarmo/piclaw/releases):

```bash
RELEASE=vX.Y.Z
git clone --depth 1 --branch "$RELEASE" https://github.com/rcarmo/piclaw.git
cd piclaw
bun install --production --frozen-lockfile
bun runtime/src/index.ts --version
```

Use the checkout as the install root. A direct `bun add -g github:…` does not apply PiClaw’s dependency overrides or its SDK and A2UI patches. Use a portable release or Docker if you want packaged launchers.

Pin a tag for repeatable installs; `main` may contain packaging or dependency changes between releases. Linux and macOS are the primary targets for this experimental path. It can run on Windows, but Windows deployment is unsupported.

## What happens at install time

The package exposes `piclaw`, `pi` and `imgcat`, alongside built web assets, core viewers, skills and SDK-owned outbound MCP. PiClaw, Durable and `pi` share the pinned Earendil install. Bun applies the session-erasure and Codex SSE patches at the install root. There is no separate install under `runtime/durable-engine`.

The `pi` launcher uses the modular CLI from `@earendil-works/pi-coding-agent` so it uses the same installed provider code as PiClaw. It preserves arguments, terminal streams, signals, the working directory and Pi’s normal configuration paths. Node is not required. Check the version with `bun runtime/scripts/pi-cli.ts --version`.

When upgrading an older source checkout, use a fresh checkout for the new package. A stale `runtime/durable-engine/node_modules` can shadow the shared SDK; startup rejects it. Keep the existing workspace and its data separate from the install directory.

Draw.io, the Office backend and Windows desktop automation are [optional add-ons](settings-and-addons.md); the core installer does not install them. npm installation parity is outside this experimental path's scope.

## Start the workspace

```bash
bun runtime/src/index.ts --workspace "$HOME/piclaw-workspace" --host 127.0.0.1 --port 8080
```

This example uses a Unix shell. For Windows and for authentication, provider setup, persistent files and service management, follow [getting started](getting-started.md#start-a-native-workspace). Keep the loopback binding until remote access is secured.

The first start seeds missing workspace files from `skel/`, including `AGENTS.md`, `.pi/skills/`, notes and configuration examples. [Dream bootstrap and recovery](dream-memory.md#startup-bootstrap-and-recovery) also apply to direct installs. [MCP configuration](mcp.md) imports existing shared/Pi configuration once, then uses the native connection controls in Settings and reference-only SQLite metadata; no `mcp-cli` installation is required.

## Access modes and upgrades

Only single-user mode is supported for Docker and native installation. See [Access modes](access-modes.md); preserve database, configuration, session files and key material in backups.

Pi Durable 1.8.0 advances the SDK SQLite ledger to version 3 when opened. Before deploying, stop the owner and establish a complete matching checkpoint. Do not try an older binary against the migrated database. See [the SQLite ledger migration](development/pi-1.8.0-qualification.md#sqlite-compatibility) and [1.10.0 document compatibility](development/pi-1.10.0-qualification.md#existing-stores).

### Activate a staged Linux package directory

For a Linux service that installs PiClaw as a package directory, stop the service and hold its deployment lock before exchanging the staged and live directories. Both must exist on the same filesystem. Run `scripts/exchange-installed-package.sh STAGE LIVE EXPECTED_VERSION` with permission to rename both directories. This requires a GNU `mv` that supports `--exchange`, a filesystem that supports atomic directory exchange, and `jq`.

The helper treats both arguments as exact paths. On success, the previous package is available at `STAGE`. If the new live version cannot be verified, the helper attempts the same exchange in reverse. Check the live version before starting the service after any failed activation. Do not retry a failed activation on every service start.

## Post-install: update AGENTS.md

The seeded `AGENTS.md` describes a Debian container. On any native installation, update:

- OS and architecture;
- installed command-line tools and package manager;
- process management and restart instructions, including whether a service manager restarts the process after `exit_process`;
- the workspace path selected with `--workspace`.

## Rebuild from source

Run build, pack and install commands from the repository root; `runtime/` is the packaged implementation subtree, not a separate package. See [repository/runtime placement rules](archive/repo-runtime-boundaries-2026-03-28.md).

For a development rebuild:

```bash
bun install              # includes development dependencies
make build-piclaw        # rebuild vendor bundles, web app and TypeScript
```

See [development](development.md) for tests and build targets.

### Built-in Bun tooling pilot

`bun run check:bun:changed` runs Bun's linter and formatter check against changes from the default branch. The lint step checks for unhandled promises, including unawaited `bun:test` assertions. Run `bun run lint:bun:changed` or `bun run format:bun:changed` separately if needed. Do not format generated bundles or vendored sources.

`bun run check:bun:incremental` checks the runtime and Classic TypeScript projects and reuses local Bun check results. The ignored `*.bun-check.tsbuildinfo` files are local caches; do not copy them across checkouts or into CI. Bun uses TypeScript 7.1 rules, so compare new diagnostics with `bun run typecheck`.

`bun run check:bun-tools` keeps the two-file MCP Apps smoke check in Linux and macOS CI. `bun run lint` still uses Oxlint. The existing `tsc` checks and SDK declaration parity tests remain required.

The runtime and both Bun declaration packages are pinned to 1.5.0. Keep the declarations and lockfile aligned when changing the runtime pin.
