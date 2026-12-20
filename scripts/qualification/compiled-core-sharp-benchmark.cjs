const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');

const [backend, operation, concurrencyArg, repetitionArg] = process.argv.slice(2);
assert.ok(backend === 'wasm' || backend === 'native');
assert.equal(process.versions.bun, '1.5.0');
const beforeLoad = performance.now();
const sharp = require('sharp');
const loadMs = performance.now() - beforeLoad;
assert.equal(sharp.versions.sharp, '0.35.5');
assert.equal(sharp.versions.vips, '8.18.7');

async function main() {
  if (operation === 'prepare') {
    assert.equal(backend, 'native');
    const width = 1600, height = 1200, channels = 4;
    const pixels = Buffer.alloc(width * height * channels);
    for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
      const at = (y * width + x) * channels;
      pixels[at] = (x + (y >> 2)) & 255;
      pixels[at + 1] = ((x >> 2) + y) & 255;
      pixels[at + 2] = (x ^ y) & 255;
      pixels[at + 3] = x < width / 4 ? 0 : x > width * 3 / 4 ? 255 : 128;
    }
    const raw = { width, height, channels };
    await sharp(pixels, { raw }).png().toFile('/output/input.png');
    await sharp(pixels, { raw }).removeAlpha().jpeg({ quality: 90 }).withMetadata({ orientation: 6 }).toFile('/output/input.jpg');
    return;
  }
  const concurrency = Number(concurrencyArg), repetition = Number(repetitionArg);
  assert.ok([1, 4].includes(concurrency) && [1, 2, 3].includes(repetition));
  const fixtures = {
    metadata: ['/input.jpg', null, 1600, 1200, 'jpeg'],
    avatar: ['/fixture.svg', image => image.resize(256, 256, { fit: 'cover' }).png(), 256, 256, 'png'],
    preview: ['/input.jpg', image => image.rotate().resize(320, 320, { fit: 'inside' }).webp({ quality: 72 }), 240, 320, 'webp'],
    attachment: ['/input.png', image => image.rotate().resize(1200, 1200, { fit: 'inside' }).png(), 1200, 900, 'png'],
  };
  assert.ok(Object.hasOwn(fixtures, operation));
  const [path, transform, width, height, format] = fixtures[operation];
  const bytes = readFileSync(path);
  async function invoke() {
    const pipeline = sharp(bytes, { limitInputPixels: 16_000_000 });
    if (!transform) {
      const info = await pipeline.metadata();
      assert.deepEqual([info.width, info.height, info.format, info.orientation], [width, height, format, 6]);
      return 0;
    }
    const { data, info } = await transform(pipeline).toBuffer({ resolveWithObject: true });
    assert.deepEqual([info.width, info.height, info.format], [width, height, format]);
    assert.ok(data.length > 0);
    return data.length;
  }
  const firstStart = performance.now();
  const bytesOut = await invoke();
  const firstMs = performance.now() - firstStart;
  await Promise.all(Array.from({ length: concurrency }, invoke));
  const preWarm = process.cpuUsage();
  const start = performance.now();
  const latencies = [];
  let outputBytes = 0;
  const count = 24;
  for (let i = 0; i < count; i += concurrency) {
    await Promise.all(Array.from({ length: concurrency }, async () => {
      const entry = performance.now();
      const size = await invoke();
      latencies.push(performance.now() - entry);
      outputBytes += size;
    }));
  }
  const wallMs = performance.now() - start;
  const cpu = process.cpuUsage(preWarm);
  latencies.sort((a, b) => a - b);
  const percentile = percent => latencies[Math.ceil(latencies.length * percent) - 1];
  assert.equal(latencies.length, count);
  assert.equal(outputBytes, bytesOut * count);
  console.log(JSON.stringify({ backend, operation, concurrency, repetition, count, loadMs, firstMs, loadPlusFirstMs: loadMs + firstMs,
    p50Ms: percentile(.5), p95Ms: percentile(.95), perSecond: count * 1000 / wallMs,
    cpuMsPerImage: (cpu.user + cpu.system) / 1000 / count, peakRssKiB: process.resourceUsage().maxRSS, bytesOut }));
}
main().catch(error => { console.error(error); process.exitCode = 1; });
