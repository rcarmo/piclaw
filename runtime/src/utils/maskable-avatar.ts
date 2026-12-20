import { PNG } from "pngjs";
import { assertStillImageEnvelope, resizeBunStillImage, usesBunImagePreview } from "./bun-image-preview.js";

/** Fast path for the standard maskable icon sizes. Unhandled inputs retain the raster worker path. */
export async function renderStillMaskableAvatar(bytes: Buffer, size: number, signal: AbortSignal): Promise<Buffer | undefined> {
  if (size > 512 || !usesBunImagePreview(bytes)) return;
  signal.throwIfAborted();
  assertStillImageEnvelope(bytes);
  const inner = Math.floor(size * .56);
  const { data } = await resizeBunStillImage(bytes, inner, inner, { format: "png", enlarge: true });
  signal.throwIfAborted();
  // Bun preserves ICC. Let the general raster path handle profiled inputs;
  // pngjs composites sample values and does not apply colour profiles.
  for (let offset = 8; offset + 12 <= data.length;) {
    const kind = data.toString("ascii", offset + 4, offset + 8);
    if (kind === "iCCP") return;
    if (kind === "IDAT") break;
    offset += 12 + data.readUInt32BE(offset);
  }
  const inset = PNG.sync.read(data);
  const canvas = new PNG({ width: size, height: size, colorType: 2, filterType: 0, deflateLevel: 1 });
  canvas.data.fill(255);
  const left = Math.floor((size - inset.width) / 2), top = Math.floor((size - inset.height) / 2);
  for (let y = 0; y < inset.height; y++) {
    for (let x = 0; x < inset.width; x++) {
      const from = (y * inset.width + x) * 4;
      const to = ((top + y) * size + left + x) * 4;
      const alpha = inset.data[from + 3]! / 255;
      for (let c = 0; c < 3; c++) canvas.data[to + c] = Math.round(inset.data[from + c]! * alpha + 255 * (1 - alpha));
    }
  }
  const png = await new Promise<Buffer>((resolve, reject) => {
    const chunks: Buffer[] = [];
    canvas.on("data", chunk => chunks.push(chunk));
    canvas.once("end", () => resolve(Buffer.concat(chunks)));
    canvas.once("error", reject);
    canvas.pack();
  });
  signal.throwIfAborted();
  return png;
}
