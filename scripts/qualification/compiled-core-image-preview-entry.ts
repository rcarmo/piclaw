import { join } from "node:path";
import { encodeBunImagePreview, usesBunImagePreview } from "../../runtime/src/utils/bun-image-preview.js";

const [input, output] = Bun.argv.slice(2);
if (!input || !output || !import.meta.url.startsWith("file:///$bunfs/")) throw Error("Expected the compiled preview fixture");
const cases = await Bun.file(join(input, "cases.json")).json() as Array<{ name: string; width: number; height: number }>;
for (const { name, width, height } of cases) {
  const data = await Bun.file(join(input, name)).bytes();
  const bytes = Buffer.from(data);
  if (!usesBunImagePreview(bytes)) throw Error(`Missing built-in preview path for ${name}`);
  const result = await encodeBunImagePreview(bytes, 320, 320, 72);
  if (result.width !== width || result.height !== height || result.mimeType !== "image/webp") throw Error(`Wrong geometry or type for ${name}`);
  await Bun.write(join(output, `${name}.webp`), result.data);
}
for (const name of ["invalid.png", "oversized.png"]) {
  const bytes = Buffer.from(await Bun.file(join(input, name)).bytes());
  if (!usesBunImagePreview(bytes)) throw Error(`Missing rejection path for ${name}`);
  const rejected = await encodeBunImagePreview(bytes, 320, 320, 72).then(() => false, () => true);
  if (!rejected) throw Error(`Accepted ${name}`);
}
for (const name of ["fallback.svg", "animated.webp"]) {
  const bytes = Buffer.from(await Bun.file(join(input, name)).bytes());
  if (usesBunImagePreview(bytes)) throw Error(`Built-in still-frame path selected for ${name}`);
}
console.log(`AOT encoder: ${cases.length} still images encoded; invalid/oversized rejected; SVG/animated WebP declined`);
