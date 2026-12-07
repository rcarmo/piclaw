#!/usr/bin/env bun

const BLOCKED_PREFIXES = ["coverage/", "test/", "dist/", "runtime/generated/"];
const BLOCKED_EXACT = new Set(["runtime/src/session-archive.ts","runtime/src/agent-pool/session-persistence.ts","runtime/src/agent-pool/session-node-modules-link.ts","runtime/src/agent-pool/retired-provider-selection.ts","coverage/lcov.info", "runtime/generated/coverage/lcov.info", "runtime/scripts/retire-historical-accounts.ts", "runtime/scripts/lib/historical-account-copies.ts", "runtime/scripts/lib/historical-account-retirement.ts", "runtime/scripts/lib/historical-account-schema.json", "runtime/src/agent-pool/session.ts", "runtime/scripts/benchmark-cold-session.ts", "runtime/src/agent-pool/sqlite-session-store.ts", "runtime/scripts/lib/sqlite-session-archive.ts", "runtime/scripts/import-jsonl-sessions.ts", "runtime/scripts/benchmark-sqlite-session-layouts.ts", "runtime/src/agent-pool/session-manager.ts", "runtime/src/agent-pool/branch-seeding.ts", "runtime/src/agent-pool/adopted-session-import.ts", "runtime/src/agent-pool/session-file-persistence.ts", "runtime/src/db/migration-input-holds.ts", "runtime/src/db/owned-forks.ts"]);
export const REQUIRED_PACK_ENTRIES = [
  "scripts/install-durable-engine.ts",
  "patches/@a2ui%2Fweb_core@0.15.0.patch",
  "runtime/src/runtime/durable-engine-dependencies.ts",
  "runtime/durable-engine/package.json",
  "runtime/durable-engine/bun.lock",
  "runtime/durable-engine/patches/pi-durable@1.8.0.piclaw-session-erase.patch",
  "runtime/durable-engine/patches/pi-ai@1.8.0.direct-utf8-sse.patch",
  "runtime/src/runtime/codex-sse-loader.ts",
  "runtime/src/runtime/codex-sse-json-bytes.js",
  "runtime/src/runtime/codex-sse-sdk-LICENSE.txt",
  "runtime/durable-engine/src/default-application-runtime.ts",
  "runtime/durable-engine/src/legacy-import-schema.ts",
  "runtime/scripts/pi-cli.ts",
  "runtime/src/session-import/source.ts",
  "runtime/durable-engine/src/session-history-import.ts",
  "runtime/durable-engine/src/session-history-import-record.ts",
  "runtime/src/durable-legacy-sdk.ts",
  "runtime/src/dream.ts",
  "runtime/src/agent-memory/daily-notes.ts",
  "runtime/src/agent-memory/dream-prompt.ts",
  "runtime/src/agent-memory/refresh.ts",
  "runtime/src/extensions/dream-maintenance.ts",
  "runtime/src/extensions/workspace-memory-bootstrap.ts",
  "runtime/docs/dream-memory.md",
  "runtime/skills/integrations/cdp-browser-vnc-setup/SKILL.md",
  "runtime/skills/integrations/cdp-browser-vnc-setup/check.ts",
  "runtime/scripts/managed-cdp-browser-vnc-smoke.ts",
  "runtime/scripts/vendor-xterm.ts",
  "runtime/vendor-manifests/xterm.json",
  "runtime/web/static/common/js/vendor/xterm/xterm.meta.json",
  "skel/AGENTS.md",
  "skel/.mcp.json.example",
  "skel/.piclaw/README.md",
  "skel/.piclaw/config.json.example",
  "skel/notes/index.md",
  "skel/notes/memory/README.md",
  "skel/notes/daily/.gitkeep",
  "skel/notes/memory/days/.gitkeep",
  "skel/.pi/skills/situate-daily-notes/SKILL.md",
  "skel/.pi/skills/situate-daily-notes/situate.ts",
  "skel/.pi/skills/situate-daily-notes/daily-notes.ts",
  "skel/.pi/skills/situate-daily-notes/chat-session-scope.ts",
  "skel/.pi/skills/situate-daily-notes/agent-memory-sidecar.ts",
  "skel/.pi/skills/timeline-cleanup/SKILL.md",
  "skel/.pi/skills/timeline-cleanup/cleanup.ts",
  "skel/.pi/skills/timeline-cleanup/chat-session-scope.ts",
  "skel/scripts/daily-notes.ts",
  "skel/scripts/lib/chat-session-scope.ts",
  "skel/scripts/lib/agent-memory-sidecar.ts",
] as const;

export function extractPackedFiles(output: string): string[] {
  const files: string[] = [];
  for (const line of output.split(/\r?\n/)) {
    const match = line.match(/^packed\s+\S+\s+(.+)$/);
    if (!match) continue;
    files.push(match[1].trim());
  }
  return files;
}

export function findBlockedPackEntries(files: string[]): string[] {
  return files.filter((file) => {
    if (BLOCKED_EXACT.has(file)) return true;
    return BLOCKED_PREFIXES.some((prefix) => file.startsWith(prefix));
  });
}

export function findMissingRequiredPackEntries(files: string[]): string[] {
  const fileSet = new Set(files);
  return REQUIRED_PACK_ENTRIES.filter((file) => !fileSet.has(file));
}

export function runPackHygieneCheck(cwd = process.cwd()): { ok: boolean; blocked: string[]; missingRequired: string[]; files: string[]; error?: string } {
  const proc = Bun.spawnSync(["bun", "pm", "pack", "--dry-run"], {
    cwd,
    stdout: "pipe",
    stderr: "pipe",
  });

  const stdout = proc.stdout.toString();
  const stderr = proc.stderr.toString();
  if (proc.exitCode !== 0) {
    return {
      ok: false,
      blocked: [],
      missingRequired: [],
      files: [],
      error: stderr || stdout || `pack failed with code ${proc.exitCode}`,
    };
  }

  const files = extractPackedFiles(stdout);
  const blocked = findBlockedPackEntries(files);
  const missingRequired = findMissingRequiredPackEntries(files);
  return { ok: blocked.length === 0 && missingRequired.length === 0, blocked, missingRequired, files };
}

if (import.meta.main) {
  const result = runPackHygieneCheck();
  if (!result.ok) {
    if (result.error) {
      console.error(`[pack-hygiene] ${result.error}`);
    } else {
      if (result.blocked.length > 0) {
        console.error("[pack-hygiene] blocked entries found in package tarball:");
        for (const file of result.blocked) {
          console.error(` - ${file}`);
        }
      }
      if (result.missingRequired.length > 0) {
        console.error("[pack-hygiene] required runtime entries missing from package tarball:");
        for (const file of result.missingRequired) {
          console.error(` - ${file}`);
        }
      }
    }
    process.exit(1);
  }

  console.log(`[pack-hygiene] ok (${result.files.length} files checked)`);
}
