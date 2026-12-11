import '../helpers.js';
import { afterEach, describe, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import {
  checkAddonCoreCompatibility,
  getCoreVersion,
  isValidCompatibleVersionsRange,
  readDeclaredCompatibleVersions,
  setCoreVersionForTests,
} from '../../src/addons/core-compatibility.js';

afterEach(() => setCoreVersionForTests(undefined));

describe('add-on Core compatibility', () => {
  test('reads the running Core version from the root package manifest', () => {
    const root = JSON.parse(readFileSync(new URL('../../../package.json', import.meta.url), 'utf8')) as { version: string };
    expect(getCoreVersion()).toBe(root.version);
  });

  test('accepts the range forms used by published add-ons', () => {
    for (const range of ['>=2.0.0', '>=1.8.0', '^4.0.0', '~4.0.5', '4.x', '*', '>=3.0.1 <5.0.0', '>= 3.0.1', '1.2.3 - 4.5.6', '^3.0.0 || ^4.0.0', '=4.0.5', '4.0.5'])
      expect({ range, valid: isValidCompatibleVersionsRange(range) }).toEqual({ range, valid: true });
  });

  test('rejects ranges that Bun.semver would silently treat as matching', () => {
    for (const range of ['', '   ', 'garbage', 'latest', '>=', '>=x.y.z', '||', '>=2.0.0 ||', 'a - b', '01.2.3', '1.x.2', '1.2.3-.', 42, null, {}, '>=1.0.0'.repeat(50)])
      expect({ range, valid: isValidCompatibleVersionsRange(range) }).toEqual({ range, valid: false });
    // The reason for the strict validator: Bun accepts these as satisfied.
    expect(Bun.semver.satisfies('4.0.5', 'garbage')).toBe(true);
  });

  test('admits a satisfied range and explains every refusal', () => {
    expect(checkAddonCoreCompatibility('EML Viewer', '>=2.0.0', '4.0.5')).toEqual({ compatible: true, range: '>=2.0.0' });
    expect(checkAddonCoreCompatibility('EML Viewer', '>=99.0.0', '4.0.5')).toEqual({ compatible: false, range: '>=99.0.0', problem: 'EML Viewer supports Core >=99.0.0; this Core is 4.0.5.' });
    expect(checkAddonCoreCompatibility('EML Viewer', undefined, '4.0.5')).toEqual({ compatible: false, problem: expect.stringContaining('does not declare piclaw.compatibleVersions') });
    expect(checkAddonCoreCompatibility('EML Viewer', '', '4.0.5')).toEqual({ compatible: false, problem: expect.stringContaining('does not declare piclaw.compatibleVersions') });
    expect(checkAddonCoreCompatibility('EML Viewer', 'garbage', '4.0.5')).toEqual({ compatible: false, problem: 'EML Viewer declares an invalid piclaw.compatibleVersions range: "garbage".' });
    expect(checkAddonCoreCompatibility('Late Night Regrets', '<4.0.0', '4.0.5').compatible).toBe(false);
  });

  test('requires explicit prerelease support and ignores build metadata', () => {
    expect(Bun.semver.satisfies('4.1.0-rc.1', '>=2.0.0')).toBe(false);
    expect(checkAddonCoreCompatibility('Add-on', '>=2.0.0', '4.1.0-rc.1').compatible).toBe(false);
    expect(checkAddonCoreCompatibility('Add-on', '>=4.1.0-rc.1', '4.1.0-rc.1').compatible).toBe(true);
    expect(checkAddonCoreCompatibility('Add-on', '>=2.0.0', '4.1.0+build.7').compatible).toBe(true);
    expect(checkAddonCoreCompatibility('Add-on', '>=4.2.0', '4.1.0-rc.1').compatible).toBe(false);
  });

  test('uses the running Core version by default', () => {
    setCoreVersionForTests('3.3.3');
    expect(checkAddonCoreCompatibility('Late Night Regrets', '>=3.3.4').compatible).toBe(false);
    setCoreVersionForTests('3.3.4');
    expect(checkAddonCoreCompatibility('Late Night Regrets', '>=3.3.4').compatible).toBe(true);
  });

  test('reads the declaration from piclaw.compatibleVersions only', () => {
    expect(readDeclaredCompatibleVersions({ piclaw: { compatibleVersions: '>=2.0.0' } })).toBe('>=2.0.0');
    expect(readDeclaredCompatibleVersions({ compatibleVersions: '>=2.0.0' })).toBeUndefined();
    expect(readDeclaredCompatibleVersions({ piclaw: 'x' })).toBeUndefined();
    expect(readDeclaredCompatibleVersions(null)).toBeUndefined();
  });
});
