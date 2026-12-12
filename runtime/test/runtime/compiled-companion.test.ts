import { expect, test } from "bun:test";
import { mkdirSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { compiledCompanionPath, companionSha256, verifyCompanion } from "../../src/runtime/compiled-companion.js";
import { createTempWorkspace } from "../helpers.js";

test("compiled companion binds the full file list and its bytes to the executable", () => {
  const ws = createTempWorkspace("compiled-companion-");
  const root = join(ws.workspace, "bin with spaces", "piclaw-assets");
  const payload = join(root, "web/app.js");
  const manifest = join(root, "manifest.json");
  const source = Buffer.from("export const fixture = true;\n");
  const bytes = Buffer.from(JSON.stringify([{ path: "web/app.js", sha256: companionSha256(source) }]));
  const digest = companionSha256(bytes);
  try {
    expect(compiledCompanionPath("web")).toBeUndefined();
    mkdirSync(join(root, "web"), { recursive: true });
    writeFileSync(payload, source);
    expect(() => verifyCompanion(root, digest)).toThrow("Missing manifest.json");
    writeFileSync(manifest, bytes);
    expect(() => verifyCompanion(root, digest)).not.toThrow();
    expect(() => verifyCompanion(root, undefined)).toThrow("Manifest does not match executable");
    writeFileSync(join(root, "web/app.js.gz"), "unexpected");
    expect(() => verifyCompanion(root, digest)).toThrow("Unexpected file:");
    rmSync(join(root, "web/app.js.gz"));
    writeFileSync(payload, "tampered");
    expect(() => verifyCompanion(root, digest)).toThrow("Digest mismatch: web/app.js");
    rmSync(payload);
    expect(() => verifyCompanion(root, digest)).toThrow("Missing or duplicate file: web/app.js");
    if (process.platform !== "win32") {
      symlinkSync(manifest, payload);
      expect(() => verifyCompanion(root, digest)).toThrow("Not a regular companion file:");
    }
  } finally { ws.cleanup(); }
});
