import { expect, test } from "bun:test";
import sharp from "sharp";

import { assertStillImageEnvelope, encodeBunImagePreview, resizeBunStillImage, usesBunImagePreview } from "../../src/utils/bun-image-preview.js";
import { generateThumbnail, processAvatar, resizeWebpPreview } from "../../src/utils/image-processing.js";

function image(width: number, height: number) {
  return sharp({ create: { width, height, channels: 4, background: { r: 40, g: 90, b: 200, alpha: 0.4 } } });
}

test("Bun previews preserve transparency and do not enlarge small PNGs", async () => {
  const png = await image(40, 20).png().toBuffer();
  expect(usesBunImagePreview(png)).toBe(true);
  const preview = await encodeBunImagePreview(png, 320, 320, 72);
  expect(preview).toMatchObject({ width: 40, height: 20, mimeType: "image/webp" });
  expect(await sharp(preview.data).metadata()).toMatchObject({ width: 40, height: 20, hasAlpha: true, format: "webp" });
});

test("Bun previews honour portrait orientation before resizing", async () => {
  const jpeg = await image(640, 320).jpeg().withMetadata({ orientation: 6 }).toBuffer();
  const preview = await resizeWebpPreview(jpeg, 320, 320, 72);
  expect(preview).toMatchObject({ width: 160, height: 320, mimeType: "image/webp" });
  expect(await sharp(preview!.data).metadata()).toMatchObject({ width: 160, height: 320, format: "webp" });
});

test("still avatars and uploaded thumbnails preserve alpha and JPEG orientation", async () => {
  const png = await image(40, 20).png().toBuffer();
  const jpeg = await image(640, 320).jpeg().withMetadata({ orientation: 6 }).toBuffer();
  const thumb = await generateThumbnail(jpeg);
  expect(thumb).toMatchObject({ width: 160, height: 320, mimeType: "image/webp" });
  const avatar = await processAvatar(png);
  expect(await sharp(avatar!.data).metadata()).toMatchObject({ width: 40, height: 20, hasAlpha: true });
  const attachment = await resizeBunStillImage(jpeg, 128, 128, { format: "png" });
  expect(await sharp(attachment.data).metadata()).toMatchObject({ width: 64, height: 128, format: "png" });
  const imported = await resizeBunStillImage(png, 256, 256, { format: "webp", lossless: true });
  expect(await sharp(imported.data).ensureAlpha().raw().toBuffer()).toEqual(await sharp(png).ensureAlpha().raw().toBuffer());
});

test("known corrupt still images cannot enter the new raster path", async () => {
  const jpeg = await image(80, 40).jpeg().toBuffer();
  const truncated = jpeg.subarray(0, -2);
  expect(usesBunImagePreview(truncated)).toBe(true);
  expect(() => assertStillImageEnvelope(truncated)).toThrow("Missing JPEG end marker");
  expect(await generateThumbnail(truncated)).toBeNull();
  const png = await image(40, 20).png().toBuffer();
  const corrupted = Buffer.from(png);
  corrupted[29] ^= 1; // IHDR checksum
  expect(() => assertStillImageEnvelope(corrupted)).toThrow("Invalid PNG chunk checksum");
  expect(await processAvatar(corrupted)).toBeNull();
  const apng = Buffer.concat([png.subarray(0, 33), Buffer.from("000000086163544c0000000200000000f38d9370", "hex"), png.subarray(33)]);
  expect(usesBunImagePreview(apng)).toBe(false);
});

test("uncommon SVG previews keep their Sharp path and invalid PNG returns no preview", async () => {
  const svg = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="10" height="20"><rect width="10" height="20" fill="blue" /></svg>');
  expect(usesBunImagePreview(svg)).toBe(false);
  expect(await resizeWebpPreview(svg, 320, 320, 72)).toMatchObject({ width: 10, height: 20 });
  const invalid = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  expect(usesBunImagePreview(invalid)).toBe(true);
  expect(await resizeWebpPreview(invalid, 320, 320, 72)).toBeNull();
});
