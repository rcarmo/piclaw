/**
 * utils/image-processing.ts – Shared image processing utilities using sharp.
 *
 * Provides resize, optimize, and format conversion helpers for avatars,
 * link preview images, and attachment thumbnails.
 */

import { assertStillImageEnvelope, encodeBunImagePreview, MAX_PREVIEW_PIXELS, resizeBunStillImage, usesBunImagePreview } from "./bun-image-preview.js";
import { createLogger, debugSuppressedError } from "./logger.js";
import type sharp from "sharp";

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

let _sharp: typeof sharp | null = null;

async function getSharp(): Promise<typeof sharp> {
  if (_sharp) return _sharp;
  const mod = await import("sharp");
  // sharp uses `export = sharp` (CJS), so Bun/ESM interop puts it on .default
  _sharp = (mod as unknown as { default: typeof sharp }).default ?? (mod as unknown as typeof sharp);
  return _sharp;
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
    // Existing callers without a decode limit historically handled large
    // source images. Keep that path until we have a bounded large-image backend.
    if (format === "webp" && usesBunImagePreview(bytes)) {
      assertStillImageEnvelope(bytes);
      const maxPixels = limitInputPixels ?? MAX_PREVIEW_PIXELS;
      if (limitInputPixels !== undefined) return await resizeBunStillImage(bytes, maxWidth, maxHeight, { format, quality, maxPixels });
      const { width, height } = await new Bun.Image(bytes).metadata();
      if (width * height <= maxPixels) return await resizeBunStillImage(bytes, maxWidth, maxHeight, { format, quality, maxPixels });
    }
    const sharp = await getSharp();
    const pipeline = sharp(bytes, { limitInputPixels })
      .rotate() // auto-rotate from EXIF
      .resize(maxWidth, maxHeight, {
        fit: "inside",
        withoutEnlargement: true,
      });

    let output: Buffer;
    let mimeType: string;

    switch (format) {
      case "jpeg":
        output = await pipeline.jpeg({ quality, mozjpeg: true }).toBuffer();
        mimeType = "image/jpeg";
        break;
      case "png":
        output = await pipeline.png({ quality }).toBuffer();
        mimeType = "image/png";
        break;
      case "webp":
      default:
        output = await pipeline.webp({ quality }).toBuffer();
        mimeType = "image/webp";
        break;
    }

    const metadata = await sharp(output).metadata();
    return {
      data: output,
      mimeType,
      width: metadata.width ?? 0,
      height: metadata.height ?? 0,
    };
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
    // Keep previously supported uncommon formats on Sharp. A failed or
    // oversized Bun decode must not be retried on an alternate decoder.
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
