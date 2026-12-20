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
    // Check packaged backends without opening a profile or store.
    if (workerArgs.length) throw Error('--verify-compiled-install takes no arguments');
    assertCompiledCompanion();
    const { runRasterCodec } = await import("./utils/raster-codec.js");
    const bytes = Buffer.from("R0lGODlhAQABAIAAAExpcf8AACH5BAUAAAAALAAAAAABAAEAAAICTAEAOw==", "base64");
    const result = await runRasterCodec({ action: "resize", bytes, input: "gif", format: "png", width: 1, height: 1, maxPixels: 4_000_000 });
    if (result.width !== 1 || result.height !== 1 || !result.bytes?.length) throw Error("Embedded raster codec verification failed");
    const avif = await runRasterCodec({ action: "resize", bytes, input: "gif", format: "avif", width: 8, height: 8, fit: "cover", maxPixels: 4_000_000 });
    if (!avif.bytes?.length) throw Error("Embedded AVIF encoding failed");
    const roundtrip = await runRasterCodec({ action: "resize", bytes: avif.bytes, input: "avif", format: "png", width: 8, height: 8, maxPixels: 4_000_000 });
    if (roundtrip.width !== 8 || roundtrip.height !== 8 || !roundtrip.bytes?.length) throw Error("Embedded AVIF decoding failed");
    const { renderSvgPng } = await import("./utils/svg-raster.js");
    const png = await renderSvgPng({ kind: "text", text: "Inter", size: 12, color: "#000000" });
    if (!png.length) throw Error("Embedded SVG and font verification failed");
    const multilingual = (text: string) => renderSvgPng({ kind: "text", text, size: 20, color: "#000000" });
    const first = await multilingual("漢字 العربية"), second = await multilingual("中文 الكلمات");
    if (Buffer.from(first).equals(Buffer.from(second))) throw Error("Embedded SVG fallback fonts did not distinguish words");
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
