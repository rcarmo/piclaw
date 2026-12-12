import { join } from "node:path";

import {
  ModelRegistry,
  ModelRuntime,
  type CreateModelRuntimeOptions,
} from "@earendil-works/pi-coding-agent";
import type { ModelsRefreshOptions, ModelsRefreshResult } from "@earendil-works/pi-ai";

import { getPiclawAgentDir } from "../core/agent-dir.js";
import { isCompiledCore } from "../runtime/compiled-build-identity.js";
import { FileCredentialStore, type PiclawCredentialStore } from "./credential-store.js";
import { createRuntimeCredentialStore } from "./runtime-credential-store.js";
import { installOpenAICompletionsUsageCompatibility } from "./openai-completions-usage-compat.js";
import { registerGitHubCopilotDynamicModels } from "../extensions/github-copilot-dynamic-models.js";

export class PiclawModelRegistry extends ModelRegistry {
  private refreshInFlight: Promise<ModelsRefreshResult> | null = null;

  constructor(readonly modelRuntime: ModelRuntime) {
    super(modelRuntime);
  }

  override refresh(options: ModelsRefreshOptions = {}): Promise<ModelsRefreshResult> {
    if (this.refreshInFlight) return this.refreshInFlight;
    const refresh = this.modelRuntime.refresh({ ...options, allowNetwork: false });
    const tracked = refresh.finally(() => {
      if (this.refreshInFlight === tracked) this.refreshInFlight = null;
    });
    this.refreshInFlight = tracked;
    return tracked;
  }
}

export interface RuntimeModelServices {
  credentialStore: PiclawCredentialStore;
  modelRuntime: ModelRuntime;
  modelRegistry: PiclawModelRegistry;
  agentDir: string;
}

export interface CreateRuntimeModelServicesOptions {
  agentDir?: string;
  credentialStore?: PiclawCredentialStore;
  createModelRuntime?: (options: CreateModelRuntimeOptions) => Promise<ModelRuntime>;
}

/** Create the one process-wide cache-first model/auth stack. */
export async function createRuntimeModelServices(
  options: CreateRuntimeModelServicesOptions = {},
): Promise<RuntimeModelServices> {
  // The SDK exposes literal lazy flow loaders for bundled consumers. Keep the
  // source install and standalone Pi CLI on their existing provider resolver.
  if (isCompiledCore()) (await import("@earendil-works/pi-ai/lazy-oauth")).registerLazyOAuthFlows();
  const agentDir = options.agentDir ?? getPiclawAgentDir();
  const credentialStore = options.credentialStore ?? new FileCredentialStore(join(agentDir, "auth.json"));
  const createModelRuntime = options.createModelRuntime ?? ((runtimeOptions) => ModelRuntime.create(runtimeOptions));
  const modelRuntime = await createModelRuntime({
    credentials: createRuntimeCredentialStore(credentialStore),
    authPath: join(agentDir, "auth.json"),
    modelsPath: join(agentDir, "models.json"),
    modelsStorePath: join(agentDir, "models-store.json"),
    allowModelNetwork: false,
  });
  installOpenAICompletionsUsageCompatibility(modelRuntime);
  registerGitHubCopilotDynamicModels(modelRuntime);
  const modelRegistry = new PiclawModelRegistry(modelRuntime);
  // Prepare cached provider metadata before AgentPool exists. The native
  // backend consumes later authenticated catalogue publications without reopening.
  const prepared = await modelRegistry.refresh();
  if (prepared.aborted || prepared.errors.size) throw new AggregateError([...prepared.errors.values()], "Model catalogue preparation failed");
  return { credentialStore, modelRuntime, modelRegistry, agentDir };
}
