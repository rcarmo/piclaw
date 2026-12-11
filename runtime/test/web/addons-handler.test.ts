import { afterEach, expect, spyOn, test } from 'bun:test';
import { lstatSync, mkdirSync, readFileSync, symlinkSync, writeFileSync } from 'node:fs';
import pathModule, { dirname, join } from 'node:path';

import '../helpers.js';
import { withTempWorkspaceEnv } from '../helpers.js';
import {
  getInstalledAddonWebEntries,
  handleAddonAssetRequest,
  handleAddonConfigApiRequest,
  handleGetAddons,
  handleInstallAddon,
  handleUninstallAddon,
  handleRestartAddonRuntime,
  isAddonFsLockError,
  mergeCatalogs,
  parseCatalogUrlList,
  removeAddonDirRobustly,
  resolveAddonInstallSpec,
  resolveRequestedCatalogUrls,
  setAddonInstallTestHooksForTests,
  WEB_RESTART_DELAY_MS,
} from '../../src/channels/web/handlers/addons.js';
import {
  registerAddonConfigApi,
  resetAddonConfigApiRegistryForTests,
} from '../../src/channels/web/handlers/addon-config-api.js';
import { getAddonApiHealthSnapshot, resetAddonApiHealthForTests } from '../../src/addons/addon-api-health.js';

afterEach(() => {
  resetAddonConfigApiRegistryForTests();
  resetAddonApiHealthForTests();
});

function createAddonTarball(baseDir: string, fileName: string, files: Record<string, string>): string {
  const sourceDir = join(baseDir, `${fileName}-src`);
  const tarballPath = join(baseDir, fileName);
  mkdirSync(sourceDir, { recursive: true });
  for (const [relativePath, content] of Object.entries(files)) {
    const fullPath = join(sourceDir, relativePath);
    mkdirSync(dirname(fullPath), { recursive: true });
    writeFileSync(fullPath, content);
  }
  const packed = Bun.spawnSync(['tar', 'czf', tarballPath, '-C', sourceDir, '.'], {
    stdout: 'pipe',
    stderr: 'pipe',
  });
  expect(packed.exitCode).toBe(0);
  return tarballPath;
}

test('parseCatalogUrlList normalizes newline and comma separated URLs', () => {
  expect(parseCatalogUrlList([
    ' https://example.com/a.json\nhttps://example.com/b.json ',
    'https://example.com/b.json, https://example.com/c.json',
    '',
  ])).toEqual([
    'https://example.com/a.json',
    'https://example.com/b.json',
    'https://example.com/c.json',
  ]);
});

test('resolveRequestedCatalogUrls falls back to the default catalog and preserves repeated params', () => {
  expect(resolveRequestedCatalogUrls(new URL('https://example.test/agent/addons'))).toEqual([
    'https://raw.githubusercontent.com/rcarmo/piclaw-addons/main/catalog.json',
  ]);
  expect(resolveRequestedCatalogUrls(new URL('https://example.test/agent/addons?catalog_url=https://example.com/a.json&catalog_url=https://example.com/b.json'))).toEqual([
    'https://raw.githubusercontent.com/rcarmo/piclaw-addons/main/catalog.json',
    'https://example.com/a.json',
    'https://example.com/b.json',
  ]);
});

test('mergeCatalogs combines multiple catalogs and dedupes overlapping addons by slug/name', () => {
  expect(mergeCatalogs([
    {
      source: 'primary',
      addons: [
        { slug: 'drawio', name: 'piclaw-addon-drawio-editor', version: '1.0.0', description: 'primary drawio' },
      ],
    },
    {
      source: 'secondary',
      addons: [
        { slug: 'drawio', name: 'piclaw-addon-drawio-editor', version: '2.0.0', description: 'secondary drawio' },
        { slug: 'eml', name: 'piclaw-addon-eml-viewer', version: '1.0.0', description: 'eml' },
      ],
    },
  ])).toEqual({
    version: undefined,
    source: 'primary, secondary',
    addons: [
      { slug: 'drawio', name: 'piclaw-addon-drawio-editor', version: '1.0.0', description: 'primary drawio' },
      { slug: 'eml', name: 'piclaw-addon-eml-viewer', version: '1.0.0', description: 'eml' },
    ],
  });
});

test('resolveAddonInstallSpec prefers explicit public tarball install spec', () => {
  expect(resolveAddonInstallSpec({
    name: '@rcarmo/piclaw-addon-code-validator',
    version: '0.1.0',
    install: {
      kind: 'tarball',
      spec: 'https://rcarmo.github.io/piclaw-addons/packages/piclaw-addon-code-validator-0.1.0.tgz',
    },
  })).toEqual({
    kind: 'tarball',
    spec: 'https://rcarmo.github.io/piclaw-addons/packages/piclaw-addon-code-validator-0.1.0.tgz',
  });
});

test('resolveAddonInstallSpec falls back to package spec when catalog install metadata is missing', () => {
  expect(resolveAddonInstallSpec({
    name: '@rcarmo/piclaw-addon-eml-viewer',
    version: '1.2.3',
  })).toEqual({
    kind: 'package',
    spec: '@rcarmo/piclaw-addon-eml-viewer',
  });
});

test('handleGetAddons merges add-ons from multiple catalog URLs', async () => {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = (async (input: RequestInfo | URL) => {
    const href = String(input);
    if (href.includes('rcarmo/piclaw-addons/main/catalog.json')) {
      return new Response(JSON.stringify({
        source: 'default',
        addons: [
          { slug: 'proxmox', name: 'piclaw-addon-proxmox', version: '0.1.3', description: 'proxmox' },
        ],
      }), { status: 200, headers: { 'Content-Type': 'application/json' } });
    }
    if (href.includes('catalog-a.json')) {
      return new Response(JSON.stringify({
        source: 'catalog-a',
        addons: [
          { slug: 'drawio', name: 'piclaw-addon-drawio-editor', version: '1.0.0', description: 'drawio', homepage: 'https://example.com/addons/drawio' },
        ],
      }), { status: 200, headers: { 'Content-Type': 'application/json' } });
    }
    if (href.includes('catalog-b.json')) {
      return new Response(JSON.stringify({
        source: 'catalog-b',
        addons: [
          { slug: 'eml', name: 'piclaw-addon-eml-viewer', version: '1.0.0', description: 'eml' },
        ],
      }), { status: 200, headers: { 'Content-Type': 'application/json' } });
    }
    return new Response('not found', { status: 404 });
  }) as typeof fetch;

  try {
    const response = await handleGetAddons(
      (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } }),
      new URL('https://example.test/agent/addons?catalog_url=https://example.com/catalog-a.json&catalog_url=https://example.com/catalog-b.json'),
    );
    expect(response.status).toBe(200);
    const data = await response.json();
    // Default catalog is always included + custom ones merged
    expect(data.sources).toEqual([
      'https://raw.githubusercontent.com/rcarmo/piclaw-addons/main/catalog.json',
      'https://example.com/catalog-a.json',
      'https://example.com/catalog-b.json',
    ]);
    expect(data.failed_sources).toEqual([]);
    // Addons from all three catalogs are merged
    const slugs = data.addons.map((a: any) => a.slug).sort();
    expect(slugs).toEqual(['drawio', 'eml', 'proxmox']);
    expect(data.addons.find((a: any) => a.slug === 'drawio')?.homepage).toBe('https://example.com/addons/drawio');
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('handleInstallAddon installs public tarball addons without repo-tree fallback', async () => {
  await withTempWorkspaceEnv('piclaw-addon-install-tarball-', {}, async (workspace) => {
    const originalFetch = globalThis.fetch;
    const declarations = join(workspace.workspace, ".pi/extensions/package.json");
    mkdirSync(dirname(declarations), { recursive: true });
    writeFileSync(declarations, JSON.stringify({ dependencies: { "@rcarmo/piclaw-addon-goal": "file:KEEP-PINNED.tgz" } }));
    const inspections: Array<string | undefined> = [];
    const bunCalls: Array<{ args: string[]; cwd: string }> = [];
    const tarballPath = createAddonTarball(workspace.workspace, 'piclaw-addon-observability-0.1.2.tgz', {
      'package.json': JSON.stringify({
        name: '@rcarmo/piclaw-addon-observability',
        version: '0.1.2',
        dependencies: { zod: '^3.25.0' },
        pi: { extensions: ['index.ts'] },
      }, null, 2),
      'index.ts': 'export default function observability() {}\n',
    });

    globalThis.fetch = (async (input: RequestInfo | URL) => {
      const href = String(input);
      if (href.includes('catalog-observability.json')) {
        return new Response(JSON.stringify({
          source: 'catalog-observability',
          addons: [{
            slug: 'observability',
            name: '@rcarmo/piclaw-addon-observability',
            version: '0.1.2',
            description: 'obs',
            install: {
              kind: 'tarball',
              spec: 'https://rcarmo.github.io/piclaw-addons/packages/piclaw-addon-observability-0.1.2.tgz',
            },
          }],
        }), { status: 200, headers: { 'Content-Type': 'application/json' } });
      }
      if (href.includes('rcarmo/piclaw-addons/main/catalog.json')) {
        return new Response(JSON.stringify({ source: 'default', addons: [{ slug: 'goal', name: '@rcarmo/piclaw-addon-goal', version: '99.0.0', install: { kind: 'tarball', spec: 'https://example.invalid/DO-NOT-NORMALIZE.tgz' } }] }), { status: 200, headers: { 'Content-Type': 'application/json' } });
      }
      if (href.endsWith('/piclaw-addon-observability-0.1.2.tgz')) {
        const response = new Response(Bun.file(tarballPath).stream());
        response.arrayBuffer = async () => { throw Error('Package download must not buffer the archive'); };
        return response;
      }
      return new Response('not found', { status: 404 });
    }) as typeof fetch;

    setAddonInstallTestHooksForTests({
      async runBunCommand(args, cwd) {
        bunCalls.push({ args, cwd });
        return args.join(' ') === 'bun install --force --omit=peer'
          ? { ok: true, exitCode: 0, stdout: 'installed', stderr: '' }
          : { ok: false, exitCode: 1, stdout: '', stderr: 'unexpected bun command' };
      },
    });

    try {
      const res = await handleInstallAddon(
        new Request('https://example.test/agent/addons/install', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ slug: 'observability' }),
        }),
        (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } }),
        new URL('https://example.test/agent/addons/install?catalog_url=https://example.com/catalog-observability.json'),
        (name, version, directory) => { expect(name).toBe('@rcarmo/piclaw-addon-observability'); expect(version).toBe('0.1.2'); inspections.push(directory); return { supportedVersion: '0.1.2' }; },
      );

      expect(res.status).toBe(200);
      expect(await res.json()).toEqual(expect.objectContaining({
        ok: true,
        slug: 'observability',
        installedVersion: '0.1.2',
        installKind: 'tarball',
      }));
      expect(inspections).toHaveLength(3);
      expect(inspections[0]).toBeUndefined();
      expect(inspections[1]).toBe(inspections[2]);
      expect(inspections[1]).toContain('.staging');
      expect(bunCalls).toHaveLength(1);
      expect(bunCalls[0]?.args).toEqual(['bun', 'install', '--force', '--omit=peer']);
      expect(bunCalls[0]?.cwd).toContain(join('.pi', 'extensions', '.staging'));
      expect(JSON.parse(readFileSync(join(workspace.workspace, '.pi', 'extensions', 'package.json'), 'utf8')).dependencies).toEqual({
        '@rcarmo/piclaw-addon-goal': 'file:KEEP-PINNED.tgz',
        '@rcarmo/piclaw-addon-observability': 'https://rcarmo.github.io/piclaw-addons/packages/piclaw-addon-observability-0.1.2.tgz',
      });
    } finally {
      setAddonInstallTestHooksForTests(null);
      globalThis.fetch = originalFetch;
    }
  });
});


test('handleInstallAddon installs peer-only tarball addons without bun install', async () => {
  await withTempWorkspaceEnv('piclaw-addon-install-peer-tarball-', {}, async (workspace) => {
    const originalFetch = globalThis.fetch;
    const bunCalls: Array<{ args: string[]; cwd: string }> = [];
    const packageJson = {
      name: '@rcarmo/piclaw-addon-peerless',
      version: '0.2.0',
      peerDependencies: { '@earendil-works/pi-coding-agent': '*' },
      pi: { extensions: ['index.ts'] },
    };
    const tarballPath = createAddonTarball(workspace.workspace, 'piclaw-addon-peerless-0.2.0.tgz', {
      'package.json': JSON.stringify(packageJson, null, 2),
      'index.ts': 'export const peerless = true;\n',
    });

    globalThis.fetch = (async (input: RequestInfo | URL) => {
      const href = String(input);
      if (href.includes('catalog-peerless.json')) {
        return new Response(JSON.stringify({
          source: 'catalog-peerless',
          addons: [{
            slug: 'peerless',
            name: '@rcarmo/piclaw-addon-peerless',
            version: '0.2.0',
            description: 'peer only',
            install: {
              kind: 'tarball',
              spec: 'https://rcarmo.github.io/piclaw-addons/packages/piclaw-addon-peerless-0.2.0.tgz',
            },
          }],
        }), { status: 200, headers: { 'Content-Type': 'application/json' } });
      }
      if (href.includes('rcarmo/piclaw-addons/main/catalog.json')) {
        return new Response(JSON.stringify({ source: 'default', addons: [] }), { status: 200, headers: { 'Content-Type': 'application/json' } });
      }
      return new Response('not found', { status: 404 });
    }) as typeof fetch;

    setAddonInstallTestHooksForTests({
      async runBunCommand(args, cwd) {
        bunCalls.push({ args, cwd });
        return { ok: false, exitCode: 1, stdout: '', stderr: 'bun install should be skipped for peer-only addons' };
      },
      async downloadUrlToFile(_url, destPath) {
        writeFileSync(destPath, readFileSync(tarballPath));
      },
    });

    try {
      const res = await handleInstallAddon(
        new Request('https://example.test/agent/addons/install', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ slug: 'peerless' }),
        }),
        (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } }),
        new URL('https://example.test/agent/addons/install?catalog_url=https://example.com/catalog-peerless.json'),
      );

      expect(res.status).toBe(200);
      expect(await res.json()).toEqual(expect.objectContaining({
        ok: true,
        slug: 'peerless',
        installedVersion: '0.2.0',
        installKind: 'tarball',
      }));
      expect(bunCalls).toHaveLength(0);
      expect(lstatSync(join(workspace.workspace, '.pi', 'extensions', 'node_modules', '@rcarmo', 'piclaw-addon-peerless', 'node_modules')).isSymbolicLink()).toBe(true);
      expect(JSON.parse(readFileSync(join(workspace.workspace, '.pi', 'extensions', 'package.json'), 'utf8')).dependencies).toEqual({
        '@rcarmo/piclaw-addon-peerless': 'https://rcarmo.github.io/piclaw-addons/packages/piclaw-addon-peerless-0.2.0.tgz',
      });
    } finally {
      setAddonInstallTestHooksForTests(null);
      globalThis.fetch = originalFetch;
    }
  });
});


test('handleInstallAddon rejects legacy direct-download specs', async () => {
  await withTempWorkspaceEnv('piclaw-addon-install-direct-download-', {}, async () => {
    const originalFetch = globalThis.fetch;
    const bunCalls: Array<{ args: string[]; cwd: string }> = [];

    globalThis.fetch = (async (input: RequestInfo | URL) => {
      const href = String(input);
      if (href.includes('catalog-direct-download.json')) {
        return new Response(JSON.stringify({
          source: 'catalog-direct-download',
          addons: [{
            slug: 'legacy-direct',
            name: '@rcarmo/piclaw-addon-legacy-direct',
            version: '0.4.0',
            description: 'legacy direct download',
            install: {
              kind: 'direct-download',
              spec: '@rcarmo/piclaw-addon-legacy-direct',
            },
          }],
        }), { status: 200, headers: { 'Content-Type': 'application/json' } });
      }
      if (href.includes('rcarmo/piclaw-addons/main/catalog.json')) {
        return new Response(JSON.stringify({ source: 'default', addons: [] }), { status: 200, headers: { 'Content-Type': 'application/json' } });
      }
      return new Response('not found', { status: 404 });
    }) as typeof fetch;

    setAddonInstallTestHooksForTests({
      async runBunCommand(args, cwd) {
        bunCalls.push({ args, cwd });
        return { ok: false, exitCode: 1, stdout: '', stderr: 'bun add should not run for rejected direct-download specs' };
      },
    });

    try {
      const res = await handleInstallAddon(
        new Request('https://example.test/agent/addons/install', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ slug: 'legacy-direct' }),
        }),
        (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } }),
        new URL('https://example.test/agent/addons/install?catalog_url=https://example.com/catalog-direct-download.json'),
      );

      expect(res.status).toBe(400);
      expect(await res.json()).toEqual({
        error: 'Catalog add-on installs must provide a tarball URL or package spec. Direct repo downloads are no longer supported.',
      });
      expect(bunCalls).toHaveLength(0);
    } finally {
      setAddonInstallTestHooksForTests(null);
      globalThis.fetch = originalFetch;
    }
  });
});

test('handleInstallAddon falls back to bun add when catalog install metadata is missing', async () => {
  await withTempWorkspaceEnv('piclaw-addon-install-package-', {}, async (workspace) => {
    const originalFetch = globalThis.fetch;
    const bunCalls: Array<{ args: string[]; cwd: string }> = [];

    globalThis.fetch = (async (input: RequestInfo | URL) => {
      const href = String(input);
      if (href.includes('catalog-package.json')) {
        return new Response(JSON.stringify({
          source: 'catalog-package',
          addons: [{
            slug: 'direct-peerless',
            name: '@rcarmo/piclaw-addon-direct-peerless',
            version: '0.3.0',
            description: 'package fallback',
          }],
        }), { status: 200, headers: { 'Content-Type': 'application/json' } });
      }
      if (href.includes('rcarmo/piclaw-addons/main/catalog.json')) {
        return new Response(JSON.stringify({ source: 'default', addons: [] }), { status: 200, headers: { 'Content-Type': 'application/json' } });
      }
      return new Response('not found', { status: 404 });
    }) as typeof fetch;

    setAddonInstallTestHooksForTests({
      async runBunCommand(args, cwd) {
        bunCalls.push({ args, cwd });
        if (args.join(' ') === 'bun add --force @rcarmo/piclaw-addon-direct-peerless') {
          const addonDir = join(cwd, 'node_modules', '@rcarmo', 'piclaw-addon-direct-peerless');
          mkdirSync(addonDir, { recursive: true });
          writeFileSync(join(addonDir, 'package.json'), JSON.stringify({
            name: '@rcarmo/piclaw-addon-direct-peerless',
            version: '0.3.0',
          }, null, 2));
          return { ok: true, exitCode: 0, stdout: 'installed', stderr: '' };
        }
        return { ok: false, exitCode: 1, stdout: '', stderr: 'unexpected bun command' };
      },
    });

    try {
      const res = await handleInstallAddon(
        new Request('https://example.test/agent/addons/install', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ slug: 'direct-peerless' }),
        }),
        (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } }),
        new URL('https://example.test/agent/addons/install?catalog_url=https://example.com/catalog-package.json'),
      );

      expect(res.status).toBe(200);
      expect(await res.json()).toEqual(expect.objectContaining({
        ok: true,
        slug: 'direct-peerless',
        installedVersion: '0.3.0',
        installKind: 'package',
      }));
      expect(bunCalls).toHaveLength(1);
      expect(bunCalls[0]).toEqual({
        args: ['bun', 'add', '--force', '@rcarmo/piclaw-addon-direct-peerless'],
        cwd: join(workspace.workspace, '.pi', 'extensions'),
      });
    } finally {
      setAddonInstallTestHooksForTests(null);
      globalThis.fetch = originalFetch;
    }
  });
});

test('getInstalledAddonWebEntries discovers addon browser entrypoints', async () => {
  await withTempWorkspaceEnv('piclaw-addon-web-entries-', {}, async (workspace) => {
    const addonDir = join(workspace.workspace, '.pi', 'extensions', 'node_modules', 'piclaw-addon-example');
    mkdirSync(join(addonDir, 'web'), { recursive: true });
    writeFileSync(join(addonDir, 'package.json'), JSON.stringify({
      name: 'piclaw-addon-example',
      version: '0.1.0',
      type: 'module',
      pi: {
        extensions: ['index.ts'],
        web: { entries: ['web/index.ts'] },
      },
    }, null, 2));
    writeFileSync(join(addonDir, 'index.ts'), 'export default function noop() {}\n');
    writeFileSync(join(addonDir, 'web', 'index.ts'), 'globalThis.__exampleAddonLoaded = true;\n');

    expect(getInstalledAddonWebEntries(workspace.workspace)).toEqual([
      {
        packageName: 'piclaw-addon-example',
        entry: 'web/index.ts',
        url: '/agent/addons/assets/piclaw-addon-example/web/index.ts',
      },
    ]);
  });
});

test('handleAddonAssetRequest serves transpiled addon browser modules', async () => {
  await withTempWorkspaceEnv('piclaw-addon-web-asset-', {}, async (workspace) => {
    const addonDir = join(workspace.workspace, '.pi', 'extensions', 'node_modules', 'piclaw-addon-example');
    mkdirSync(join(addonDir, 'web'), { recursive: true });
    writeFileSync(join(addonDir, 'package.json'), JSON.stringify({
      name: 'piclaw-addon-example',
      version: '0.1.0',
      type: 'module',
      pi: {
        extensions: ['index.ts'],
        web: { entries: ['web/index.ts'] },
      },
    }, null, 2));
    writeFileSync(join(addonDir, 'web', 'index.ts'), 'const answer: number = 42;\nexport default answer;\n');

    const response = await handleAddonAssetRequest(
      new Request('http://localhost/agent/addons/assets/piclaw-addon-example/web/index.ts', { method: 'GET' }),
      '/agent/addons/assets/piclaw-addon-example/web/index.ts',
    );

    expect(response?.status).toBe(200);
    expect(response?.headers.get('Content-Type')).toContain('text/javascript');
    expect(await response?.text()).toContain('const answer = 42');
  });
});

test('handleAddonAssetRequest streams built JavaScript unchanged and HEAD opens no asset', async () => {
  await withTempWorkspaceEnv('piclaw-addon-prebuilt-asset-', {}, async (workspace) => {
    const path = join(workspace.workspace, '.pi/extensions/node_modules/piclaw-addon-example/web/vendor.js');
    mkdirSync(dirname(path), { recursive: true });
    const source = '/*! pinned vendor */\nexport const vendor =  123;\n';
    writeFileSync(path, source);
    const route = '/agent/addons/assets/piclaw-addon-example/web/vendor.js';
    const file = spyOn(Bun, 'file');
    try {
      const head = await handleAddonAssetRequest(new Request('http://localhost' + route, { method: 'HEAD' }), route);
      expect(head?.status).toBe(200);
      expect(head?.body).toBeNull();
      expect(file).not.toHaveBeenCalled();
      const get = await handleAddonAssetRequest(new Request('http://localhost' + route), route);
      expect(get?.headers.get('Content-Type')).toContain('text/javascript');
      expect(await get?.text()).toBe(source);
      expect(file).toHaveBeenCalledWith(path);
    } finally { file.mockRestore(); }
  });
});

test('handleAddonAssetRequest rejects canonical retired aliases without hiding unrelated aggregate assets', async () => {
  await withTempWorkspaceEnv('piclaw-addon-retired-alias-', {}, async (workspace) => {
    const addonDir = join(workspace.workspace, '.pi/extensions/node_modules/@rcarmo/piclaw-addons');
    mkdirSync(join(addonDir, 'addons/goal'), { recursive: true });
    mkdirSync(join(addonDir, 'addons/sample'), { recursive: true });
    mkdirSync(join(addonDir, 'web'), { recursive: true });
    writeFileSync(join(addonDir, 'addons/goal/index.js'), 'throw Error("retired")');
    writeFileSync(join(addonDir, 'addons/sample/index.js'), 'export const active = true');
    symlinkSync(join(addonDir, 'addons/goal/index.js'), join(addonDir, 'web/goal-alias.js'));
    symlinkSync(join(addonDir, 'addons/sample/index.js'), join(addonDir, 'web/sample-alias.js'));

    const retiredRoute = '/agent/addons/assets/%40rcarmo%2Fpiclaw-addons/web/goal-alias.js';
    const activeRoute = '/agent/addons/assets/%40rcarmo%2Fpiclaw-addons/web/sample-alias.js';
    expect((await handleAddonAssetRequest(new Request('http://localhost' + retiredRoute), retiredRoute))?.status).toBe(404);
    const active = await handleAddonAssetRequest(new Request('http://localhost' + activeRoute), activeRoute);
    expect(active?.status).toBe(200);
    expect(await active?.text()).toContain('active = true');
  });
});

test('handleAddonAssetRequest accepts Windows-style resolved paths inside the addon root', async () => {
  const originalResolve = pathModule.resolve;
  pathModule.resolve = ((...parts: string[]) => {
    const joined = parts.join('/').replace(/\\/g, '/').replace(/\/+/g, '/');
    if (joined.endsWith('/web/index.ts')) return 'C:\\workspace\\.pi\\extensions\\node_modules\\piclaw-addon-example\\web\\index.ts';
    if (joined.endsWith('/piclaw-addon-example')) return 'C:\\workspace\\.pi\\extensions\\node_modules\\piclaw-addon-example';
    return originalResolve(...parts);
  }) as typeof originalResolve;

  try {
    await withTempWorkspaceEnv('piclaw-addon-web-asset-win-', {}, async (workspace) => {
      const addonDir = join(workspace.workspace, '.pi', 'extensions', 'node_modules', 'piclaw-addon-example');
      mkdirSync(join(addonDir, 'web'), { recursive: true });
      writeFileSync(join(addonDir, 'package.json'), JSON.stringify({
        name: 'piclaw-addon-example',
        version: '0.1.0',
        type: 'module',
        pi: {
          extensions: ['index.ts'],
          web: { entries: ['web/index.ts'] },
        },
      }, null, 2));
      writeFileSync(join(addonDir, 'web', 'index.ts'), 'export const windowsOk: boolean = true;\n');

      const response = await handleAddonAssetRequest(
        new Request('http://localhost/agent/addons/assets/piclaw-addon-example/web/index.ts', { method: 'GET' }),
        '/agent/addons/assets/piclaw-addon-example/web/index.ts',
      );

      expect(response?.status).toBe(200);
      expect(await response?.text()).toContain('const windowsOk = true');
    });
  } finally {
    pathModule.resolve = originalResolve;
  }
});

test('removeAddonDirRobustly retries transient Windows lock errors and then quarantines locked directories', async () => {
  const target = 'C:\\workspace\\.pi\\extensions\\node_modules\\piclaw-addon-example';
  const addonsDir = 'C:\\workspace\\.pi\\extensions';
  let attempts = 0;
  const removed: string[] = [];
  const renamed: Array<{ from: string; to: string }> = [];

  const result = await removeAddonDirRobustly(target, addonsDir, {
    platform: 'win32',
    existsSync: (path) => path === target,
    rmSync: (path) => {
      removed.push(String(path));
      attempts += 1;
      const error = new Error('resource busy or locked') as Error & { code?: string };
      error.code = 'EBUSY';
      throw error;
    },
    mkdirSync: () => undefined,
    renameSync: (from, to) => { renamed.push({ from: String(from), to: String(to) }); },
    sleep: async () => undefined,
    now: () => 12345,
  });

  expect(attempts).toBe(4);
  expect(removed).toHaveLength(4);
  expect(result).toEqual({
    removed: true,
    deferred: true,
    movedTo: 'C:\\workspace\\.pi\\extensions/.trash/piclaw-addon-example-12345',
  });
  expect(renamed).toEqual([
    {
      from: target,
      to: 'C:\\workspace\\.pi\\extensions/.trash/piclaw-addon-example-12345',
    },
  ]);
});

test('removeAddonDirRobustly rethrows non-lock errors', async () => {
  const target = '/workspace/.pi/extensions/node_modules/piclaw-addon-example';
  const addonsDir = '/workspace/.pi/extensions';
  const error = new Error('boom') as Error & { code?: string };
  error.code = 'ENOENT';

  await expect(removeAddonDirRobustly(target, addonsDir, {
    platform: 'linux',
    existsSync: () => true,
    rmSync: () => { throw error; },
    sleep: async () => undefined,
  })).rejects.toBe(error);
});

test('isAddonFsLockError matches common Windows lock errors', () => {
  const busy = new Error('resource busy or locked') as Error & { code?: string };
  busy.code = 'EBUSY';
  expect(isAddonFsLockError(busy)).toBe(true);
  expect(isAddonFsLockError(new Error('Access is denied'))).toBe(true);
  expect(isAddonFsLockError(new Error('plain failure'))).toBe(false);
});

test('handleAddonConfigApiRequest prefers directly registered addon config handlers', async () => {
  registerAddonConfigApi('observability', 'config', {
    get: async () => ({ enabled: true, source: 'direct' }),
    set: async (body) => ({ ok: true, body, source: 'direct' }),
  }, 'test-addon');

  let slashCalls = 0;
  const getRes = await handleAddonConfigApiRequest(
    new Request('https://example.test/agent/addons/api/observability/config'),
    '/agent/addons/api/observability/config',
    (body, status = 200) => new Response(JSON.stringify(body), {
      status,
      headers: { 'Content-Type': 'application/json' },
    }),
    {
      async applySlashCommand() {
        slashCalls += 1;
        return { status: 'error', message: 'slash should not be called' };
      },
    },
    'web:test',
  );
  expect(getRes?.status).toBe(200);
  expect(await getRes?.json()).toEqual({ enabled: true, source: 'direct' });

  const postRes = await handleAddonConfigApiRequest(
    new Request('https://example.test/agent/addons/api/observability/config', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ enabled: false }),
    }),
    '/agent/addons/api/observability/config',
    (body, status = 200) => new Response(JSON.stringify(body), {
      status,
      headers: { 'Content-Type': 'application/json' },
    }),
    {
      async applySlashCommand() {
        slashCalls += 1;
        return { status: 'error', message: 'slash should not be called' };
      },
    },
    'web:test',
  );
  expect(postRes?.status).toBe(200);
  expect(await postRes?.json()).toEqual({ ok: true, body: { enabled: false }, source: 'direct' });
  expect(slashCalls).toBe(0);
  expect(getAddonApiHealthSnapshot()).toEqual({
    degraded: false,
    entries: [],
    transportCounts: { direct_handler: 2, legacy_slash_command: 0 },
  });
});

test('handleAddonConfigApiRequest records direct handler failures with transport classification', async () => {
  registerAddonConfigApi('observability', 'config', {
    get: async () => { throw new Error('direct handler failed'); },
  }, 'test-addon');

  const logs: Array<Record<string, unknown>> = [];
  const { addLogSink, removeLogSink } = await import('../../src/utils/logger.js');
  const sink = (record: Record<string, unknown>) => logs.push(record);
  addLogSink(sink);
  try {
    const res = await handleAddonConfigApiRequest(
      new Request('https://example.test/agent/addons/api/observability/config'),
      '/agent/addons/api/observability/config',
      (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } }),
      { async applySlashCommand() { return { status: 'error', message: 'slash should not be called' }; } },
      'web:test',
    );
    expect(res?.status).toBe(500);
    expect(getAddonApiHealthSnapshot()).toEqual({
      degraded: true,
      entries: [expect.objectContaining({ transport: 'direct_handler', lastStatus: 500 })],
      transportCounts: { direct_handler: 1, legacy_slash_command: 0 },
    });
    const selection = logs.find((record) => record.operation === 'addon_api.transport_selected');
    expect(selection).toMatchObject({
      addonId: 'observability', action: 'config', chatJid: 'web:test', method: 'GET',
      path: '/agent/addons/api/observability/config', transport: 'direct_handler',
    });
    expect(JSON.stringify(selection)).not.toContain('direct handler failed');
  } finally {
    removeLogSink(sink);
  }
});

test('handleAddonConfigApiRequest loads direct addon config handlers from installed addon extension entries', async () => {
  await withTempWorkspaceEnv('piclaw-addon-config-direct-', {}, async (workspace) => {
    const addonDir = join(workspace.workspace, '.pi', 'extensions', 'node_modules', 'piclaw-addon-example');
    mkdirSync(addonDir, { recursive: true });
    writeFileSync(join(addonDir, 'package.json'), JSON.stringify({
      name: 'piclaw-addon-example',
      version: '0.1.0',
      type: 'module',
      pi: { extensions: ['index.ts'] },
    }, null, 2));
    writeFileSync(join(addonDir, 'index.ts'), [
      'const registerAddonConfigApi = globalThis.__piclaw_registerAddonConfigApi;',
      'if (typeof registerAddonConfigApi === "function") {',
      '  registerAddonConfigApi("example-addon", "config", {',
      '    get: async () => ({ ok: true, source: "loaded-direct" }),',
      '    set: async (body) => ({ ok: true, body, source: "loaded-direct" }),',
      '  }, import.meta.dir);',
      '}',
      'export default function noop() {}',
      '',
    ].join('\n'));

    let slashCalls = 0;
    const res = await handleAddonConfigApiRequest(
      new Request('https://example.test/agent/addons/api/example-addon/config'),
      '/agent/addons/api/example-addon/config',
      (body, status = 200) => new Response(JSON.stringify(body), {
        status,
        headers: { 'Content-Type': 'application/json' },
      }),
      {
        async applySlashCommand() {
          slashCalls += 1;
          return { status: 'error', message: 'slash should not be called' };
        },
      },
      'web:test',
    );
    expect(res?.status).toBe(200);
    expect(await res?.json()).toEqual({ ok: true, source: 'loaded-direct' });
    expect(slashCalls).toBe(0);
  });
});

test('handleAddonConfigApiRequest maps GET config requests to addon slash commands', async () => {
  await withTempWorkspaceEnv('piclaw-addon-config-slash-get-', {}, async () => {
    const invocations: Array<{ chatJid: string; rawText: string }> = [];
    const res = await handleAddonConfigApiRequest(
      new Request('https://example.test/agent/addons/api/observability/config'),
      '/agent/addons/api/observability/config',
      (body, status = 200) => new Response(JSON.stringify(body), {
        status,
        headers: { 'Content-Type': 'application/json' },
      }),
      {
        async applySlashCommand(chatJid: string, rawText: string) {
          invocations.push({ chatJid, rawText });
          return {
            status: 'success',
            message: '{"enabled":true}',
            messages: [{ customType: 'observability', text: '{"enabled":true}' }],
          };
        },
      },
      'web:test',
    );
    expect(res?.status).toBe(200);
    expect(await res?.json()).toEqual({ enabled: true });
    expect(invocations).toEqual([{ chatJid: 'web:test', rawText: '/observability-config-get' }]);
  });
});

test('handleAddonConfigApiRequest maps arbitrary GET addon API requests to addon slash commands', async () => {
  await withTempWorkspaceEnv('piclaw-addon-config-slash-browser-', {}, async () => {
    const invocations: Array<{ chatJid: string; rawText: string }> = [];
    const res = await handleAddonConfigApiRequest(
      new Request('https://example.test/agent/addons/api/observability/browser-config'),
      '/agent/addons/api/observability/browser-config',
      (body, status = 200) => new Response(JSON.stringify(body), {
        status,
        headers: { 'Content-Type': 'application/json' },
      }),
      {
        async applySlashCommand(chatJid: string, rawText: string) {
          invocations.push({ chatJid, rawText });
          return {
            status: 'success',
            messages: [{ customType: 'observability', text: '{"ok":true,"enabled":true}' }],
          };
        },
      },
      'web:test',
    );
    expect(res?.status).toBe(200);
    expect(await res?.json()).toEqual({ ok: true, enabled: true });
    expect(invocations).toEqual([{ chatJid: 'web:test', rawText: '/observability-browser-config-get' }]);
  });
});

test('handleAddonConfigApiRequest falls back to suffixed addon slash commands when duplicates exist', async () => {
  await withTempWorkspaceEnv('piclaw-addon-config-slash-suffix-', {}, async () => {
    const invocations: Array<{ chatJid: string; rawText: string }> = [];
    const res = await handleAddonConfigApiRequest(
      new Request('https://example.test/agent/addons/api/proxmox/config'),
      '/agent/addons/api/proxmox/config',
      (body, status = 200) => new Response(JSON.stringify(body), {
        status,
        headers: { 'Content-Type': 'application/json' },
      }),
      {
        async applySlashCommand(chatJid: string, rawText: string) {
          invocations.push({ chatJid, rawText });
          if (rawText === '/proxmox-config-get') {
            return {
              status: 'error',
              message: 'Unknown extension command: /proxmox-config-get',
            };
          }
          if (rawText === '/proxmox-config-get:1') {
            return {
              status: 'success',
              messages: [{ customType: 'proxmox', text: '{"host":"pve.local"}' }],
            };
          }
          return {
            status: 'error',
            message: 'unexpected invocation',
          };
        },
      },
      'web:test',
    );
    expect(res?.status).toBe(200);
    expect(await res?.json()).toEqual({ host: 'pve.local' });
    expect(invocations).toEqual([
      { chatJid: 'web:test', rawText: '/proxmox-config-get' },
      { chatJid: 'web:test', rawText: '/proxmox-config-get:1' },
    ]);
    expect(getAddonApiHealthSnapshot()).toEqual({
      degraded: false,
      entries: [],
      transportCounts: { direct_handler: 0, legacy_slash_command: 1 },
    });
  });
});

test('handleAddonConfigApiRequest records degraded add-on API state and clears it on recovery', async () => {
  await withTempWorkspaceEnv('piclaw-addon-config-health-', { PICLAW_ADDON_API_FAILURE_BACKOFF_MS: '60000' }, async () => {
    let calls = 0;
    const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), {
      status,
      headers: { 'Content-Type': 'application/json' },
    });

    const first = await handleAddonConfigApiRequest(
      new Request('https://example.test/agent/addons/api/goal/session?chat_jid=web%3Atest'),
      '/agent/addons/api/goal/session',
      json,
      {
        async applySlashCommand() {
          calls += 1;
          return { status: 'error', message: 'backend unavailable' };
        },
      },
      'web:test',
    );
    expect(first?.status).toBe(500);
    expect(getAddonApiHealthSnapshot()).toEqual({
      degraded: true,
      entries: [expect.objectContaining({
        addonId: 'goal',
        action: 'session',
        chatJid: 'web:test',
        method: 'GET',
        path: '/agent/addons/api/goal/session',
        transport: 'legacy_slash_command',
        failureCount: 1,
        degraded: true,
        lastError: 'backend unavailable',
      })],
      transportCounts: { direct_handler: 0, legacy_slash_command: 1 },
    });

    const second = await handleAddonConfigApiRequest(
      new Request('https://example.test/agent/addons/api/goal/session?chat_jid=web%3Atest'),
      '/agent/addons/api/goal/session',
      json,
      {
        async applySlashCommand() {
          calls += 1;
          return { status: 'success', messages: [{ customType: 'goal', text: '{"ok":true}' }] };
        },
      },
      'web:test',
    );
    expect(second?.status).toBe(200);
    expect(await second?.json()).toEqual({ ok: true });
    expect(getAddonApiHealthSnapshot()).toEqual({
      degraded: false,
      entries: [],
      transportCounts: { direct_handler: 0, legacy_slash_command: 2 },
    });
    expect(calls).toBe(2);
  });
});

test('handleAddonConfigApiRequest maps POST config requests to addon slash commands', async () => {
  await withTempWorkspaceEnv('piclaw-addon-config-slash-post-', {}, async () => {
    const invocations: Array<{ chatJid: string; rawText: string }> = [];
    const res = await handleAddonConfigApiRequest(
      new Request('https://example.test/agent/addons/api/observability/config', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ enabled: false, graphite_port: 2004 }),
      }),
      '/agent/addons/api/observability/config',
      (body, status = 200) => new Response(JSON.stringify(body), {
        status,
        headers: { 'Content-Type': 'application/json' },
      }),
      {
        async applySlashCommand(chatJid: string, rawText: string) {
          invocations.push({ chatJid, rawText });
          return {
            status: 'success',
            messages: [{ customType: 'observability', text: '{"ok":true,"config":{"enabled":false,"graphite_port":2004}}' }],
          };
        },
      },
      'web:test',
    );
    expect(res?.status).toBe(200);
    expect(await res?.json()).toEqual({ ok: true, config: { enabled: false, graphite_port: 2004 } });
    expect(invocations).toEqual([{ chatJid: 'web:test', rawText: '/observability-config-set {"enabled":false,"graphite_port":2004}' }]);
    expect(getAddonApiHealthSnapshot()).toEqual({
      degraded: false,
      entries: [],
      transportCounts: { direct_handler: 0, legacy_slash_command: 1 },
    });
  });
});

test('handleRestartAddonRuntime returns success and schedules graceful restart', async () => {
  let scheduled = 0;
  (globalThis as any).__PICLAW_EXIT_SCHEDULER__ = () => {
    scheduled += 1;
  };

  try {
    const res = handleRestartAddonRuntime((body, status = 200) => new Response(JSON.stringify(body), {
      status,
      headers: { 'Content-Type': 'application/json' },
    }));
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({
      ok: true,
      message: 'Restarting piclaw… The UI should reconnect automatically.',
    });

    await new Promise((resolve) => setTimeout(resolve, WEB_RESTART_DELAY_MS + 30));
    expect(scheduled).toBe(1);
  } finally {
    delete (globalThis as any).__PICLAW_EXIT_SCHEDULER__;
  }
});

test('handleUninstallAddon returns concise warning when bun remove resolver output is huge', async () => {
  await withTempWorkspaceEnv('piclaw-addon-uninstall-warning-', {}, async (workspace) => {
    const originalFetch = globalThis.fetch;
    const addonName = '@rcarmo/piclaw-addon-goal';
    const addonsDir = join(workspace.workspace, '.pi', 'extensions');
    const installedDir = join(addonsDir, 'node_modules', '@rcarmo', 'piclaw-addon-goal');
    mkdirSync(installedDir, { recursive: true });
    writeFileSync(join(addonsDir, 'package.json'), JSON.stringify({
      name: 'piclaw-local-addons',
      private: true,
      dependencies: { [addonName]: 'https://example.invalid/piclaw-addon-goal-0.1.0.tgz' },
    }, null, 2));
    writeFileSync(join(installedDir, 'package.json'), JSON.stringify({ name: addonName, version: '0.1.0' }, null, 2));

    globalThis.fetch = (async (input: RequestInfo | URL) => {
      const href = String(input);
      if (href.includes('rcarmo/piclaw-addons/main/catalog.json')) {
        return new Response(JSON.stringify({ source: 'default', addons: [] }), { status: 200, headers: { 'Content-Type': 'application/json' } });
      }
      if (href.includes('catalog-goal.json')) {
        return new Response(JSON.stringify({
          source: 'goal',
          addons: [{
            slug: 'goal',
            name: addonName,
            version: '0.1.0',
            description: 'goal',
            install: { kind: 'tarball', spec: 'https://example.invalid/piclaw-addon-goal-0.1.0.tgz' },
          }],
        }), { status: 200, headers: { 'Content-Type': 'application/json' } });
      }
      return new Response('not found', { status: 404 });
    }) as typeof fetch;

    const longResolverOutput = Array.from({ length: 9 }, (_, index) => (
      `error: GET https://rcarmo.github.io/piclaw-addons/packages/piclaw-addon-${index}-0.1.${index}.tgz - 404 error: @rcarmo/piclaw-addon-${index}@https://rcarmo.github.io/piclaw-addons/packages/piclaw-addon-${index}-0.1.${index}.tgz failed to resolve error`
    )).join('\n');

    setAddonInstallTestHooksForTests({
      async runBunCommand(args, cwd) {
        expect(args).toEqual(['bun', 'remove', addonName]);
        expect(cwd).toBe(addonsDir);
        return { ok: false, exitCode: 1, stdout: '', stderr: longResolverOutput };
      },
    });

    try {
      const response = await handleUninstallAddon(
        new Request('https://example.test/agent/addons/uninstall', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ slug: 'goal' }),
        }),
        (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } }),
        new URL('https://example.test/agent/addons/uninstall?catalog_url=https://example.com/catalog-goal.json'),
      );

      expect(response.status).toBe(200);
      const data = await response.json();
      expect(data).toEqual(expect.objectContaining({ ok: true, slug: 'goal' }));
      expect(data.warning).toContain('bun remove failed first (9 dependency resolution errors)');
      expect(data.warning).toContain('package files were removed manually');
      expect(data.warning).not.toContain('https://rcarmo.github.io');
      expect(data.warning.length).toBeLessThan(180);
    } finally {
      setAddonInstallTestHooksForTests(null);
      globalThis.fetch = originalFetch;
    }
  });
});

test('handleAddonConfigApiRequest returns JSON 404 when no handler or command path exists', async () => {
  await withTempWorkspaceEnv('piclaw-addon-config-missing-', {}, async () => {
    const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
    const missing = await handleAddonConfigApiRequest(
      new Request('https://example.test/agent/addons/api/plan-sidebar/plan'),
      '/agent/addons/api/plan-sidebar/plan',
      json,
      { async applySlashCommand() { throw new Error('Native slash command unavailable'); } },
      'web:test',
    );
    expect(missing?.status).toBe(404);
    expect(await missing?.json()).toEqual({ error: 'Unknown add-on API: plan-sidebar/plan' });

    const refused = await handleAddonConfigApiRequest(
      new Request('https://example.test/agent/addons/api/plan-sidebar/plan'),
      '/agent/addons/api/plan-sidebar/plan',
      json,
      { async applySlashCommand() { throw new Error('Native slash commands require single-user execution'); } },
      'web:test',
    );
    expect(refused?.status).toBe(503);
    expect(await refused?.json()).toEqual({ error: 'Native slash commands require single-user execution' });
  });
});

for (const mode of ['incompatible', 'throws', 'no decision'] as const) test(`native install compatibility rejects before any mutation; ${mode}`, async () => {
  const unavailable = mode !== 'incompatible';
  await withTempWorkspaceEnv('piclaw-addon-native-compat-', {}, async (workspace) => {
    const originalFetch = globalThis.fetch;
    const dir = join(workspace.workspace, '.pi/extensions');
    const manifest = join(dir, 'package.json');
    mkdirSync(dir, { recursive: true });
    const original = JSON.stringify({ dependencies: { '@rcarmo/piclaw-addon-observability': 'file:approved-022.tgz', untouched: 'file:keep.tgz' } });
    writeFileSync(manifest, original);
    let downloads = 0, installs = 0;
    globalThis.fetch = (async () => Response.json({ addons: [{ slug: 'observability', name: '@rcarmo/piclaw-addon-observability', version: '0.1.23', install: { kind: 'tarball', spec: 'https://example.invalid/obs023.tgz' } }] })) as typeof fetch;
    setAddonInstallTestHooksForTests({ async downloadUrlToFile() { downloads++; }, async runBunCommand() { installs++; throw Error('Must not install'); } });
    try {
      const response = await handleInstallAddon(new Request('https://example.test/agent/addons/install', { method: 'POST', body: JSON.stringify({ slug: 'observability' }) }),
        (body, status = 200) => Response.json(body, { status }), new URL(`https://example.test/?catalog_url=https://example.test/native-compat-${encodeURIComponent(mode)}.json`),
        (name, version) => {
          expect(name).toBe('@rcarmo/piclaw-addon-observability'); expect(version).toBe('0.1.23');
          if (mode === 'throws') throw Error('PRIVATE RUNTIME DETAIL');
          if (mode === 'no decision') return undefined;
          return { supportedVersion: '0.1.22', problem: 'This Core release requires Observability 0.1.22. Update Core before installing this add-on.' };
        });
      expect(response.status).toBe(unavailable ? 503 : 409);
      const body = await response.json();
      expect(body.code).toBe(unavailable ? 'addon_compatibility_unavailable' : 'addon_incompatible');
      expect(body.error).toContain(unavailable ? 'compatibility could not be verified' : 'requires Observability 0.1.22');
      expect(body.error).not.toContain('PRIVATE RUNTIME DETAIL');
      expect(downloads).toBe(0); expect(installs).toBe(0);
      expect(readFileSync(manifest, 'utf8')).toBe(original);
    } finally { globalThis.fetch = originalFetch; setAddonInstallTestHooksForTests(null); }
  });
});

for (const afterDependencies of [false, true]) test(`native candidate source rejection preserves installed files and every declared dependency; afterDependencies=${afterDependencies}`, async () => {
  await withTempWorkspaceEnv('piclaw-addon-native-bytes-', {}, async (workspace) => {
    const originalFetch = globalThis.fetch;
    const name = '@rcarmo/piclaw-addon-observability', dir = join(workspace.workspace, '.pi/extensions');
    const installed = join(dir, 'node_modules', name);
    mkdirSync(installed, { recursive: true });
    const declaration = JSON.stringify({ dependencies: { [name]: 'file:approved-022.tgz', '@rcarmo/piclaw-addon-goal': 'file:approved-goal.tgz' } });
    writeFileSync(join(dir, 'package.json'), declaration);
    writeFileSync(join(installed, 'index.ts'), 'APPROVED ORIGINAL');
    const archive = createAddonTarball(workspace.workspace, 'bad-obs.tgz', { 'package.json': JSON.stringify({ name, version: '0.1.22', type: 'module', dependencies: { zod: '3.0.0' } }), 'index.ts': afterDependencies ? 'APPROVED CANDIDATE' : 'UNAPPROVED CANDIDATE' });
    globalThis.fetch = (async () => Response.json({ addons: [{ slug: 'observability', name, version: '0.1.22', install: { kind: 'tarball', spec: 'https://example.invalid/candidate.tgz' } }, { slug: 'goal', name: '@rcarmo/piclaw-addon-goal', version: '99.0.0', install: { kind: 'tarball', spec: 'https://example.invalid/unrelated.tgz' } }] })) as typeof fetch;
    let dependencies = 0;
    setAddonInstallTestHooksForTests({ async downloadUrlToFile(_url, target) { writeFileSync(target, readFileSync(archive)); }, async runBunCommand(_args, cwd) { dependencies++; if (!afterDependencies) throw Error('Must reject before candidate dependency scripts'); writeFileSync(join(cwd, 'index.ts'), 'UNAPPROVED AFTER DEPENDENCIES'); return { ok: true, exitCode: 0, stdout: '', stderr: '' }; } });
    try {
      const response = await handleInstallAddon(new Request('https://example.test/agent/addons/install', { method: 'POST', body: JSON.stringify({ slug: 'observability' }) }), (body, status = 200) => Response.json(body, { status }), new URL('https://example.test/?catalog_url=https://example.test/native-bytes.json'),
        (_name, _version, candidate) => ({ supportedVersion: '0.1.22', ...(candidate && (!afterDependencies || readFileSync(join(candidate, 'index.ts'), 'utf8') !== 'APPROVED CANDIDATE') ? { problem: 'Observability does not match the add-on source approved by this Core release.' } : {}) }));
      expect(response.status).toBe(409);
      expect((await response.json()).error).toContain('does not match');
      expect(dependencies).toBe(afterDependencies ? 1 : 0);
      expect(readFileSync(join(installed, 'index.ts'), 'utf8')).toBe('APPROVED ORIGINAL');
      expect(readFileSync(join(dir, 'package.json'), 'utf8')).toBe(declaration);
    } finally { globalThis.fetch = originalFetch; setAddonInstallTestHooksForTests(null); }
  });
});

test('an unverifiable installed copy does not hide a compatible upgrade', async () => {
  await withTempWorkspaceEnv('piclaw-addon-installed-check-', {}, async (workspace) => {
    const originalFetch = globalThis.fetch;
    const name = '@rcarmo/piclaw-addon-fixture-upgrade', slug = 'fixture-upgrade';
    const installed = join(workspace.workspace, '.pi/extensions/node_modules', name);
    mkdirSync(installed, { recursive: true });
    writeFileSync(join(installed, 'package.json'), JSON.stringify({ name, version: '0.1.25' }));
    const catalogue = 'https://fixture.invalid/fixture-upgrade.json';
    globalThis.fetch = (async (input) => Response.json({ addons: String(input) === catalogue ? [{ slug, name, version: '0.1.26', install: { kind: 'tarball', spec: 'https://fixture.invalid/fixture-upgrade.tgz' } }] : [] })) as typeof fetch;
    try {
      const response = await handleGetAddons((body, status) => Response.json(body, { status }), new URL(`https://fixture.invalid/agent/addons?catalog_url=${catalogue}`), (candidate, version, directory) => {
        if (candidate !== name) return { supportedVersion: null, problem: 'Not a fixture offer' };
        if (directory) throw Error('fixture installed source unavailable');
        expect(version).toBe('0.1.26');
        return { supportedVersion: '0.1.26' };
      });
      expect(response.status).toBe(200);
      const data = await response.json();
      expect(data.addons).toEqual([expect.objectContaining({ slug, installed: true, hasUpdate: true, installedProblem: expect.stringContaining('could not be verified') })]);
      expect(data.addons[0]).not.toHaveProperty('installProblem');
    } finally { globalThis.fetch = originalFetch; }
  });
});

test('the catalogue compatibleVersions range is what the listing and install preflight evaluate', async () => {
  await withTempWorkspaceEnv('piclaw-addon-catalog-range-', {}, async () => {
    const originalFetch = globalThis.fetch;
    const catalogue = 'https://fixture.invalid/ranges.json';
    const tarball = { kind: 'tarball', spec: 'https://fixture.invalid/addon.tgz' };
    globalThis.fetch = (async () => Response.json({ addons: [
      { slug: 'compatible', name: '@rcarmo/piclaw-addon-compatible', version: '1.0.0', compatibleVersions: ' >=2.0.0 ', install: tarball },
      { slug: 'future', name: '@rcarmo/piclaw-addon-future', version: '1.0.0', compatibleVersions: '>=99.0.0', install: tarball },
      { slug: 'undeclared', name: '@rcarmo/piclaw-addon-undeclared', version: '1.0.0', install: tarball },
    ] })) as typeof fetch;
    const seen: Array<[string, string | undefined, string | undefined]> = [];
    const inspect = (name: string, _version?: string, directory?: string, compatibleVersions?: string) => {
      seen.push([name, directory, compatibleVersions]);
      return compatibleVersions === '>=99.0.0' ? { supportedVersion: null, problem: `${name} supports Core >=99.0.0; this Core is 4.0.5.` } : { supportedVersion: '1.0.0' };
    };
    let downloads = 0;
    setAddonInstallTestHooksForTests({ async downloadUrlToFile() { downloads++; throw Error('must not download an incompatible add-on'); } });
    try {
      const listing = await handleGetAddons((body, status) => Response.json(body, { status }), new URL(`https://fixture.invalid/agent/addons?catalog_url=${catalogue}`), inspect);
      const data = await listing.json() as { addons: { slug: string }[] };
      expect(data.addons.map(addon => addon.slug).filter(slug => ['compatible', 'future', 'undeclared'].includes(slug)).sort()).toEqual(['compatible', 'undeclared']);
      const fixtures = new Set(['@rcarmo/piclaw-addon-compatible', '@rcarmo/piclaw-addon-future', '@rcarmo/piclaw-addon-undeclared']);
      expect(seen.filter(([name]) => fixtures.has(name))).toEqual([
        ['@rcarmo/piclaw-addon-compatible', undefined, '>=2.0.0'],
        ['@rcarmo/piclaw-addon-future', undefined, '>=99.0.0'],
        ['@rcarmo/piclaw-addon-undeclared', undefined, undefined],
      ]);
      const install = await handleInstallAddon(new Request('https://fixture.invalid/agent/addons/install', { method: 'POST', body: JSON.stringify({ slug: 'future' }) }), (body, status = 200) => Response.json(body, { status }), new URL(`https://fixture.invalid/?catalog_url=${catalogue}`), inspect);
      expect(install.status).toBe(409);
      expect(await install.json()).toMatchObject({ code: 'addon_incompatible', error: expect.stringContaining('supports Core >=99.0.0') });
      expect(seen.at(-1)).toEqual(['@rcarmo/piclaw-addon-future', undefined, '>=99.0.0']);
      expect(downloads).toBe(0);
    } finally { globalThis.fetch = originalFetch; setAddonInstallTestHooksForTests(null); }
  });
});

test('tarball version must match the advertised version even without native compatibility', async () => {
  await withTempWorkspaceEnv('piclaw-addon-different-version-', {}, async (workspace) => {
    const originalFetch = globalThis.fetch;
    const name = '@rcarmo/piclaw-addon-observability';
    const installed = join(workspace.workspace, '.pi/extensions/node_modules', name);
    mkdirSync(installed, { recursive: true });
    const current = JSON.stringify({ name, version: '0.1.25' });
    writeFileSync(join(installed, 'package.json'), current);
    const archive = createAddonTarball(workspace.workspace, 'different-version.tgz', {
      'package.json': JSON.stringify({ name, version: '0.1.27' }),
    });
    const catalogue = 'https://fixture.invalid/fixture-different-version.json';
    globalThis.fetch = (async (input) => Response.json({ addons: String(input) === catalogue ? [{ slug: 'fixture-different-version', name, version: '0.1.26', install: { kind: 'tarball', spec: 'https://fixture.invalid/different-version.tgz' } }] : [] })) as typeof fetch;
    setAddonInstallTestHooksForTests({ async downloadUrlToFile(_url, target) { writeFileSync(target, readFileSync(archive)); } });
    try {
      const url = new URL(`https://fixture.invalid/agent/addons/install?catalog_url=${catalogue}`);
      const req = new Request(url, { method: 'POST', body: JSON.stringify({ slug: 'fixture-different-version' }) });
      const response = await handleInstallAddon(req, (body, status) => Response.json(body, { status }), url);
      expect(response.status).toBe(409);
      expect(await response.json()).toMatchObject({ error: expect.stringContaining('version does not match the catalog') });
      expect(readFileSync(join(installed, 'package.json'), 'utf8')).toBe(current);
    } finally { globalThis.fetch = originalFetch; setAddonInstallTestHooksForTests(null); }
  });
});
