import assert from "node:assert/strict";
import { Resvg, initWasm } from "./resvg.mjs";
import wasmPath from "./resvg.wasm" with { type: "file" };
import regularPath from "./Inter-Regular.ttf" with { type: "file" };
import boldPath from "./Inter-Bold.ttf" with { type: "file" };

// Probe only: this is not yet a production SVG ingestion adapter.
assert.match(import.meta.url, /^file:\/\/\/\$bunfs\//);
for (const path of [wasmPath, regularPath, boldPath]) assert.match(path, /^\/\$bunfs\//);
const out = Bun.argv[2];
assert.equal(out, "/output");
const start = performance.now();
const font = {
  fontBuffers: await Promise.all([regularPath, boldPath].map(path => Bun.file(path).bytes())),
  defaultFontFamily: "Inter",
  sansSerifFamily: "Inter",
};
await initWasm(await Bun.file(wasmPath).arrayBuffer());
const initMs = performance.now() - start;

const svg = (width: number, height: number, markup: string) =>
  `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}">${markup}</svg>`;
const words = "Olá, São Tomé — ação &amp; €";
const label = (attrs = "") => `<text x="10" y="34" ${attrs} font-size="24" fill="#208040">${words}</text>`;
const text = (attrs = "") => svg(352, 48, label(attrs));
// Same 64×32 navy avatar as compiled-core-smoke.sh; exercise the favicon
// cover / PWA maskable layouts as SVG fixtures, not the live HTTP handler.
const avatarMark = '<rect width="64" height="32" fill="navy"/>';
const avatar = svg(64, 32, avatarMark);
const square = svg(32, 32, `<g transform="translate(-16 0)">${avatarMark}</g>`);
const maskable = svg(192, 192, `<rect width="192" height="192" fill="white"/><g transform="translate(42.5 69.25) scale(1.671875)">${avatarMark}</g>`);

function render(input: string, fonts = font): Uint8Array {
  const renderer = new Resvg(input, { font: fonts });
  try {
    assert.ok(renderer.width > 0 && renderer.height > 0 && renderer.width <= 1024 && renderer.height <= 1024, "Probe dimensions out of bounds");
    const image = renderer.render();
    try { return image.asPng(); } finally { image.free(); }
  } finally { renderer.free(); }
}

const first = performance.now();
const firstImage = render(avatar);
const firstAvatarMs = performance.now() - first;
await Bun.write(`${out}/avatar.png`, firstImage);
for (const [name, input, fonts] of [
  ["favicon", square, font], ["maskable", maskable, font],
  ["default", text(), font], ["generic", text('font-family="sans-serif"'), font],
  ["explicit", text('font-family="Inter"'), font], ["bold", text('font-weight="700"'), font],
  ["without-fonts", text('font-family="sans-serif"'), { ...font, fontBuffers: [] }],
] as const) await Bun.write(`${out}/${name}.png`, render(input, fonts));
assert.throws(() => render("<broken>"));
assert.throws(() => render(svg(20_000, 20_000, "")), /Probe dimensions out of bounds/);

function measure(input: string) {
  const samples = Array.from({ length: 25 }, () => {
    const entry = performance.now();
    render(input);
    return performance.now() - entry;
  }).sort((a, b) => a - b);
  return { p50: samples[12], p95: samples[23] };
}
console.log(JSON.stringify({ bun: Bun.version, standalone: true, font: "Inter 4.1 Regular/Bold",
  initMs, firstAvatarMs, warmAvatarMs: measure(avatar), warmTextMs: measure(text('font-family="sans-serif"')),
  peakRssKiB: process.resourceUsage().maxRSS }));
