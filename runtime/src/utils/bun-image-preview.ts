export const MAX_PREVIEW_PIXELS = 16_000_000;

/** Recognise the common still formats handled by the built-in preview path. */
export function usesBunImagePreview(input: Buffer): boolean {
  if (typeof Bun.Image !== "function") return false;
  if (input.length >= 3 && input[0] === 0xff && input[1] === 0xd8 && input[2] === 0xff) return true;
  if (input.length >= 8 && input.readUInt32BE(0) === 0x89504e47 && input.readUInt32BE(4) === 0x0d0a1a0a) return true;
  if (input.length < 21 || input.toString("ascii", 0, 4) !== "RIFF" || input.toString("ascii", 8, 12) !== "WEBP") return false;
  // Animated WebP is not consistently accepted by Bun.Image. Keep its old path.
  return input.toString("ascii", 12, 16) !== "VP8X" || (input[20]! & 0x02) === 0;
}

/** Encode from bytes only. No path, package loader or Sharp dependency. */
export async function encodeBunImagePreview(input: Buffer, width: number, height: number, quality: number) {
  const pipeline = new Bun.Image(input, { maxPixels: MAX_PREVIEW_PIXELS, autoOrient: true })
    .resize(width, height, { fit: "inside", withoutEnlargement: true })
    .webp({ quality });
  const data = await pipeline.buffer();
  return { data, mimeType: "image/webp", width: pipeline.width, height: pipeline.height };
}
