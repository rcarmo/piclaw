import { expect, test } from "bun:test";
import { existsSync, mkdtempSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

const TEST_SHELL = process.env.SHELL || "bash";
const ENTRYPOINT_PATH = resolve(import.meta.dir, "../../..", "entrypoint.sh");
const VALIDATE_SCRIPT_PATH = resolve(
  import.meta.dir,
  "../..",
  "scripts/validate-supervisor-config.ts",
);

function sourceEntrypointFunctions(): string {
  return `set -euo pipefail
source <(awk '/^apply_puid_pgid_remap$/{exit} {print}' ${JSON.stringify(ENTRYPOINT_PATH)})`;
}

function validateCommand(conf: string, extraEnv = ""): string {
  const envPrefix = [
    `SUPERVISOR_VALIDATE_SCRIPT=${JSON.stringify(VALIDATE_SCRIPT_PATH)}`,
    extraEnv,
  ]
    .filter(Boolean)
    .join(" ");
  return `${sourceEntrypointFunctions()}
${envPrefix} validate_supervisor_config ${JSON.stringify(conf)}`;
}

test("validate_supervisor_config passes for a valid minimal config", () => {
  const base = mkdtempSync(join(tmpdir(), "piclaw-validate-"));
  try {
    const fakeConf = join(base, "supervisord.conf");
    writeFileSync(fakeConf, "[supervisord]\nnodaemon=true\n", "utf8");

    const proc = Bun.spawnSync([TEST_SHELL, "-lc", validateCommand(fakeConf)], {
      cwd: base,
      stdout: "pipe",
      stderr: "pipe",
    });

    expect(proc.exitCode, proc.stderr.toString() || proc.stdout.toString()).toBe(0);
  } finally {
    rmSync(base, { recursive: true, force: true });
  }
});

test("validate_supervisor_config fails when [supervisord] section is missing", () => {
  const base = mkdtempSync(join(tmpdir(), "piclaw-validate-"));
  try {
    const fakeConf = join(base, "supervisord.conf");
    writeFileSync(fakeConf, "[program:piclaw]\ncommand=/usr/bin/true\n", "utf8");

    const proc = Bun.spawnSync([TEST_SHELL, "-lc", validateCommand(fakeConf)], {
      cwd: base,
      stdout: "pipe",
      stderr: "pipe",
    });

    expect(proc.exitCode).not.toBe(0);
  } finally {
    rmSync(base, { recursive: true, force: true });
  }
});

test("validate_supervisor_config fails for a nonexistent file", () => {
  const base = mkdtempSync(join(tmpdir(), "piclaw-validate-"));
  try {
    const proc = Bun.spawnSync(
      [
        TEST_SHELL,
        "-lc",
        `${sourceEntrypointFunctions()}
SUPERVISOR_VALIDATE_SCRIPT=${JSON.stringify(VALIDATE_SCRIPT_PATH)} validate_supervisor_config /nonexistent/supervisord.conf`,
      ],
      { cwd: base, stdout: "pipe", stderr: "pipe" },
    );

    expect(proc.exitCode).not.toBe(0);
  } finally {
    rmSync(base, { recursive: true, force: true });
  }
});

test("validate_supervisor_config uses owned unique scratch and preserves the fixed log path", () => {
  const base = mkdtempSync(join(tmpdir(), "piclaw-validate-"));
  const fixed = "/tmp/piclaw-supervisord-validate.log";
  const existed = existsSync(fixed);
  const prior = existed ? readFileSync(fixed) : undefined;
  try {
    const fakeConf = join(base, "supervisord.conf");
    writeFileSync(fakeConf, "[program:piclaw]\ncommand=/usr/bin/true\n", "utf8");
    writeFileSync(fixed, "SYNTHETIC_EXISTING_FIXED_LOG\n", { mode: 0o600 });
    const proc = Bun.spawnSync([TEST_SHELL, "-lc", `${sourceEntrypointFunctions()}
TMPDIR=${JSON.stringify(base)} SUPERVISOR_VALIDATE_SCRIPT=${JSON.stringify(VALIDATE_SCRIPT_PATH)}
if validate_supervisor_config ${JSON.stringify(fakeConf)}; then exit 91; fi
[ -n "$SUPERVISOR_VALIDATION_OUTPUT" ]
printf '%s' "$SUPERVISOR_VALIDATION_OUTPUT"`], {
      cwd: base, stdout: "pipe", stderr: "pipe",
    });
    expect(proc.exitCode, proc.stderr.toString()).toBe(0);
    expect(proc.stdout.toString()).toContain("supervisord");
    expect(readFileSync(fixed, "utf8")).toBe("SYNTHETIC_EXISTING_FIXED_LOG\n");
    expect(readdirSync(base).filter(name => name.startsWith("piclaw-supervisord-validate."))).toEqual([]);
  } finally {
    if (existed && prior) writeFileSync(fixed, prior, { mode: 0o600 });
    else rmSync(fixed, { force: true });
    rmSync(base, { recursive: true, force: true });
  }
});

test("resolve_supervisor_conf emits only the path when the validator is unavailable", () => {
  const base = mkdtempSync(join(tmpdir(), "piclaw-validate-"));
  try {
    const conf = join(base, "supervisord.conf");
    writeFileSync(conf, "[supervisord]\nnodaemon=true\n");
    const proc = Bun.spawnSync([TEST_SHELL, "-lc", `${sourceEntrypointFunctions()}
SUPERVISOR_VALIDATE_SCRIPT=${JSON.stringify(join(base, "missing.ts"))}
resolve_supervisor_conf ${JSON.stringify(conf)}`], { cwd: base, stdout: "pipe", stderr: "pipe" });
    expect(proc.exitCode).toBe(0);
    expect(proc.stdout.toString()).toBe(`${conf}\n`);
    expect(proc.stderr.toString()).toContain("Supervisor validator script not found");
  } finally {
    rmSync(base, { recursive: true, force: true });
  }
});

test("resolve_supervisor_conf emits only the default path on fallback", () => {
  const base = mkdtempSync(join(tmpdir(), "piclaw-validate-"));
  try {
    const conf = join(base, "supervisord.conf");
    writeFileSync(conf, "[supervisord]\nnodaemon=true\n");
    const proc = Bun.spawnSync([TEST_SHELL, "-lc", `${sourceEntrypointFunctions()}
SUPERVISOR_CONF_ENV_SET= DEFAULT_SUPERVISOR_CONF=${JSON.stringify(conf)}
SUPERVISOR_VALIDATE_SCRIPT=${JSON.stringify(VALIDATE_SCRIPT_PATH)}
resolve_supervisor_conf ${JSON.stringify(join(base, "missing.conf"))}`], { cwd: base, stdout: "pipe", stderr: "pipe" });
    expect(proc.exitCode, proc.stderr.toString()).toBe(0);
    expect(proc.stdout.toString()).toBe(`${conf}\n`);
    expect(proc.stderr.toString()).toContain("falling back");
  } finally {
    rmSync(base, { recursive: true, force: true });
  }
});

test("validate_supervisor_config follows [include] files and fails on bad syntax", () => {
  const base = mkdtempSync(join(tmpdir(), "piclaw-validate-"));
  try {
    const confDir = join(base, "conf.d");
    mkdirSync(confDir);
    const fakeConf = join(base, "supervisord.conf");
    const badInclude = join(confDir, "bad.conf");

    writeFileSync(
      fakeConf,
      `[supervisord]\nnodaemon=true\n\n[include]\nfiles = ${confDir}/*.conf\n`,
      "utf8",
    );
    writeFileSync(badInclude, "[broken\nno_closing_bracket\n", "utf8");

    const proc = Bun.spawnSync([TEST_SHELL, "-lc", validateCommand(fakeConf)], {
      cwd: base,
      stdout: "pipe",
      stderr: "pipe",
    });

    expect(proc.exitCode).not.toBe(0);
  } finally {
    rmSync(base, { recursive: true, force: true });
  }
});

test("validate_supervisor_config does NOT invoke the supervisord binary", () => {
  const base = mkdtempSync(join(tmpdir(), "piclaw-validate-"));
  const fakeSupervisord = join(base, "fake-supervisord.sh");
  const fakeConf = join(base, "supervisord.conf");

  writeFileSync(fakeConf, "[supervisord]\nnodaemon=true\n", "utf8");
  writeFileSync(
    fakeSupervisord,
    `#!/usr/bin/env bash
echo "supervisord invoked unexpectedly by validate_supervisor_config" >&2
exit 99
`,
    "utf8",
  );
  Bun.spawnSync(["chmod", "+x", fakeSupervisord]);

  try {
    const proc = Bun.spawnSync(
      [
        TEST_SHELL,
        "-lc",
        validateCommand(fakeConf, `SUPERVISORD_BIN=${JSON.stringify(fakeSupervisord)}`),
      ],
      { cwd: base, stdout: "pipe", stderr: "pipe" },
    );

    expect(
      proc.exitCode,
      `supervisord binary should not be invoked during validation: ${proc.stderr.toString()}`,
    ).toBe(0);
  } finally {
    rmSync(base, { recursive: true, force: true });
  }
});
