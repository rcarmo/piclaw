// Exercise the real packaged bin and child shutdown, not just --help.
import assert from "node:assert/strict";
import { closeSync, openSync, readFileSync } from "node:fs";
import { join } from "node:path";

assert.equal(process.env.PICLAW_TEST_FS_ISOLATION_ACTIVE, "1");
const root = process.env.PICLAW_TEST_FS_ISOLATION_ROOT!;
const workspace = process.env.PICLAW_WORKSPACE!;
assert.ok(root && workspace.startsWith(`${root}/`));
const listener = Bun.listen({ hostname: "127.0.0.1", port: 0, socket: { data() {} } });
const port = listener.port;
listener.stop();
const log = join(root, "installed-piclaw.log");
const fd = openSync(log, "wx", 0o600);
const env: Record<string, string> = { PI_OFFLINE: "1" };
for (const name of ["PATH", "HOME", "TMPDIR", "PICLAW_WORKSPACE", "PICLAW_STORE", "PICLAW_DATA", "PICLAW_PI_AGENT_DIR", "PI_CODING_AGENT_DIR", "BUN_INSTALL"]) {
  const value = process.env[name];
  if (value) env[name] = value;
}
try {
  const child = Bun.spawn([Bun.argv[2], "--workspace", workspace, "--host", "127.0.0.1", "--port", String(port)], {
    cwd: workspace, env, stdin: "ignore", stdout: fd, stderr: fd,
  });
  try {
    const deadline = Date.now() + 30_000;
    for (;;) {
      if (child.exitCode !== null || Date.now() >= deadline) throw Error(`Installed Piclaw did not start:\n${readFileSync(log, "utf8").slice(-5000)}`);
      if (readFileSync(log, "utf8").includes('"operation":"start.listen"')) {
        const response = await fetch(`http://127.0.0.1:${port}/`, { signal: AbortSignal.timeout(2000), redirect: "error" });
        assert.equal(response.status, 200);
        assert.match(await response.text(), /piclaw/i);
        break;
      }
      await Bun.sleep(100);
    }
  } finally {
    if (child.exitCode === null) child.kill("SIGTERM");
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 10_000);
    try {
      const stopped = await Promise.race([child.exited, new Promise<null>(resolve => controller.signal.addEventListener("abort", () => resolve(null), { once: true }))]);
      if (stopped === null) {
        child.kill("SIGKILL");
        await child.exited;
        throw Error("Installed Piclaw did not shut down gracefully");
      }
    } finally { clearTimeout(timer); }
  }
} finally { closeSync(fd); }
console.log("Installed Piclaw served HTTP in a fresh profile and joined on shutdown");
