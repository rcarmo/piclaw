import { expect, test } from "bun:test";
import sharp from "sharp";

import { encodeBunImagePreview, usesBunImagePreview } from "../../src/utils/bun-image-preview.js";
import { resizeWebpPreview } from "../../src/utils/image-processing.js";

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

test("uncommon SVG previews keep their Sharp path and invalid PNG returns no preview", async () => {
  const svg = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="10" height="20"><rect width="10" height="20" fill="blue" /></svg>');
  expect(usesBunImagePreview(svg)).toBe(false);
  expect(await resizeWebpPreview(svg, 320, 320, 72)).toMatchObject({ width: 10, height: 20 });
  const invalid = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  expect(usesBunImagePreview(invalid)).toBe(true);
  expect(await resizeWebpPreview(invalid, 320, 320, 72)).toBeNull();
});
