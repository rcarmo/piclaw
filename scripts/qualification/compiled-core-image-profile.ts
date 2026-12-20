import assert from "node:assert/strict";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { getActiveTestFilesystemIsolationRoot } from "../../runtime/scripts/test-filesystem-isolation.js";

const isolation = getActiveTestFilesystemIsolationRoot();
const [installations, target] = Bun.argv.slice(2).map(value => resolve(value));
if (!isolation || process.platform !== "linux" || !installations || !target) throw Error("Run on hosted Linux through the isolated launcher");
const names = ["supported", "portable", "jit", "aot"];
const origin = "http://127.0.0.1:18149";
const ticksPerSecond = Number(Bun.spawnSync(["getconf", "CLK_TCK"]).stdout.toString());
assert.ok(Number.isInteger(ticksPerSecond) && ticksPerSecond > 0);
const variants = names.map(name => ({ name, binary: join(installations, name, "install/current/bin/piclaw") }));
const svg = '<svg xmlns="http://www.w3.org/2000/svg" width="128" height="64"><rect width="128" height="64" fill="navy"/><circle cx="64" cy="32" r="24" fill="orange"/></svg>';
const png = readFileSync(join(installations, "input/transparent.png"));
const fixtures = [
  { kind: "agent", type: "image/svg+xml", extension: "svg", bytes: svg, size: 96, purpose: "any" },
  { kind: "user", type: "image/png", extension: "png", bytes: png, size: 192, purpose: "maskable" },
];

function proc(pid: number) {
  const stat = readFileSync(`/proc/${pid}/stat`, "utf8").split(") ").at(-1)!.split(" ");
  const memory = readFileSync(`/proc/${pid}/status`, "utf8");
  const measure = (key: string) => Number(new RegExp(`^${key}:\\s+(\\d+)`, "m").exec(memory)?.[1]);
  const values = { cpuMs: (Number(stat[11]) + Number(stat[12])) * 1000 / ticksPerSecond, peakKiB: measure("VmHWM"), rssKiB: measure("VmRSS") };
  assert.ok(Object.values(values).every(Number.isFinite));
  return values;
}
function percentile(samples: number[], fraction: number) {
  return samples.toSorted((a, b) => a - b)[Math.ceil(samples.length * fraction) - 1]!;
}

for (let repeat = 0; repeat < 3; repeat++) {
  const order = repeat === 1 ? variants.toReversed() : variants;
  for (const { name, binary } of order) {
    assert.ok(existsSync(binary), name);
    const root = join(isolation, `image-profile-${repeat}-${name}`);
    const workspace = join(root, "workspace"), home = join(root, "home"), agent = join(home, "agent");
    const runtime = join(workspace, ".piclaw"), store = join(runtime, "store"), data = join(runtime, "data");
    const avatars = join(runtime, "avatars"), lock = join(store, "runtime.lock");
    mkdirSync(avatars, { recursive: true });
    mkdirSync(agent, { recursive: true });
    mkdirSync(join(workspace, ".pi/extensions"), { recursive: true });
    // Avoid starting automatic Dream work in either release. This comparison
    // measures image routes on otherwise idle, synthetic workspaces.
    const memory = join(workspace, "notes/memory");
    mkdirSync(memory, { recursive: true });
    for (const file of ["MEMORY.md", "current-state.md", "recent-context.md"]) writeFileSync(join(memory, file), "# Image profile fixture\n");
    const identity: Record<string, string> = {};
    for (const { kind, type, extension, bytes } of fixtures) {
      const source = join(workspace, `fixture-${kind}.${extension}`), file = join(avatars, `${kind}.${extension}`);
      writeFileSync(source, bytes);
      writeFileSync(file, bytes);
      writeFileSync(join(avatars, `${kind}.json`), JSON.stringify({ source, file, contentType: type, updatedAt: "2026-01-01T00:00:00.000Z" }));
      identity[kind === "agent" ? "assistantAvatar" : "userAvatar"] = source;
    }
    writeFileSync(join(runtime, "config.json"), JSON.stringify({ domains: { identity } }));
    const env = { PATH: "/usr/bin:/bin", HOME: home, TMPDIR: root, PICLAW_WORKSPACE: workspace, PICLAW_STORE: store, PICLAW_DATA: data,
      PICLAW_PI_AGENT_DIR: agent, PI_CODING_AGENT_DIR: agent, PICLAW_DB_IN_MEMORY: "0", PI_OFFLINE: "1", OTEL_SDK_DISABLED: "true" };
    const launched = performance.now();
    const log = Bun.file(join(target, `${repeat + 1}-${name}.log`));
    const app = Bun.spawn([binary, "--workspace", workspace, "--host", "127.0.0.1", "--port", "18149"], { cwd: workspace, env, stdout: log, stderr: log, stdin: "ignore" });
    try {
      let startupMs = 0;
      for (let attempt = 0; attempt < 800; attempt++) {
        if (app.exitCode !== null) throw Error(`${name} exited with ${app.exitCode}`);
        if (existsSync(lock) && await fetch(origin, { signal: AbortSignal.timeout(1000) }).then(async r => { await r.arrayBuffer(); return r.ok; }, () => false)) {
          startupMs = performance.now() - launched;
          break;
        }
        await Bun.sleep(15);
      }
      assert.ok(startupMs > 0, `${name} readiness`);
      assert.equal(JSON.parse(readFileSync(lock, "utf8")).pid, app.pid);
      const startup = proc(app.pid);
      await Bun.sleep(1000);
      const idle = proc(app.pid);
      async function render(fixture: typeof fixtures[number]) {
        const start = performance.now();
        const res = await fetch(`${origin}/avatar/${fixture.kind}?format=png&size=${fixture.size}&purpose=${fixture.purpose}`, { signal: AbortSignal.timeout(8000) });
        assert.equal(res.headers.get("content-type"), "image/png", `${name} ${fixture.kind} status ${res.status}`);
        assert.equal(res.status, 200);
        const bytes = Buffer.from(await res.arrayBuffer());
        assert.equal(bytes.subarray(0, 8).toString("hex"), "89504e470d0a1a0a");
        assert.deepEqual([bytes.readUInt32BE(16), bytes.readUInt32BE(20)], [fixture.size, fixture.size]);
        return { ms: performance.now() - start, bytes };
      }
      for (const fixture of fixtures) {
        const first = await render(fixture);
        await Bun.write(join(target, `${repeat + 1}-${name}-${fixture.kind}.png`), first.bytes);
        await render(fixture);
        const before = proc(app.pid);
        const begin = performance.now();
        const samples: number[] = [];
        for (let i = 0; i < 12; i++) {
          const runs = await Promise.all([render(fixture), render(fixture)]);
          samples.push(...runs.map(run => run.ms));
        }
        const wallMs = performance.now() - begin;
        const after = proc(app.pid);
        const row = { variant: name, repeat: repeat + 1, workload: fixture.kind, concurrency: 2, startupMs, startupPeakKiB: startup.peakKiB,
          idleRssKiB: idle.rssKiB, idleCpuMs: idle.cpuMs - startup.cpuMs, firstMs: first.ms, p50Ms: percentile(samples, .50), p95Ms: percentile(samples, .95),
          perSecond: samples.length * 1000 / wallMs, cpuMsPerImage: (after.cpuMs - before.cpuMs) / samples.length, peakKiB: after.peakKiB,
          rssKiB: after.rssKiB, bytes: first.bytes.length };
        console.log(JSON.stringify(row));
      }
      app.kill("SIGTERM");
      let timer: ReturnType<typeof setTimeout> | undefined;
      try {
        const result = await Promise.race([app.exited, new Promise<null>(resolve => { timer = setTimeout(() => resolve(null), 16_000); })]);
        assert.equal(result, 0, "clean shutdown");
      } finally { clearTimeout(timer); }
      assert.ok(!existsSync(lock), "runtime lock released");
    } finally {
      if (app.exitCode === null) { app.kill("SIGKILL"); await app.exited; }
    }
  }
}
