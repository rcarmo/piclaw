import type { RasterFormat } from "./raster-codec.js";

/** Identify the byte container before selecting a specific decoder. */
export function detectRasterFormat(bytes: Buffer): RasterFormat | undefined {
  if (bytes.subarray(0, 3).equals(Buffer.from([0xff, 0xd8, 0xff]))) return "jpeg";
  if (bytes.subarray(0, 8).equals(Buffer.from("89504e470d0a1a0a", "hex"))) return "png";
  if (/^GIF8[79]a$/.test(bytes.toString("ascii", 0, 6))) return "gif";
  if (bytes.toString("ascii", 0, 4) === "RIFF" && bytes.toString("ascii", 8, 12) === "WEBP") return "webp";
  if (/^(49492a00|4d4d002a|49492b00|4d4d002b)$/.test(bytes.toString("hex", 0, 4))) return "tiff";
  if (!bytes.subarray(4, 8).equals(Buffer.from("ftyp")) || bytes.length < 16) return;
  const end = Math.min(bytes.length, bytes.readUInt32BE(0), 256);
  for (let offset = 8; offset + 4 <= end; offset += offset === 8 ? 8 : 4) {
    const brand = bytes.toString("latin1", offset, offset + 4);
    if (brand === "avif" || brand === "avis") return "avif";
  }
}

export function looksLikeSvg(bytes: Buffer): boolean {
  return /^\s*(?:(?:<\?xml[\s\S]*?\?>|<!--[\s\S]*?-->)\s*)*<svg(?:\s|>)/i.test(bytes.toString("utf8", 0, 4096));
}
