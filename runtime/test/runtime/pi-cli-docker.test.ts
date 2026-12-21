import { expect, test } from "bun:test";
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

const repo = resolve(import.meta.dir, "../../..");

test("Docker links PiClaw's own Pi launcher and preserves the SDK binary", async () => {
  const source = readFileSync(join(repo, "scripts/docker/build-piclaw-package.sh"), "utf8");
  const loop = /^for name in piclaw pi imgcat; do\n[\s\S]*?^done$/m.exec(source)?.[0];
  expect(loop).toBeDefined();
  const root = mkdtempSync(join(tmpdir(), "docker pi with spaces-"));
  try {
    const prefix = join(root, "bun");
    const app = join(prefix, "install/global/node_modules/piclaw");
    const pkg = join(prefix, "install/global/node_modules/@earendil-works/pi-coding-agent");
    mkdirSync(join(prefix, "bin"), { recursive: true });
    mkdirSync(join(app, "runtime/scripts"), { recursive: true });
    mkdirSync(join(pkg, "dist"), { recursive: true });
    symlinkSync(process.execPath, join(prefix, "bin/bun"));
    writeFileSync(join(prefix, "bin/node"), "#!/bin/sh\nexit 91\n", { mode: 0o755 });
    writeFileSync(join(app, "package.json"), JSON.stringify({ type: "module", bin: { pi: "runtime/scripts/pi-cli.ts", piclaw: "cli.ts", imgcat: "image.ts" } }));
    writeFileSync(join(app, "cli.ts"), "#!/usr/bin/env bun\n");
    writeFileSync(join(app, "image.ts"), "#!/usr/bin/env bun\n");
    copyFileSync(join(repo, "runtime/scripts/pi-cli.ts"), join(app, "runtime/scripts/pi-cli.ts"));
    writeFileSync(join(pkg, "package.json"), JSON.stringify({ type: "module", bin: { pi: "dist/bundle/cli.js" } }));
    const cli = '#!/usr/bin/env node\nconsole.log(JSON.stringify({ bun: process.versions.bun, args: process.argv.slice(2) })); process.exitCode = 19;\n';
    const sdkCli = join(pkg, "dist/cli.js");
    writeFileSync(sdkCli, cli);
    const linked = Bun.spawnSync(["bash", "-ec", `sudo() { "$@"; }\n${loop}`], {
      env: { ...process.env, BUN_INSTALL: prefix, DEST_REAL: app },
    });
    expect(linked.exitCode, linked.stderr.toString()).toBe(0);
    const child = Bun.spawn([join(prefix, "bin/pi"), "argument with spaces", "--literal=λ"], {
      env: { ...process.env, PATH: `${join(prefix, "bin")}:${process.env.PATH}` },
      stdin: "ignore", stdout: "pipe", stderr: "pipe",
    });
    const [exit, stdout, stderr] = await Promise.all([child.exited, new Response(child.stdout).text(), new Response(child.stderr).text()]);
    expect(exit, stderr).toBe(19);
    expect(JSON.parse(stdout)).toEqual({ bun: process.versions.bun, args: ["argument with spaces", "--literal=λ"] });
    expect(readFileSync(sdkCli, "utf8")).toBe(cli);
  } finally { rmSync(root, { recursive: true, force: true }); }
});

test("published images smoke Bun, the AOT server, imgcat and dip without pi", () => {
  const source = readFileSync(join(repo, "scripts/docker/publish-smoke-test.sh"), "utf8");
  expect(source).toContain('piclaw --verify-compiled-install');
  expect(source).toContain('imgcat --version');
  expect(source).toContain('dip --version');
  expect(source).toContain('echo "=== Bun ===" && bun --version');
  expect(source).toContain('test -x "$(command -v bunx)"');
  expect(source).toContain('if command -v pi >/dev/null 2>&1; then echo "Unexpected pi CLI" >&2; exit 1; fi');
  expect(source).toContain('test ! -e /usr/local/lib/bun/install/global');
  expect(source).toContain('test ! -L /usr/local/lib/bun/install/global');
});
