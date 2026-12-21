import { describe, expect, test } from "bun:test";
import { copyFileSync, existsSync, lstatSync, mkdirSync, readFileSync, readdirSync, symlinkSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { createTempWorkspace } from "../helpers.js";
import { coreCatalogEntries, prepareCoreAddons, readCoreAddonLock } from "../../../scripts/release/prepare-core-addons.js";

const repo = join(import.meta.dir, "../../..");

describe("core add-on release preparation", () => {
  test("pins precisely the catalog-tagged core entries", () => {
    const catalog = JSON.parse(readFileSync(join(repo, "release/core-addons/catalog.json"), "utf8"));
    const pins = readCoreAddonLock().addons;
    expect(coreCatalogEntries(catalog).map((item) => item.slug)).toEqual(pins.map((pin) => pin.slug));
    expect(pins).toHaveLength(3);
    expect(pins.some(pin => pin.slug === 'delegate')).toBe(false);
    expect(pins.some(pin => pin.slug === 'plan-sidebar')).toBe(false);
    expect(pins.some(pin => pin.slug === 'session-dashboard')).toBe(false);
    expect(pins.some(pin => pin.slug === 'goal')).toBe(false);
  });

  test("accepts a Windows CRLF checkout without weakening the catalog checksum", () => {
    const ws = createTempWorkspace("piclaw-core-catalog-eol-");
    try {
      const catalog = join(ws.base, "catalog.json");
      const original = readFileSync(join(repo, "release/core-addons/catalog.json"), "utf8");
      writeFileSync(catalog, original.replace(/\r?\n/g, "\r\n"));
      expect(readCoreAddonLock(join(repo, "release/core-addons.lock.json"), catalog).addons).toEqual(readCoreAddonLock().addons);
      writeFileSync(catalog, original.replace("\"core\"", "\"other\"").replace(/\r?\n/g, "\r\n"));
      expect(() => readCoreAddonLock(join(repo, "release/core-addons.lock.json"), catalog)).toThrow("Catalog snapshot checksum mismatch");
    } finally { ws.cleanup(); }
  });

  test("uses a hoisted linker for the generated offline seed", () => {
    expect(readFileSync(join(repo, "scripts/release/prepare-core-addons.ts"), "utf8")).toContain("--linker=hoisted");
  });

  test("builds a portable vendored seed from the installed packages", async () => {
    const ws = createTempWorkspace("piclaw-core-pack-");
    try {
      const target = join(ws.base, "seed");
      const pins = readCoreAddonLock().addons;
      await prepareCoreAddons({
        outputDir: target,
        install: cwd => {
          for (const pin of pins) {
            const manifest = join(cwd, "node_modules", pin.name, "package.json");
            mkdirSync(dirname(manifest), { recursive: true });
            writeFileSync(manifest, JSON.stringify({ name: pin.name, version: pin.version }));
          }
          const bin = join(cwd, "node_modules/.bin");
          mkdirSync(bin, { recursive: true });
          symlinkSync(join(cwd, "node_modules", pins[0].name, "package.json"), join(bin, "addon-entry"));
          symlinkSync(join(cwd, "node_modules", pins[0].name, "package.json"), join(cwd, "node_modules", "portable-link"));
        },
      });
      for (const pin of pins) {
        expect(JSON.parse(readFileSync(join(target, "node_modules", pin.name, "package.json"), "utf8")).version).toBe(pin.version);
      }
      const symlinks: string[] = [];
      const visit = (dir: string): void => {
        for (const entry of readdirSync(dir)) {
          const path = join(dir, entry);
          const stat = lstatSync(path);
          if (stat.isSymbolicLink()) symlinks.push(path);
          else if (stat.isDirectory()) visit(path);
        }
      };
      visit(target);
      expect(symlinks).toEqual([]);
      expect(existsSync(join(target, "node_modules/.bin"))).toBe(false);
      expect(JSON.parse(readFileSync(join(target, "package.json"), "utf8")).dependencies[pins[0].name]).toBe(pins[0].url);
    } finally { ws.cleanup(); }
  }, 90_000);

  test("fails closed when catalog snapshot or tarball bytes change", async () => {
    const ws = createTempWorkspace("piclaw-core-tamper-");
    try {
      const archives = join(ws.base, "tarballs");
      mkdirSync(archives);
      for (const pin of readCoreAddonLock().addons) {
        copyFileSync(join(repo, "release/core-addons/tarballs", `${pin.slug}.tgz`), join(archives, `${pin.slug}.tgz`));
      }
      writeFileSync(join(archives, `${readCoreAddonLock().addons[0].slug}.tgz`), new Uint8Array([1, 2, 3]));
      const target = join(ws.base, "seed");
      await expect(prepareCoreAddons({ outputDir: target, tarballsDir: archives })).rejects.toThrow("Checksum mismatch");
      expect(existsSync(target)).toBe(false);
    } finally { ws.cleanup(); }
  });
});
