import { describe, expect, test } from "bun:test";
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

import { assertBundledPiCli, buildWindowsInstallScript, parsePortableBuildOptions, writeLaunchers } from "../../../scripts/release/build-portable-artifact.ts";

const repoRoot = resolve(import.meta.dir, "../../..");

test("JIT and AOT use explicit experimental variants outside release artifacts", () => {
  expect(parsePortableBuildOptions([])).toMatchObject({ experimentalAot: false, outputDir: join(repoRoot, "artifacts/release") });
  expect(() => parsePortableBuildOptions(["--compiled"])).toThrow("requires --experimental-aot");
  if (process.platform !== "linux" || process.arch !== "x64") {
    expect(() => parsePortableBuildOptions(["--experimental-aot"])).toThrow("requires Linux x64");
    return;
  }
  expect(parsePortableBuildOptions(["--experimental-aot"])).toMatchObject({ experimentalAot: true, compiledMode: "jit", outputDir: join(repoRoot, "artifacts/experimental-aot") });
  expect(parsePortableBuildOptions(["--experimental-jit-linux"])).toMatchObject({ compiledMode: "jit" });
  expect(parsePortableBuildOptions(["--experimental-aot-linux"])).toMatchObject({ compiledMode: "aot", outputDir: join(repoRoot, "artifacts/experimental-aot") });
  expect(() => parsePortableBuildOptions(["--experimental-aot-linux", "--experimental-jit-linux"])).toThrow("Select one");
  expect(() => parsePortableBuildOptions(["--experimental-aot", "--bun-target", "linux-x64-baseline"])).toThrow("selects its own baseline Bun target");
});

test.skipIf(process.platform !== "linux")("Make refuses AOT before building unless explicitly enabled", () => {
  const run = (...args: string[]) => Bun.spawnSync(["make", "--no-print-directory", "portable-compiled-linux", ...args], { cwd: repoRoot, stdout: "pipe", stderr: "pipe" });
  for (const value of ["", "0", "yes"]) {
    const refused = run(`EXPERIMENTAL_AOT=${value}`);
    expect(refused.exitCode).toBe(2);
    expect(refused.stderr.toString()).toContain("EXPERIMENTAL_AOT=1");
    expect(refused.stdout.toString()).toBe("");
  }
  const optedIn = run("-n", "MAKE=true", "EXPERIMENTAL_AOT=1");
  expect(optedIn.exitCode).toBe(0);
  expect(optedIn.stdout.toString()).toContain("bun run release:build-portable --experimental-aot");
}, 15_000);

describe("portable artifact Windows installer", () => {
  test("emits a PowerShell 5-compatible param block before executable statements", () => {
    const script = buildWindowsInstallScript("piclaw-2.3.4-windows-x64");
    const firstNonEmptyLine = script.split(/\r?\n/).find((line) => line.trim().length > 0);

    expect(firstNonEmptyLine).toBe("param(");
    expect(script.indexOf("$ErrorActionPreference = 'Stop'")).toBeGreaterThan(script.indexOf(")\r\n"));
  });

  test("writes cmd shims for piclaw and pi with interpreted CRLF escapes instead of literal backtick text", () => {
    const script = buildWindowsInstallScript("piclaw-2.3.4-windows-x64");

    expect(script).toContain("$PiclawLauncher = Join-Path $Current 'bin\\piclaw.cmd'");
    expect(script).toContain("$PiLauncher = Join-Path $Current 'bin\\pi.cmd'");
    expect(script).toContain('$PiclawShim = "@echo off`r`n`"$PiclawLauncher`" %*`r`n"');
    expect(script).toContain('$PiShim = "@echo off`r`n`"$PiLauncher`" %*`r`n"');
    expect(script).toContain("$PiclawShim | Set-Content -Encoding ASCII (Join-Path $BinDir 'piclaw.cmd')");
    expect(script).toContain("$PiShim | Set-Content -Encoding ASCII (Join-Path $BinDir 'pi.cmd')");
    expect(script).not.toContain("'@echo off`r`n");
  });
});

describe("portable artifact Pi CLI bundling", () => {
  test("POSIX launcher uses bundled Bun and the shared modular CLI without rewriting SDK files", async () => {
    const root = mkdtempSync(join(tmpdir(), "portable pi with spaces-"));
    try {
      const app = join(root, "app");
      const pkg = join(app, "node_modules/@earendil-works/pi-coding-agent");
      const cli = join(pkg, "dist/cli.js");
      mkdirSync(join(pkg, "dist"), { recursive: true });
      mkdirSync(join(app, "runtime/scripts"), { recursive: true });
      mkdirSync(join(root, "bun/bin"), { recursive: true });
      writeFileSync(join(app, "package.json"), JSON.stringify({ type: "module" }));
      writeFileSync(join(pkg, "package.json"), JSON.stringify({ name: "@earendil-works/pi-coding-agent", type: "module", bin: { pi: "dist/bundle/cli.js" } }));
      const source = '#!/usr/bin/env node\nconsole.log(JSON.stringify({ bun: process.versions.bun, args: process.argv.slice(2), pi: Bun.which("pi") })); process.exitCode = 17;\n';
      writeFileSync(cli, source);
      mkdirSync(join(pkg, "dist/bundle"), { recursive: true });
      writeFileSync(join(pkg, "dist/bundle/cli.js"), "throw Error('embedded CLI must not run');\n");
      copyFileSync(resolve(import.meta.dir, "../../scripts/pi-cli.ts"), join(app, "runtime/scripts/pi-cli.ts"));
      symlinkSync(process.execPath, join(root, "bun/bin/bun"));
      writeFileSync(join(root, "bun/bin/node"), "#!/bin/sh\nexit 91\n", { mode: 0o755 });
      expect(assertBundledPiCli(app)).toBe(cli);
      writeLaunchers(root, "linux", "piclaw-test");
      const child = Bun.spawn([join(root, "bin/pi"), "argument with spaces", "--literal=λ"], { cwd: root, stdin: "ignore", stdout: "pipe", stderr: "pipe" });
      const [exit, stdout, stderr] = await Promise.all([child.exited, new Response(child.stdout).text(), new Response(child.stderr).text()]);
      expect(exit, stderr).toBe(17);
      expect(JSON.parse(stdout)).toEqual({ bun: process.versions.bun, args: ["argument with spaces", "--literal=λ"], pi: join(root, "bin/pi") });
      expect(readFileSync(cli, "utf8")).toBe(source);
      rmSync(cli);
      expect(() => assertBundledPiCli(app)).toThrow("modular Pi CLI entrypoint");
      rmSync(join(app, "runtime/scripts/pi-cli.ts"));
      expect(() => assertBundledPiCli(app)).toThrow("Bun Pi launcher");
    } finally { rmSync(root, { recursive: true, force: true }); }
  });

  test("Windows cmd and PowerShell launchers use the same Bun wrapper and preserve argument forwarding", () => {
    const root = mkdtempSync(join(tmpdir(), "portable-pi-windows-"));
    try {
      writeLaunchers(root, "windows", "piclaw-test");
      const cmd = readFileSync(join(root, "bin/pi.cmd"), "utf8");
      const ps = readFileSync(join(root, "bin/pi.ps1"), "utf8");
      expect(cmd).toContain('"%ROOT%\\bun\\bun.exe" "%ROOT%\\app\\runtime\\scripts\\pi-cli.ts" %*');
      expect(ps).toContain("& (Join-Path $Root 'bun/bun.exe') (Join-Path $Root 'app/runtime/scripts/pi-cli.ts') @args");
      expect(ps).toContain("exit $LASTEXITCODE");
      expect(cmd).toContain("%ROOT%\\bin;%ROOT%\\app\\node_modules\\.bin");
      expect(ps).toContain("(Join-Path $Root 'bin') + [IO.Path]::PathSeparator");
      expect(cmd + ps).not.toContain("pi-coding-agent");
    } finally { rmSync(root, { recursive: true, force: true }); }
  });
});
