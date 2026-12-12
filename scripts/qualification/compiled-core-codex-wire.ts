import { realpathSync } from 'node:fs';
import { normalizeContext } from '@earendil-works/pi-ai';
import { createRuntimeModelServices } from '../../runtime/src/agent-pool/model-services.js';
import { assertDurableEngineDependencies } from '../../runtime/src/runtime/durable-engine-dependencies.js';
import { exerciseCodexWire } from '../../runtime/test/agent-pool/fixtures/codex-sse-wire-cases.js';

// The build harness executes this child in its loopback-only disposable root.
if (Bun.argv.length !== 3 || Bun.argv[2] !== '/fixture/home/agent' || realpathSync(Bun.argv[2]) !== Bun.argv[2]) {
  throw Error('Expected the disposable compiled qualification profile');
}
assertDurableEngineDependencies();
const deny = () => { throw Error('Network and persisted credentials are disabled in this probe'); };
globalThis.fetch = Object.assign(deny, { preconnect: deny }) as typeof fetch;
const token = 'e30.' + Buffer.from(JSON.stringify({ 'https://api.openai.com/auth': { chatgpt_account_id: 'offline-fixture' } })).toString('base64url') + '.fixture';
const { modelRuntime } = await createRuntimeModelServices({ agentDir: Bun.argv[2], credentialStore: {
  authPath: '/fixture/home/agent/unused.json', drainErrors: () => [],
  read: async id => id === 'openai-codex' ? { type: 'oauth', access: token, refresh: 'fixture-inert', expires: Date.now() + 3_600_000 } : undefined,
  list: async () => [{ providerId: 'openai-codex', type: 'oauth' }], modify: deny, delete: deny,
} });
await exerciseCodexWire(modelRuntime, () => import('@earendil-works/pi-ai/api/openai-codex-responses'), normalizeContext, token);
console.log(JSON.stringify({ explicitUtf8Sse: true, websocketFallback: true, compressionFallback: true }));
