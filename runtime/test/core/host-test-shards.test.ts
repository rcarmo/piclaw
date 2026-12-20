import { expect, test } from "bun:test";
import { hostTestFiles, partitionHostTests } from "../../scripts/host-test-shards.js";

test("host shard inventory preserves the serial suite's selection and avoids double-running files", () => {
  const files = hostTestFiles([
    "runtime/test/z.test.ts", "runtime/test/z.test.ts", "runtime/web/src/a.test.tsx",
    "runtime/durable-engine/qualification/b.test.ts", "runtime/test/channels/web/web-build.test.ts",
    "runtime/test/x.optional.test.ts", "runtime/test/scripts/tools.test.ts", "runtime/test/features/a.test.ts",
    "tests/e2e/a.spec.ts", "runtime/test/fixture.ts", "runtime/test/a file with spaces.test.ts",
  ]);
  expect(files).toEqual([
    "durable-engine/qualification/b.test.ts", "test/a file with spaces.test.ts", "test/z.test.ts", "web/src/a.test.tsx",
  ]);
  const shards = partitionHostTests(files, 2);
  expect(shards.map(paths => paths.length)).toEqual([2, 2]);
  expect(shards.flat().sort()).toEqual(files);
  expect(() => partitionHostTests([], 2)).toThrow("Missing host tests");
});
