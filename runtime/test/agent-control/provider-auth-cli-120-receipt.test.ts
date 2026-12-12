import { expect, test } from "bun:test";
import { createHash } from "node:crypto";
import { existsSync, mkdtempSync, readFileSync, readlinkSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
const root = resolve(import.meta.dir, "../../..");
const artifactPath = resolve(root, "runtime/test/fixtures/earendil-package-admission/cli-artifact-1.10.0.json");
const digest = (path: string) => createHash("sha256").update(readFileSync(path)).digest("hex");
const artifact = JSON.parse(readFileSync(artifactPath, "utf8"));

test("1.10.0 CLI artifact and measured outcomes remain separate from historical receipts", () => {
  expect(digest(resolve(root, "runtime/test/fixtures/earendil-package-admission/cli-artifact-1.6.0.json"))).toBe("9640edebe60d5954eecce994df65fc3880ff3a70cbcbcf546b80bb6d2c5edd9e");
  expect(artifact.version).toBe("1.10.0"); expect(artifact.gitHead).toBe("23b38e60d3506a7fefc2b31db65e680f4d7a8350");
  const registry = JSON.parse(readFileSync(resolve(root, "runtime/test/fixtures/earendil-package-admission/registry-1.10.0.json"), "utf8"));
  for (const pkg of artifact.packages) {
    const published = registry.find((entry: { name: string }) => entry.name === pkg.name);
    expect(pkg.version).toBe(published.version); expect(pkg.gitHead).toBeNull(); expect(pkg.registryGitHead).toBe("omitted"); expect(published.gitHead).toBeUndefined();
    expect(pkg.shasum).toBe(published.dist.shasum); expect(pkg.integrity).toBe(published.dist.integrity);
    expect(pkg.treeSha256).toMatch(/^[a-f0-9]{64}$/); expect(pkg.files).toBeGreaterThan(800);
  }
  const packageRoot = dirname(dirname(fileURLToPath(import.meta.resolve("@earendil-works/pi-coding-agent"))));
  const manifest = JSON.parse(readFileSync(resolve(packageRoot, "package.json"), "utf8"));
  expect(manifest.version).toBe("1.10.0"); expect(manifest.bin.pi).toBe(artifact.bin); expect(artifact.bin).toBe("dist/bundle/cli.js");
  const bundle = resolve(packageRoot, "dist/bundle"), files = [...new Bun.Glob("**/*.js").scanSync(bundle)].sort();
  expect(files.length).toBe(artifact.bundleFileCount);
  expect(createHash("sha256").update(files.map(file => `${file}\0${digest(resolve(bundle, file))}\n`).join("")).digest("hex")).toBe(artifact.bundleSha256);
  const aiRoot = dirname(dirname(fileURLToPath(import.meta.resolve("@earendil-works/pi-ai"))));
  for (const [file, sha] of Object.entries(artifact.sdkFileSha256)) {
    if (typeof sha !== "string") throw new Error("Invalid OAuth fingerprint.");
    expect(digest(resolve(aiRoot, "dist/auth/oauth", file))).toBe(sha);
  }
  const receipt = JSON.parse(readFileSync(resolve(root, "docs/design/earendil-agent-harness-integration-adr/evidence/receipts/earendil-1100-packaged-cli-auth-bun.json"), "utf8"));
  expect(receipt.version).toBe("1.10.0"); expect(receipt.runtime).toBe("Bun 1.4.5"); expect(receipt.artifactReceiptSha256).toBe(digest(artifactPath)); expect(receipt.bundleSha256).toBe(artifact.bundleSha256);
  expect(receipt.results.map((row: { provider: string; mode: string }) => [row.provider, row.mode])).toEqual(
    ["openai", "openai-codex"].flatMap(provider => ["success", "denied", "bad-state", "cancel", "provider-only"].map(mode => [provider, mode])));
  for (const row of receipt.results) {
    expect(row.status).toBe("pass"); expect(row.version).toBe("1.10.0"); expect(row.runtime).toBe("Bun 1.4.5");
    expect(row.unexpectedFetchRequests).toBe(0); expect(row.inference).toBe("not_invoked"); expect(row.bundleSha256).toBe(artifact.bundleSha256);
    expect(row.credentialPersistence).toBe(row.mode === "success" ? "disposable_profile" : "none");
    expect(row.tokenRequests).toBe(["success", "denied"].includes(row.mode) ? 1 : 0);
    if (row.mode === "provider-only") {
      expect(row.exitCode).toBe(1); expect(row.diagnostic).toBe("provider_requires_model"); expect(row.browserLauncher).toBe("not_invoked");
    } else {
      expect(row.browserLauncher).toBe("test_owned_noop"); expect(row.cliExit).toBe("restored_editor_quit_0"); expect(row.externalEgress).toBe("os_namespace_denied");
      expect(row.networkGuard).toBe("distinct_loopback_only_os_namespace_and_stable_preload");
      expect(row.bundleFileCount).toBe(artifact.bundleFileCount); expect(row.sdkFileSha256).toEqual(artifact.sdkFileSha256);
      expect(row.codexBrowserChoiceVerified).toBe(row.provider === "openai-codex"); expect(row.hostIdVerified).toBe(row.provider === "openai");
    }
  }
});

test("the shared modular launcher passed all isolated CLI sign-in cases", async () => {
  const { resolvePiCli } = await import("../../scripts/pi-cli.ts");
  const cli = resolvePiCli(root);
  const receipt = JSON.parse(readFileSync(resolve(root, "docs/design/earendil-agent-harness-integration-adr/evidence/receipts/earendil-1100-shared-cli-auth-bun.json"), "utf8"));
  expect(receipt).toMatchObject({ version: "1.10.0", launcher: "runtime/scripts/pi-cli.ts", entrypoint: "dist/cli.js", entrypointSha256: digest(cli), artifactReceiptSha256: digest(artifactPath) });
  expect(receipt.results.map((row: { provider: string; mode: string }) => [row.provider, row.mode])).toEqual(
    ["openai", "openai-codex"].flatMap(provider => ["success", "denied", "bad-state", "cancel", "provider-only"].map(mode => [provider, mode])),
  );
  for (const row of receipt.results) expect(row).toMatchObject({ status: "pass", inference: "not_invoked", unexpectedFetchRequests: 0 });
});

test("1.10.0 CLI fixture rejects ordinary-namespace execution before creating a profile", async () => {
  const scratch = mkdtempSync(resolve(tmpdir(), "cli100-refusal-"));
  const child = Bun.spawn([process.execPath, "--no-env-file", resolve(import.meta.dir, "fixtures/packaged-cli-auth-120.ts"), "openai", "success", scratch, readlinkSync("/proc/self/ns/net")], {
    env: { PATH: "/usr/bin:/bin", HOME: "/nonexistent", SYNTHETIC_EXPECT_UID: String(process.getuid?.()) }, stdout: "pipe", stderr: "pipe",
  });
  const timer = setTimeout(() => child.kill("SIGKILL"), 5000);
  try {
    const [exit, out, err] = await Promise.all([child.exited, new Response(child.stdout).text(), new Response(child.stderr).text()]);
    expect(exit).not.toBe(0); expect(out).toBe(""); expect(err).toContain("A distinct network namespace is required."); expect(existsSync(resolve(scratch, "agent"))).toBe(false);
  } finally { clearTimeout(timer); if (child.exitCode === null) child.kill("SIGKILL"); await child.exited; rmSync(scratch, { recursive: true, force: true }); }
});
