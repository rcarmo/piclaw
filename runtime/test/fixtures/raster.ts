import { PNG } from "pngjs";
import { runRasterCodec } from "../../src/utils/raster-codec.js";
import { detectRasterFormat } from "../../src/utils/raster-format.js";

type Color = string | { r: number; g: number; b: number; alpha?: number };
const namedColors: Record<string, string> = { red: "ff0000", blue: "0000ff", black: "000000" };
function rgba(color: Color) {
  if (typeof color !== "string") return [color.r, color.g, color.b, Math.round((color.alpha ?? 1) * 255)];
  const hex = namedColors[color] ?? color.replace(/^#/, "");
  return [0, 2, 4, 6].map((at, index) => hex.length > at ? Number.parseInt(hex.slice(at, at + 2), 16) : index === 3 ? 255 : 0);
}

export function fixturePng(width: number, height: number, color: Color, padding = 0, deflateLevel = 6): Buffer {
  const png = new PNG({ width: width + padding * 2, height: height + padding * 2 });
  png.data.fill(0);
  const pixel = rgba(color);
  for (let y = padding; y < height + padding; y++) for (let x = padding; x < width + padding; x++) {
    png.data.set(pixel, (y * png.width + x) * 4);
  }
  return PNG.sync.write(png, { deflateLevel });
}

export function fixtureRgbPng(width: number, height: number, rgb: Buffer): Buffer {
  const png = new PNG({ width, height });
  for (let i = 0; i < width * height; i++) png.data.set([rgb[i * 3]!, rgb[i * 3 + 1]!, rgb[i * 3 + 2]!, 255], i * 4);
  return PNG.sync.write(png);
}

export function fixtureStrip(vertical: boolean, colors: readonly Color[]): Buffer {
  const frame = 50;
  const strip = new PNG({ width: vertical ? frame : frame * colors.length, height: vertical ? frame * colors.length : frame });
  for (const [i, color] of colors.entries()) PNG.bitblt(PNG.sync.read(fixturePng(frame, frame, color)), strip,
    0, 0, frame, frame, vertical ? 0 : i * frame, vertical ? i * frame : 0);
  return PNG.sync.write(strip);
}

export async function inspectFixtureImage(file: string | Buffer) {
  const bytes = typeof file === "string" ? Buffer.from(await Bun.file(file).bytes()) : file;
  const input = detectRasterFormat(bytes);
  if (!input) throw Error("Missing raster fixture signature");
  const result = await runRasterCodec({ action: "edit", bytes, input, format: "png", maxPixels: 16_000_000, operation: { action: "metadata" } });
  return { ...result.info, width: result.width, height: result.height, format: input, pages: result.frames };
}

export function decodeFixturePng(bytes: Uint8Array) { return PNG.sync.read(Buffer.from(bytes)); }

export const jpegOrientation6 = async (png: Buffer) => {
  const jpeg = await new Bun.Image(png).jpeg({ quality: 90 }).buffer();
  const exif = Buffer.from("ffe1002245786966000049492a0008000000010012010300010000000600000000000000", "hex");
  return Buffer.concat([jpeg.subarray(0, 2), exif, jpeg.subarray(2)]);
};
