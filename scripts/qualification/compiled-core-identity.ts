import { readFileSync } from "node:fs";
import { companionSha256 } from "../../runtime/src/runtime/compiled-companion.js";
import { assertDurableEngineDependencies } from '../../runtime/src/runtime/durable-engine-dependencies.js';
import type { CompiledBuildIdentity } from '../../runtime/src/runtime/compiled-build-identity.js';
import { verifyProvenance } from '../../qualification/native/src/provenance.js';

// Verify the same installed graph that Bun will consume. This never acquires packages.
assertDurableEngineDependencies();
const verified = await verifyProvenance();
const manifest = await Bun.file(new URL('../../package.json', import.meta.url)).json();
const sdkVersion = verified.packages.find(pkg => pkg.name === '@earendil-works/pi-durable')!.version;
if (manifest.dependencies['@earendil-works/pi-coding-agent'] !== sdkVersion ||
    typeof manifest.version !== 'string' || !/^\d+\.\d+\.\d+(?:-[\w.-]+)?$/.test(manifest.version)) {
  throw Error('Cannot bind the compiled identity to the pinned release manifest');
}
const companionManifest = process.argv[2];
if (!companionManifest) throw Error("Compiled companion manifest is required");
const identity: CompiledBuildIdentity = {
  version: manifest.version, sdkVersion,
  companionSha256: companionSha256(readFileSync(companionManifest)),
  addonLoaderSha256: new Bun.CryptoHasher('sha256').update(await Bun.file(new URL('../../runtime/src/addons/compiled-module-loader.ts', import.meta.url)).arrayBuffer()).digest('hex'),
  addonPeers: {
    '@earendil-works/pi-ai': (await Bun.file(new URL('../../node_modules/@earendil-works/pi-ai/package.json', import.meta.url)).json()).version,
    '@earendil-works/pi-coding-agent': (await Bun.file(new URL('../../node_modules/@earendil-works/pi-coding-agent/package.json', import.meta.url)).json()).version,
    '@earendil-works/pi-telemetry': (await Bun.file(new URL('../../node_modules/@earendil-works/pi-telemetry/package.json', import.meta.url)).json()).version,
    '@earendil-works/pi-tui': (await Bun.file(new URL('../../node_modules/@earendil-works/pi-tui/package.json', import.meta.url)).json()).version,
    typebox: (await Bun.file(new URL('../../node_modules/typebox/package.json', import.meta.url)).json()).version,
  },
  codexSha256: verified.sseOverlay.files['dist/api/openai-codex-responses.js']!,
  erasureSha256: verified.localOverlay.files['dist/harness/harness.js']!,
};
console.log(JSON.stringify(identity));
