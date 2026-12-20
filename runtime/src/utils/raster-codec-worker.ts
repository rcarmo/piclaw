import {
  AlphaAction, ConfigurationFiles, Gravity, MagickColors, MagickFormat, MagickGeometry, MagickImage, MagickImageCollection, MagickReadSettings,
  ResourceLimits, initializeImageMagick, type IMagickImage,
} from "@imagemagick/magick-wasm";
import { codecPath } from "./raster-codec-assets.mjs";
import type { RasterCodecRequest, RasterCodecResult } from "./raster-codec.js";

import { editRaster, rasterFormats as formats } from "./raster-edit.js";
const MAX_EDGE = 16_384;
const MAX_FRAMES = 64;

function checkImage(image: IMagickImage, request: RasterCodecRequest) {
  const { width, height, baseWidth, baseHeight, page } = image;
  const pixels = Math.max(width, baseWidth, page.width) * Math.max(height, baseHeight, page.height);
  if (!Number.isSafeInteger(pixels) || width < 1 || height < 1 || pixels > request.maxPixels) throw Error("Invalid raster dimensions");
  return pixels;
}

function withFrame<T>(request: RasterCodecRequest, index: number, run: (image: IMagickImage) => T): T {
  const image = MagickImage.create();
  let warned = false;
  image.onWarning = () => { warned = true; };
  try {
    image.read(request.bytes, new MagickReadSettings({ format: formats[request.input], frameIndex: index, frameCount: 1 }));
    if (warned) throw Error("Raster decoder reported a warning");
    checkImage(image, request);
    const result = run(image);
    if (warned) throw Error("Raster decoder reported a warning");
    return result;
  } finally { image.dispose(); }
}

function validate(request: RasterCodecRequest): RasterCodecResult {
  const images = MagickImageCollection.create();
  try {
    // Collection ping provides count and geometry. The collection wrapper
    // discards warnings, so separately decode each admitted frame with the
    // single-image warning callback enabled before authorising pass-through.
    images.ping(request.bytes, new MagickReadSettings({ format: formats[request.input] }));
    if (images.length < 1 || images.length > MAX_FRAMES) throw Error("Invalid raster frame count");
    let total = 0;
    for (const image of images) total += checkImage(image, request);
    if (total > request.maxPixels) throw Error("Raster pixel budget exceeded across frames");
    for (let index = 0; index < images.length; index++) withFrame(request, index, image => {
      if (request.input === "jpeg") return; // JPEG read materialises the scan.
      // Force access to the bottom row in each decoded frame.
      if (!image.getPixels(pixels => pixels.getReadOnlyArea(0, image.height - 1, image.width, 1).length)) throw Error("Missing raster pixels");
    });
    return { width: images[0]!.width, height: images[0]!.height, frames: images.length };
  } finally { images.dispose(); }
}

function resize(request: Extract<RasterCodecRequest, { action: "resize" }>): RasterCodecResult {
  return withFrame(request, 0, image => {
    image.autoOrient();
    const { width, height, fit } = request;
    const inner = fit === "maskable" ? 0.56 : 1;
    const x = Math.max(1, Math.floor(width * inner)) / image.width;
    const y = Math.max(1, Math.floor(height * inner)) / image.height;
    const scale = fit === "cover" ? Math.max(x, y) : fit === "maskable" ? Math.min(x, y) : Math.min(1, x, y);
    if (!Number.isFinite(scale) || scale <= 0) throw Error("Invalid raster target");
    const scaledWidth = Math.max(1, Math.round(image.width * scale));
    const scaledHeight = Math.max(1, Math.round(image.height * scale));
    if (scaledWidth * scaledHeight > request.maxPixels || (fit && fit !== "inside" && width * height > request.maxPixels)) throw Error("Raster target exceeds pixel budget");
    if (scale !== 1) {
      const geometry = new MagickGeometry(scaledWidth, scaledHeight);
      geometry.ignoreAspectRatio = true;
      image.resize(geometry);
    }
    if (fit === "cover") { image.crop(width, height, Gravity.Center); image.resetPage(); }
    if (fit === "maskable") {
      image.backgroundColor = MagickColors.White;
      image.alpha(AlphaAction.Remove);
      image.extent(new MagickGeometry(width, height), Gravity.Center, MagickColors.White);
    }
    image.strip();
    image.quality = request.quality ?? 80;
    if (request.lossless && request.format === "webp") image.settings.setDefine(MagickFormat.WebP, "lossless", true);
    return { width: image.width, height: image.height, frames: 1,
      bytes: image.write(formats[request.format], data => new Uint8Array(data)) };
  });
}

self.addEventListener("message", async ({ data }: MessageEvent<RasterCodecRequest>) => {
  let phase = "initialization";
  try {
    const config = ConfigurationFiles.default;
    config.policy.data = `<?xml version="1.0"?><policymap>
      <policy domain="delegate" rights="none" pattern="*"/>
      <policy domain="filter" rights="none" pattern="*"/>
      <policy domain="coder" rights="none" pattern="*"/>
      <policy domain="coder" rights="read|write" pattern="{JPEG,PNG,GIF,WEBP,TIFF,AVIF,HEIC}"/>
    </policymap>`;
    await initializeImageMagick(await Bun.file(codecPath).bytes(), config);
    ResourceLimits.width = BigInt(MAX_EDGE);
    ResourceLimits.height = BigInt(MAX_EDGE);
    ResourceLimits.area = BigInt(data.maxPixels);
    ResourceLimits.disk = 0n;
    // The host reserves both decode slots for a camera-size workspace JPEG.
    const camera = data.maxPixels > 16_000_000;
    ResourceLimits.memory = (camera ? 256n : 128n) * 1024n * 1024n;
    ResourceLimits.maxMemoryRequest = (camera ? 192n : 64n) * 1024n * 1024n;
    ResourceLimits.maxProfileSize = 5n * 1024n * 1024n;
    ResourceLimits.listLength = BigInt(MAX_FRAMES + 1);
    ResourceLimits.time = 5n;
    phase = "decode";
    const result = data.action === "validate" ? validate(data) : data.action === "edit" ? editRaster(data, checkImage) : resize(data);
    self.postMessage({ ok: true, result });
  } catch {
    self.postMessage({ ok: false, phase });
  }
}, { once: true });
