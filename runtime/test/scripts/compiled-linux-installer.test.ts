import { expect, test } from 'bun:test';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readlinkSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

const installer = resolve(import.meta.dir, '../../../scripts/release/install-compiled-linux.sh');

test.skipIf(process.platform !== 'linux')('compiled Linux install verifies before activation and preserves rollback releases', () => {
  const root = mkdtempSync(join(tmpdir(), 'compiled install '));
  const prefix = join(root, 'owned prefix');
  const current = join(prefix, 'current');
  const source = (dir: string, version: string, verifier = 0) => {
    const path = join(root, dir);
    const release = `piclaw-${version}-linux-x64-compiled`;
    mkdirSync(join(path, 'bin'), { recursive: true });
    writeFileSync(join(path, 'RELEASE'), `${release}\n`);
    writeFileSync(join(path, 'bin/piclaw'), `#!/bin/sh\n[ "$1" = --verify-compiled-install ] || exit 99\nexit ${verifier}\n`, { mode: 0o755 });
    const sums = ['RELEASE', 'bin/piclaw'].map(relative => `${createHash('sha256').update(readFileSync(join(path, relative))).digest('hex')}  ${relative}\n`).join('');
    writeFileSync(join(path, 'SHA256SUMS'), sums);
    writeFileSync(join(path, 'install.sh'), readFileSync(installer));
    return { path, release, target: `releases/${release}` };
  };
  const run = (path: string, ...args: string[]) => Bun.spawnSync(['/bin/bash', join(path, 'install.sh'), ...args], { stdout: 'pipe', stderr: 'pipe', cwd: root });
  try {
    const old = source('old', '4.0.7');
    const next = source('next', '4.0.8');
    const tampered = source('tampered', '4.0.9');
    const incompatible = source('incompatible', '4.0.10', 23);
    const collision = source('collision', '4.0.8', 24);
    expect(run(old.path, '--install', prefix).exitCode).toBe(0);
    expect(readlinkSync(current)).toBe(old.target);
    expect(run(next.path, '--install', prefix).exitCode).toBe(0);
    expect(run(next.path, '--install', prefix).exitCode).toBe(0);
    expect(readlinkSync(current)).toBe(next.target);
    writeFileSync(join(tampered.path, 'bin/piclaw'), '#!/bin/sh\nexit 0\n');
    for (const bad of [tampered, incompatible, collision]) expect(run(bad.path, '--install', prefix).success).toBe(false);
    expect(existsSync(join(prefix, tampered.target))).toBe(false);
    expect(existsSync(join(prefix, incompatible.target))).toBe(false);
    expect(readlinkSync(current)).toBe(next.target);
    expect(run(next.path, '--activate', prefix, '../outside').success).toBe(false);
    expect(run(next.path, '--activate', prefix, old.release).exitCode).toBe(0);
    expect(readlinkSync(current)).toBe(old.target);
    expect(existsSync(join(prefix, next.target, 'bin/piclaw'))).toBe(true);
  } finally { rmSync(root, { recursive: true, force: true }); }
}, 30_000);
