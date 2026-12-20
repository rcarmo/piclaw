import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";

const ROOT = resolve(import.meta.dir, "../..");
const SHARD_COUNT = 2;

/** Match the serial host suite's paths and exclusions, with a stable ordering. */
export function hostTestFiles(trackedPaths: string[]): string[] {
  return [...new Set(trackedPaths)]
    .filter(path => path.startsWith("runtime/") && /\.(?:test|spec)\.[cm]?[jt]sx?$/.test(path))
    .map(path => path.slice("runtime/".length))
    .filter(path => !/(?:^|\/)(?:features|scripts)\//.test(path)
      && !path.endsWith(".optional.test.ts") && !path.endsWith("/channels/web/web-build.test.ts"))
    .sort();
}

export function partitionHostTests(files: string[], count: number): string[][] {
  if (!Number.isInteger(count) || count < 1 || files.length < count) throw Error("Missing host tests for shard partition");
  const shards: string[][] = Array.from({ length: count }, () => []);
  for (const [index, path] of files.entries()) shards[index % count]!.push(path);
  return shards;
}

async function run(): Promise<void> {
  // Developer and non-hosted invocation keeps the original unsharded runner.
  const runnerTemp = process.env.GITHUB_ACTIONS === "true" && process.platform === "linux" ? process.env.RUNNER_TEMP : undefined;
  if (!runnerTemp) {
    process.exitCode = await Bun.spawn([process.execPath, "run", "ci:fast:tests:serial"], { cwd: ROOT, stdout: "inherit", stderr: "inherit" }).exited;
    return;
  }
  const git = Bun.spawnSync(["git", "ls-files", "-z", "--", "runtime"], { cwd: ROOT, stderr: "inherit" });
  if (!git.success) throw Error("Could not enumerate the hosted host test files");
  const shards = partitionHostTests(hostTestFiles(git.stdout.toString().split("\0")), SHARD_COUNT);
  const temp = mkdtempSync(join(runnerTemp, "piclaw-host-test-lists-"));
  const reports = join(runnerTemp, "piclaw-host-junit");
  mkdirSync(reports, { recursive: true });
  try {
    const children = shards.map((files, index) => {
      const list = join(temp, `host-${index + 1}.txt`);
      writeFileSync(list, files.map(file => `./${file}\n`).join(""));
      console.log(`[host-tests] shard ${index + 1}/${shards.length}: ${files.length} files`);
      return Bun.spawn([process.execPath, "run", "test:local", "--cwd", "runtime", "--env", "PICLAW_DB_IN_MEMORY=1",
        "--copy-host-junit", `shard-${index + 1}.xml`, "--", "bun", "test", "--isolate", "--max-concurrency=1", "--files-from", list],
      { cwd: ROOT, stdout: "inherit", stderr: "inherit" });
    });
    const statuses = await Promise.all(children.map(child => child.exited));
    process.exitCode = statuses.find(status => status !== 0) ?? 0;
  } finally {
    rmSync(temp, { recursive: true, force: true });
  }
}

if (import.meta.main) await run();
