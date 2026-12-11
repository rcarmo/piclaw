import '../helpers.js';
import { expect, test } from 'bun:test';
import { existsSync, readFileSync } from 'node:fs';
import { Glob } from 'bun';
import { installedAddonProfiles } from '../../durable-engine/src/host-installed-addon-profiles.js';

test('structured tool response compatibility lives only in packaged add-ons', () => {
  expect(existsSync(new URL('../../src/extensions/structured-tool-response.ts', import.meta.url))).toBe(false);
  const unusedExports = readFileSync(new URL('../../scripts/check-unused-exports.ts', import.meta.url), 'utf8');
  expect(unusedExports).not.toContain('structured-tool-response');
  // Core keeps the native binding contract for these add-ons, but their compatibility
  // shim ships with the add-on package; no Core source refers to it.
  for (const packageName of ['@rcarmo/piclaw-addon-proxmox', '@rcarmo/piclaw-addon-portainer']) {
    const profile = Object.values(installedAddonProfiles).find(profile => profile.name === packageName);
    expect(profile).toBeDefined();
  }
  const runtimeRoot = new URL('../../', import.meta.url).pathname;
  let scanned = 0;
  for (const dir of ['src', 'durable-engine/src']) {
    for (const file of new Glob('**/*.ts').scanSync({ cwd: runtimeRoot + dir })) {
      scanned++;
      const path = `${dir}/${file}`;
      expect({ path, refers: readFileSync(runtimeRoot + path, 'utf8').includes('structured-tool-response') }).toEqual({ path, refers: false });
    }
  }
  expect(scanned).toBeGreaterThan(100);
});
