import type { Provider } from "@earendil-works/pi-ai";
import type { ProviderConfig } from "@earendil-works/pi-coding-agent";
import type { RuntimeModelServices } from "../../src/agent-pool/model-services.js";
import { importPreparedAddonModule, prepareCompiledAddonModules } from "../../src/addons/compiled-module-loader.js";
import { listInstalledAddonPackageDirs, readInstalledAddonPackage } from "../../src/addons/package-entries.js";
import { inspectProviderExtension, isDirectlyInstalledExtension, type ProviderExtensionSource } from "../../src/addons/provider-extension-manifest.js";
import { createLogger } from "../../src/utils/logger.js";
import { relative, join, sep } from "node:path";
import { realpathSync } from "node:fs";

const log = createLogger("durable.provider-extensions");
const evaluatedSources = new Map<string, string>();
const approvalNeeded = "Install this extension directly into the workspace extensions project before restarting PiClaw.";
const unchanged = (a: ProviderExtensionSource, b: ProviderExtensionSource) => a.manifest === b.manifest && a.files === b.files;

type Registration = { name: string; config: ProviderConfig } | { name: string; provider: Provider };

/** A provider factory runs as trusted local JS, but does not get a fabricated
 * session context or the privileged host registry. Collect all declarations
 * before publishing any of them to the host ModelRegistry. */
async function collectProviders(source: ProviderExtensionSource, assertCurrent: () => void): Promise<Registration[]> {
  const registrations: Registration[] = [];
  let accepting = true, unsupported = false;
  const api = new Proxy(Object.freeze({ registerProvider(name: string | Provider, config?: ProviderConfig) {
    if (!accepting) throw Error("Extension registration has closed");
    const id = typeof name === "string" ? name : name?.id;
    if (!id || id !== id.trim() || /[\s/]/.test(id) || registrations.some(item => item.name === id)) throw Error("Invalid or duplicate provider identity");
    if (typeof name !== "string") registrations.push({ name: id, provider: name });
    else {
      if (!config || typeof config !== "object" || Array.isArray(config)) throw Error("Provider configuration required");
      registrations.push({ name, config: { ...config } });
    }
  } }), {
    get(target, key, receiver) {
      if (key === "registerProvider") return Reflect.get(target, key, receiver);
      unsupported = true;
      throw Error("This extension API is not bound to the Durable runtime");
    },
  });
  try {
    for (const entry of source.entries) {
      assertCurrent();
      const module = await importPreparedAddonModule<{ default?: unknown }>(source, entry);
      assertCurrent();
      if (typeof module.default !== "function") throw Error("Extension entry has no default factory");
      await module.default(api);
      assertCurrent();
    }
  } finally { accepting = false; }
  if (unsupported) throw Error("Extension requested an API other than registerProvider");
  if (!registrations.length) throw Error("Extension did not register a provider");
  return registrations;
}

export function createProviderExtensionActivation(cwd: string, ownsPrivilegedBinding: (name: string) => boolean, assertOwner: () => void) {
  const workspace = realpathSync(cwd);
  const root = join(workspace, ".pi/extensions/node_modules");
  const active = new Map<string, ProviderExtensionSource>();
  const problems = new Map<string, { source: ProviderExtensionSource; reason: string }>();
  const owned: string[] = [];
  let registry: RuntimeModelServices["modelRegistry"] | undefined;
  const inspect = (dir: string) => {
    const name = relative(root, dir).split(sep).join("/");
    if (!isDirectlyInstalledExtension(workspace, name)) throw Error(approvalNeeded);
    return inspectProviderExtension(name, dir);
  };
  return {
    status(directory: string): { active: boolean; activationProblem?: string } {
      assertOwner();
      try {
        const source = inspect(directory);
        const loaded = active.get(directory);
        if (loaded && unchanged(loaded, source)) return { active: true };
        const blocked = problems.get(directory);
        return { active: false, activationProblem: blocked && unchanged(blocked.source, source) ? blocked.reason : "Restart PiClaw to load this extension." };
      } catch (error) { return { active: false, activationProblem: (error as Error).message }; }
    },
    async activate(models: RuntimeModelServices["modelRegistry"]) {
      registry = models;
      for (const directory of listInstalledAddonPackageDirs(root)) {
        assertOwner();
        const pkg = readInstalledAddonPackage(directory)?.manifest;
        const name = relative(root, directory).split(sep).join("/");
        if (!pkg?.pi?.extensions || ownsPrivilegedBinding(name) || (pkg.name && ownsPrivilegedBinding(pkg.name))) continue;
        let source: ProviderExtensionSource;
        try { source = inspect(directory); }
        catch (error) {
          log.warn("Installed extension left inactive", { operation: "native.provider_extension_inactive", addon: name, reason: (error as Error).message });
          continue;
        }
        const assertCurrent = () => {
          assertOwner();
          if (!unchanged(source, inspect(directory))) throw Error("Installed extension changed during activation; restart required");
        };
        const bound: string[] = [];
        let reason = "Extension files could not be prepared. Check the installed package and restart PiClaw.";
        try {
          for (const entry of source.entries) {
            const previous = evaluatedSources.get(entry);
            if (previous !== undefined && previous !== source.files) throw Error("Extension loader cache provenance changed");
          }
          await prepareCompiledAddonModules(source, directory, source.entries);
          assertCurrent();
          for (const entry of source.entries) evaluatedSources.set(entry, source.files);
          reason = "Extension factory failed or used an unsupported extension API. Provider extensions can use registerProvider.";
          const registrations = await collectProviders(source, assertCurrent);
          reason = "Extension did not register a valid new provider. Check the provider configuration and use an unused provider ID.";
          if (registrations.some(item => models.getProvider(item.name) || models.getRegisteredProviderIds().includes(item.name))) throw Error("Provider ID is already in use");
          for (const registration of registrations) {
            assertOwner();
            // Some SDK validation happens after it stores the config. Include
            // this ID in rollback even if registerProvider throws part-way.
            bound.push(registration.name);
            if ("provider" in registration) models.registerProvider(registration.provider);
            else models.registerProvider(registration.name, registration.config);
          }
          assertCurrent();
          owned.push(...bound);
          active.set(directory, source);
        } catch {
          assertOwner();
          for (const id of bound.reverse()) models.unregisterProvider(id);
          problems.set(directory, { source, reason });
          log.warn("Installed extension left inactive", { operation: "native.provider_extension_inactive", addon: name, reason });
        }
      }
    },
    close() {
      for (const id of owned.splice(0).reverse()) registry!.unregisterProvider(id);
      active.clear();
    },
  };
}
