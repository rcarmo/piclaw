import "./src/test-guard.js";
import { expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { SettingsManager } from "../../node_modules/@earendil-works/pi-coding-agent";
import { inspectAddonInstall, loadApplicationExtensionCatalog } from "../../runtime/durable-engine/src/host-extension-catalog.ts";

for (const mode of ["individual", "aggregate"] as const) test(`retired installed Goal is not evaluated: ${mode}`, async () => {
  const dir = mkdtempSync(join(import.meta.dir, ".qualification-goal-"));
  const individual = join(dir, ".pi/extensions/node_modules/@rcarmo/piclaw-addon-goal");
  const aggregate = join(dir, ".pi/extensions/node_modules/@rcarmo/piclaw-addons");
  const pkg = mode === "individual" ? individual : aggregate;
  mkdirSync(pkg, { recursive: true });
  mkdirSync(join(dir, "agent"));
  const poison = 'throw Error("RETIRED_GOAL_MUST_NOT_BE_EVALUATED")';
  if (mode === "individual") {
    writeFileSync(join(pkg, "package.json"), JSON.stringify({ name: "@rcarmo/piclaw-addon-goal", version: "0.1.52", pi: { extensions: ["index.ts"], runtime: { entries: ["runtime.ts"], load: "startup" }, web: { entries: ["web/index.ts"] } } }));
    writeFileSync(join(pkg, "index.ts"), poison);
  } else {
    mkdirSync(join(pkg, "addons/goal/web"), { recursive: true });
    writeFileSync(join(pkg, "package.json"), JSON.stringify({ name: "@rcarmo/piclaw-addons", version: "2.0.0", pi: { extensions: ["addons/goal/index.ts"], runtime: { entries: ["addons/goal/runtime.ts"], load: "startup" }, web: { entries: ["addons/goal/web/index.ts"] } } }));
    for (const file of ["addons/goal/index.ts", "addons/goal/runtime.ts", "addons/goal/web/index.ts"]) {
      mkdirSync(join(pkg, file, ".."), { recursive: true }); writeFileSync(join(pkg, file), poison);
    }
  }
  try {
    const catalog = await loadApplicationExtensionCatalog({ cwd: dir, agentDir: join(dir, "agent"), settingsManager: SettingsManager.inMemory() });
    expect(catalog.extensions).toEqual([]);
    expect(inspectAddonInstall("@rcarmo/piclaw-addon-goal", "0.1.52", individual)).toEqual({ supportedVersion: "built-in", problem: expect.stringContaining("retired Goal add-on") });
    catalog.runtime.invalidate("fixture ended");
  } finally { rmSync(dir, { recursive: true, force: true }); }
});
