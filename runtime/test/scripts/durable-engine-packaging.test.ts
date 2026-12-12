import { expect, test } from "bun:test";
import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { DURABLE_ENGINE_SDK_PACKAGES } from "../../src/runtime/durable-engine-dependencies.js";

const root = resolve(import.meta.dir, "../../..");
const text = (path: string) => readFileSync(resolve(root, path), "utf8");

test("packages carry native source and apply both SDK patches at the shared install root", () => {
  const pkg = JSON.parse(text("package.json"));
  const { sdkVersion } = JSON.parse(text("scripts/native-gate-contract.json"));
  for (const path of ["runtime/durable-engine/src", ...Object.values(pkg.patchedDependencies)]) expect(pkg.files).toContain(path);
  for (const name of ["pi-coding-agent", ...DURABLE_ENGINE_SDK_PACKAGES]) expect(pkg.overrides[`@earendil-works/${name}`]).toBe(sdkVersion);
  for (const path of ["scripts/install-durable-engine.ts", "runtime/durable-engine/bun.lock", "runtime/durable-engine/package.json"]) {
    expect(pkg.files).not.toContain(path);
    expect(existsSync(resolve(root, path))).toBe(false);
  }
  expect(pkg.patchedDependencies[`@earendil-works/pi-ai@${sdkVersion}`]).toContain("direct-utf8-sse");
  expect(pkg.patchedDependencies[`@earendil-works/pi-durable@${sdkVersion}`]).toContain("piclaw-session-erase");
});

test("install and startup validate the same patched SDK without provisioning another tree", () => {
  const postinstall = text("scripts/postinstall.ts");
  expect(postinstall).toContain("assertDurableEngineDependencies();");
  expect(postinstall).not.toContain('"install",');
  expect(text("scripts/docker/build-piclaw-package.sh")).toContain('"$DEST_REAL/scripts/postinstall.ts"');
  expect(text("scripts/release/build-portable-artifact.ts")).toContain('["run", "scripts/postinstall.ts"], { cwd: appDir, env: installEnv }');
  const bootstrap = text("runtime/src/runtime/bootstrap.ts");
  expect(bootstrap).toContain('await import("../../durable-engine/src/default-application-runtime.js")');
  expect(bootstrap.indexOf("assertDurableEngineDependencies();")).toBeLessThan(bootstrap.indexOf('await import("../../durable-engine/src/default-application-runtime.js")'));
});
