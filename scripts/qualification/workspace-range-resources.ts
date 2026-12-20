import { closeSync, openSync, readFileSync, readSync, truncateSync, writeFileSync } from "node:fs";
import { monitorEventLoopDelay } from "node:perf_hooks";
import { join } from "node:path";
import { getActiveTestFilesystemIsolationRoot } from "../../runtime/scripts/test-filesystem-isolation.js";

if (process.platform !== "linux" || !getActiveTestFilesystemIsolationRoot()) throw Error("Run on hosted Linux through test:local");
const mib = 1024 * 1024;
const cases = ["buffered", "file-backed"] as const;
const rangeMiB = [8, 64];
const concurrency = 4;

if (Bun.argv[2] === "--child") {
  const { handleWorkspaceRaw } = await import("../../runtime/src/channels/web/handlers/workspace.js");
  const { WORKSPACE_DIR } = await import("../../runtime/src/core/config.js");
  const kind = Bun.argv[3];
  const bytes = Number(Bun.argv[4]) * mib;
  if (!cases.some(value => value === kind) || !rangeMiB.includes(bytes / mib)) throw Error("Bad paired range fixture");
  const fixture = join(WORKSPACE_DIR, `large-${kind}-${bytes}.bin`);
  writeFileSync(fixture, Buffer.alloc(4096, 73));
  truncateSync(fixture, 96 * mib);
  const loop = monitorEventLoopDelay({ resolution: 2 });
  const service = Bun.serve({ hostname: "127.0.0.1", port: 0, fetch(request) {
    if (kind === "file-backed") return handleWorkspaceRaw(request);
    // Baseline: reproduce the previous GET handler's synchronous read/copy path.
    const buffer = new Uint8Array(bytes);
    const fd = openSync(fixture, "r");
    try {
      if (readSync(fd, buffer, 0, bytes, 0) !== bytes) throw Error("Short fixture read");
    } finally { closeSync(fd); }
    return new Response(new Blob([Uint8Array.from(buffer)]), { status: 206, headers: { "Content-Range": `bytes 0-${bytes - 1}/${96 * mib}`, "Content-Length": String(bytes) } });
  } });
  const hwm = () => Number(/^VmHWM:\s+(\d+)/m.exec(readFileSync("/proc/self/status", "utf8"))?.[1]);
  try {
    const hwmBeforeKiB = hwm();
    loop.enable();
    await Bun.sleep(16);
    const started = performance.now();
    await Promise.all(Array.from({ length: concurrency }, async () => {
      const response = await fetch(new URL(`/workspace/raw?path=${encodeURIComponent(fixture.split("/").at(-1)!)}`, service.url),
        { headers: { Range: `bytes=0-${bytes - 1}` }, signal: AbortSignal.timeout(10_000) });
      if (response.status !== 206 || response.headers.get("content-range") !== `bytes 0-${bytes - 1}/${96 * mib}` || !response.body) throw Error("Unexpected range response");
      let consumed = 0;
      for await (const chunk of response.body) {
        if (consumed === 0 && chunk[0] !== 73) throw Error("Unexpected fixture prefix");
        consumed += chunk.length;
      }
      if (consumed !== bytes) throw Error("Wrong received range size");
    }));
    await Bun.sleep(8);
    const peakRssKiB = hwm();
    if (!Number.isFinite(peakRssKiB) || !Number.isFinite(hwmBeforeKiB)) throw Error("Missing peak RSS");
    console.log(JSON.stringify({ kind, rangeMiB: bytes / mib, concurrency, peakRssKiB, hwmBeforeKiB, peakGrowthKiB: peakRssKiB - hwmBeforeKiB, eventLoopMaxMs: loop.max / 1e6, elapsedMs: performance.now() - started }));
  } finally { loop.disable(); service.stop(true); }
} else {
  const results: Array<{ kind: string; rangeMiB: number; peakGrowthKiB: number }> = [];
  for (let pair = 0; pair < 3; pair++) for (const size of rangeMiB) for (const kind of pair % 2 ? [...cases].reverse() : cases) {
    const result = Bun.spawnSync([process.execPath, import.meta.path, "--child", kind, String(size)], { stdout: "pipe", stderr: "inherit" });
    if (!result.success) throw Error(`Range resource probe failed: ${kind} ${size} MiB`);
    const json = result.stdout.toString().trim().split("\n").at(-1)!;
    const row = JSON.parse(json);
    results.push(row);
    console.log(JSON.stringify({ pair: pair + 1, ...row }));
  }
  const median = (kind: string, range: number) => results.filter(row => row.kind === kind && row.rangeMiB === range).map(row => row.peakGrowthKiB).sort((a, b) => a - b)[1]!;
  if (median("file-backed", 64) >= median("buffered", 64) || median("file-backed", 64) - median("file-backed", 8) >= 56 * 1024) {
    throw Error("File-backed responses did not remove the whole-range RSS growth");
  }
}
