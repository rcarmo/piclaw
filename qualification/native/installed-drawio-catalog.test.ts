import "./src/test-guard.js";
import { test, expect } from "bun:test";
import { mkdtempSync, mkdirSync, readFileSync, writeFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { SettingsManager } from "../../node_modules/@earendil-works/pi-coding-agent";
import { loadApplicationExtensionCatalog, qualifyInstalledDrawio, assertApplicationExtensionCatalogSupported, auditInstalledApplicationAddonSources, inspectAddonInstall } from "../../runtime/durable-engine/src/host-extension-catalog.ts";
import { installDrawioFixture } from "./drawio-fixture.ts";

// Any version declaring a compatible Core range is admitted; there is no per-version pin.
for (const version of ["31.4.5", "31.4.6", "31.5.0"]) test(`Draw.io ${version}: compatible factory and owned vendor prepare/close`, async () => {
  const dir = mkdtempSync(join(import.meta.dir, ".qualification-drawio-"));
  const pkg = await installDrawioFixture(dir);
  const manifest = join(pkg, "package.json"), older = readFileSync(manifest, "utf8");
  const current = older.replace('"version": "31.4.5"', `"version": "${version}"`);
  writeFileSync(manifest, current);
  const agentDir = join(dir, "agent"); mkdirSync(agentDir);
  let catalog: Awaited<ReturnType<typeof loadApplicationExtensionCatalog>> | undefined;
  try {
    const name = "@rcarmo/piclaw-addon-drawio-editor";
    expect(inspectAddonInstall(name, version, pkg)).toEqual({ supportedVersion: version });
    expect(inspectAddonInstall(name, "31.4.7")).toEqual({ supportedVersion: "31.4.7" });
    expect(inspectAddonInstall(name, "31.4.7", pkg)?.problem).toContain("does not match");
    expect(inspectAddonInstall(name, version === "31.4.5" ? "31.4.6" : "31.4.5", pkg)?.problem).toContain("does not match");
    expect(inspectAddonInstall(name, "31.4.8", undefined, ">=1.8.0")).toEqual({ supportedVersion: "31.4.8" });
    expect(inspectAddonInstall(name, "31.4.8", undefined, ">=99.0.0")?.problem).toContain("supports Core >=99.0.0");
    expect(auditInstalledApplicationAddonSources(dir).profiles).toEqual([expect.objectContaining({ name, version, compatibleVersions: ">=1.8.0" })]);
    catalog = await loadApplicationExtensionCatalog({ cwd: dir, agentDir, settingsManager: SettingsManager.inMemory() });
    const q = await qualifyInstalledDrawio(catalog, dir);
    expect(q).toBeDefined();
    assertApplicationExtensionCatalogSupported(catalog, undefined, undefined, undefined, q);
    const host = q!.addon.bindDrawioVendorHost({ assertCurrent: q!.assertCurrent, baseDir: pkg, cwd: dir, cacheDir: join(dir, "cache") });
    try {
      await host.prepare();
      expect(readFileSync(join(dir, "cache/index.html"), "utf8")).toBe("DRAWIO_NATIVE_FIXTURE");
      let current = true;
      const opened: string[] = [];
      const tool = q!.addon.createDrawioEditorTool({ cwd: dir, authority: {
        assertCurrent() { if (!current) throw Error("revoked"); },
        async openWorkspaceFile(path) { opened.push(path); return { ok: true, opened: true }; },
      } });
      await tool.execute("new", { path: "nested/new.drawio" }, undefined, undefined, undefined as never);
      expect(readFileSync(join(dir, "nested/new.drawio"), "utf8")).toContain("<mxfile");
      writeFileSync(join(dir, "nested/new.drawio"), "PRESERVED");
      await tool.execute("existing", { path: "nested/new.drawio" }, undefined, undefined, undefined as never);
      expect(readFileSync(join(dir, "nested/new.drawio"), "utf8")).toBe("PRESERVED");
      current = false;
      await expect(tool.execute("cancelled", { path: "denied/new.drawio" }, undefined, undefined, undefined as never)).rejects.toThrow("revoked");
      expect(opened).toEqual(["nested/new.drawio", "nested/new.drawio"]);
    } finally { await host.close(); }
    await expect(host.prepare()).rejects.toThrow("closed");
    if (version !== "31.4.5") {
      writeFileSync(manifest, older); // A different installed manifest cannot inherit this loaded factory's snapshot.
      expect(inspectAddonInstall(name, "31.4.5", pkg)).toEqual({ supportedVersion: "31.4.5" });
      expect(() => q!.assertCurrent()).toThrow("source changed");
    }
    writeFileSync(manifest, current + "\n");
    expect(inspectAddonInstall(name, version, pkg)).toEqual({ supportedVersion: version });
    expect(() => q!.assertCurrent()).toThrow("source changed");
  } finally { catalog?.runtime.invalidate("fixture ended"); rmSync(dir, { recursive: true, force: true }); }
});

test("actual Draw.io with an incompatible declared Core range denied before native qualification", async () => {
  const dir = mkdtempSync(join(import.meta.dir, ".qualification-drawio-"));
  const pkg = await installDrawioFixture(dir);
  const agentDir = join(dir, "agent"); mkdirSync(agentDir);
  writeFileSync(join(pkg, "package.json"), readFileSync(join(pkg, "package.json"), "utf8").replace('"compatibleVersions": ">=1.8.0"', '"compatibleVersions": ">=99.0.0"'));
  expect(readFileSync(join(pkg, "package.json"), "utf8")).toContain(">=99.0.0");
  let catalog: Awaited<ReturnType<typeof loadApplicationExtensionCatalog>> | undefined;
  try {
    catalog = await loadApplicationExtensionCatalog({ cwd: dir, agentDir, settingsManager: SettingsManager.inMemory() });
    expect(catalog.extensions).toEqual([]);
    expect(catalog.errors).toEqual([]);
  } finally { catalog?.runtime.invalidate('fixture ended'); rmSync(dir, { recursive: true, force: true }); }
});

test("Draw.io loose vendor declaration requires a packaged entry before install", async () => {
  const dir = mkdtempSync(join(import.meta.dir, ".qualification-drawio-"));
  try {
    const pkg = await installDrawioFixture(dir);
    const manifest = join(pkg, "package.json");
    const json = JSON.parse(readFileSync(manifest, "utf8"));
    json.files = json.files.map((file: string) => file === "vendor.tar.gz" ? "vendor" : file);
    writeFileSync(manifest, JSON.stringify(json));
    expect(inspectAddonInstall(json.name, json.version, pkg).problem).toContain("missing its installed vendor files");
    mkdirSync(join(pkg, "vendor"));
    writeFileSync(join(pkg, "vendor/index.html"), "<html></html>");
    expect(inspectAddonInstall(json.name, json.version, pkg)).toEqual({ supportedVersion: json.version });
  } finally { rmSync(dir, { recursive: true, force: true }); }
});
