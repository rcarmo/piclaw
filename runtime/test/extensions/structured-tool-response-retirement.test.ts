import '../helpers.js';
import { expect, test } from 'bun:test';
import { existsSync, readFileSync } from 'node:fs';
import { installedAddonProfiles } from '../../durable-engine/src/host-installed-addon-profiles.js';

test('structured tool response compatibility lives only in packaged add-ons', () => {
  expect(existsSync(new URL('../../src/extensions/structured-tool-response.ts', import.meta.url))).toBe(false);
  const unusedExports = readFileSync(new URL('../../scripts/check-unused-exports.ts', import.meta.url), 'utf8');
  expect(unusedExports).not.toContain('structured-tool-response');
  for (const packageName of ['@rcarmo/piclaw-addon-proxmox', '@rcarmo/piclaw-addon-portainer']) {
    const profile = Object.values(installedAddonProfiles).find(profile => profile.name === packageName);
    expect(profile).toBeDefined();
    expect(Object.hasOwn(profile!.files, 'compat/structured-tool-response.ts')).toBe(true);
  }
});
