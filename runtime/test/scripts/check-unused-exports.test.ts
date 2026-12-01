import { describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  collectExactNamedImportEvidence,
  findUnexpectedUnusedExports,
  findUnresolvedUnusedExports,
  getAllowedUnusedExportReason,
  normalizeUnusedExportEntry,
  parseUnusedExports,
  resolveExplicitRelativeHostPath,
  resolveTrackedHostImport,
} from "../../scripts/check-unused-exports.ts";

describe("check-unused-exports", () => {
  test("parseUnusedExports filters used-in-module noise", () => {
    const output = [
      "src/a.ts:10 - one",
      "src/b.ts:20 - two (used in module)",
      "",
      "src/c.ts:30 - three",
    ].join("\n");

    expect(parseUnusedExports(output)).toEqual(["src/a.ts:10 - one", "src/c.ts:30 - three"]);
  });

  test("normalizeUnusedExportEntry strips line numbers for stable comparisons", () => {
    expect(normalizeUnusedExportEntry("src/db.ts:88 - hasAgentRepliesAfter")).toBe(
      "src/db.ts - hasAgentRepliesAfter"
    );
  });

  test("findUnexpectedUnusedExports returns only non-allowlisted entries", () => {
    const entries = [
      "src/db/messages.ts:351 - getThinkingContent",
      "src/runtime/progress-watchdog.ts:126 - setProgressWatchdogTimeoutForTests",
      "src/something.ts:1 - badExport",
    ];

    expect(findUnexpectedUnusedExports(entries)).toEqual(["src/something.ts:1 - badExport"]);
  });

  test("host SDK exports retain a closed cross-project boundary, not an entire-file exemption", () => {
    expect(getAllowedUnusedExportReason("src/durable-legacy-sdk.ts:5 - DefaultResourceLoader")).toContain("native engine");
    expect(findUnexpectedUnusedExports(["src/durable-legacy-sdk.ts:99 - unusedFutureExport"])).toEqual(["src/durable-legacy-sdk.ts:99 - unusedFutureExport"]);
  });

  test("historical decoder retention is a closed data-only surface, not a legacy execution exemption", () => {
    expect(getAllowedUnusedExportReason("src/extensions/smart-compaction/remote-compaction.ts:164 - getLatestRemoteCompactionDetails")).toContain("data-only");
    expect(getAllowedUnusedExportReason("src/extensions/smart-compaction/remote-compaction.ts:171 - extractRemoteCompactionReadableCheckpoint")).toContain("data-only");
    expect(findUnexpectedUnusedExports(["src/extensions/smart-compaction/remote-compaction.ts:999 - attemptRemoteCompaction"])).toEqual(["src/extensions/smart-compaction/remote-compaction.ts:999 - attemptRemoteCompaction"]);
  });

  test("allowlist is line-number independent and records a reason", () => {
    expect(getAllowedUnusedExportReason("src/runtime/progress-watchdog.ts:126 - setProgressWatchdogTimeoutForTests")).toContain("test");
    expect(getAllowedUnusedExportReason("src/runtime/progress-watchdog.ts:999 - setProgressWatchdogTimeoutForTests")).toContain("test");
    expect(getAllowedUnusedExportReason("src/extensions/smart-compaction.ts:999 - buildTrimmedCompactionRetryPrompt")).toBeUndefined();
    expect(findUnexpectedUnusedExports(["src/extensions/smart-compaction.ts:999 - buildTrimmedCompactionRetryPrompt"])).toEqual(["src/extensions/smart-compaction.ts:999 - buildTrimmedCompactionRetryPrompt"]);
  });

  test("scoped syntax evidence includes aliased and type-only named imports", () => {
    const hostExports = new Map([
      ["runtime/src/example.ts", new Map([
        ["originalName", "src/example.ts - originalName"],
        ["ExampleType", "src/example.ts - ExampleType"],
        ["InlineType", "src/example.ts - InlineType"],
      ])],
    ]);
    const source = [
      'import { originalName as localName } from "../../src/example.js";',
      'import type { ExampleType } from "../../src/example";',
      'import { type InlineType } from "../../src/example.ts";',
    ].join("\n");

    expect([...collectExactNamedImportEvidence(source, "runtime/test/scripts/example.test.ts", hostExports)].sort()).toEqual([
      "src/example.ts - ExampleType",
      "src/example.ts - InlineType",
      "src/example.ts - originalName",
    ]);
  });

  test("scoped syntax evidence rejects non-import, same-basename, and namespace false positives", () => {
    const hostExports = new Map([
      ["runtime/src/example.ts", new Map([
        ["Commented", "src/example.ts - Commented"],
        ["InString", "src/example.ts - InString"],
        ["SameBasename", "src/example.ts - SameBasename"],
        ["NamespaceOnly", "src/example.ts - NamespaceOnly"],
      ])],
    ]);
    const source = [
      '// import { Commented } from "../../src/example.js";',
      'const text = `import { InString } from "../../src/example.js"`;',
      'import { SameBasename } from "./example.js";',
      'import * as namespace from "../../src/example.js";',
    ].join("\n");

    expect([...collectExactNamedImportEvidence(source, "runtime/test/scripts/example.test.ts", hostExports)]).toEqual([]);
    expect(resolveExplicitRelativeHostPath("runtime/test/scripts/example.test.ts", "piclaw/example")).toBeUndefined();
  });

  test("parser recovery does not turn a malformed file into evidence", () => {
    const hostExports = new Map([["runtime/src/example.ts", new Map([["retained", "src/example.ts - retained"]])]]);
    expect([...collectExactNamedImportEvidence(
      'import { retained } from "../../src/example.js";\nconst =', "runtime/test/scripts/example.test.ts", hostExports,
    )]).toEqual([]);
  });

  test("the actual resolver must pick the exact tracked TypeScript target", () => {
    const root = mkdtempSync(join(tmpdir(), "unused-exports-resolution-"));
    const from = "runtime/test/scripts/example.test.ts", to = "runtime/src/example.ts";
    try {
      mkdirSync(join(root, "runtime/src"), { recursive: true });
      mkdirSync(join(root, "runtime/test/scripts"), { recursive: true });
      const tracked = (path: string) => path === to;
      expect(resolveTrackedHostImport(root, from, "../../src/example.js", tracked)).toBeUndefined();
      writeFileSync(join(root, to), "export const example = 1;");
      expect(resolveTrackedHostImport(root, from, "../../src/example.js", tracked)).toBe(to);
      expect(resolveTrackedHostImport(root, from, "../../src/example.js", () => false)).toBeUndefined();
      writeFileSync(join(root, "runtime/src/example.js"), "export const example = 2;");
      expect(resolveTrackedHostImport(root, from, "../../src/example.js", tracked)).toBeUndefined();
    } finally { rmSync(root, { recursive: true, force: true }); }
  });

  test("only exact scoped evidence is dismissed", () => {
    const entries = [
      "src/example.ts:10 - provenConsumer",
      "src/example.ts:20 - unresolvedConsumer",
    ];

    expect(findUnresolvedUnusedExports(entries, new Set(["src/example.ts - provenConsumer"]))).toEqual([
      "src/example.ts:20 - unresolvedConsumer",
    ]);
  });
});
