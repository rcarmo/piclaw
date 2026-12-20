import { copyFileSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { listCompanionFiles } from '../../runtime/src/runtime/compiled-companion.js';

type Run = (command: string, args: string[], options?: { cwd?: string }) => void;

/** Package the qualified server graph without an installed SDK tree or CLI sidecars. */
export function buildCompiledLinuxArtifact(repo: string, workdir: string, outputDir: string, baselineBun: string, run: Run, mode: 'jit' | 'aot') {
  const stage = join(workdir, 'compiled');
  mkdirSync(stage);
  const bun = process.execPath;
  const manifest = join(stage, 'piclaw-assets/manifest.json');
  const identity = join(stage, 'identity.json');
  run(bun, ['--no-env-file', 'scripts/qualification/compiled-core-companion.ts', join(stage, 'piclaw-assets')]);
  const identityResult = Bun.spawnSync([bun, '--no-env-file', 'scripts/qualification/compiled-core-identity.ts', manifest], {
    cwd: repo, stdout: 'pipe', stderr: 'inherit', stdin: 'ignore',
  });
  if (!identityResult.success) throw Error('Cannot verify the compiled Core identity');
  writeFileSync(identity, identityResult.stdout);
  const { version, sdkVersion, companionSha256 } = JSON.parse(readFileSync(identity, 'utf8'));
  run(bun, ['--no-env-file', 'scripts/qualification/compiled-core-build.ts', stage, baselineBun, 'bun-linux-x64-baseline', mode]);

  const variant = mode === 'aot' ? 'compiled-aot' : 'compiled';
  const name = `piclaw-${version}-linux-x64-${variant}`;
  const bundle = join(workdir, name);
  mkdirSync(join(bundle, 'bin'), { recursive: true });
  renameSync(join(stage, 'piclaw'), join(bundle, 'bin/piclaw'));
  renameSync(join(stage, 'piclaw-assets'), join(bundle, 'bin/piclaw-assets'));
  copyFileSync(join(repo, 'LICENSE'), join(bundle, 'LICENSE'));
  copyFileSync(join(repo, 'docs/development/compiled-linux-package.md'), join(bundle, 'README.md'));
  copyFileSync(join(repo, 'scripts/release/install-compiled-linux.sh'), join(bundle, 'install.sh'));
  writeFileSync(join(bundle, 'RELEASE'), `${name}\n`);
  writeFileSync(join(bundle, 'VERSION'), `${version}\n`);
  writeFileSync(join(bundle, 'MANIFEST.json'), JSON.stringify({
    name, version, platform: 'linux', arch: 'x64', variant, compilation: mode,
    bunTarget: 'linux-x64-baseline', sdkVersion, companionSha256,
    launchers: ['bin/piclaw'], externals: ['pi', 'imgcat', 'workspace Bun'],
  }, null, 2) + '\n');

  const sums = Bun.spawnSync(['sha256sum', '--', ...listCompanionFiles(bundle)], { cwd: bundle, stdout: 'pipe', stderr: 'inherit' });
  if (!sums.success) throw Error('Cannot hash the compiled package files');
  writeFileSync(join(bundle, 'SHA256SUMS'), sums.stdout);
  const file = `${name}.tar.gz`;
  const archive = join(workdir, file);
  run('tar', ['-czf', archive, '-C', workdir, name]);
  const checksum = Bun.spawnSync(['sha256sum', '--', file], { cwd: workdir, stdout: 'pipe', stderr: 'inherit' });
  if (!checksum.success) throw Error('Cannot hash the compiled package archive');
  copyFileSync(archive, join(outputDir, file));
  writeFileSync(join(outputDir, `${file}.sha256`), checksum.stdout);
  console.log(JSON.stringify({ artifact: join(outputDir, file), version, variant, compilation: mode, bytes: Bun.file(archive).size }, null, 2));
}
