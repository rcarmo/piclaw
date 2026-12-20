/**
 * utils/image-processing.ts – Shared image processing utilities.
 *
 * Provides resize, optimize, and format conversion helpers for avatars,
 * link preview images, and attachment thumbnails.
 */

import { assertStillImageEnvelope, encodeBunImagePreview, MAX_PREVIEW_PIXELS, resizeBunStillImage, usesBunImagePreview } from "./bun-image-preview.js";
import { createLogger, debugSuppressedError } from "./logger.js";
import { runRasterCodec } from "./raster-codec.js";
import { detectRasterFormat, looksLikeSvg } from "./raster-format.js";
import { renderSvgPng } from "./svg-raster.js";

const log = createLogger("utils.image-processing");

export interface ResizeOptions {
  maxWidth?: number;
  maxHeight?: number;
  quality?: number;
  format?: "webp" | "jpeg" | "png";
  limitInputPixels?: number;
}

export interface ProcessedImage {
  data: Buffer;
  mimeType: string;
  width: number;
  height: number;
}

/**
 * Resize and optimize an image buffer.
 * Returns null if processing fails (caller should use the original).
 */
export async function resizeImage(
  input: Buffer | Uint8Array,
  options: ResizeOptions = {},
): Promise<ProcessedImage | null> {
  const {
    maxWidth = 800,
    maxHeight = 800,
    quality = 80,
    format = "webp",
    limitInputPixels,
  } = options;

  try {
    const bytes = Buffer.isBuffer(input) ? input : Buffer.from(input);
    const maxPixels = limitInputPixels ?? MAX_PREVIEW_PIXELS;
    if (usesBunImagePreview(bytes)) {
      assertStillImageEnvelope(bytes);
      return await resizeBunStillImage(bytes, maxWidth, maxHeight, { format, quality, maxPixels });
    }
    if (looksLikeSvg(bytes)) {
      const png = await renderSvgPng({ kind: "image", bytes, width: maxWidth, height: maxHeight, flatten: format === "jpeg" });
      return await resizeBunStillImage(png, maxWidth, maxHeight, { format, quality, maxPixels });
    }
    const detected = detectRasterFormat(bytes);
    if (!detected) return null;
    const result = await runRasterCodec({ action: "resize", bytes, input: detected, maxPixels, format, width: maxWidth, height: maxHeight, quality });
    if (!result.bytes) return null;
    return { data: Buffer.from(result.bytes), mimeType: `image/${format}`, width: result.width, height: result.height };
  } catch (error) {
    debugSuppressedError(log, "Image processing failed; returning null so caller can use the original.", error);
    return null;
  }
}

/**
 * Generate a thumbnail from an image buffer.
 * Returns null if processing fails.
 */
export async function generateThumbnail(
  input: Buffer | Uint8Array,
  options: { maxWidth?: number; maxHeight?: number; quality?: number } = {},
): Promise<ProcessedImage | null> {
  return resizeImage(input, {
    maxWidth: options.maxWidth ?? 320,
    maxHeight: options.maxHeight ?? 320,
    quality: options.quality ?? 70,
    format: "webp",
  });
}

/**
 * Process an avatar image: resize, strip EXIF, convert to WebP.
 * Returns null if processing fails.
 */
export async function processAvatar(
  input: Buffer | Uint8Array,
  options: { size?: number; quality?: number } = {},
): Promise<ProcessedImage | null> {
  const size = options.size ?? 256;
  return resizeImage(input, {
    maxWidth: size,
    maxHeight: size,
    quality: options.quality ?? 85,
    format: "webp",
  });
}

const MAX_ACTIVE_PREVIEWS = 2;
const MAX_WAITING_PREVIEWS = 4;
let activePreviews = 0;
const waitingPreviews: Array<() => void> = [];

/** Share the decode budget between thumbnail and link-preview requests. */
export async function resizeWebpPreview(
  input: Buffer,
  width: number,
  height: number,
  quality: number,
): Promise<ProcessedImage | null> {
  if (activePreviews < MAX_ACTIVE_PREVIEWS) activePreviews++;
  else {
    if (waitingPreviews.length >= MAX_WAITING_PREVIEWS) return null;
    await new Promise<void>(resolve => waitingPreviews.push(resolve));
  }
  try {
    if (usesBunImagePreview(input)) return await encodeBunImagePreview(input, width, height, quality);
    // A failed Bun decode is not retried on another decoder.
    return await resizeImage(input, { maxWidth: width, maxHeight: height, quality, limitInputPixels: MAX_PREVIEW_PIXELS });
  } catch (error) {
    debugSuppressedError(log, "Preview image processing failed; returning null.", error);
    return null;
  } finally {
    const next = waitingPreviews.shift();
    if (next) next();
    else activePreviews--;
  }
}

/**
 * Optimize a link preview OG image: resize to timeline-friendly dimensions.
 * Returns null if processing fails.
 */
export async function optimizeLinkPreviewImage(
  input: Buffer | Uint8Array,
  options: { maxWidth?: number; quality?: number } = {},
): Promise<ProcessedImage | null> {
  return resizeWebpPreview(Buffer.isBuffer(input) ? input : Buffer.from(input), options.maxWidth ?? 400, 400, options.quality ?? 75);
}
