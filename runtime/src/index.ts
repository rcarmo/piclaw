#!/usr/bin/env bun
/**
 * index.ts – Application entry point.
 *
 * Checks for CLI sub-commands (keychain, --help, --version) first.
 * If none match, starts the full runtime (database, channels, agent pool,
 * IPC watcher, task scheduler, and web server).
 */

import { handleCliOptions } from "./cli.js";
import { syncUpstreamAgentDirEnv } from "./core/agent-dir.js";
import { compiledBuildIdentity, isCompiledCore } from "./runtime/compiled-build-identity.js";
import { assertCompiledCompanion } from "./runtime/compiled-companion.js";
import { createLogger } from "./utils/logger.js";

const log = createLogger("piclaw");

// Only fixed internal entrypoints may dispatch before server startup.
const [mode, ...workerArgs] = process.argv.slice(2);
if (isCompiledCore() && (mode === "--internal-workspace-index" || mode === "--internal-watchdog")) {
  try {
    compiledBuildIdentity();
    if (mode === "--internal-workspace-index") {
      const { runWorkspaceIndexProcessFromArgs } = await import("./workspace-index-process.js");
      await runWorkspaceIndexProcessFromArgs(workerArgs, true);
    } else {
      const { runProgressWatchdogMonitorFromArgs } = await import("./runtime/progress-watchdog-monitor.js");
      await runProgressWatchdogMonitorFromArgs(workerArgs, process.ppid);
    }
  } catch (error) {
    log.error("Internal worker failed", { operation: "piclaw.worker", mode, err: error });
    process.exitCode = 1;
  }
  process.exit(process.exitCode ?? 0);
}

try {
  if (isCompiledCore() && mode === "--verify-compiled-install") {
    // Check the adjacent native binding without opening a profile or store.
    if (workerArgs.length) throw Error('--verify-compiled-install takes no arguments');
    assertCompiledCompanion();
    await import("sharp");
    process.exit(0);
  }
  const handled = await handleCliOptions();
  if (handled) process.exit(process.exitCode ?? 0);

  assertCompiledCompanion();
  syncUpstreamAgentDirEnv();
  const { main } = await import("./runtime.js");
  await main();
} catch (error) {
  log.error("Fatal runtime error", {
    operation: "piclaw.main",
    err: error,
  });
  process.exit(1);
}
