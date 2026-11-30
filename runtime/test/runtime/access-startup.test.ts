import { expect, test } from "bun:test";
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { tmpdir } from "node:os";
import Database from "bun:sqlite";

import { initializeAccessSchema, readAccessState, validateAccessStartup } from "../../src/db/access-state.js";

const runtimeRoot = resolve(import.meta.dir, "../..");

test("startup gate runs before add-ons, environment hooks, workers and listeners", () => {
  const source = readFileSync(join(runtimeRoot, "src/runtime/startup.ts"), "utf8");
  const gate = source.indexOf("validateAccessStartup(getDb())");
  const init = source.indexOf("  initDatabase(getRuntimeConfigPaths());");
  expect(init).toBeGreaterThanOrEqual(0);
  expect(gate).toBeGreaterThan(init);
  for (const later of ["installAddonRuntimeApi();", "  applyEnvironmentOverrides();", "  startExternalProgressWatchdogMonitor();"]) {
    expect(source.indexOf(later)).toBeGreaterThan(gate);
  }
  const bootstrap = readFileSync(join(runtimeRoot, "src/runtime/bootstrap.ts"), "utf8");
  const workers = bootstrap.indexOf("    deps.startRuntimeWorkers(");
  for (const earlier of ["const access = deps.initializeRuntimeEnvironment(state)", "backend = await prepareApplicationBackend(runtimeOwner)", "deps.registerRuntimeShutdownSignals(deps.signalRegistrar, shutdown)"]) {
    expect(bootstrap.indexOf(earlier)).toBeGreaterThanOrEqual(0);
    expect(workers).toBeGreaterThan(bootstrap.indexOf(earlier));
  }
  const wiring = readFileSync(join(runtimeRoot, "src/runtime/wiring.ts"), "utf8");
  const workerDefinition = wiring.indexOf("export function startRuntimeWorkers(");
  expect(workerDefinition).toBeGreaterThanOrEqual(0);
  expect(wiring.indexOf("  launchWorkspaceIndexProcess({")).toBeGreaterThan(workerDefinition);
});

test("runtime startup rejects a removed access mode before starting add-on API", async () => {
  const workspace = mkdtempSync(join(tmpdir(), "piclaw-family-startup-"));
  try {
    mkdirSync(join(workspace, ".piclaw"));
    writeFileSync(join(workspace, ".piclaw/config.json"), JSON.stringify({ domains: { access: { mode: "family-shared" } } }));
    const proc = Bun.spawn([process.execPath, "-e", `
      const { initializeRuntimeEnvironment } = await import('./src/runtime/startup.ts');
      const { RuntimeState } = await import('./src/runtime/state.ts');
      try { initializeRuntimeEnvironment(new RuntimeState(process.env.PICLAW_DATA)); process.exit(2); }
      catch (error) {
        console.error(String(error));
        if (globalThis.__piclaw_addon_api) process.exit(3);
        process.exit(String(error).includes('mode') ? 0 : 4);
      }
    `], {
      cwd: runtimeRoot,
      env: { ...process.env, PICLAW_WORKSPACE: workspace, PICLAW_STORE: join(workspace,".piclaw/store"), PICLAW_DATA: join(workspace,".piclaw/data"), PICLAW_DB_IN_MEMORY: "1", PICLAW_DISABLE_BACKGROUND_WORKSPACE_INDEX: "1" },
      stdout: "pipe", stderr: "pipe",
    });
    const [code, stdout, stderr] = await Promise.all([proc.exited, new Response(proc.stdout).text(), new Response(proc.stderr).text()]);
    expect({ code, stdout, stderr }).toMatchObject({ code: 0 });
    expect(stderr).toContain("mode");
  } finally { rmSync(workspace, { recursive: true, force: true }); }
}, 30_000); // Cold native/subprocess setup under the bounded CI CPU quota.

test("disk activation state survives reopen and rejects lost configuration without changing credentials", () => {
  const dir = mkdtempSync(join(tmpdir(), "piclaw-access-reopen-"));
  const path = join(dir, "messages.db");
  let db = new Database(path);
  try {
    db.exec(`CREATE TABLE web_sessions(token TEXT PRIMARY KEY, user_id TEXT); INSERT INTO web_sessions VALUES ('hash','default');
      CREATE TABLE webauthn_credentials(credential_id TEXT PRIMARY KEY,user_id TEXT); INSERT INTO webauthn_credentials VALUES ('credential','default');`);
    initializeAccessSchema(db);
    db.exec("PRAGMA ignore_check_constraints=ON; UPDATE access_state SET activated_mode='family-shared'");
    db.close(); db = new Database(path);
    expect(() => initializeAccessSchema(db)).toThrow("unsupported");
    expect(() => validateAccessStartup(db, join(dir, "missing.json"))).toThrow("unsupported");
    expect(db.query("SELECT activated_mode FROM access_state").get()).toEqual({ activated_mode: "family-shared" });
    expect(db.query("SELECT * FROM web_sessions").all()).toEqual([{ token: "hash", user_id: "default" }]);
    expect(db.query("SELECT * FROM webauthn_credentials").all()).toEqual([{ credential_id: "credential", user_id: "default" }]);
  } finally { db.close(); rmSync(dir, { recursive: true, force: true }); }
});
