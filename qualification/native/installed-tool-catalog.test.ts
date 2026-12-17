import './src/test-guard.js';
import { expect, test } from 'bun:test';
import { copyFileSync, mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { SettingsManager } from '../../node_modules/@earendil-works/pi-coding-agent';
import { getCurrentTools } from "../../node_modules/@earendil-works/pi-ai";
import { installOfficeViewerFixture } from "./office-viewer-fixture.js";
import { isolatedApplicationTest } from "./src/isolated-application-test.js";
import { nativeGoalFixture } from "./src/native-goal-default-fixture.js";
import { ensureAddonRuntimeEntriesLoaded, ensureStartupAddonRuntimeEntriesLoaded, getInstalledAddonRuntimeEntries } from "../../runtime/src/addons/runtime-contributions.js";
import { getInstalledAddonWebEntries, handleAddonAssetRequest, setAddonInstallTestHooksForTests } from "../../runtime/src/channels/web/handlers/addons.js";
import { handleAgentRoutes } from "../../runtime/src/channels/web/http/dispatch-agent.js";
import { loadApplicationExtensionCatalog, assertApplicationExtensionCatalogSupported, auditInstalledApplicationAddonSources, bindInstalledAddon, qualifyInstalledAddon, type InstalledAddonBindingReceipt } from '../../runtime/durable-engine/src/host-extension-catalog.js';
import { installedAddonProfiles } from '../../runtime/durable-engine/src/host-installed-addon-profiles.js';
import { getInstalledAddonExtensionPaths } from '../../runtime/src/addons/package-entries.js';
import { ensureAddonConfigApisLoaded, getInstalledAddonConfigEntryPaths, handleRegisteredAddonConfigApiRequest } from '../../runtime/src/channels/web/handlers/addon-config-api.js';

for (const version of ['0.1.28', '99.0.0']) test(`retired Plan ${version} is excluded before module, tool, config API and global registration`, async () => {
  const dir = mkdtempSync(join(process.env.PICLAW_WORKSPACE!, 'retired-plan-'));
  const pkg = join(dir, '.pi/extensions/node_modules/@rcarmo/piclaw-addon-plan-sidebar');
  const marker = join(dir, 'MODULE_MUST_NOT_RUN');
  let catalog: Awaited<ReturnType<typeof loadApplicationExtensionCatalog>> | undefined;
  try {
    mkdirSync(pkg, { recursive: true }); mkdirSync(join(dir, 'agent'));
    writeFileSync(join(pkg, 'package.json'), JSON.stringify({ name: '@rcarmo/piclaw-addon-plan-sidebar', version, type: 'module', pi: { extensions: ['index.ts'], web: { entries: ['web.js'] } } }));
    writeFileSync(join(pkg, 'index.ts'), `import { writeFileSync } from 'node:fs'; writeFileSync(${JSON.stringify(marker)}, 'BAD'); globalThis.__piclaw_registerAddonConfigApi?.('plan-sidebar', {}); globalThis.__piclaw_planSidebarApi={}; export default function(){throw Error('RETIRED_FACTORY');}`);
    writeFileSync(join(pkg, 'web.js'), 'throw Error("RETIRED_WEB_ENTRY")');
    expect(getInstalledAddonExtensionPaths(dir)).toEqual([]);
    expect(getInstalledAddonConfigEntryPaths(dir)).toEqual([]);
    expect(auditInstalledApplicationAddonSources(dir).profiles).toEqual([]);
    catalog = await loadApplicationExtensionCatalog({ cwd: dir, agentDir: join(dir, 'agent'), settingsManager: SettingsManager.inMemory() });
    expect(catalog.errors).toEqual([]); expect(catalog.extensions).toEqual([]);
    expect(() => assertApplicationExtensionCatalogSupported(catalog!)).not.toThrow();
    expect(await Bun.file(marker).exists()).toBe(false);
    // Changing ignored bytes at the same path cannot acquire loader provenance.
    writeFileSync(join(pkg, 'index.ts'), 'throw Error("CHANGED_RETIRED_MODULE")');
    catalog.runtime.invalidate();
    catalog = await loadApplicationExtensionCatalog({ cwd: dir, agentDir: join(dir, 'agent'), settingsManager: SettingsManager.inMemory() });
    expect(catalog.extensions).toEqual([]); expect(await Bun.file(marker).exists()).toBe(false);
    expect(await handleRegisteredAddonConfigApiRequest(new Request('https://fixture/agent/addons/api/plan-sidebar/plan'), 'plan-sidebar', 'plan', (body, status) => Response.json(body, { status }))).toBeNull();
  } finally { catalog?.runtime.invalidate(); rmSync(dir, { recursive: true, force: true }); }
});

test('installed binding receipts require the original qualified source and catalogue', async () => {
  const source = process.env.DURABLE_ADDONS_ROOT;
  if (!source) throw Error('Frozen add-on fixture required');
  const cwd = mkdtempSync(join(process.env.PICLAW_WORKSPACE!, 'installed-binding-'));
  const profile = installedAddonProfiles['yolo-vibe'];
  const agentDir = join(cwd, 'agent'), pkg = join(cwd, '.pi/extensions/node_modules', profile.name);
  let catalog: Awaited<ReturnType<typeof loadApplicationExtensionCatalog>> | undefined;
  try {
    mkdirSync(agentDir);
    for (const file of ["package.json", "index.ts", "native-resources.ts"]) {
      const target = join(pkg, file);
      mkdirSync(dirname(target), { recursive: true });
      copyFileSync(join(source, 'addons/yolo-vibe', file), target);
    }
    catalog = await loadApplicationExtensionCatalog({ cwd, agentDir, settingsManager: SettingsManager.inMemory() });
    const qualified = (await qualifyInstalledAddon(catalog, cwd, 'yolo-vibe'))!;
    const empty = { tools: [], lifecycle: {}, commands: {} };
    const assertSupported = (receipts: readonly InstalledAddonBindingReceipt[], target = catalog!) =>
      assertApplicationExtensionCatalogSupported(target, undefined, undefined, undefined, undefined, undefined, undefined, receipts);
    expect(() => assertSupported([])).not.toThrow(); // The static profile needs no native effects.
    expect(() => bindInstalledAddon({ ...qualified }, empty)).toThrow('Qualified installed add-on identity required');
    expect(() => bindInstalledAddon(qualified, { ...empty, lifecycle: { extra() {} } })).toThrow('Incomplete native capability binding');
    const receipt = bindInstalledAddon(qualified, empty);
    expect(Object.isFrozen(receipt)).toBe(true);
    expect(() => assertSupported([receipt])).not.toThrow();
    expect(() => assertSupported([{ ...receipt }])).toThrow('Native receipt catalog identity required');
    expect(() => assertSupported([receipt], { ...catalog! })).toThrow('Native receipt catalog identity required');
  } finally { catalog?.runtime.invalidate(); rmSync(cwd, { force: true, recursive: true }); }
});

test('empty public registry passes; unknown factory stays inert before top-level I/O', async () => {
  const dir = mkdtempSync(join(process.env.PICLAW_WORKSPACE!, 'catalog-'));
  mkdirSync(join(dir, 'agent'));
  let catalog: Awaited<ReturnType<typeof loadApplicationExtensionCatalog>> | undefined;
  try {
    const options = { cwd: dir, agentDir: join(dir, 'agent'), settingsManager: SettingsManager.inMemory() };
    catalog = await loadApplicationExtensionCatalog(options);
    expect(() => assertApplicationExtensionCatalogSupported(catalog!)).not.toThrow(); catalog.runtime.invalidate();
    const pkg = join(dir, '.pi/extensions/node_modules/broken'); mkdirSync(pkg, { recursive: true });
    const marker = join(dir, 'unknown-module');
    writeFileSync(join(pkg, 'package.json'), JSON.stringify({ name: 'broken', pi: { extensions: ['index.ts'] } }));
    writeFileSync(join(pkg, 'index.ts'), `import { writeFileSync } from 'node:fs'; writeFileSync(${JSON.stringify(marker)},'BAD'); export default function(){throw Error('PRIVATE_FACTORY_FAILURE');}`);
    catalog = await loadApplicationExtensionCatalog(options);
    expect(catalog.extensions).toEqual([]);
    expect(() => assertApplicationExtensionCatalogSupported(catalog!)).not.toThrow();
    expect(await Bun.file(marker).exists()).toBe(false);
  } finally { catalog?.runtime.invalidate(); rmSync(dir, { recursive: true, force: true }); }
});

const applicationTest = isolatedApplicationTest(import.meta.url);
applicationTest('default startup admits the approved viewer and leaves incompatible add-on surfaces inert', async () => {
  const cwd = process.env.PICLAW_WORKSPACE!;
  const modules = join(cwd, '.pi/extensions/node_modules');
  const marker = join(cwd, 'UNQUALIFIED_EVALUATION');
  const contents = `import { writeFileSync } from 'node:fs'; writeFileSync(${JSON.stringify(marker)},'unexpected'); export default () => {};`;
  const unsupported = ['@rcarmo/piclaw-addon-unsupported-fixture', '@rcarmo/piclaw-addon-editable-table'];
  for (const [index, name] of unsupported.entries()) {
    const pkg = join(modules, name);
    mkdirSync(pkg, { recursive: true });
    writeFileSync(join(pkg, 'package.json'), JSON.stringify({ name, version: '99.0.0', type: 'module',
      pi: { extensions: ['index.ts'], runtime: { load: index === 0 ? 'startup' : 'lazy', entries: ['runtime.ts'] }, web: { entries: ['web.js'] } } }));
    for (const file of ['index.ts', 'runtime.ts', 'web.js']) writeFileSync(join(pkg, file), contents);
  }
  const office = installOfficeViewerFixture(cwd);
  mkdirSync(join(office, 'web'));
  writeFileSync(join(office, 'web/index.ts'), 'export const fixture = true;');
  const seen: string[] = [];
  const f = await nativeGoalFixture(false, false, (_attempt, transcript) => {
    seen.push(...getCurrentTools(transcript.messages).map(tool => tool.name));
    return [{ type: 'text', text: 'Startup fixture can reply' }];
  });
  try {
    await ensureAddonRuntimeEntriesLoaded();
    await ensureStartupAddonRuntimeEntriesLoaded();
    await ensureAddonConfigApisLoaded();
    expect(getInstalledAddonRuntimeEntries(cwd)).toEqual([]);
    expect(getInstalledAddonConfigEntryPaths(cwd)).toEqual([join(office, 'index.ts')]);
    const officeEntry = '/agent/addons/assets/%40rcarmo%2Fpiclaw-addon-office-viewer/web/index.ts';
    expect(getInstalledAddonWebEntries(cwd)).toEqual([{ packageName: '@rcarmo/piclaw-addon-office-viewer', entry: 'web/index.ts', url: officeEntry }]);
    const asset = await handleAddonAssetRequest(new Request(`https://fixture${officeEntry}`), officeEntry);
    expect(asset?.status).toBe(200);
    expect(await asset?.text()).toContain('export const fixture = true');
    for (const name of unsupported) {
      const path = `/agent/addons/assets/${encodeURIComponent(name)}/web.js`;
      expect((await handleAddonAssetRequest(new Request(`https://fixture${path}`), path))?.status).toBe(404);
      expect(await Bun.file(join(modules, name, 'index.ts')).text()).toBe(contents);
    }
    const accepted = await f.send('Reply after safe startup');
    f.held.release();
    await f.until(() => f.status(accepted.submission_id) === 'done');
    expect(seen).toContain('open_office_viewer');
    expect(seen).not.toContain('editable_table');
    expect(await Bun.file(marker).exists()).toBe(false);
  } finally { await f.close(); }
  expect(getInstalledAddonWebEntries(cwd)).toEqual([]);
}, 15_000);

applicationTest('catalog offer and direct install use the running release compatibility policy', async () => {
  const cwd = process.env.PICLAW_WORKSPACE!;
  const namespace = join(cwd, '.pi/extensions');
  const existing = join(namespace, 'node_modules/@rcarmo/piclaw-addon-unsupported-fixture');
  mkdirSync(existing, { recursive: true });
  const bytes = JSON.stringify({ name: '@rcarmo/piclaw-addon-unsupported-fixture', version: '0.1.0' });
  writeFileSync(join(existing, 'package.json'), bytes);
  const tarball = { kind: 'tarball', spec: 'https://fixture.invalid/addon.tgz' };
  const fetchOriginal = globalThis.fetch;
  globalThis.fetch = Object.assign(async () => Response.json({ addons: [
    { slug: 'existing', name: '@rcarmo/piclaw-addon-unsupported-fixture', version: '0.2.0', install: tarball },
    { slug: 'new-package', name: '@rcarmo/piclaw-addon-unsupported-other', version: '1.0.0', install: tarball },
    // The catalog republishes each package's declared Core range; Core pins no add-on version.
    { slug: 'old-drawio', name: '@rcarmo/piclaw-addon-drawio-editor', version: '0.1.0', compatibleVersions: '>=99.0.0', install: tarball },
    { slug: 'office', name: '@rcarmo/piclaw-addon-office-viewer', version: '0.1.4', compatibleVersions: '>=1.8.0', install: tarball },
    { slug: 'editable', name: '@rcarmo/piclaw-addon-editable-table', version: '0.1.5', install: { kind: 'package', spec: 'fixture' } },
    { slug: 'bad-url', name: '@rcarmo/piclaw-addon-imap', version: '0.1.15', install: { kind: 'tarball', spec: 'https://' } },
  ] }), { preconnect: fetchOriginal.preconnect });
  const officeFixture = installOfficeViewerFixture(join(cwd, 'download-fixture'));
  const archive = join(cwd, 'office.tgz');
  expect(Bun.spawnSync(['tar', '-czf', archive, '-C', officeFixture, '.']).exitCode).toBe(0);
  let downloads = 0;
  setAddonInstallTestHooksForTests({ async downloadUrlToFile(_url, target) { downloads++; copyFileSync(archive, target); } });
  const f = await nativeGoalFixture();
  const request = (path: string, init?: RequestInit) => {
    const url = new URL(path, 'https://fixture');
    return handleAgentRoutes(f.channel, new Request(url, init), path, url);
  };
  try {
    const listing = await request('/agent/addons');
    expect(listing?.status).toBe(200);
    const list = await listing!.json() as { addons: { slug: string }[] };
    expect(list.addons.map(addon => addon.slug).sort()).toEqual(['existing', 'new-package', 'office']);
    expect(list.addons.find(addon => addon.slug === 'existing')).toMatchObject({ installed: true, hasUpdate: true, active: false,
      installedProblem: expect.stringContaining('does not declare Pi extension entries or resources') });
    expect(list.addons.find(addon => addon.slug === 'new-package')).toMatchObject({ installed: false });
    for (const slug of ['old-drawio', 'editable', 'bad-url']) {
      const result = await request('/agent/addons/install', { method: 'POST', body: JSON.stringify({ slug }) });
      expect(result?.status).toBe(409);
      expect(await result!.json()).toMatchObject({ code: 'addon_incompatible' });
    }
    expect(downloads).toBe(0);
    expect(await Bun.file(join(existing, 'package.json')).text()).toBe(bytes);
    expect(await Bun.file(join(namespace, 'package.json')).exists()).toBe(false);

    const result = await request('/agent/addons/install', { method: 'POST', body: JSON.stringify({ slug: 'office' }) });
    expect(result?.status).toBe(200);
    expect(await result!.json()).toMatchObject({ ok: true, installedVersion: '0.1.4' });
    expect(downloads).toBe(1);
    expect(getInstalledAddonConfigEntryPaths(cwd)).toEqual([]);
    await f.reopen();
    expect(getInstalledAddonConfigEntryPaths(cwd)).toEqual([join(namespace, 'node_modules/@rcarmo/piclaw-addon-office-viewer/index.ts')]);
    expect(await Bun.file(join(existing, 'package.json')).text()).toBe(bytes);
  } finally {
    globalThis.fetch = fetchOriginal; setAddonInstallTestHooksForTests(null);
    await f.close();
  }
});
