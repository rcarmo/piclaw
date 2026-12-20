import { expect, test } from "bun:test";
import sharp from "sharp";
import { renderSvgPng } from "../../src/utils/svg-raster.js";

const avatar = (markup: string, width = 64, height = 32) => Buffer.from(
  `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}">${markup}</svg>`,
);

async function pixels(png: Uint8Array) {
  const { data, info } = await sharp(png).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  return { ...info, pixel: (x: number, y: number) => [...data.subarray((y * info.width + x) * 4, (y * info.width + x + 1) * 4)] };
}

test("SVG avatar produces a centered square crop and opaque maskable inset", async () => {
  const bytes = avatar('<rect width="64" height="32" fill="red"/><rect x="16" width="32" height="32" fill="navy"/>');
  const crop = await pixels(await renderSvgPng({ kind: "avatar", bytes, size: 32, maskable: false }));
  expect([crop.width, crop.height, crop.pixel(0, 0), crop.pixel(31, 31)]).toEqual([32, 32, [0, 0, 128, 255], [0, 0, 128, 255]]);
  const inset = await pixels(await renderSvgPng({ kind: "avatar", bytes, size: 192, maskable: true }));
  expect([inset.width, inset.height, inset.pixel(0, 0), inset.pixel(96, 96)]).toEqual([192, 192, [255, 255, 255, 255], [0, 0, 128, 255]]);
});

test("SVG worker rejects bad and oversized input and serves a subsequent request", async () => {
  const render = (bytes: Uint8Array) => renderSvgPng({ kind: "avatar", bytes, size: null, maskable: false });
  await expect(render(Buffer.from("<broken>"))).rejects.toThrow();
  await expect(render(avatar("", 20_000, 20_000))).rejects.toThrow(/pixel limit/);
  const alpha = await pixels(await render(avatar('<image width="64" height="32" href="file:///not-an-avatar.png"/>')));
  expect(alpha.pixel(24, 12)).toEqual([0, 0, 0, 0]);
});

test("SVG worker draws Inter text with accents and literal XML characters", async () => {
  const png = await renderSvgPng({ kind: "text", text: "Olá & <São Tomé> €", size: 24, color: "#208040" });
  const { data, info } = await sharp(png).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  expect(info.width).toBeGreaterThan(100);
  expect(info.height).toBeLessThan(48);
  expect(data.some((value, offset) => offset % 4 === 3 && value > 0)).toBe(true);
});
