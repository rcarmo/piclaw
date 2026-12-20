import { expect, test } from 'bun:test';
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { gzipSync } from 'node:zlib';
import { checkCompressedVendors } from '../../../scripts/check-vendor-compressed';
import { precompressWebAssets } from '../../scripts/precompress-web-assets';

test('compressed vendor pairs require valid matching bytes and tracked source', () => {
  const root = mkdtempSync(join(tmpdir(), 'vendor-compressed-'));
  try {
    writeFileSync(join(root, 'asset.js'), 'source');
    writeFileSync(join(root, 'asset.js.gz'), gzipSync('source'));
    expect(checkCompressedVendors(root, ['asset.js', 'asset.js.gz'])).toBe(1);
    expect(checkCompressedVendors(root, ['asset.js'])).toBe(1);
    expect(() => checkCompressedVendors(root, ['asset.js.gz'])).toThrow('source missing');
    writeFileSync(join(root, 'asset.js.gz'), gzipSync('stale'));
    expect(() => checkCompressedVendors(root, ['asset.js', 'asset.js.gz'])).toThrow('Stale');
    writeFileSync(join(root, 'asset.js.gz'), 'not gzip');
    expect(() => checkCompressedVendors(root, ['asset.js', 'asset.js.gz'])).toThrow('Invalid');
  } finally { rmSync(root, { recursive: true, force: true }); }
});

test('build writes both sidecars and removes stale or no-longer-useful files', () => {
  const root = mkdtempSync(join(tmpdir(), 'web-precompression-'));
  try {
    const staticDir = join(root, 'static');
    const editor = join(root, 'editor.js');
    mkdirSync(staticDir);
    const source = join(staticDir, 'app.js');
    writeFileSync(source, 'const sample = 123456;\n'.repeat(100));
    writeFileSync(editor, 'const editor = 987654;\n'.repeat(100));
    writeFileSync(join(staticDir, 'gone.css.br'), 'stale');
    precompressWebAssets(staticDir, editor);
    expect(checkCompressedVendors(root, ['static/app.js', 'editor.js'])).toBe(4);
    expect(existsSync(join(staticDir, 'gone.css.br'))).toBe(false);
    writeFileSync(source, 'small');
    precompressWebAssets(staticDir, editor);
    expect(existsSync(source + '.br')).toBe(false);
    expect(existsSync(source + '.gz')).toBe(false);
    expect(checkCompressedVendors(root, ['static/app.js', 'editor.js'])).toBe(2);
  } finally { rmSync(root, { recursive: true, force: true }); }
});
