import { closeSync, constants, fstatSync, linkSync, lstatSync, mkdirSync, mkdtempSync, openSync, readSync, realpathSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { basename, dirname, extname, isAbsolute, join, relative, resolve } from "node:path";
import type { ImageProcessParams } from "./image-operation-schema.js";
import { detectRasterFormat, looksLikeSvg } from "./raster-format.js";
import { MAX_WORKSPACE_JPEG_PIXELS, runRasterCodec, type RasterFormat } from "./raster-codec.js";
import { renderSvgPng } from "./svg-raster.js";
import { MAX_PREVIEW_PIXELS } from "./bun-image-preview.js";

export const imageActions = ["info", "metadata", "resize", "crop", "convert", "optimize", "trim", "rotate", "flip", "blur", "sharpen", "composite",
  "greyscale", "modulate", "contrast", "gamma", "tint", "normalize", "negate", "clahe", "threshold", "median", "extend", "extract_channel",
  "remove_alpha", "unflatten", "text", "svg_render", "affine", "frames", "spritesheet_to_gif"] as const;
const formats = new Set(["jpeg", "png", "webp", "gif", "tiff", "avif"]);
const MAX_INPUT_BYTES = 16 * 1024 * 1024;

function pathWithin(root: string, logical: string, allowAbsolute: boolean) {
  const path = resolve(root, logical);
  const rel = relative(root, path);
  if (!rel || rel === ".." || rel.startsWith("../") || rel.startsWith("..\\") || isAbsolute(rel) || (!allowAbsolute && isAbsolute(logical))) {
    throw Error("Use a file path inside the workspace");
  }
  return path;
}

function readInput(path: string): Buffer {
  if (realpathSync(path) !== path) throw Error("Image input must not be a symlink");
  const fd = openSync(path, constants.O_RDONLY | constants.O_NONBLOCK | constants.O_NOFOLLOW);
  try {
    const stat = fstatSync(fd);
    if (!stat.isFile() || stat.size > MAX_INPUT_BYTES) throw Error("Image input must be a regular file no larger than 16 MiB");
    const bytes = Buffer.alloc(stat.size + 1);
    let read = 0;
    for (let count; read < bytes.length && (count = readSync(fd, bytes, read, bytes.length - read, read));) read += count;
    if (read !== stat.size) throw Error("Image input changed during read");
    return bytes.subarray(0, read);
  } finally { closeSync(fd); }
}

function outputDirectory(path: string) {
  const directory = dirname(path);
  if (realpathSync(directory) !== directory) throw Error("Output directory must not be a symlink");
  return directory;
}

function writeImage(path: string, bytes: Uint8Array, overwrite: boolean) {
  const directory = outputDirectory(path);
  const current = lstatSync(path, { throwIfNoEntry: false });
  if (current && (!overwrite || !current.isFile())) throw Error("Output already exists; choose a different name or explicitly overwrite a regular file");
  const scratch = mkdtempSync(join(directory, ".piclaw-image-"));
  const staged = join(scratch, "image");
  try {
    writeFileSync(staged, bytes, { mode: 0o600, flag: "wx" });
    if (overwrite) renameSync(staged, path);
    else linkSync(staged, path);
  } finally { rmSync(scratch, { recursive: true, force: true }); }
}

function writeFrames(path: string, images: Uint8Array[]) {
  const directory = outputDirectory(path);
  const scratch = mkdtempSync(join(directory, ".piclaw-frames-"));
  const files = join(scratch, "frames");
  try {
    mkdirSync(files, { mode: 0o700 });
    for (const [i, image] of images.entries()) writeFileSync(join(files, `frame-${String(i).padStart(4, "0")}.png`), image, { mode: 0o600, flag: "wx" });
    if (lstatSync(path, { throwIfNoEntry: false })) throw Error("Choose a new directory for the extracted frames");
    renameSync(files, path);
  } finally { rmSync(scratch, { force: true, recursive: true }); }
}

function formatFromPath(path: string) {
  const ext = extname(path).slice(1).toLowerCase();
  return ext === "jpg" ? "jpeg" : ext === "tif" ? "tiff" : formats.has(ext) ? ext as RasterFormat : undefined;
}

function rasterizeSvg(bytes: Buffer, operation: ImageProcessParams, signal?: AbortSignal) {
  return renderSvgPng({ kind: "image", bytes, width: operation.action === "svg_render" ? operation.width : undefined,
    height: operation.action === "svg_render" ? operation.height : undefined, density: operation.density, enlarge: true }, signal);
}

function sizeLabel(bytes: number) {
  if (bytes < 1024) return `${bytes} B`;
  return bytes < 1024 ** 2 ? `${(bytes / 1024).toFixed(1)} KB` : `${(bytes / 1024 ** 2).toFixed(1)} MB`;
}

/** Read bounded workspace bytes and fence publication after async decode. */
export async function processWorkspaceImage(options: { cwd: string; args: ImageProcessParams; check(): void; signal?: AbortSignal; allowAbsolute?: boolean; autoOrient?: boolean }) {
  const { args, check, signal, allowAbsolute = false, autoOrient } = options;
  const action = args.action.trim().toLowerCase();
  const name = action === "grayscale" ? "greyscale" : action === "normalise" ? "normalize" : action;
  if (!imageActions.some(item => item === name)) {
    return { error: action === "tile" ? "unsupported_action" : "unknown_action", action };
  }
  check();
  const root = realpathSync(options.cwd);
  const inputPath = pathWithin(root, args.input.trim(), allowAbsolute);
  if (!lstatSync(inputPath, { throwIfNoEntry: false })) return { error: "not_found", input: args.input };
  const raw = readInput(inputPath);
  const svg = looksLikeSvg(raw);
  const input = svg ? "png" : detectRasterFormat(raw);
  if (!input || action === "svg_render" && !svg) throw Error("Image does not match a supported input format");
  const inspect = action === "info" || action === "metadata";
  const explicitFormat = args.format?.trim().toLowerCase();
  const format = action === "spritesheet_to_gif" ? "gif" : explicitFormat && formats.has(explicitFormat) ? explicitFormat as RasterFormat
    : args.output && action !== "frames" ? formatFromPath(args.output) ?? "png" : svg ? "png" : input;
  if (args.output && action !== "frames" && !inspect && formatFromPath(args.output) !== format) throw Error("Match the output file extension to the selected format");
  const defaultStem = `${basename(inputPath, extname(inputPath))}-${action === "optimize" ? "optimized" : action === "trim" ? "trimmed" : action === "spritesheet_to_gif" ? "animated" : action}`;
  const output = args.output ? pathWithin(root, args.output, allowAbsolute) : join(dirname(inputPath), action === "frames" ? defaultStem : `${defaultStem}.${format === "jpeg" ? "jpg" : format}`);
  if (!inspect && output === inputPath && !args.overwrite) return { error: "overwrite_refused", input: args.input, output: args.output };
  if (!inspect && !args.overwrite && lstatSync(output, { throwIfNoEntry: false })) return { error: "output_exists", output: relative(root, output) };
  // Use one editing path for metadata-sensitive operations. Bun.Image can
  // keep ICC in an otherwise re-encoded image, even when stripping is requested.
  const result = await (async () => {
    const bytes = svg ? await rasterizeSvg(raw, args, signal) : raw;
    check();
    let layer: { bytes: Uint8Array; input: RasterFormat } | undefined;
    if (action === "composite") {
      if (!args.overlay) throw Error("Composite requires an overlay image path");
      const overlayData = readInput(pathWithin(root, args.overlay, allowAbsolute));
      const overlayFormat = detectRasterFormat(overlayData);
      if (overlayFormat) layer = { bytes: overlayData, input: overlayFormat };
      else if (looksLikeSvg(overlayData)) layer = { bytes: await rasterizeSvg(overlayData, args, signal), input: "png" };
      else throw Error("Unsupported overlay image format");
    } else if (action === "text") {
      if (!args.text?.trim()) throw Error("Text overlay requires text");
      layer = { bytes: await renderSvgPng({ kind: "text", text: args.text, size: args.text_size ?? 24, color: args.text_color ?? "#FFFFFF" }, signal), input: "png" };
    }
    let maxPixels = MAX_PREVIEW_PIXELS;
    if (input === "jpeg") {
      const { width, height } = await new Bun.Image(raw, { maxPixels: MAX_WORKSPACE_JPEG_PIXELS, autoOrient: false }).metadata();
      if (width * height > MAX_WORKSPACE_JPEG_PIXELS) throw Error("Camera JPEG exceeds the workspace pixel budget");
      if (width * height > MAX_PREVIEW_PIXELS) maxPixels = MAX_WORKSPACE_JPEG_PIXELS;
    }
    check();
    const { input: _inputPath, output: _outputPath, overlay: _overlayPath, text: _text, ...fields } = args;
    return runRasterCodec({ action: "edit", bytes, input, maxPixels, format, layer, autoOrient,
      operation: { ...fields, action: name } }, signal);
  })();
  check();
  const { width, height, frames } = result;
  if (inspect) return { ...result.info, action, input: args.input, format: svg ? "svg" : input, width, height, size: raw.length, sizeFormatted: sizeLabel(raw.length) };
  const rel = relative(root, output);
  if (action === "frames") {
    if (!result.images) return { action, input: args.input, pages: 1 };
    writeFrames(output, result.images);
    return { action, input: args.input, outputDir: rel, frameCount: frames };
  }
  if (!result.bytes) throw Error("Missing image output");
  writeImage(output, result.bytes, Boolean(args.overwrite));
  return { ...result.info, action, input: args.input, output: rel, width, height, format, frames, mimeType: `image/${format}`,
    size: result.bytes.length, bytes: result.bytes.length, originalSize: raw.length, savings: Math.max(0, raw.length - result.bytes.length) };
}
