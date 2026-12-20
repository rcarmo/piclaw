import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { Database } from "bun:sqlite";
import { getActiveTestFilesystemIsolationRoot } from "../../runtime/scripts/test-filesystem-isolation.js";

const isolation = getActiveTestFilesystemIsolationRoot();
const [artifacts, out, browserPath] = Bun.argv.slice(2).map(value => resolve(value));
if (!isolation || process.platform !== "linux" || !artifacts || !out || !browserPath) throw Error("Run on hosted Linux in a disposable network namespace through test:local");
process.env.PLAYWRIGHT_BROWSERS_PATH = browserPath;
const { chromium } = await import("playwright");
const variants = ["portable", "jit", "aot"] as const;
const version = JSON.parse(readFileSync(new URL("../../package.json", import.meta.url), "utf8")).version;
const tag = `piclaw-${version}-linux-x64`;
for (const variant of ["portable", "jit", "aot"]) if (!existsSync(join(artifacts, variant, "install/current/bin/piclaw"))) throw Error(`Missing installed ${tag} variant: ${variant}`);
const paths = {
  portable: join(artifacts, "portable/install/current/bin/piclaw"),
  jit: join(artifacts, "jit/install/current/bin/piclaw"),
  aot: join(artifacts, "aot/install/current/bin/piclaw"),
};
const site = "http://127.0.0.1:18149";
const fixtureHost = "http://127.0.0.1:18150";
const idleMs = 15_000;
const turns = 16;
const delay = (ms: number) => Bun.sleep(ms);
const median = (series: number[]) => series.toSorted((a, b) => a - b)[Math.floor(series.length / 2)]!;
const hz = Number(Bun.spawnSync(["getconf", "CLK_TCK"]).stdout.toString());
if (!Number.isInteger(hz) || hz < 1) throw Error("Missing CPU tick rate");
function stats(pid: number) {
  const stat = readFileSync(`/proc/${pid}/stat`, "utf8").split(") ").at(-1)!.split(" ");
  const memory = readFileSync(`/proc/${pid}/status`, "utf8");
  const read = (key: string) => Number(new RegExp(`^${key}:\\s+(\\d+)`, "m").exec(memory)?.[1]);
  const result = { ticks: Number(stat[11]) + Number(stat[12]), peakKiB: read("VmHWM"), rssKiB: read("VmRSS") };
  if (!Object.values(result).every(Number.isFinite)) throw Error("Invalid process metrics");
  return result;
}
async function waitFor<T>(check: () => T | undefined | Promise<T | undefined>, label: string): Promise<T> {
  const end = performance.now() + 16_000;
  while (performance.now() < end) {
    const value = await check();
    if (value !== undefined) return value;
    await delay(10);
  }
  throw Error(`Missing ${label}`);
}
function readJsonLines(path: string) {
  return readFileSync(path, "utf8").trim().split("\n").filter(Boolean).map(line => JSON.parse(line));
}
function launch(command: string[], env: Record<string, string | undefined>, cwd: string, log: string) {
  const child = Bun.spawn(command, { cwd, env, stdout: Bun.file(log), stderr: "inherit", stdin: "ignore" });
  return child;
}

// The archive qualification provider uses the same Code Mode and add-on receipts.
const providerFile = new URL("./compiled-core-installed-aot.ts", import.meta.url).pathname;
const rows: Array<Record<string, string | number>> = [];
mkdirSync(out, { recursive: false });
const browser = await chromium.launch({ headless: true });
try {
  for (let pair = 0; pair < variants.length; pair++) for (let offset = 0; offset < variants.length; offset++) {
    const variant = variants[(pair + offset) % variants.length]!;
    const scratch = join(isolation, `${pair}-${variant}`);
    const workspace = join(scratch, "workspace"), home = join(scratch, "home"), agent = join(home, "agent");
    const store = join(workspace, ".piclaw/store"), data = join(workspace, ".piclaw/data");
    const dbPath = join(store, "messages.db"), lock = join(store, "runtime.lock");
    const addon = join(workspace, ".pi/extensions/node_modules/@rcarmo/piclaw-addon-editable-table");
    mkdirSync(agent, { recursive: true });
    // Do not seed optional portable defaults: measure the same initially empty add-on profile.
    mkdirSync(join(workspace, ".pi/extensions"), { recursive: true });
    writeFileSync(join(agent, "models.json"), JSON.stringify({ providers: { fixture: { baseUrl: `${fixtureHost}/v1`, api: "openai-completions", apiKey: "synthetic-only", models: [{ id: "offline", name: "Offline fixture", contextWindow: 100000, maxTokens: 1024 }] } } }));
    writeFileSync(join(agent, "settings.json"), JSON.stringify({ defaultProvider: "fixture", defaultModel: "offline", compaction: { enabled: false } }));
    const env = { PATH: "/usr/bin:/bin", HOME: home, TMPDIR: scratch, PICLAW_WORKSPACE: workspace, PICLAW_STORE: store, PICLAW_DATA: data,
      PICLAW_PI_AGENT_DIR: agent, PI_CODING_AGENT_DIR: agent, PICLAW_DB_IN_MEMORY: "0", PI_OFFLINE: "1", OTEL_SDK_DISABLED: "true" };
    const provider = launch([process.execPath, "--no-env-file", providerFile, scratch, "--profile"], env, scratch, join(out, `${pair}-${variant}-provider.log`));
    let app: ReturnType<typeof launch> | undefined;
    let db: Database | undefined;
    try {
      await waitFor(async () => await fetch(`${fixtureHost}/alive`).then(r => r.ok ? true : undefined, () => undefined), "synthetic provider readiness");
      const start = async (label: string) => {
        const began = performance.now();
        app = launch([paths[variant], "--workspace", workspace, "--host", "127.0.0.1", "--port", "18149"], env, workspace, join(out, `${pair}-${variant}-${label}.log`));
        await waitFor(async () => {
          if (app!.exitCode !== null) throw Error(`${variant} exited ${app!.exitCode} at ${label}`);
          if (existsSync(dbPath) && existsSync(lock) && await fetch(site).then(async response => { await response.arrayBuffer(); return response.ok; }, () => false)) return true;
        }, `${variant} server readiness at ${label}`);
        db = new Database(dbPath, { readonly: true });
        if (JSON.parse(readFileSync(lock, "utf8")).pid !== app.pid) throw Error("Unexpected server process owns the store");
        return performance.now() - began;
      };
      const stop = async () => {
        db?.close(); db = undefined;
        app!.kill("SIGTERM");
        if (await app!.exited !== 0 || existsSync(lock)) throw Error("Unclean profile shutdown");
        app = undefined;
      };
      const turn = async (name: string) => {
        const start = performance.now();
        const response = await fetch(`${site}/agent/default/message`, {
          method: "POST", headers: { Origin: site, "Content-Type": "application/json" }, signal: AbortSignal.timeout(10_000),
          body: JSON.stringify({ content: `Installed AOT fixture: ${name}` }),
        });
        if (!response.ok) throw Error(`Admission ${name}: ${response.status} ${await response.text()}`);
        const { submission_id: id } = await response.json() as { submission_id: number };
        if (!Number.isSafeInteger(id) || id < 1) throw Error("Missing admitted submission");
        await waitFor(() => {
          const completed = db!.query("SELECT 1 FROM submissions WHERE id=? AND status='done'").get(id);
          const result = db!.query("SELECT count(*) AS n FROM messages WHERE content=? AND is_bot_message=1").get(`Installed AOT verified: ${name}`) as { n: number };
          if (result.n > 1) throw Error(`Duplicate fixture reply: ${name}`);
          if (completed && result.n === 1) return true;
        }, `durable fixture reply: ${name}`);
        return performance.now() - start;
      };
      const idle = async () => {
        const before = stats(app!.pid), began = performance.now();
        await delay(idleMs);
        const after = stats(app!.pid);
        return { cpuPct: ((after.ticks - before.ticks) * 1000 / hz) / (performance.now() - began) * 100, rssKiB: after.rssKiB };
      };
      const startMs = await start("cold");
      const startupPeakKiB = stats(app!.pid).peakKiB;
      const coldInode = Bun.spawnSync(["stat", "-c", "%d:%i", dbPath]).stdout.toString();
      const firstTurnMs = await turn("none");
      const quiet = await idle();
      const tab = await browser.newPage();
      let connected;
      try {
        const sse = tab.waitForResponse(response => new URL(response.url()).pathname === "/sse/stream" && response.ok(), { timeout: 15_000 });
        await Promise.all([tab.goto(site), sse]);
        connected = await idle();
      } finally { await tab.close(); }
      const loadTicks = stats(app!.pid).ticks;
      const loadStart = performance.now();
      const turnMs: number[] = [];
      for (let n = 1; n <= turns; n++) turnMs.push(await turn(`load${n}`));
      const loadElapsedMs = performance.now() - loadStart;
      const loadCpuPct = (stats(app!.pid).ticks - loadTicks) * 100_000 / hz / loadElapsedMs;
      await turn("timeout");
      const codeModeTurnMs = await turn("quickjs");
      await stop();
      mkdirSync(addon, { recursive: true });
      const extracted = Bun.spawnSync(["tar", "-xzf", join(artifacts, "editable-table-0.1.5.tgz"), "--strip-components=1", "-C", addon]);
      if (!extracted.success) throw Error("Add-on fixture did not extract");
      if (variant === "portable") {
        const peers = join(workspace, ".pi/extensions/node_modules");
        const appModules = join(artifacts, "portable/install/current/app/node_modules");
        symlinkSync(join(appModules, "typebox"), join(peers, "typebox"));
      }
      const beforeReopen = readJsonLines(join(scratch, "provider.ndjson")).length;
      await start("installed");
      if (Bun.spawnSync(["stat", "-c", "%d:%i", dbPath]).stdout.toString() !== coldInode) throw Error("The SQLite store changed inode on reopen");
      await turn("install");
      await stop();
      rmSync(addon, { recursive: true });
      await start("removed");
      await turn("remove");
      const integrity = db!.query("PRAGMA integrity_check").get() as { integrity_check: string };
      if (integrity.integrity_check !== "ok" || db!.query("PRAGMA foreign_key_check").all().length) throw Error("Fixture store integrity failed");
      await stop();
      const receipts = readJsonLines(join(scratch, "provider.ndjson"));
      if (receipts.length !== turns + 8 || receipts.some(row => row.passed !== true) || receipts.slice(beforeReopen).map(row => row.name).join(",") !== "install,install,remove") throw Error("Unexpected provider replay or missing parity evidence");
      const row = { variant, pair: pair + 1, startMs, firstTurnMs, startupPeakKiB, idleCpuPct: quiet.cpuPct, idleRssKiB: quiet.rssKiB, classicIdleCpuPct: connected.cpuPct, classicIdleRssKiB: connected.rssKiB,
        loadCpuPct, turnMedianMs: median(turnMs), turnMaxMs: Math.max(...turnMs), turnsPerSecond: turns * 1000 / loadElapsedMs, codeModeTurnMs, parity: "passed" };
      rows.push(row);
      console.log(JSON.stringify(row));
    } catch (error) {
      const diagnostics = join(data, "diagnostics/model-failures");
      if (existsSync(diagnostics)) {
        // These are already-redacted diagnostics from the isolated synthetic provider.
        for (const file of readdirSync(diagnostics).filter(file => file.endsWith(".json")).slice(0, 3)) {
          const receipt = readFileSync(join(diagnostics, file), "utf8");
          writeFileSync(join(out, `${pair}-${variant}-${file}`), receipt);
          console.error(receipt);
        }
      }
      const providerLog = readFileSync(join(out, `${pair}-${variant}-provider.log`), "utf8");
      if (providerLog) console.error(providerLog);
      throw error;
    } finally {
      db?.close();
      if (app && app.exitCode === null) { app.kill("SIGKILL"); await app.exited; }
      provider.kill("SIGTERM"); await provider.exited;
    }
  }
  writeFileSync(join(out, "profiles.json"), JSON.stringify(rows, null, 2));
  for (const variant of variants) {
    const matching = rows.filter(row => row.variant === variant);
    const numeric = Object.keys(matching[0]!).filter(key => key !== "pair" && typeof matching[0]![key] === "number");
    const summary = Object.fromEntries(numeric.map(key => {
      const values = matching.map(row => row[key] as number);
      return [key, { median: median(values), min: Math.min(...values), max: Math.max(...values) }];
    }));
    console.log(JSON.stringify({ variant, repeats: matching.length, ...summary }));
  }
} finally { await browser.close(); }
