import { expect, test } from "bun:test";
import { decodeFixturePng, fixturePng, inspectFixtureImage, jpegOrientation6 } from "../fixtures/raster.js";

import { assertStillImageEnvelope, encodeBunImagePreview, resizeBunStillImage, usesBunImagePreview } from "../../src/utils/bun-image-preview.js";
import { generateThumbnail, processAvatar, resizeWebpPreview } from "../../src/utils/image-processing.js";

function image(width: number, height: number) {
  return fixturePng(width, height, { r: 40, g: 90, b: 200, alpha: 0.4 });
}

test("Bun previews preserve transparency and do not enlarge small PNGs", async () => {
  const png = image(40, 20);
  expect(usesBunImagePreview(png)).toBe(true);
  const preview = await encodeBunImagePreview(png, 320, 320, 72);
  expect(preview).toMatchObject({ width: 40, height: 20, mimeType: "image/webp" });
  expect(await inspectFixtureImage(preview.data)).toMatchObject({ width: 40, height: 20, hasAlpha: true, format: "webp" });
});

test("Bun previews honour portrait orientation before resizing", async () => {
  const jpeg = await jpegOrientation6(image(640, 320));
  const preview = await resizeWebpPreview(jpeg, 320, 320, 72);
  expect(preview).toMatchObject({ width: 160, height: 320, mimeType: "image/webp" });
  expect(await inspectFixtureImage(preview!.data)).toMatchObject({ width: 160, height: 320, format: "webp" });
});

test("still avatars and uploaded thumbnails preserve alpha and JPEG orientation", async () => {
  const png = image(40, 20);
  const jpeg = await jpegOrientation6(image(640, 320));
  const thumb = await generateThumbnail(jpeg);
  expect(thumb).toMatchObject({ width: 160, height: 320, mimeType: "image/webp" });
  const avatar = await processAvatar(png);
  expect(await inspectFixtureImage(avatar!.data)).toMatchObject({ width: 40, height: 20, hasAlpha: true });
  const attachment = await resizeBunStillImage(jpeg, 128, 128, { format: "png" });
  expect(await inspectFixtureImage(attachment.data)).toMatchObject({ width: 64, height: 128, format: "png" });
  const imported = await resizeBunStillImage(png, 256, 256, { format: "webp", lossless: true });
  expect(decodeFixturePng(await new Bun.Image(imported.data).png().buffer()).data).toEqual(decodeFixturePng(png).data);
});

test("known corrupt still images cannot enter the new raster path", async () => {
  const jpeg = await new Bun.Image(image(80, 40)).jpeg().buffer();
  const truncated = jpeg.subarray(0, -2);
  expect(usesBunImagePreview(truncated)).toBe(true);
  expect(() => assertStillImageEnvelope(truncated)).toThrow("Missing JPEG end marker");
  expect(await generateThumbnail(truncated)).toBeNull();
  const png = image(40, 20);
  const corrupted = Buffer.from(png);
  corrupted[29] ^= 1; // IHDR checksum
  expect(() => assertStillImageEnvelope(corrupted)).toThrow("Invalid PNG chunk checksum");
  expect(await processAvatar(corrupted)).toBeNull();
  const apng = Buffer.concat([png.subarray(0, 33), Buffer.from("000000086163544c0000000200000000f38d9370", "hex"), png.subarray(33)]);
  expect(usesBunImagePreview(apng)).toBe(false);
});

test("SVG previews use embedded rendering and invalid PNG returns no preview", async () => {
  const svg = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="10" height="20"><rect width="10" height="20" fill="blue" /></svg>');
  expect(usesBunImagePreview(svg)).toBe(false);
  expect(await resizeWebpPreview(svg, 320, 320, 72)).toMatchObject({ width: 10, height: 20 });
  const invalid = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  expect(usesBunImagePreview(invalid)).toBe(true);
  expect(await resizeWebpPreview(invalid, 320, 320, 72)).toBeNull();
});
