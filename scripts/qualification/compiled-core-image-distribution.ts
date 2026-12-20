import assert from "node:assert/strict";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { basename, dirname, join, resolve } from "node:path";
import { pathToFileURL } from "node:url";

const app = resolve(Bun.argv[2] ?? "");
assert.ok(Bun.argv[2] && existsSync(join(app, "runtime/src/utils/raster-codec.ts")), "Expected an extracted or installed Piclaw package");
const manifest = JSON.parse(readFileSync(join(app, "package.json"), "utf8"));
assert.equal(manifest.name, "piclaw");
assert.ok(!manifest.dependencies.sharp);
const deps = basename(dirname(app)) === "node_modules" ? dirname(app) : join(app, "node_modules");
for (const name of readdirSync(deps, { recursive: true, encoding: "utf8" })) {
  assert.ok(!/(?:^|[/\\])(?:sharp(?:[/\\]|$)|sharp[^/\\]*\.node$|libvips[^/\\]*$|@img[/\\]sharp)/i.test(name), `Unexpected native image binding: ${name}`);
}
const origin = pathToFileURL(join(app, "runtime/src/utils")).href;
const { renderSvgPng } = await import(`${origin}/svg-raster.ts`);
const { runRasterCodec } = await import(`${origin}/raster-codec.ts`);
const { encodeBunImagePreview } = await import(`${origin}/bun-image-preview.ts`);
const input = Buffer.from("R0lGODlhAQABAIAAAExpcf8AACH5BAUAAAAALAAAAAABAAEAAAICTAEAOw==", "base64");
const raster = await runRasterCodec({ action: "resize", bytes: input, input: "gif", maxPixels: 4_000_000, format: "png", width: 1, height: 1 });
assert.deepEqual([raster.width, raster.height, raster.frames], [1, 1, 1]);
assert.ok(raster.bytes);
assert.equal(Buffer.from(raster.bytes).subarray(0, 8).toString("hex"), "89504e470d0a1a0a");
const preview = await encodeBunImagePreview(Buffer.from(raster.bytes), 20, 20, 72);
assert.equal(preview.mimeType, "image/webp");
assert.deepEqual([preview.width, preview.height], [1, 1]);
const text = Buffer.from(await renderSvgPng({ kind: "text", text: "Inter — Olá", size: 20, color: "#123456" }));
assert.equal(text.subarray(0, 8).toString("hex"), "89504e470d0a1a0a");
assert.ok(text.readUInt32BE(16) > 85 && text.readUInt32BE(20) > 15);
const glyphs = (text: string) => renderSvgPng({ kind: "text", text, size: 20, color: "#123456" });
assert.ok(!Buffer.from(await glyphs("漢字 العربية")).equals(Buffer.from(await glyphs("中文 الكلمات"))), "Expected distinct fallback glyphs");
for (const name of ["svg-fonts/Inter-OFL-1.1.txt", "svg-fonts/NotoNaskhArabic-OFL-1.1.txt", "svg-fonts/NotoSansCJK-OFL-1.1.txt",
  "svg-fonts/resvg-MPL-2.0.txt", "raster-codec-notices/NOTICE"]) {
  assert.ok(Bun.file(join(app, "runtime/src/utils", name)).size > 100, name);
}
console.log(JSON.stringify({ platform: process.platform, arch: process.arch, bun: Bun.version, version: manifest.version, raster: "GIF -> PNG -> WebP", font: "Inter", sharp: false }));
