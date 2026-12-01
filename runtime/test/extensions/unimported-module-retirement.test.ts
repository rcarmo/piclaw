import '../helpers.js';
import { expect, test } from 'bun:test';
import { existsSync } from 'node:fs';

test('unimported modules are absent', () => {
  expect(existsSync(new URL('../../src/agent-pool/scheduled-retry-policy.ts', import.meta.url))).toBe(false);
  expect(existsSync(new URL('../../src/core/account-avatar.ts', import.meta.url))).toBe(false);
  expect(existsSync(new URL('../../src/agent-pool/memory-reclamation.ts', import.meta.url))).toBe(false);
  expect(existsSync(new URL('../../src/agent-pool/startup-wait.ts', import.meta.url))).toBe(false);
  expect(existsSync(new URL('../../src/utils/safe-truncate.ts', import.meta.url))).toBe(false);
  expect(existsSync(new URL('../../src/utils/model-auth.ts', import.meta.url))).toBe(false);
  expect(existsSync(new URL('../../src/agent-pool/protected-recovery-control-intent.ts', import.meta.url))).toBe(false);
  expect(existsSync(new URL('../../src/agent-pool/cache-stats.ts', import.meta.url))).toBe(false);
  expect(existsSync(new URL('../../src/agent-pool/orphan-tool-results.ts', import.meta.url))).toBe(false);
});
