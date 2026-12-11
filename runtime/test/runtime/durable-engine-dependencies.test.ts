import { expect, test } from "bun:test";
import { copyFileSync, mkdtempSync, mkdirSync, writeFileSync, rmSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { assertDurableEngineDependencies, DURABLE_ENGINE_SDK_PACKAGES } from "../../src/runtime/durable-engine-dependencies.js";

const repo = resolve(import.meta.dir, "../../..");
test("startup admits the single patched SDK and rejects stock or shadowing copies", () => {
  const root = mkdtempSync(join(process.env.PICLAW_WORKSPACE!, "engine-dependencies-"));
  const engine = join(root, "runtime/durable-engine");
  const manifest = (folder: string, short: string, version: string) => {
    const dir = join(folder, "node_modules/@earendil-works", short);
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, "package.json"), JSON.stringify({ name: `@earendil-works/${short}`, version }));
    return dir;
  };
  const copy = (short: string, path: string) => {
    const dir = manifest(root, short, "1.10.0");
    mkdirSync(dirname(join(dir, path)), { recursive: true });
    copyFileSync(join(repo, "node_modules/@earendil-works", short, path), join(dir, path));
  };
  try {
    mkdirSync(engine, { recursive: true });
    for (const short of ["pi-coding-agent", ...DURABLE_ENGINE_SDK_PACKAGES]) manifest(root, short, "1.10.0");
    expect(() => assertDurableEngineDependencies(root)).toThrow("legacy fallback is disabled");
    copy("pi-ai", "dist/api/openai-codex-responses.js");
    copy("pi-durable", "dist/harness/harness.js");
    expect(() => assertDurableEngineDependencies(root)).not.toThrow();
    manifest(engine, "pi-ai", "1.10.0");
    expect(() => assertDurableEngineDependencies(root)).toThrow("incompatible");
    rmSync(join(engine, "node_modules"), { recursive: true });
    manifest(root, "pi-durable", "1.9.0");
    expect(() => assertDurableEngineDependencies(root)).toThrow("incompatible");
  } finally { rmSync(root, { recursive: true, force: true }); }
});
