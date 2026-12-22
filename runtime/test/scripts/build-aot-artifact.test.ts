import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { parseAotOptions } from "../../../scripts/release/build-aot-artifact";
import { bunReleaseAssetTarget } from "../../../scripts/release/build-portable-artifact";

const root = resolve(import.meta.dir, "../../..");

test("AOT options accept only release targets", () => {
  expect(parseAotOptions(["--target", "linux-x64"])).toMatchObject({ target: "linux-x64" });
  expect(parseAotOptions(["--target=linux-x64-baseline"])).toMatchObject({ target: "linux-x64-baseline" });
  expect(parseAotOptions(["--target", "linux-arm64"])).toMatchObject({ target: "linux-arm64" });
  expect(parseAotOptions(["--target", "macos-arm64"])).toMatchObject({ target: "macos-arm64" });
  expect(parseAotOptions(["--target", "windows-x64"])).toMatchObject({ target: "windows-x64" });
  expect(() => parseAotOptions(["--target", "freebsd-x64"])).toThrow("Unsupported AOT target");
  expect(() => parseAotOptions(["--experimental-aot"])).toThrow("Unknown option");
});

test("Bun ARM64 compile targets use aarch64 release assets", () => {
  expect(bunReleaseAssetTarget("linux-arm64")).toBe("linux-aarch64");
  expect(bunReleaseAssetTarget("darwin-arm64")).toBe("darwin-aarch64");
  expect(bunReleaseAssetTarget("linux-x64-baseline")).toBe("linux-x64-baseline");
  expect(bunReleaseAssetTarget("windows-x64")).toBe("windows-x64");
});

test("AOT builder pins the exact Bun target and includes platform installers", () => {
  const source = readFileSync(join(root, "scripts/release/build-aot-artifact.ts"), "utf8");
  expect(source).toContain("downloadBunReleaseBinary(spec.bun, work)");
  expect(source).toContain("install-aot-unix.sh");
  expect(source).toContain("install-aot-windows.ps1");
  expect(source).toContain("`bun-${spec.bun}`");
  const unixInstaller = readFileSync(join(root, "scripts/release/install-aot-unix.sh"), "utf8");
  expect(unixInstaller).not.toContain("chmod 755 --");
});

test("AOT container composition is pinned and includes only Bun beside the AOT executables", () => {
  const dockerfile = readFileSync(join(root, "Dockerfile"), "utf8");
  const builder = readFileSync(join(root, "scripts/docker/build-aot-tools.sh"), "utf8");
  expect(dockerfile).toContain("PICLAW_AOT_OUT=/home/agent/piclaw-aot");
  expect(dockerfile).toContain("/home/agent/piclaw-aot/bin/");
  const buildTools = dockerfile.indexOf("RUN /tmp/build-aot-tools.sh");
  expect(buildTools).toBeGreaterThan(0);
  for (const input of [
    "skel/ /home/agent/piclaw/skel/",
    "qualification/native/src/provenance.ts /home/agent/piclaw/qualification/native/src/provenance.ts",
    "qualification/native/provenance*.json /home/agent/piclaw/qualification/native/",
  ]) {
    const copy = dockerfile.indexOf(`COPY --chown=agent:agent ${input}`);
    expect(copy).toBeGreaterThanOrEqual(0);
    expect(copy).toBeLessThan(buildTools);
  }
  expect(dockerfile).not.toContain("PICLAW_AOT_OUT=/opt/piclaw-aot");
  expect(dockerfile).toContain("COPY --from=installed-runtime /usr/local/lib/bun/bin/bun");
  expect(dockerfile).not.toContain("COPY --from=installed-runtime /usr/local/lib/bun/install/global");
  expect(dockerfile).toContain("/usr/local/bin/imgcat");
  expect(dockerfile).toContain("/usr/local/bin/dip");
  const dipVersion = readFileSync(join(root, "DIP_VERSION"), "utf8").trim();
  expect(dipVersion).toMatch(/^\d+\.\d+\.\d+$/);
  expect(dockerfile).toContain(`ARG DIP_VERSION="${dipVersion}"`);
  expect(builder).toContain(`[[ $DIP_VERSION == ${dipVersion} ]]`);
  for (const arch of ["x64", "arm64"]) {
    expect(builder).toMatch(new RegExp(`linux-${arch}\\*\\) expected=[0-9a-f]{64};;`));
  }
  expect(builder).toContain("compiled-imgcat-build.ts");
});
