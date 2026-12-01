import { expect, test } from 'bun:test';
import { existsSync } from 'node:fs';

test('legacy provider formatter source and dedicated tests remain absent', () => {
  expect(existsSync(new URL('../../src/channels/web/handlers/provider-error-format.ts', import.meta.url))).toBe(false);
  expect(existsSync(new URL('../web/provider-error-format.test.ts', import.meta.url))).toBe(false);
});
