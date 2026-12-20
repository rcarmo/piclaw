import { expect, test } from "bun:test";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { tmpdir } from "node:os";

const repoRoot = resolve(import.meta.dir, "../../..");
const dockerfile = readFileSync(resolve(repoRoot, "Dockerfile"), "utf8");
const dockerignore = readFileSync(resolve(repoRoot, ".dockerignore"), "utf8");
const buildScript = readFileSync(resolve(repoRoot, "scripts/docker/build-piclaw-package.sh"), "utf8");

test("Docker pack command creates the install tarball in a path containing spaces", () => {
  const fixture = mkdtempSync(join(tmpdir(), "piclaw-docker-pack-"));
  try {
    writeFileSync(join(fixture, "package.json"), JSON.stringify({
      name: "piclaw-pack-fixture", version: "1.0.0",
    }));
    // Reason: execute the actual Docker command with Bun so invalid CLI flags fail here.
    const command = buildScript.split("\n").find(line => line.startsWith("bun pm pack "));
    expect(command).toBeDefined();
    const packed = join(fixture, "packed output");
    const result = Bun.spawnSync(["bash", "-c", command!], {
      cwd: fixture,
      env: { ...process.env, PATH: `${dirname(process.execPath)}:${process.env.PATH}`, PACK_DIR: packed },
    });
    expect({ status: result.exitCode, stderr: result.stderr.toString() }).toEqual({ status: 0, stderr: expect.any(String) });
    expect(readFileSync(join(packed, "piclaw-pack-fixture-1.0.0.tgz")).length).toBeGreaterThan(0);
    const archive = Bun.spawnSync(["tar", "-tzf", join(packed, "piclaw-pack-fixture-1.0.0.tgz")]);
    expect(archive.exitCode).toBe(0);
    expect(archive.stdout.toString()).toContain("package/package.json");
  } finally {
    rmSync(fixture, { recursive: true, force: true });
  }
});

test("Docker stages root patches before installing the shared SDK", () => {
  expect(dockerfile).toContain("COPY --chown=agent:agent patches/");
  expect(dockerignore).toContain("!patches/**");
  expect(dockerfile).toContain("COPY --chown=agent:agent scripts/prepare-local-install.ts /home/agent/piclaw/scripts/prepare-local-install.ts");
  expect(dockerignore).toContain("!scripts/prepare-local-install.ts");

  expect(buildScript).toContain("bun run scripts/prepare-local-install.ts");
  expect(buildScript).toContain('install --cwd "$GLOBAL_DIR"');
  expect(buildScript).not.toContain('install -g');
  const warm = dockerfile.indexOf("bun pm fetch");
  const offline = dockerfile.indexOf("bun install --offline --frozen-lockfile --ignore-scripts");
  expect(warm).toBeGreaterThan(dockerfile.indexOf("COPY --chown=agent:agent patches/"));
  expect(offline).toBeGreaterThan(warm);
  expect(dockerfile.slice(warm, offline)).toContain("RUN --network=none");
  expect(offline).toBeLessThan(dockerfile.indexOf("COPY --chown=agent:agent runtime/"));
  expect(buildScript).not.toContain('bun update');
});

test("Docker links the packaged CLIs without a standalone Pi install or shebang rewrite", () => {
  const runtimeInstaller = readFileSync(resolve(repoRoot, "scripts/docker/install-agent-runtime.sh"), "utf8");
  expect(runtimeInstaller).not.toContain('add -g');
  expect(dockerfile).not.toContain('env node/env bun');
  expect(buildScript).toContain('for name in piclaw pi imgcat; do');
  expect(buildScript).toContain('sudo ln -sT "$target" "$BUN_INSTALL/bin/$name"');
});

test("Docker stages the packaged validator without a second installer", () => {
  const postinstall = readFileSync(resolve(repoRoot, "scripts/postinstall.ts"), "utf8");
  expect(postinstall).toContain("assertDurableEngineDependencies();");
  expect(dockerfile).not.toContain("scripts/install-durable-engine.ts");
});
