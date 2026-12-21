import * as yaml from "js-yaml";
import { expect, test } from "bun:test";
import { load } from "js-yaml";
import { chmodSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { checkPublishSmokeGate } from "../../../scripts/check-publish-smoke-gate";

const root = resolve(import.meta.dir, "../../..");
const workflow = load(readFileSync(join(root, ".github/workflows/publish.yml"), "utf8")) as Record<string, any>;

test("both digest-bound image smoke checks gate manifest and complete-release publication", () => {
  expect(() => checkPublishSmokeGate(workflow)).not.toThrow();
  expect(workflow.jobs.integration.needs).toEqual(["resolve-runtime-versions", "build-amd64", "build-arm64"]);
  expect(workflow.jobs["build-aot-artifacts"].needs).toEqual(["integration", "resolve-runtime-versions"]);
});

test("Docker-only changes have a fast two-architecture qualification path", () => {
  const fast = load(readFileSync(join(root, ".github/workflows/docker-qualification.yml"), "utf8")) as Record<string, any>;
  expect(fast.jobs.image.strategy.matrix.include.map((entry: { platform: string }) => entry.platform)).toEqual([
    "linux/amd64",
    "linux/arm64",
  ]);
  expect(fast.jobs.image.steps.filter((step: Record<string, any>) => step.name === "Smoke test exact image contents")).toHaveLength(1);
  expect(fast.jobs.image.steps.find((step: Record<string, any>) => step.name === "Build exact image locally").with.push).toBe(false);
  expect(fast.jobs.image.steps.find((step: Record<string, any>) => step.name === "Build exact image locally").with.load).toBe(true);
  expect(JSON.stringify(fast)).not.toContain("build-aot-artifacts");
  expect(JSON.stringify(fast)).not.toContain("integration-gate.yml");
});

for (const arch of ["amd64", "arm64"]) {
  for (const change of ["step-advisory", "job-advisory", "skip", "mutable-image", "timeout"]) {
    test(`${arch} contract rejects ${change}`, () => {
      const candidate = structuredClone(workflow);
      const job = candidate.jobs[`build-${arch}`];
      const step = job.steps.find((s: Record<string, any>) => s.name === `Smoke test ${arch.toUpperCase()} image`);
      if (change === "step-advisory") step["continue-on-error"] = true;
      if (change === "job-advisory") job["continue-on-error"] = true;
      if (change === "skip") step.if = "false";
      if (change === "mutable-image") step.run = step.run.replace("@${{ steps.build.outputs.digest }}", ":latest");
      if (change === "timeout") step["timeout-minutes"] = 10;
      expect(() => checkPublishSmokeGate(candidate)).toThrow();
    });
  }
}

test("a partial image or AOT failure cannot be bypassed downstream", () => {
  for (const mutate of [
    (w: Record<string, any>) => { w.jobs.merge.needs = ["build-amd64"]; },
    (w: Record<string, any>) => { w.jobs.merge.needs = ["build-amd64", "build-arm64"]; },
    (w: Record<string, any>) => { w.jobs.merge.if = "always()"; },
    (w: Record<string, any>) => { w.jobs.integration.if = "always()"; },
    (w: Record<string, any>) => { w.jobs.integration.needs = ["build-amd64"]; },
    (w: Record<string, any>) => { w.jobs["build-aot-artifacts"].if = "always()"; },
    (w: Record<string, any>) => { w.jobs["publish-release-assets"].if = "always()"; },
    (w: Record<string, any>) => { w.jobs["publish-release-assets"].needs = ["merge"]; },
  ]) {
    const candidate = structuredClone(workflow);
    mutate(candidate);
    expect(() => checkPublishSmokeGate(candidate)).toThrow();
  }
});

// Exercise the real shell entrypoint without creating containers or contacting Docker.
for (const scenario of ["pass", "binary", "http", "supervisor"]) {
  test(`smoke entrypoint ${scenario}: propagates status and cleans resources`, () => {
    const dir = mkdtempSync(join(tmpdir(), "publish-smoke-test-"));
    const log = join(dir, "calls");
    writeFileSync(join(dir, "docker"), `#!/usr/bin/env bash
set -eu
printf '%s\\n' "$*" >> "$CALL_LOG"
case "$1" in
  run)
    if [ "$2" = --rm ]; then
      if [ "$SCENARIO" = binary ]; then exit 23; fi
      printf '1.5.0\\n1.4.2\\nrestic 0.18.1\\n0.1.2\\n=== Piclaw AOT verification ===\\n=== imgcat ===\\n=== dip ===\\n=== Retired CLI checks ===\\n'
    else echo container-id; fi ;;
  volume) if [ "$2" = create ]; then echo test-volume; fi ;;
  port) echo 127.0.0.1:12345 ;;
  inspect) if [ "$2" = -f ]; then echo false; fi ;;
  exec) if [ "$SCENARIO" = supervisor ]; then exit 1; fi ;;
esac
`);
    writeFileSync(join(dir, "curl"), '#!/usr/bin/env bash\n[ "$SCENARIO" != http ]\n');
    for (const file of ["docker", "curl"]) chmodSync(join(dir, file), 0o755);
    try {
      // Exercise the CI entrypoint with Bun explicitly unavailable on the host.
      writeFileSync(join(dir, "bun"), '#!/usr/bin/env bash\necho "host Bun must not be called" >&2\nexit 127\n');
      chmodSync(join(dir, "bun"), 0o755);
      const result = Bun.spawnSync(["make", "-C", root, "publish-smoke",
        "IMAGE_REF=example/image@sha256:test", "PLATFORM=linux/amd64",
        "EXPECTED_PICLAW_VERSION=1.4.2", "EXPECTED_RESTIC_VERSION=0.18.1", "EXPECTED_DIP_VERSION=0.1.2", "EXPECTED_BUN_VERSION=1.5.0"], {
        env: { ...process.env, PATH: `${dir}:${process.env.PATH}`, CI: "true", RUNNER_TEMP: dir, CACHE_TMP_BASE: "", TMPDIR: dir, CALL_LOG: log, SCENARIO: scenario },
        stdout: "pipe", stderr: "pipe", timeout: 40000,
      });
      expect(result.exitCode).toBe(scenario === "pass" ? 0 : 2);
      expect(result.stderr.toString()).not.toContain("host Bun must not be called");
      const calls = readFileSync(log, "utf8");
      expect(calls).toContain("example/image@sha256:test");
      if (scenario !== "binary") {
        expect(calls).toContain(`PUID=${process.getuid!()}`);
        expect(calls).toContain(`PGID=${process.getgid!()}`);
      }
      if (scenario !== "binary") expect(calls).toContain("rm -f container-id");
      if (scenario === "pass") {
        expect(calls).toContain("volume rm -f test-volume");
        expect(calls.match(/run -d/g)).toHaveLength(2);
      }
      if (scenario === "http") expect(result.stderr.toString()).toContain("container exited before serving");
      if (scenario === "supervisor") expect(result.stderr.toString()).toContain("supervisor status check failed");
      expect(readdirSync(join(dir, "piclaw/tests"))).toEqual([]);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  }, 45000);
}

test("emergency workflow is explicit manual artifact-only release while normal gates remain", () => {
  const hotfix = yaml.load(readFileSync(join(root, '.github/workflows/hotfix.yml'), 'utf8')) as any;
  expect(Object.keys(hotfix.on)).toEqual(['workflow_dispatch']);
  expect(hotfix.on.workflow_dispatch.inputs.sha.required).toBe(true);
  expect(hotfix.jobs.integration).toBeUndefined();
  expect(hotfix.jobs['build-aot-artifacts'].strategy.matrix.include).toHaveLength(5);
  for (const arch of ['amd64', 'arm64']) {
    expect(hotfix.jobs[`build-${arch}`].steps.some((step: any) => /smoke|test/i.test(step.name ?? ''))).toBe(false);
    expect(hotfix.jobs[`build-${arch}`].needs).toEqual(['resolve', 'build-aot-artifacts']);
  }
  const text = readFileSync(join(root, '.github/workflows/hotfix.yml'), 'utf8');
  expect(text).not.toContain(':latest');
  expect(text).toContain('force:true');
  expect(text).toContain('deliberately skipped');
  expect(text).toContain("context.payload.inputs.sha");
  expect(() => checkPublishSmokeGate(workflow)).not.toThrow();
});
