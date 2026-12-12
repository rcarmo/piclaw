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
const identity: CompiledBuildIdentity = {
  version: manifest.version, sdkVersion,
  codexSha256: verified.sseOverlay.files['dist/api/openai-codex-responses.js']!,
  erasureSha256: verified.localOverlay.files['dist/harness/harness.js']!,
};
console.log(JSON.stringify(identity));
