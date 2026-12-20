import { Resvg, initWasm, type ResvgRenderOptions } from "@resvg/resvg-wasm";
import { wasmPath, regularPath, boldPath, arabicPath, cjkPath, devanagariPath, thaiPath } from "./svg-embedded-assets.mjs";
import type { SvgRasterRequest } from "./svg-raster.js";

const MAX_PIXELS = 16_000_000;

function checkSize(width: number, height: number) {
  if (!Number.isFinite(width * height) || width < 1 || height < 1 || width * height > MAX_PIXELS) {
    throw Error("SVG raster dimensions exceed the pixel limit");
  }
}

function encode(renderer: InstanceType<typeof Resvg>): Uint8Array {
  const image = renderer.render();
  try { return image.asPng(); } finally { image.free(); }
}

function render(input: string | Uint8Array, options: ResvgRenderOptions): Uint8Array {
  const renderer = new Resvg(input, options);
  try {
    checkSize(renderer.width, renderer.height);
    return encode(renderer);
  } finally { renderer.free(); }
}

function renderAvatar(request: Extract<SvgRasterRequest, { kind: "avatar" }>, options: ResvgRenderOptions): Uint8Array {
  const { bytes, size, maskable } = request;
  if (!size) return render(bytes, options);
  const layout = new Resvg(bytes, options);
  let width: number, height: number;
  try {
    width = layout.width;
    height = layout.height;
    checkSize(width, height);
  } finally { layout.free(); }
  if (maskable) {
    const inner = Math.floor(size * .56);
    const mode = width >= height ? "width" : "height";
    const inset = render(bytes, { ...options, fitTo: { mode, value: inner }, background: "white" });
    const insetData = Buffer.from(inset).toString("base64");
    const insetOffset = (size - inner) / 2;
    return render(`<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}"><image x="${insetOffset}" y="${insetOffset}" width="${inner}" height="${inner}" href="data:image/png;base64,${insetData}"/></svg>`, { ...options, background: "white" });
  }
  const mode = width < height ? "width" : "height";
  const scale = size / Math.min(width, height);
  const scaledWidth = Math.round(width * scale);
  const scaledHeight = Math.round(height * scale);
  checkSize(scaledWidth, scaledHeight);
  const left = Math.floor((scaledWidth - size) / 2);
  const top = Math.floor((scaledHeight - size) / 2);
  return render(bytes, { ...options, fitTo: { mode, value: size }, crop: { left, top, right: left + size, bottom: top + size } });
}

function renderImage(request: Extract<SvgRasterRequest, { kind: "image" }>, options: ResvgRenderOptions): Uint8Array {
  const { bytes, width, height, density = 72, enlarge, flatten } = request;
  // Resolve CSS units at 96 DPI, then scale raster pixels from the CLI's
  // historical 72 DPI nominal size. Setting resvg's DPI alone scales inches
  // but leaves px and viewBox units unchanged.
  const renderOptions = { ...options, dpi: 96, ...(flatten ? { background: "white" } : {}) };
  const layout = new Resvg(bytes, renderOptions);
  try {
    const densityScale = density / 72;
    checkSize(Math.max(1, Math.round(layout.width * densityScale)), Math.max(1, Math.round(layout.height * densityScale)));
    const fitScale = Math.min(width ? width / layout.width : Infinity, height ? height / layout.height : Infinity);
    const scale = Number.isFinite(fitScale) && (enlarge || fitScale < densityScale) ? fitScale : densityScale;
    if (scale === 1) return encode(layout);
    checkSize(Math.max(1, Math.round(layout.width * scale)), Math.max(1, Math.round(layout.height * scale)));
    return render(bytes, { ...renderOptions, fitTo: { mode: "zoom", value: scale } });
  } finally { layout.free(); }
}

function escapeXml(text: string) {
  return text.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;");
}

function renderText(request: Extract<SvgRasterRequest, { kind: "text" }>, options: ResvgRenderOptions): Uint8Array {
  const { text, size, color } = request;
  const width = Math.min(16384, 20 + text.length * size * 2);
  const height = size * 2;
  checkSize(width, height);
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}"><text x="10" y="${size}" font-family="sans-serif" font-size="${size}" fill="${escapeXml(color)}">${escapeXml(text)}</text></svg>`;
  const layout = new Resvg(svg, options);
  try {
    const bounds = layout.getBBox();
    if (!bounds) throw Error("Text has no glyphs available in the bundled font");
    try {
      const right = Math.min(width, Math.ceil(bounds.x + bounds.width));
      const bottom = Math.min(height, Math.ceil(bounds.y + bounds.height));
      if (right < 1 || bottom < 1) throw Error("Text has empty raster bounds");
      return render(svg, { ...options, crop: { left: 0, top: 0, right, bottom } });
    } finally { bounds.free(); }
  } finally { layout.free(); }
}

function fontsFor(request: SvgRasterRequest) {
  const text = request.kind === "text" ? request.text : Buffer.from(request.bytes.buffer, request.bytes.byteOffset, request.bytes.byteLength).toString("utf8");
  if (request.kind !== "text" && !/<(?:[^\s<>/:]+:)?(?:text|textPath|tspan)(?=[\s/>])/.test(text)) return [];
  // A character reference, entity or explicit fallback family can use a
  // script not visible in the raw markup. Do not fetch any external fonts.
  const escaped = request.kind !== "text" && /&#|<!ENTITY\b/.test(text);
  const paths = [regularPath, boldPath];
  if (escaped || /\p{Script=Arabic}|Noto Naskh Arabic/u.test(text)) paths.push(arabicPath);
  if (escaped || /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]|Noto Sans CJK/u.test(text)) paths.push(cjkPath);
  if (escaped || /\p{Script=Devanagari}|Noto Sans Devanagari/u.test(text)) paths.push(devanagariPath);
  if (escaped || /\p{Script=Thai}|Noto Sans Thai/u.test(text)) paths.push(thaiPath);
  return paths;
}

self.addEventListener("message", async ({ data }: MessageEvent<SvgRasterRequest>) => {
  try {
    const [fontBuffers] = await Promise.all([
      Promise.all(fontsFor(data).map(path => Bun.file(path).bytes())),
      initWasm(Bun.file(wasmPath).arrayBuffer()),
    ]);
    const options = { font: { fontBuffers, defaultFontFamily: "Inter", sansSerifFamily: "Inter" } };
    const png = data.kind === "avatar" ? renderAvatar(data, options) : data.kind === "image" ? renderImage(data, options) : renderText(data, options);
    self.postMessage({ png });
  } catch (error) {
    self.postMessage({ error: error instanceof Error ? error.message : String(error) });
  }
}, { once: true });
