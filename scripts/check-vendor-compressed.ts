#!/usr/bin/env bun
import { existsSync, readFileSync } from 'node:fs';
import { resolve, join } from 'node:path';
import { brotliDecompressSync, gunzipSync } from 'node:zlib';

/** Check tracked and generated precompressed payloads against inventoried source. */
export function checkCompressedVendors(root: string, paths: string[]): number {
  const tracked = new Set(paths);
  let checked = 0;
  const suffixes = ['.gz', '.br'];
  const compressed = new Set(paths.filter(path => suffixes.some(suffix => path.endsWith(suffix))));
  for (const source of paths) {
    if (compressed.has(source)) continue;
    for (const suffix of suffixes) if (existsSync(join(root, source + suffix))) compressed.add(source + suffix);
  }
  for (const path of [...compressed].sort()) {
    const source = path.slice(0, -3);
    if (!tracked.has(source)) throw new Error(`Compressed vendor source missing: ${source}`);
    let decoded: Buffer;
    try { decoded = (path.endsWith('.br') ? brotliDecompressSync : gunzipSync)(readFileSync(join(root, path))); }
    catch { throw new Error(`Invalid compressed vendor payload: ${path}`); }
    if (!decoded.equals(readFileSync(join(root, source)))) throw new Error(`Stale compressed vendor payload: ${path}`);
    checked++;
  }
  return checked;
}

if (import.meta.main) {
  const root = resolve(import.meta.dir, '..');
  const inventory = JSON.parse(readFileSync(join(root, 'runtime/vendor-manifests/inventory.json'), 'utf8'));
  // The inventory bounds this check to tracked vendor assets and declared outputs.
  console.log(`Compressed vendor pairs checked: ${checkCompressedVendors(root, inventory.files.map((f: { path: string }) => f.path))}`);
}
