import type { RuntimeModelServices } from "../../src/agent-pool/model-services.js";
import { DefaultResourceLoader, type LoadExtensionsResult, type SettingsManager } from "../../src/durable-legacy-sdk.js";
import { prepareCompiledAddonModules, preparedAddonModulePath } from "../../src/addons/compiled-module-loader.js";
import { isRetiredCoreAddonPackage, listInstalledAddonPackageDirs, readInstalledAddonPackage } from "../../src/addons/package-entries.js";
import { inspectInstalledExtension, isDirectlyInstalledExtension, type InstalledExtensionSource } from "../../src/addons/installed-extension-manifest.js";
import { createLogger } from "../../src/utils/logger.js";
import { relative, join, resolve, sep } from "node:path";
import { realpathSync } from "node:fs";

const log = createLogger("durable.installed-extensions");
const evaluatedSources = new Map<string, string>();
const unchanged = (a: InstalledExtensionSource, b: InstalledExtensionSource) => a.manifest === b.manifest && a.files === b.files;

function unboundCapabilities(catalog: LoadExtensionsResult, source: InstalledExtensionSource) {
  const { runtime, extensions } = catalog;
  return [
    ...(extensions.some(e => e.tools.size) ? ["session tools"] : []),
    ...(extensions.some(e => e.handlers.size) ? ["session hooks"] : []),
    ...(extensions.some(e => e.commands.size) ? ["session commands"] : []),
    ...(extensions.some(e => e.flags.size || e.shortcuts.size || e.messageRenderers.size || e.toolRenderers?.length || e.markdownTransformer || e.entryRenderers?.size) ? ["terminal UI"] : []),
    ...(runtime.pendingVirtualModelRegistrations.length ? ["session-bound virtual models"] : []),
    ...(runtime.mcpServers.list().length ? ["extension MCP servers"] : []),
    ...source.unavailableResources,
  ];
}

/** Package eligibility comes from the direct install and its manifest. The
 * package registration is isolated from other packages; only capabilities
 * which the application actually owns become callable in the Durable host. */
export function createInstalledExtensionActivation(options: {
  cwd: string; agentDir: string; settingsManager: SettingsManager;
  isNativelyBound(directory: string): boolean; assertOwner(): void;
}) {
  const { assertOwner } = options;
  const workspace = realpathSync(options.cwd);
  const root = join(workspace, ".pi/extensions/node_modules");
  const packages = new Map<string, { source: InstalledExtensionSource; active: boolean; issue?: string }>();
  const owned = new Map<string, object>();
  let registry: RuntimeModelServices["modelRegistry"] | undefined;
  const registration = (id: string) => registry?.getRegisteredNativeProvider(id) ?? registry?.getRegisteredProviderConfig(id);
  const inspect = (dir: string) => {
    const name = relative(root, dir).split(sep).join("/");
    if (!isDirectlyInstalledExtension(workspace, name)) throw Error("Install this extension directly into the workspace extensions project before restarting PiClaw.");
    return inspectInstalledExtension(name, dir);
  };
  const status = (directory: string) => {
    assertOwner();
    const path = resolve(directory);
    try {
      const source = inspect(path), entry = packages.get(path);
      if (entry && unchanged(entry.source, source)) return { active: entry.active, activationProblem: entry.issue };
      return { active: false, activationProblem: "Restart PiClaw to load this extension." };
    } catch (error) { return { active: false, activationProblem: (error as Error).message }; }
  };
  const check = (directory: string, executable?: string): boolean => {
    assertOwner();
    const path = resolve(directory), item = packages.get(path);
    // Runtime contributions use their existing owner/context. Do not grant the
    // separate legacy config importer access to generic factory entrypoints.
    if (!item?.active || (executable && !item.source.runtimeEntries.includes(resolve(executable)))) return false;
    return status(path).active;
  };
  return {
    status, check,
    resolve(directory: string, executable: string): string {
      if (!check(directory, executable)) throw Error("Installed extension runtime entry is no longer admitted");
      return preparedAddonModulePath(packages.get(resolve(directory))!.source, executable);
    },
    skillPaths() {
      return [...packages.values()].flatMap(({ source }) => source.skillPaths.length && check(source.packageDir) ? [...source.skillPaths] : []);
    },
    async activate(models: RuntimeModelServices["modelRegistry"]) {
      registry = models;
      for (const directory of listInstalledAddonPackageDirs(root)) {
        assertOwner();
        const pkg = readInstalledAddonPackage(directory)?.manifest;
        if ((!pkg?.pi && !pkg?.agents) || (pkg && isRetiredCoreAddonPackage(pkg)) || options.isNativelyBound(directory)) continue;
        let source: InstalledExtensionSource;
        try { source = inspect(directory); }
        catch (error) {
          log.warn("Installed extension left inactive", { operation: "native.extension_inactive", reason: (error as Error).message, directory });
          continue;
        }
        const assertCurrent = () => {
          assertOwner();
          if (!unchanged(source, inspect(directory))) throw Error("Installed extension changed during activation; restart required");
        };
        const bound: string[] = [];
        let catalog: LoadExtensionsResult | undefined;
        let issue = "Extension files could not be prepared. Check the installed package and restart PiClaw.";
        try {
          const entries = [...new Set([...source.entries, ...source.runtimeEntries])];
          if (entries.some(path => evaluatedSources.has(path) && evaluatedSources.get(path) !== source.files)) throw Error("Extension loader cache provenance changed");
          await prepareCompiledAddonModules(source, directory, entries);
          assertCurrent();
          for (const path of entries) evaluatedSources.set(path, source.files);
          let unavailable = [...source.unavailableResources];
          if (source.entries.length) {
            issue = "Extension factory failed to load. Check the installed entrypoints.";
            const loader = new DefaultResourceLoader({ cwd: workspace, agentDir: options.agentDir, settingsManager: options.settingsManager,
              additionalExtensionPaths: source.entries.map(path => preparedAddonModulePath(source, path)), noExtensions: true,
              noSkills: true, noPromptTemplates: true, noThemes: true, noContextFiles: true });
            await loader.reload();
            catalog = loader.getExtensions();
            assertCurrent();
            if (catalog.errors.length || catalog.extensions.length !== source.entries.length) throw Error("Extension factory failed");
            unavailable = unboundCapabilities(catalog, source);
            const providers = [...catalog.runtime.pendingProviderRegistrations.map(r => ({ id: r.name, bind: () => models.registerProvider(r.name, r.config) })),
              ...catalog.runtime.pendingNativeProviderRegistrations.map(r => ({ id: r.provider.id, bind: () => models.registerProvider(r.provider) }))];
            issue = "Extension did not register a valid new provider. Check the provider configuration and use an unused provider ID.";
            const existing = new Set(providers.length ? models.getRegisteredProviderIds() : []);
            for (const { id } of providers) {
              if (!id || id !== id.trim() || /[\s/]/.test(id) || existing.has(id) || models.getProvider(id)) throw Error("Provider ID is invalid or already in use");
              existing.add(id);
            }
            for (const provider of providers) {
              assertOwner();
              // SDK validation may fail after staging a registration.
              bound.push(provider.id);
              provider.bind();
            }
          }
          assertCurrent();
          for (const id of bound) owned.set(id, registration(id)!);
          const active = !!(bound.length || source.webEntries.length || source.runtimeEntries.length || source.skillPaths.length || (catalog?.extensions.length && !unavailable.length));
          packages.set(directory, { source, active, ...(unavailable.length ? { issue: `Durable does not expose these extension capabilities: ${unavailable.join(", ")}.` } : {}) });
        } catch {
          assertOwner();
          for (const id of bound.reverse()) models.unregisterProvider(id);
          packages.set(directory, { source, active: false, issue });
          log.warn("Installed extension left inactive", { operation: "native.extension_inactive", addon: source.name, reason: issue });
        } finally { catalog?.runtime.invalidate("Application extension registration ended"); }
      }
      if (owned.size > 0) {
        // SDK registration starts an asynchronous availability pass. Join a
        // fresh pass before the factory exposes its synchronous model snapshot.
        try { await models.modelRuntime.getAvailable(undefined, { signal: AbortSignal.timeout(5_000) }); }
        catch { log.warn('Installed provider catalogue could not be confirmed', { operation: 'native.extension_model_availability_unconfirmed' }); }
        assertOwner();
      }
    },
    close() {
      for (const [id, provider] of owned) if (registration(id) === provider) registry!.unregisterProvider(id);
      owned.clear(); packages.clear();
    },
  };
}
