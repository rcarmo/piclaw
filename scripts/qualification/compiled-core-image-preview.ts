import { mkdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import sharp from "sharp";
import { MAX_PREVIEW_PIXELS, usesBunImagePreview } from "../../runtime/src/utils/bun-image-preview.js";
import { resizeImage, resizeWebpPreview } from "../../runtime/src/utils/image-processing.js";
import { getActiveTestFilesystemIsolationRoot } from "../../runtime/scripts/test-filesystem-isolation.js";

const [mode, dir, output, batch] = Bun.argv.slice(2);
if (!getActiveTestFilesystemIsolationRoot() || !mode || !dir) throw Error("Run through the isolated test launcher");
const cases = [
  { name: "oriented.jpg", inputWidth: 1600, inputHeight: 1200, width: 240, height: 320, alpha: false },
  { name: "transparent.png", inputWidth: 1200, inputHeight: 800, width: 320, height: 213, alpha: true },
  { name: "still.webp", inputWidth: 1920, inputHeight: 1080, width: 320, height: 180, alpha: false },
  { name: "small.png", inputWidth: 48, inputHeight: 32, width: 48, height: 32, alpha: true },
];

function textured({ inputWidth: width, inputHeight: height, alpha }: typeof cases[number]) {
  const channels = alpha ? 4 : 3;
  const bytes = Buffer.alloc(width * height * channels);
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    const i = (y * width + x) * channels;
    bytes[i] = (x + (y >> 2)) & 255;
    bytes[i + 1] = ((x >> 2) + y) & 255;
    bytes[i + 2] = (x ^ y) & 255;
    if (alpha) bytes[i + 3] = x < width / 4 ? 0 : x > width * 3 / 4 ? 255 : 128;
  }
  return sharp(bytes, { raw: { width, height, channels } });
}

if (mode === "prepare") {
  mkdirSync(dir);
  for (const fixture of cases) {
    const image = textured(fixture);
    const pipeline = fixture.name.endsWith(".jpg") ? image.jpeg({ quality: 90 }).withMetadata({ orientation: 6 })
      : fixture.name.endsWith(".webp") ? image.webp({ quality: 90 }) : image.png();
    await pipeline.toFile(join(dir, fixture.name));
  }
  const animated = Buffer.alloc(16 * 16 * 2 * 4, 255);
  animated.fill(35, 0, animated.length / 2);
  await sharp(animated, { raw: { width: 16, height: 32, channels: 4, pageHeight: 16 } })
    .webp({ delay: [50, 50] }).toFile(join(dir, "animated.webp"));
  if ((await sharp(join(dir, "animated.webp"), { animated: true }).metadata()).pages !== 2) throw Error("Missing animated fixture pages");
  await sharp({ create: { width: 4001, height: 4000, channels: 3, background: "black" } }).png().toFile(join(dir, "oversized.png"));
  await Bun.write(join(dir, "invalid.png"), Uint8Array.of(137, 80, 78, 71, 13, 10, 26, 10));
  await Bun.write(join(dir, "fallback.svg"), '<svg xmlns="http://www.w3.org/2000/svg" width="10" height="20"><rect width="10" height="20" fill="blue" /></svg>');
  await Bun.write(join(dir, "cases.json"), JSON.stringify(cases));
} else if (mode === "verify") {
  if (!output) throw Error("Expected the isolated executable's output directory");
  for (const fixture of cases) {
    const path = join(output, `${fixture.name}.webp`);
    const meta = await sharp(path).metadata();
    if (meta.format !== "webp" || meta.width !== fixture.width || meta.height !== fixture.height || meta.hasAlpha !== fixture.alpha) {
      throw Error(`Independent WebP decode failed for ${fixture.name}: ${JSON.stringify(meta)}`);
    }
    if (fixture.alpha) {
      const raw = await sharp(path).raw().toBuffer();
      const sample = (x: number) => raw[(Math.floor(meta.height / 2) * meta.width + x) * 4 + 3];
      if (sample(0) !== 0 || sample(meta.width - 1) !== 255 || sample(Math.floor(meta.width / 2)) !== 128) {
        throw Error(`Wrong decoded alpha samples for ${fixture.name}`);
      }
    }
  }
  console.log("Independent Sharp decode: all AOT outputs match type, dimensions and alpha samples");
} else if (mode === "sample" && (output === "bun" || output === "sharp")) {
  const fixtures = cases.map(fixture => ({ ...fixture, input: readFileSync(join(dir, fixture.name)) }));
  if (!fixtures.every(fixture => usesBunImagePreview(fixture.input))) throw Error("The benchmark would enter the Sharp fallback");
  const encode = async (fixture: typeof fixtures[number]) => {
    const result = output === "bun" ? await resizeWebpPreview(fixture.input, 320, 320, 72) : await resizeImage(fixture.input, {
      maxWidth: 320, maxHeight: 320, quality: 72, limitInputPixels: MAX_PREVIEW_PIXELS,
    });
    if (!result || result.width !== fixture.width || result.height !== fixture.height || result.mimeType !== "image/webp") throw Error(`Invalid ${output} result for ${fixture.name}`);
    return result.data.byteLength;
  };
  await Promise.all(fixtures.slice(0, 2).map(encode));
  const before = process.resourceUsage().maxRSS;
  const start = performance.now();
  const encodedBytes = Object.fromEntries(fixtures.map(fixture => [fixture.name, 0]));
  const rounds = batch === "--quick" ? 1 : 8;
  for (let i = 0; i < rounds; i++) {
    for (let at = 0; at < fixtures.length; at += 2) {
      const pair = fixtures.slice(at, at + 2);
      const sizes = await Promise.all(pair.map(encode));
      for (let j = 0; j < pair.length; j++) encodedBytes[pair[j]!.name] = sizes[j]!;
    }
  }
  const elapsedMs = performance.now() - start;
  const peakRssKiB = process.resourceUsage().maxRSS;
  console.log(JSON.stringify({ backend: output, concurrency: 2, count: rounds * fixtures.length, elapsedMs,
    imagesPerSecond: rounds * fixtures.length * 1000 / elapsedMs, encodedBytes, peakRssKiB, postWarmupPeakGrowthKiB: peakRssKiB - before }));
} else if (mode === "measure") {
  const quick = output === "--quick";
  const results: unknown[] = [];
  for (let pair = 1; pair <= (quick ? 1 : 3); pair++) for (const backend of pair % 2 ? ["sharp", "bun"] : ["bun", "sharp"]) {
    const result = Bun.spawnSync([process.execPath, "--no-env-file", import.meta.path, "sample", dir, backend, ...(quick ? ["--quick"] : [])], { stderr: "inherit" });
    if (!result.success) throw Error(`${backend} sample failed`);
    const row = { pair, ...JSON.parse(result.stdout.toString()) };
    results.push(row);
    console.log(JSON.stringify(row));
  }
  if (!quick) await Bun.write(join(dir, "performance.json"), JSON.stringify({ bun: Bun.version, sharp: sharp.versions, results }, null, 2));
} else throw Error("Expected prepare, verify or measure");
