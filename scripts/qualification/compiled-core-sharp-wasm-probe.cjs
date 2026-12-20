const assert = require('node:assert/strict');
const { readFileSync, writeFileSync } = require('node:fs');
const sharp = require('sharp');

const [backend, operation] = process.argv.slice(2);
assert.ok(backend === 'wasm' || backend === 'native');
assert.ok(operation === 'metadata' || operation === 'resize');
assert.equal(sharp.versions.sharp, '0.35.5');
if (backend === 'wasm') {
  assert.throws(() => require.resolve('@img/sharp-linux-x64/sharp.node'), { code: 'MODULE_NOT_FOUND' });
  assert.ok(require.resolve('@img/sharp-wasm32/sharp.node').endsWith('/@img/sharp-wasm32/index.cjs'));
} else {
  assert.throws(() => require.resolve('@img/sharp-wasm32/sharp.node'), { code: 'MODULE_NOT_FOUND' });
  const binding = require('@img/sharp-linux-x64/sharp.node');
  assert.equal(binding._isUsingX64V2(), true);
}
console.log(JSON.stringify({ stage: 'loaded', backend, operation, runtime: process.versions.bun ? 'bun' : 'node', version: process.versions.bun ?? process.versions.node, sharp: sharp.versions.sharp, vips: sharp.versions.vips }));

(async () => {
  const image = sharp(readFileSync('/fixture.svg'), { limitInputPixels: 16_000_000 });
  if (operation === 'metadata') {
    const { width, height, format } = await image.metadata();
    assert.deepEqual({ width, height, format }, { width: 80, height: 50, format: 'svg' });
  } else {
    const { data, info } = await image.resize(32, 32, { fit: 'contain' }).png().toBuffer({ resolveWithObject: true });
    assert.deepEqual([info.width, info.height, info.format], [32, 32, 'png']);
    assert.equal(data.subarray(0, 8).toString('hex'), '89504e470d0a1a0a');
    assert.deepEqual([data.readUInt32BE(16), data.readUInt32BE(20)], [32, 32]);
    writeFileSync('/output/resize.png', data);
  }
  console.log(JSON.stringify({ stage: 'complete', backend, operation }));
})().catch(error => { console.error(error); process.exitCode = 1; });
