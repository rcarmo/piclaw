import { expect, test } from "bun:test";
import { readFileSync, readlinkSync } from "node:fs";
import { dirname, resolve } from "node:path";
import currentProvenance from "../../../qualification/native/provenance-1.10.0.json";

const fingerprints = {
  "anthropic.js": "835268caed5dab6a0c7f157c551ed59a00635c76305e6e0c41b579c41aa07bc5",
  "openrouter.js": "b69e807ed855095aa17b2c0d1a15f350c77e3a49f2a66853f227916daacb4703",
  "callback-server.js": "2dda468f4937edcf7bb5e8528de4bf7753efbe5b48610a3f9ea47ff2c4908ede",
  "pkce.js": "d54668654e89d6fe6994a09a7f9399e732a411fcb31c99eb8b5e60349763708c"
};
const browserModes = ["manual-success", "callback-success", "callback-invalid-first", "callback-denied", "token-denied", "malformed-json", "cancel-prompt", "cancel-exchange", "pre-abort"];
const copyModes = ["code-state", "bare-code", "query", "callback-url", "unrelated-url", "empty", "bad-state", "denied", "malformed-json", "cancel-prompt", "cancel-exchange", "refresh-denied", "cancel-refresh", "unknown-selection", "cancel-selection", "pre-abort-selection", "pre-abort-manual"];

function assertMatrix(receipt: any) {
  expect(receipt).toMatchObject({ scope: "public_anthropic_browser_copy_code_and_openrouter_methods_only",
    bootstrapRequests: 0, credentialPersistence: "none", inference: "not_invoked", networkGuard: "distinct_loopback_only_os_namespace_guarded_fetch_and_owned_ipv4_callbacks" });
  expect(receipt.results.map((row: { provider: string; mode: string }) => [row.provider, row.mode])).toEqual(
    ["anthropic", "openrouter"].flatMap(provider => [...browserModes, provider === "anthropic" ? "manual-bad-state" : "missing-key"].map(mode => [provider, mode])));
  for (const row of receipt.results) {
    expect(row.status).toBe("pass"); expect(row.requests.unexpected).toBe(0);
    expect(row.selectionPrompts).toBe(row.provider === "anthropic" ? 1 : 0);
    const exchanged = !["cancel-prompt", "callback-denied", "manual-bad-state", "pre-abort"].includes(row.mode);
    const success = ["manual-success", "callback-success", "callback-invalid-first"].includes(row.mode);
    expect(row.requests.exchange).toBe(exchanged ? 1 : 0);
    expect(row.requests.callback).toBe(row.mode === "callback-invalid-first" ? 2 : row.mode.startsWith("callback-") ? 1 : 0);
    expect(row.requests.refresh).toBe(row.provider === "anthropic" && success ? 1 : 0);
    expect(row.pkceVerified).toBe(exchanged);
    expect(row.manualPromptCancelled).toBe(row.mode.startsWith("callback-") || row.mode === "cancel-prompt");
    expect(row.callbackServerReleased).toBe(row.mode !== "pre-abort");
    expect(row.preAbortNotificationObserved).toBe(false);
    expect(row.preAbortRejectionOwner).toBe(row.mode === "pre-abort" ? row.provider === "anthropic" ? "host_selection_prompt" : "sdk_before_notification" : "not_applicable");
    expect(row.lateEvents).toBe(0); expect(row.lateRequests).toBe(0); expect(row.postSettlementObservationMs).toBe(100);
    expect(row.transportCancellationObserved).toBe(row.mode === "cancel-exchange");
  }
  expect(receipt.copyCodeResults.map((row: { mode: string }) => row.mode)).toEqual(copyModes);
  for (const row of receipt.copyCodeResults) {
    const noPrompt = ["unknown-selection", "cancel-selection", "pre-abort-selection"].includes(row.mode);
    const noExchange = noPrompt || ["empty", "bad-state", "cancel-prompt", "pre-abort-manual"].includes(row.mode);
    const success = ["code-state", "bare-code", "query", "callback-url", "unrelated-url", "refresh-denied", "cancel-refresh"].includes(row.mode);
    expect(row.status).toBe("pass"); expect(row.requests.unexpected).toBe(0); expect(row.requests.selection).toBe(1);
    expect(row.requests.manual).toBe(noPrompt ? 0 : 1); expect(row.requests.url).toBe(noPrompt ? 0 : 1);
    expect(row.requests.exchange).toBe(noExchange ? 0 : 1); expect(row.requests.refresh).toBe(success ? 1 : 0);
    expect(row.noListenerAtBoundaries).toBe(true); expect(row.fixedExchangeRedirect).toBe(!noExchange);
    expect(row.providedStateValidated).toBe(row.mode === "bad-state");
    expect(row.transportCancellationObserved).toBe(["cancel-exchange", "cancel-refresh"].includes(row.mode));
    expect(row.manualCancellationObserved).toBe(row.mode === "cancel-prompt");
    expect(row.preAbortRejectionOwner).toBe(row.mode === "pre-abort-selection" ? "host_selection_prompt" : row.mode === "pre-abort-manual" ? "host_manual_prompt_after_sdk_notification" : "not_applicable");
    expect(row.lateEvents).toBe(0); expect(row.lateRequests).toBe(0); expect(row.postSettlementObservationMs).toBe(100);
  }
}

test("historical 1.6.0 browser/copy-code receipt preserves the measured outcomes", () => {
  const receipt = JSON.parse(readFileSync(resolve(import.meta.dir, "../../../docs/design/earendil-agent-harness-integration-adr/evidence/receipts/earendil-160-provider-browser-bun.json"), "utf8"));
  expect(receipt).toMatchObject({ version: "1.6.0", runtime: "Bun 1.4.4", sdkFileSha256: fingerprints });
  assertMatrix(receipt);
});

test("1.10.0 browser/copy-code methods preserve the synthetic matrix", async () => {
  const probe = resolve(import.meta.dir, "fixtures/provider-browser-matrix-120.mjs");
  const path = `${dirname(process.execPath)}:/usr/bin:/bin`;
  const child = Bun.spawn(["sudo", "-n", "unshare", "--net", "/bin/sh", "-c",
    'ip link set lo up && exec setpriv --reuid="$1" --regid="$2" --clear-groups --bounding-set=-all --inh-caps=-all --ambient-caps=-all --no-new-privs env -i PATH="$3" HOME=/nonexistent PI_OFFLINE=1 PI_TELEMETRY=0 OTEL_SDK_DISABLED=true PI_OAUTH_CALLBACK_HOST=127.0.0.1 SYNTHETIC_PARENT_NETNS="$4" SYNTHETIC_EXPECT_UID="$1" timeout --kill-after=2s 25s "$5" --no-env-file "$6"',
    "provider-browser-matrix", String(process.getuid?.()), String(process.getgid?.()), path,
    readlinkSync("/proc/self/ns/net"), process.execPath, probe], {
    env: { PATH: path, HOME: "/nonexistent" }, stdin: "ignore", stdout: "pipe", stderr: "pipe",
  });
  const timer = setTimeout(() => child.kill("SIGKILL"), 30_000);
  try {
    const [exit, out, err] = await Promise.all([child.exited, new Response(child.stdout).text(), new Response(child.stderr).text()]);
    expect(err).toBe("");
    expect(exit).toBe(0);
    const receipt = JSON.parse(out);
    const files = currentProvenance.packages.find(pkg => pkg.name === "@earendil-works/pi-ai")?.files as Record<string, string>;
    const currentHashes = Object.fromEntries(Object.keys(fingerprints).map(file => [file, files[`dist/auth/oauth/${file}`]]));
    expect(receipt).toMatchObject({ version: "1.10.0", runtime: `Bun ${Bun.version}`, sdkFileSha256: currentHashes });
    assertMatrix(receipt);
  } finally { clearTimeout(timer); if (child.exitCode === null) child.kill("SIGKILL"); await child.exited; }
}, 35_000);

test("browser fixture refuses an ordinary network namespace before SDK imports", async () => {
  const child = Bun.spawn([process.execPath, "--no-env-file", resolve(import.meta.dir, "fixtures/provider-browser-matrix-120.mjs")], {
    env: { PATH: process.env.PATH, TMPDIR: process.env.TMPDIR, HOME: "/nonexistent", SYNTHETIC_PARENT_NETNS: readlinkSync("/proc/self/ns/net"), SYNTHETIC_EXPECT_UID: String(process.getuid?.()) }, stdout: "pipe", stderr: "pipe",
  });
  const timer = setTimeout(() => child.kill("SIGKILL"), 5000);
  try {
    const [exit, out, err] = await Promise.all([child.exited, new Response(child.stdout).text(), new Response(child.stderr).text()]);
    expect(exit).not.toBe(0); expect(out).toBe(""); expect(err).toContain("A distinct network namespace is required.");
  } finally { clearTimeout(timer); if (child.exitCode === null) child.kill("SIGKILL"); await child.exited; }
});
