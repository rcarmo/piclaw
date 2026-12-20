import { expect, test } from "bun:test";
import { decodeFixturePng } from "../fixtures/raster.js";
import { renderSvgPng } from "../../src/utils/svg-raster.js";

const avatar = (markup: string, width = 64, height = 32) => Buffer.from(
  `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}">${markup}</svg>`,
);

async function pixels(png: Uint8Array) {
  const { data, width, height } = decodeFixturePng(png);
  return { width, height, pixel: (x: number, y: number) => [...data.subarray((y * width + x) * 4, (y * width + x + 1) * 4)] };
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

test("SVG worker cancels an active render and accepts another request", async () => {
  const request = { kind: "avatar", bytes: avatar('<rect width="64" height="32" fill="red"/>'), size: 32, maskable: false } as const;
  const controller = new AbortController();
  const pending = renderSvgPng(request, controller.signal);
  controller.abort(Error("cancel SVG render"));
  await expect(pending).rejects.toThrow("cancel SVG render");
  expect((await pixels(await renderSvgPng(request))).pixel(0, 0)).toEqual([255, 0, 0, 255]);
});

test("SVG worker draws Inter text with accents and literal XML characters", async () => {
  const png = await renderSvgPng({ kind: "text", text: "Olá & <São Tomé> €", size: 24, color: "#208040" });
  const { data, width, height } = decodeFixturePng(png);
  expect(width).toBeGreaterThan(100);
  expect(height).toBeLessThan(48);
  expect(data.some((value, offset) => offset % 4 === 3 && value > 0)).toBe(true);
});

test("bundled fallback fonts distinguish words in text overlays and SVG text", async () => {
  const render = async (text: string, svg: boolean) => decodeFixturePng(await renderSvgPng(svg
    ? { kind: "image", bytes: avatar(`<text x="5" y="30" font-size="24">${text}</text>`, 240, 48) }
    : { kind: "text", text, size: 24, color: "#123456" }));
  for (const [first, second] of [["漢字", "中文"], ["العربية", "الكلمات"], ["कदम", "नगर"], ["ภาษา", "สยาม"]] as const) {
    for (const svg of [false, true]) {
      const a = await render(first, svg), b = await render(second, svg);
      for (const image of [a, b]) expect(image.data.some((value, offset) => offset % 4 === 3 && value > 128)).toBe(true);
      expect(a.data.equals(b.data)).toBe(false);
    }
  }
}, 15_000);
