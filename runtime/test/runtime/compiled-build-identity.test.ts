import { describe, expect, test } from "bun:test";
import { isCompiledCore } from "../../src/runtime/compiled-build-identity.js";

const identity = {
  version: "4.1.0",
  sdkVersion: "1.10.0",
  codexSha256: "a".repeat(64),
  erasureSha256: "b".repeat(64),
} as const;

describe("compiled build detection", () => {
  test("recognises the Unix Bun filesystem", () => {
    expect(isCompiledCore("file:///$bunfs/root/runtime/src/index.ts", undefined)).toBe(true);
  });

  test("recognises a Windows executable through its embedded identity", () => {
    expect(isCompiledCore("file:///D:/a/piclaw/piclaw/runtime/src/index.ts", identity)).toBe(true);
  });

  test("does not classify a source checkout with no embedded identity", () => {
    expect(isCompiledCore("file:///workspace/piclaw/runtime/src/index.ts", undefined)).toBe(false);
  });
});
