import {
  AlphaAction, Channels, ColorSpace, CompositeOperator, DensityUnit, DrawableAffine, EvaluateFunction, Gravity, ImageMagick, MagickColor,
  MagickColors, MagickFormat, MagickGeometry, MagickImage, MagickImageCollection, MagickReadSettings, Percentage,
  type IMagickImage,
} from "@imagemagick/magick-wasm";
import type { RasterCodecRequest, RasterCodecResult, RasterFormat } from "./raster-codec.js";

export const rasterFormats = { jpeg: MagickFormat.Jpeg, png: MagickFormat.Png, webp: MagickFormat.WebP,
  gif: MagickFormat.Gif, tiff: MagickFormat.Tiff, avif: MagickFormat.Avif } satisfies Record<RasterFormat, MagickFormat>;
const gravities = { center: Gravity.Center, north: Gravity.North, south: Gravity.South, east: Gravity.East,
  west: Gravity.West, northeast: Gravity.Northeast, northwest: Gravity.Northwest, southeast: Gravity.Southeast, southwest: Gravity.Southwest };
type Request = Extract<RasterCodecRequest, { action: "edit" }>;
type CheckSize = (image: IMagickImage, request: RasterCodecRequest) => number;
const sizeOf = (image: IMagickImage) => ({ width: image.width, height: image.height });
const copy = (data: Uint8Array) => new Uint8Array(data);
const MAX_OUTPUT = 32 * 1024 * 1024;

function checkArea(width: number, height: number, budget: number) {
  if (!Number.isSafeInteger(width * height) || width < 1 || height < 1 || width > 16384 || height > 16384 || width * height > budget) {
    throw Error("Image operation exceeds the pixel budget");
  }
}

function crop(image: IMagickImage, left: number, top: number, width: number, height: number) {
  if (width < 1 || height < 1 || left < 0 || top < 0 || left + width > image.width || top + height > image.height) throw Error("Crop is outside the input image");
  image.crop(new MagickGeometry(left, top, width, height));
  image.resetPage();
}

function resize(image: IMagickImage, { operation: { width, height, fit = "inside" }, maxPixels }: Request) {
  if (!width && !height) throw Error("Resize requires width or height");
  const x = width && width / image.width, y = height && height / image.height;
  const scale = x && y ? (["cover", "outside"].includes(fit) ? Math.max(x, y) : Math.min(x, y)) : x ?? y!;
  const factor = fit === "inside" ? Math.min(1, scale) : scale;
  const w = fit === "fill" && width ? width : Math.max(1, Math.round(image.width * factor));
  const h = fit === "fill" && height ? height : Math.max(1, Math.round(image.height * factor));
  checkArea(w, h, maxPixels);
  if (w !== image.width || h !== image.height) {
    const geometry = new MagickGeometry(w, h);
    geometry.ignoreAspectRatio = true;
    image.resize(geometry);
  }
  if (width && height && fit === "cover") crop(image, Math.floor((w - width) / 2), Math.floor((h - height) / 2), width, height);
  if (width && height && fit === "contain") {
    checkArea(width, height, maxPixels);
    image.compose = CompositeOperator.Copy;
    image.extent(new MagickGeometry(width, height), Gravity.Center, MagickColors.Black);
    image.resetPage();
  }
}

function transform(image: IMagickImage, request: Request, checkSize: CheckSize) {
  const { operation: p, layer } = request;
  switch (p.action) {
    case "resize": resize(image, request); break;
    case "crop": crop(image, p.left ?? 0, p.top ?? 0, p.width ?? 0, p.height ?? 0); break;
    case "convert": case "optimize": case "svg_render": break;
    case "rotate": image.backgroundColor = MagickColors.Transparent; image.rotate(p.angle ?? 90); image.resetPage(); break;
    case "flip": image.flip(); image.flop(); break;
    case "trim": image.trim(); image.resetPage(); break;
    case "blur": image.gaussianBlur(0, p.sigma ?? 3); break;
    case "sharpen": image.unsharpMask(0, p.sigma ?? 1, 1, 0); break;
    case "greyscale": case "grayscale": image.grayscale(); break;
    case "modulate": image.modulate(new Percentage(100 * (p.brightness ?? 1)), new Percentage(100 * (p.saturation ?? 1)), new Percentage(100 + (p.hue ?? 0) * 100 / 180)); break;
    case "contrast": {
      const slope = p.contrast ?? 1.5;
      image.evaluate(Channels.RGB, EvaluateFunction.Polynomial, [slope, 128 * (1 - slope) / 255]);
      break;
    }
    case "gamma": image.gammaCorrect(p.gamma ?? 2.2); break;
    case "tint": image.tint(new MagickGeometry("100"), new MagickColor(p.tint_color ?? "#FF8800")); break;
    case "normalize": case "normalise": image.normalize(Channels.RGB); break;
    case "negate": image.negate(); break;
    case "clahe": image.clahe(p.clahe_width ?? 3, p.clahe_height ?? 3, 256, 3); break;
    case "threshold": image.grayscale(); image.threshold(new Percentage((p.threshold_value ?? 128) * 100 / 255)); break;
    case "median": {
      const size = p.median_size ?? 3;
      if (size % 2 !== 1 || size > 99) throw Error("Median size must be odd and at most 99");
      if (size !== 1) image.medianFilter(Math.floor(size / 2));
      break;
    }
    case "extend": {
      const left = p.extend_left ?? 0, top = p.extend_top ?? 0;
      const width = image.width + left + (p.extend_right ?? 0), height = image.height + top + (p.extend_bottom ?? 0);
      checkArea(width, height, request.maxPixels);
      // Extent must copy the source pixels, including transparent ones; only
      // the new border uses the requested colour.
      image.compose = CompositeOperator.Copy;
      image.extent(new MagickGeometry(-left, -top, width, height), new MagickColor(p.extend_background ?? "none"));
      image.resetPage();
      break;
    }
    case "remove_alpha": image.alpha(AlphaAction.Off); break;
    case "unflatten": image.transparent(MagickColors.White); break;
    case "affine": {
      if (!p.affine_matrix || p.affine_matrix.length !== 4) throw Error("Affine requires a four-element matrix");
      const [a, b, c, d] = p.affine_matrix as [number, number, number, number];
      const x = a * image.width, y = b * image.height, u = c * image.width, v = d * image.height;
      const width = Math.round(Math.abs(x) + Math.abs(y)), height = Math.round(Math.abs(u) + Math.abs(v));
      checkArea(width, height, request.maxPixels);
      if (!Number.isFinite(a * d - b * c) || a * d === b * c) throw Error("Affine matrix must be invertible");
      const left = Math.round(Math.min(0, x) + Math.min(0, y)), top = Math.round(Math.min(0, u) + Math.min(0, v));
      const signed = (n: number) => n < 0 ? `${n}` : `+${n}`;
      // Match the transformed source bounds instead of ImageMagick's padded best-fit viewport.
      image.backgroundColor = MagickColors.Transparent;
      image.setArtifact("distort:viewport", `${width}x${height}${signed(left)}${signed(top)}`);
      image.affineTransform(new DrawableAffine(a, d, c, b, 0, 0));
      image.removeArtifact("distort:viewport");
      image.resetPage();
      break;
    }
    case "composite": case "text": {
      if (!layer) throw Error("Composite requires an overlay");
      const gravity = (p.gravity || "southeast") as keyof typeof gravities;
      if (!Object.hasOwn(gravities, gravity)) throw Error("Invalid overlay gravity");
      ImageMagick.read(layer.bytes, new MagickReadSettings({ format: rasterFormats[layer.input], frameCount: 1 }), over => {
        checkSize(over, request);
        if (over.width > image.width || over.height > image.height) throw Error("Overlay is larger than the input image");
        image.compositeGravity(over, gravities[gravity], CompositeOperator.Over);
      });
      break;
    }
    case "extract_channel": break; // The selected channel is encoded separately.
    default: throw Error("Unsupported image operation");
  }
}

function settings(image: IMagickImage, request: Request) {
  const { format, operation: options } = request;
  if (options.preserve_transparency === false || format === "jpeg") {
    image.backgroundColor = MagickColors.White;
    image.alpha(AlphaAction.Remove);
  }
  if (options.strip_metadata) image.strip();
  image.quality = options.quality ?? 80;
  if (format === "png") image.settings.setDefine(MagickFormat.Png, "compression-level", Math.round((100 - (options.quality ?? 80)) / 10));
}

function spritesheet(input: IMagickImage, request: Request): RasterCodecResult {
  const p = request.operation, vertical = p.direction === "vertical";
  const total = vertical ? input.height : input.width;
  const explicitEdge = vertical ? p.height : p.width;
  const count = p.frame_count ?? (explicitEdge ? Math.floor(total / explicitEdge) : 1);
  if (count < 2 || count > 64) throw Error("Specify a spritesheet layout with 2–64 frames");
  const edge = explicitEdge ?? Math.floor(total / count);
  const width = vertical ? input.width : edge, height = vertical ? edge : input.height;
  if (edge < 1 || count * edge > total) throw Error("Frames do not fit inside the spritesheet");
  const delay = Array.from({ length: count }, (_, i) => Array.isArray(p.delay) ? p.delay[i] ?? p.delay[0] ?? 100 : p.delay ?? 100);
  const loop = p.loop ?? 0;
  const list = MagickImageCollection.create();
  try {
    for (let i = 0; i < count; i++) {
      const frameData = input.clone(frame => {
        crop(frame, vertical ? 0 : i * edge, vertical ? i * edge : 0, width, height);
        return frame.write(MagickFormat.Png, copy);
      });
      const frame = MagickImage.create(frameData, new MagickReadSettings({ format: MagickFormat.Png }));
      list.push(frame);
      frame.animationTicksPerSecond = 100;
      frame.animationDelay = Math.min(65535, Math.round(delay[i]! / 10));
      // ImageMagick counts the first playback; the GIF repeat field does not.
      frame.animationIterations = loop === 0 ? 0 : loop + 1;
    }
    return { width, height, frames: count, bytes: list.write(MagickFormat.Gif, copy), info: { frameCount: count, delay, loop } };
  } finally { list.dispose(); }
}

function metadata(image: IMagickImage, format: string, pages: number): RasterCodecResult {
  const profile = (name: string, label: string) => {
    const length = image.getProfile(name)?.data.byteLength;
    return length ? `${label} (${length} bytes)` : null;
  };
  const gray = image.colorSpace === ColorSpace.Gray || image.colorSpace === ColorSpace.LinearGray;
  const cmyk = image.colorSpace === ColorSpace.CMYK;
  const space = gray ? "b-w" : cmyk ? "cmyk" : image.colorSpace === ColorSpace.RGB ? "rgb" :
    (Object.entries(ColorSpace).find(([, value]) => value === image.colorSpace)?.[0].toLowerCase() ?? "unknown");
  const density = Math.round(image.density.x * (image.density.units === DensityUnit.PixelsPerCentimeter ? 2.54 : 1)) || 72;
  const sampling = image.getAttribute("jpeg:sampling-factor");
  const chromaSubsampling = ({ "1x1,1x1,1x1": "4:4:4", "2x1,1x1,1x1": "4:2:2", "2x2,1x1,1x1": "4:2:0", "1x2,1x1,1x1": "4:4:0", "4x1,1x1,1x1": "4:1:1" } as Record<string, string>)[sampling ?? ""] ?? sampling;
  const icc = profile("icc", "ICC profile");
  return { ...sizeOf(image), frames: pages, info: {
    format, channels: image.channelCount || (gray ? 1 : cmyk ? 4 : 3) + Number(image.hasAlpha), hasAlpha: image.hasAlpha, space, density,
    orientation: image.orientation, depth: image.depth, pages, hasProfile: !!icc,
    isProgressive: image.interlace !== 0 && image.interlace !== 1,
    icc, exif: profile("exif", "EXIF data"), xmp: profile("xmp", "XMP data"), chromaSubsampling,
  } };
}

export function editRaster(request: Request, checkSize: CheckSize): RasterCodecResult {
  const { operation: p, input, bytes, format } = request;
  const list = MagickImageCollection.create();
  try {
    const readSettings = new MagickReadSettings({ format: rasterFormats[input], ...(p.animated === false && p.action !== "frames" ? { frameCount: 1 } : {}) });
    if (p.action === "info" || p.action === "metadata") list.ping(bytes, readSettings);
    else list.read(bytes, readSettings);
    if (!list.length || list.length > 64 || list.reduce((sum, image) => sum + checkSize(image, request), 0) > request.maxPixels) {
      throw Error("Image frames exceed the pixel budget");
    }
    const first = list[0]!;
    if (p.action === "info" || p.action === "metadata") return metadata(first, input, list.length);
    if (p.action === "spritesheet_to_gif") return spritesheet(first, request);
    if (list.length > 1 && (input === "gif" || input === "webp")) list.coalesce();
    if (p.action === "frames") {
      if (list.length < 2) return { ...sizeOf(first), frames: 1 };
      let total = 0;
      const images = list.map(frame => frame.write(MagickFormat.Png, data => {
        if ((total += data.length) > MAX_OUTPUT) throw Error("Frame files exceed the output budget");
        return copy(data);
      }));
      return { ...sizeOf(list[0]!), frames: images.length, images };
    }
    const multi = list.length > 1 && ["gif", "webp", "tiff"].includes(format);
    const count = multi ? list.length : 1;
    let total = 0;
    for (let i = 0; i < count; i++) {
      const image = list[i]!;
      if (request.autoOrient && input === "jpeg") image.autoOrient();
      transform(image, request, checkSize);
      total += checkSize(image, request);
      if (total > request.maxPixels) throw Error("Output frames exceed the pixel budget");
      settings(image, request);
    }
    const result = list[0]!;
    const encode = (data: Uint8Array) => {
      if (data.length > MAX_OUTPUT) throw Error("Encoded image exceeds the output budget");
      return copy(data);
    };
    if (p.action === "extract_channel") {
      if (multi) throw Error("Channel extraction to animated output requires a still frame");
      const channel = [Channels.Red, Channels.Green, Channels.Blue, Channels.Alpha][p.channel ?? 0]!;
      return { ...sizeOf(result), frames: 1, bytes: result.separate(channel, channels => channels[0]!.write(rasterFormats[format], encode)) };
    }
    return { ...sizeOf(result), frames: count,
      bytes: multi ? list.write(rasterFormats[format], encode) : result.write(rasterFormats[format], encode) };
  } finally { list.dispose(); }
}
