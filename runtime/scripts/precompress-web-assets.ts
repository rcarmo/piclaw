import { brotliCompressSync, constants } from "node:zlib";
import { readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { dirname, extname, join, resolve } from "node:path";

const extensions = new Set([".js", ".mjs", ".css", ".json", ".svg", ".wasm"]);
const suffixes = [".gz", ".br"] as const;

function isSource(path: string): boolean {
  return extensions.has(extname(path));
}

function compress(path: string): void {
  const source = readFileSync(path);
  for (const suffix of suffixes) {
    const sidecar = path + suffix;
    rmSync(sidecar, { force: true });
    if (source.length < 1024) continue;
    const encoded = suffix === ".gz"
      ? Bun.gzipSync(source, { level: 9 })
      : brotliCompressSync(source, { params: { [constants.BROTLI_PARAM_QUALITY]: 6 } });
    if (encoded.byteLength < source.length) writeFileSync(sidecar, encoded, { flag: "wx" });
  }
}

export function precompressWebAssets(staticDir: string, editorBundle: string): void {
  function visit(directory: string): void {
    const entries = readdirSync(directory, { withFileTypes: true });
    const sources = new Set(entries.filter(entry => entry.isFile() && isSource(entry.name)).map(entry => entry.name));
    for (const entry of entries) {
      const path = join(directory, entry.name);
      if (entry.isDirectory()) { visit(path); continue; }
      const suffix = suffixes.find(value => entry.name.endsWith(value));
      if (suffix && isSource(entry.name.slice(0, -suffix.length)) && !sources.has(entry.name.slice(0, -suffix.length))) {
        rmSync(path, { force: true });
      }
    }
    for (const name of sources) compress(join(directory, name));
  }
  visit(staticDir);
  // The editor vendor tree may contain other files that are not public assets.
  const vendorEntries = readdirSync(dirname(editorBundle), { withFileTypes: true });
  if (!vendorEntries.some(entry => join(dirname(editorBundle), entry.name) === editorBundle && entry.isFile())) {
    throw new Error("Missing editor vendor bundle for precompression.");
  }
  compress(editorBundle);
}

if (import.meta.main) {
  const runtime = resolve(import.meta.dir, "..");
  precompressWebAssets(join(runtime, "web/static"), join(runtime, "extensions/viewers/editor/vendor/codemirror.js"));
}
