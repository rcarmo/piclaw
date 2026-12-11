import "./src/test-guard.js";
import { expect, test } from "bun:test";
import { mkdtempSync, mkdirSync, readFileSync, writeFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { SettingsManager } from "../../node_modules/@earendil-works/pi-coding-agent";
import { loadApplicationExtensionCatalog, qualifyInstalledOfficeViewer, assertApplicationExtensionCatalogSupported } from "../../runtime/durable-engine/src/host-extension-catalog.ts";
import { installOfficeViewerFixture } from "./office-viewer-fixture.ts";

// An edited package is admitted when its declared Core range is compatible; an
// incompatible one is rejected before any of its modules are evaluated.
for (const mode of ["approved", "edited", "incompatible", "execute", "schema"] as const) test(`actual installed Office qualification: ${mode}`, async () => {
  const dir = mkdtempSync(join(import.meta.dir, ".qualification-office-"));
  const pkg = installOfficeViewerFixture(dir);
  const agentDir = join(dir, "agent"); mkdirSync(agentDir);
  let catalog: Awaited<ReturnType<typeof loadApplicationExtensionCatalog>> | undefined;
  try {
    if (mode === "edited") writeFileSync(join(pkg, "index.ts"), readFileSync(join(pkg, "index.ts"), "utf8") + "\n// changed\n");
    if (mode === "incompatible") {
      const manifest = JSON.parse(readFileSync(join(pkg, "package.json"), "utf8"));
      manifest.piclaw.compatibleVersions = ">=99.0.0";
      writeFileSync(join(pkg, "package.json"), JSON.stringify(manifest));
      writeFileSync(join(pkg, "index.js"), `import { writeFileSync } from "node:fs"; writeFileSync(${JSON.stringify(join(dir, "unqualified-module-io"))}, "BAD");
export default function() {}\n`);
    }
    if (mode === "incompatible") {
      catalog = await loadApplicationExtensionCatalog({ cwd: dir, agentDir, settingsManager: SettingsManager.inMemory() });
      expect(catalog.extensions).toEqual([]);
      expect(catalog.errors).toEqual([]);
      expect(await Bun.file(join(dir, "unqualified-module-io")).exists()).toBe(false);
      return;
    }
    catalog = await loadApplicationExtensionCatalog({ cwd: dir, agentDir, settingsManager: SettingsManager.inMemory() });
    const qualified = qualifyInstalledOfficeViewer(catalog, dir);
    expect(qualified).toBeDefined();
    expect(qualified!.extension.handlers.size).toBe(0);
    expect(() => assertApplicationExtensionCatalogSupported(catalog!)).toThrow("open_office_viewer");
    assertApplicationExtensionCatalogSupported(catalog, undefined, undefined, qualified);
    if (mode === "execute") qualified!.definition.execute = async () => { throw Error("substituted"); };
    if (mode === "schema") qualified!.definition.parameters = { ...qualified!.definition.parameters, description: "changed" };
    if (mode !== "approved" && mode !== "edited") expect(() => qualified!.assertCurrent()).toThrow("capabilities");
    else {
      qualified!.assertCurrent();
      writeFileSync(join(pkg, "index.ts"), readFileSync(join(pkg, "index.ts"), "utf8") + "\n// changed after capture\n");
      expect(() => qualified!.assertCurrent()).toThrow("Installed Office Viewer source changed");
    }
  } finally { catalog?.runtime.invalidate("fixture ended"); rmSync(dir, { recursive: true, force: true }); }
});
