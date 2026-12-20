export const MAX_PREVIEW_PIXELS = 16_000_000;

/** Recognise the common still formats handled by the built-in preview path. */
export function usesBunImagePreview(input: Buffer): boolean {
  if (typeof Bun.Image !== "function") return false;
  if (input.length >= 3 && input[0] === 0xff && input[1] === 0xd8 && input[2] === 0xff) return true;
  if (input.length >= 8 && input.readUInt32BE(0) === 0x89504e47 && input.readUInt32BE(4) === 0x0d0a1a0a) {
    // APNG is deliberately not routed through a still decoder. The animation
    // control chunk is required to precede the first image data chunk.
    for (let offset = 8; offset + 12 <= input.length;) {
      const kind = input.toString("ascii", offset + 4, offset + 8);
      if (kind === "acTL") return false;
      if (kind === "IDAT") break;
      offset += input.readUInt32BE(offset) + 12;
    }
    return true;
  }
  if (input.length < 21 || input.toString("ascii", 0, 4) !== "RIFF" || input.toString("ascii", 8, 12) !== "WEBP") return false;
  // Animated WebP is not consistently accepted by Bun.Image. Keep its old path.
  return input.toString("ascii", 12, 16) !== "VP8X" || (input[20]! & 0x02) === 0;
}

type StillFormat = "jpeg" | "png" | "webp";

/** Guard the additional Bun call sites against known lenient decoder cases.
 * These envelope checks are not a full strict decode for Delegate. */
export function assertStillImageEnvelope(input: Buffer) {
  if (input[0] === 255) {
    if (input.lastIndexOf(Buffer.from([255, 217])) < 3) throw Error("Missing JPEG end marker");
  } else if (input[0] === 137) {
    for (let offset = 8; offset + 12 <= input.length;) {
      const end = offset + 8 + input.readUInt32BE(offset);
      if (end + 4 > input.length || Bun.hash.crc32(input.subarray(offset + 4, end)) !== input.readUInt32BE(end)) break;
      if (input.toString("ascii", offset + 4, offset + 8) === "IEND" && end === offset + 8) return;
      offset = end + 4;
    }
    throw Error("Invalid PNG chunk checksum or missing end marker");
  } else if (input.readUInt32LE(4) + 8 > input.length) {
    throw Error("Incomplete WebP container");
  }
}

/** Encode from bytes only. No path, package loader or Sharp dependency. */
export async function resizeBunStillImage(input: Buffer | Uint8Array, width: number, height: number,
  options: { format: StillFormat; quality?: number; lossless?: boolean; maxPixels?: number; enlarge?: boolean }) {
  const { format, quality = 80, lossless = false, maxPixels = MAX_PREVIEW_PIXELS, enlarge = false } = options;
  const pipeline = new Bun.Image(Buffer.isBuffer(input) ? input : Buffer.from(input), { maxPixels, autoOrient: true })
    .resize(width, height, { fit: "inside", withoutEnlargement: !enlarge });
  if (format === "png") pipeline.png();
  else if (format === "jpeg") pipeline.jpeg({ quality });
  else pipeline.webp(lossless ? { lossless: true } : { quality });
  const data = await pipeline.buffer();
  return { data, mimeType: `image/${format}`, width: pipeline.width, height: pipeline.height };
}

export function encodeBunImagePreview(input: Buffer, width: number, height: number, quality: number) {
  return resizeBunStillImage(input, width, height, { format: "webp", quality });
}
