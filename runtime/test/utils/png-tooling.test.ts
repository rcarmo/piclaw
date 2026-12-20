import { expect, test } from "bun:test";
import { PNG } from "pngjs";
import { resizeToPngBuffer } from "../../../scripts/generate-pwa-icons.js";
import { buildSixelImageOutput } from "../../scripts/imgcat.js";

test("SIXEL preserves transparency and rejects oversized targets", async () => {
  const png = new PNG({ width: 1, height: 1 });
  png.data.set([255, 0, 0, 255]);
  const opaque = await buildSixelImageOutput(PNG.sync.write(png), 1, 1);
  expect(opaque).toContain("#1;2;100;0;0");
  png.data.set([255, 0, 0, 0]);
  const data = PNG.sync.write(png);
  expect(await buildSixelImageOutput(data, 1, 1)).not.toContain("#1;2;");
  await expect(buildSixelImageOutput(data, 2000, 2000)).rejects.toThrow("invalid or oversized");
});

test("PWA icon PNGs use centered transparent padding without stretching", async () => {
  const source = new PNG({ width: 8, height: 4 });
  for (let offset = 0; offset < source.data.length; offset += 4) source.data.set([0, 128, 0, 255], offset);
  const icon = PNG.sync.read(await resizeToPngBuffer(PNG.sync.write(source), 8));
  const pixel = (x: number, y: number) => [...icon.data.subarray((y * 8 + x) * 4, (y * 8 + x + 1) * 4)];
  expect([icon.width, icon.height]).toEqual([8, 8]);
  expect(pixel(0, 1)).toEqual([0, 0, 0, 0]);
  expect(pixel(0, 2)).toEqual([0, 128, 0, 255]);
  expect(pixel(7, 5)).toEqual([0, 128, 0, 255]);
  expect(pixel(7, 6)).toEqual([0, 0, 0, 0]);
});
