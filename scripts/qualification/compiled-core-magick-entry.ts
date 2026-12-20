import assert from "node:assert/strict";
import { CompositeOperator, ConfigurationFiles, ImageMagick, Magick, MagickColors, MagickFormat, MagickImage, MagickImageCollection, MagickReadSettings, ResourceLimits, initializeImageMagick } from "./magick.mjs";
import wasmPath from "./magick.wasm" with { type: "file" };
import { delegateImages } from "./delegate-image-fixtures.ts";

assert.match(import.meta.url, /^file:\/\/\/\$bunfs\//);
assert.match(wasmPath, /^\/\$bunfs\//);
const t0 = performance.now();
const config = ConfigurationFiles.default;
config.policy.data = `<?xml version="1.0"?><policymap>
  <policy domain="delegate" rights="none" pattern="*"/>
  <policy domain="filter" rights="none" pattern="*"/>
  <policy domain="coder" rights="none" pattern="*"/>
  <policy domain="coder" rights="read|write" pattern="{JPEG,PNG,GIF,WEBP,TIFF,AVIF,HEIC}"/>
</policymap>`;
await initializeImageMagick(await Bun.file(wasmPath).bytes(), config);
const initMs = performance.now() - t0;
ResourceLimits.width = 4096n;
ResourceLimits.height = 4096n;
ResourceLimits.area = 16_000_000n;
ResourceLimits.disk = 0n;
ResourceLimits.memory = 128n * 1024n * 1024n;
ResourceLimits.maxMemoryRequest = 64n * 1024n * 1024n;
ResourceLimits.listLength = 16n;
ResourceLimits.time = 10n;

const sample = MagickImage.create(MagickColors.Red, 48, 32);
const write = (type: string, bytes: Uint8Array) => Bun.write(`/output/${type}`, bytes);
const outcomes: Record<string, unknown> = {};
for (const [name, format] of Object.entries({ png: MagickFormat.Png, jpeg: MagickFormat.Jpeg, webp: MagickFormat.WebP, tiff: MagickFormat.Tiff, avif: MagickFormat.Avif, gif: MagickFormat.Gif })) {
  try {
    const bytes = sample.write(format, data => new Uint8Array(data));
    const decoded = ImageMagick.read(bytes, new MagickReadSettings({ format }), image => [image.width, image.height]);
    assert.deepEqual(decoded, [48, 32]);
    await write(`still.${name}`, bytes);
    outcomes[name] = { roundtrip: true, bytes: bytes.length };
  } catch (error) { outcomes[name] = { roundtrip: false, error: String(error) }; }
}
const badge = MagickImage.create(MagickColors.Blue, 16, 16);
try {
  sample.composite(badge, CompositeOperator.Over);
  await write("composite.png", sample.write(MagickFormat.Png, data => new Uint8Array(data)));
} finally { sample.dispose(); badge.dispose(); }

const frames = MagickImageCollection.create();
frames.push(MagickImage.create(MagickColors.Red, 32, 24), MagickImage.create(MagickColors.Blue, 32, 24));
frames[0]!.animationDelay = 12;
frames[0]!.animationIterations = 3;
frames[1]!.animationDelay = 18;
try {
  for (const [extension, format] of Object.entries({ gif: MagickFormat.Gif, webp: MagickFormat.WebP })) {
    try {
      const bytes = frames.write(format, data => new Uint8Array(data));
      const result = ImageMagick.readCollection(bytes, new MagickReadSettings({ format }), images => {
        images.coalesce();
        return { count: images.length, delay: images.map(image => image.animationDelay), loop: images[0]?.animationIterations };
      });
      await write(`animated.${extension}`, bytes);
      outcomes[`animated-${extension}`] = result;
    } catch (error) { outcomes[`animated-${extension}`] = { error: String(error) }; }
  }
} finally { frames.dispose(); }

for (const [type, boundFormat] of Object.entries({ jpeg: MagickFormat.Jpeg, png: MagickFormat.Png, webp: MagickFormat.WebP, gif: MagickFormat.Gif })) {
  const original = Buffer.from(delegateImages[type as keyof typeof delegateImages], "base64");
  const settings = new MagickReadSettings({ format: boundFormat });
  const validate = (bytes: Uint8Array) => {
    const reader = MagickImage.create();
    let warnings = 0;
    reader.onWarning = () => ++warnings;
    try { reader.read(bytes, settings); return { accepted: warnings === 0, warnings }; }
    catch (error) { return { accepted: false, warnings, error: String(error) }; }
    finally { reader.dispose(); }
  };
  outcomes[`strict-${type}`] = { original: validate(original), truncated: validate(original.subarray(0, original.length - 4)) };
}
assert.throws(() => ImageMagick.read(new TextEncoder().encode('<svg xmlns="http://www.w3.org/2000/svg" width="1" height="1"/>'), new MagickReadSettings({ format: MagickFormat.Svg }), () => {}), /policy|authorized|security/i);
console.log(JSON.stringify({ bun: Bun.version, engine: Magick.imageMagickVersion, delegates: Magick.delegates, initMs, peakRssKiB: process.resourceUsage().maxRSS, outcomes }));
