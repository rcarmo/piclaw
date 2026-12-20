import { expect, test } from "bun:test";
import { PNG } from "pngjs";
import { delegateImages } from "../../../qualification/native/delegate-image-fixtures.js";
import { runRasterCodec, type RasterFormat } from "../../src/utils/raster-codec.js";

const animation = Buffer.from("R0lGODlhIAAYAPAAAP8AAAAAACH/C05FVFNDQVBFMi4wAwECAAAh+QQADAAAACwAAAAAIAAYAAACGoSPqcvtD6OctNqLs968+w+G4kiW5omm6lcAACH5BAASAAAALAAAAAAgABgAgAAA/wAAAAIahI+py+0Po5y02ouz3rz7D4biSJbmiabqVwAAOw==", "base64");
const validate = (input: RasterFormat, bytes: Uint8Array, maxPixels = 4_000_000) =>
  runRasterCodec({ action: "validate", bytes, input, maxPixels });

test("raster worker supports four attachment formats and rejects truncated input", async () => {
  for (const [format, base64] of Object.entries(delegateImages)) {
    const bytes = Buffer.from(base64, "base64");
    const input = format as RasterFormat;
    await expect(validate(input, bytes)).resolves.toMatchObject({ width: 1, height: 1, frames: 1 });
    await expect(validate(input, bytes.subarray(0, -4))).rejects.toThrow("could not be decoded");
  }
  await expect(validate("png", Buffer.from(delegateImages.jpeg, "base64"))).rejects.toThrow("could not be decoded");
}, 15_000);

test("animated validation checks the second frame and aggregate pixel budget", async () => {
  await expect(validate("gif", animation)).resolves.toMatchObject({ width: 32, height: 24, frames: 2 });
  await expect(validate("gif", animation.subarray(0, -8))).rejects.toThrow("could not be decoded");
  await expect(validate("gif", animation, 1_000)).rejects.toThrow("could not be decoded");
});

test("raster worker resizes first frame with no enlargement and honours cancellation", async () => {
  const request = { action: "resize", bytes: animation, input: "gif", format: "png", width: 16, height: 16, maxPixels: 4_000_000 } as const;
  const abort = new AbortController();
  const interrupted = runRasterCodec(request, abort.signal);
  abort.abort(new Error("request closed"));
  await expect(interrupted).rejects.toThrow("request closed");
  const result = await runRasterCodec(request);
  expect(result).toMatchObject({ width: 16, height: 12, frames: 1 });
  const decoded = PNG.sync.read(Buffer.from(result.bytes!));
  expect([...decoded.data.subarray(0, 4)]).toEqual([255, 0, 0, 255]);
});
