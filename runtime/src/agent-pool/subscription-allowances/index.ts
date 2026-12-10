import { createHash } from "node:crypto";
import { readStoredCredential, type ModelRuntime } from "@earendil-works/pi-coding-agent";
import { fetchAnthropicSubscriptionUsage } from "./anthropic-subscription-usage.js";
import { fetchCodexSubscriptionUsage } from "./codex-subscription-usage.js";
import { fetchGitHubCopilotSubscriptionUsage } from "./github-copilot-subscription-usage.js";
import { fetchOpenCodeGoSubscriptionUsage } from "./opencode-go-subscription-usage.js";
import { fetchRadiusUsage } from "./radius-usage.js";
import { fetchXaiSubscriptionUsage } from "./xai-subscription-usage.js";
import { SubscriptionUsageError, type Fetcher, type SubscriptionUsage } from "./subscription-usage.js";

const adapters = {
  "github-copilot": fetchGitHubCopilotSubscriptionUsage,
  "openai-codex": fetchCodexSubscriptionUsage,
  anthropic: fetchAnthropicSubscriptionUsage,
  xai: fetchXaiSubscriptionUsage,
  radius: fetchRadiusUsage,
  "opencode-go": fetchOpenCodeGoSubscriptionUsage,
};
export type AllowanceProvider = keyof typeof adapters;
export const isAllowanceProvider = (value: string): value is AllowanceProvider => Object.hasOwn(adapters, value);
export interface AllowanceAccount {
  provider: AllowanceProvider;
  usage: SubscriptionUsage | null;
  stale: boolean;
  error: string | null;
}

type Runtime = Pick<ModelRuntime, "getAuth" | "getProviderAuthStatus">;
type StoreRead = typeof readStoredCredential;
const fingerprint = (values: unknown) => createHash("sha256").update(JSON.stringify(values)).digest("hex");
const MAX_USAGE_BYTES = 256 * 1024;

function boundedUsageFetcher(fetcher: Fetcher): Fetcher {
  return async (url, init) => {
    const response = await fetcher(url, init);
    if (!response.ok || !response.body) {
      await response.body?.cancel();
      return response;
    }
    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let size = 0;
    let body = "";
    try {
      while (true) {
        const chunk = await reader.read();
        if (chunk.done) break;
        size += chunk.value.byteLength;
        if (size > MAX_USAGE_BYTES) {
          await reader.cancel();
          throw new Error("Allowance response too large");
        }
        body += decoder.decode(chunk.value, { stream: true });
      }
      return new Response(body + decoder.decode(), { status: response.status });
    } finally {
      reader.releaseLock();
    }
  };
}

/** A fixed set of account reads, never triggered by model turns. No credentials in the response or logs. */
export function createSubscriptionAllowances(runtime: Runtime, authPath: string, {
  readStored = readStoredCredential as StoreRead,
  fetcher = fetch as Fetcher,
  now = Date.now,
} = {}) {
  const cache = new Map<AllowanceProvider, { key: string; next: number; manual: number; account: AllowanceAccount }>();
  const pending = new Map<AllowanceProvider, Promise<AllowanceAccount | null>>();
  const fetchUsage = boundedUsageFetcher(fetcher);

  function oauth(provider: AllowanceProvider) {
    if (runtime.getProviderAuthStatus(provider).source !== "stored") return null;
    const stored = readStored(provider, authPath);
    return stored?.type === "oauth" ? stored : null;
  }

  async function openCodeKey() {
    const { source } = runtime.getProviderAuthStatus("opencode-go");
    if (source !== "stored" && source !== "environment") return null;
    if (source === "stored" && readStored("opencode-go", authPath)?.type !== "api_key") return null;
    const resolved = await runtime.getAuth("opencode-go", { signal: AbortSignal.timeout(8_000) });
    return resolved?.auth.apiKey ?? null;
  }

  async function credentialKey(provider: AllowanceProvider): Promise<string | null> {
    const credential = provider === "opencode-go" ? await openCodeKey() : oauth(provider);
    return credential ? fingerprint(credential) : null;
  }

  async function refresh(provider: AllowanceProvider, manual: boolean): Promise<AllowanceAccount | null> {
    let key = await credentialKey(provider);
    if (!key) { cache.delete(provider); return null; }
    let cached = cache.get(provider);
    if (cached?.key !== key) { cache.delete(provider); cached = undefined; }
    if (cached && now() < (manual ? cached.manual : cached.next)) return cached.account;

    let account: AllowanceAccount;
    let retryMs = 0;
    try {
      let usage: SubscriptionUsage;
      if (provider === "opencode-go") {
        const token = await openCodeKey();
        if (!token || fingerprint(token) !== key) return null;
        usage = await adapters[provider](token, fetchUsage);
      } else {
        const resolved = await runtime.getAuth(provider, { signal: AbortSignal.timeout(8_000) });
        const current = oauth(provider);
        // Re-read after the SDK's serialized refresh; don't use a runtime API key instead of OAuth.
        if (!current) return null;
        if (!resolved?.auth.apiKey) throw new SubscriptionUsageError("Reconnect the provider to check allowances.");
        if (resolved.auth.apiKey !== current.access) return null;
        key = fingerprint(current);
        if (cached?.key !== key) cached = undefined;
        if (provider === "github-copilot") {
          const enterpriseUrl = typeof current.enterpriseUrl === "string" ? current.enterpriseUrl : undefined;
          usage = await adapters[provider](current.refresh, fetchUsage, enterpriseUrl);
        } else if (provider === "openai-codex") {
          const accountId = typeof current.accountId === "string" ? current.accountId : undefined;
          usage = await adapters[provider](resolved.auth.apiKey, fetchUsage, accountId);
        } else {
          usage = await adapters[provider](resolved.auth.apiKey, fetchUsage);
        }
      }
      account = { provider, usage, stale: false, error: null };
    } catch (error) {
      if (error instanceof SubscriptionUsageError) retryMs = (error.retryAfterSeconds ?? 0) * 1000;
      account = { provider, usage: cached?.account.usage ?? null, stale: !!cached?.account.usage,
        error: error instanceof SubscriptionUsageError ? error.message : "Unable to check allowances." };
    }
    if (await credentialKey(provider) !== key) return null;
    const cooldown = Math.max(provider === "anthropic" ? 60_000 : 15_000, retryMs);
    const at = now();
    const upcoming = account.usage?.windows.flatMap(window => {
      const reset = Date.parse(window.resetsAt ?? "");
      return reset > at ? [reset - at] : [];
    }) ?? [];
    cache.set(provider, { key, next: at + Math.max(Math.min(300_000, ...upcoming), cooldown), manual: at + cooldown, account });
    return account;
  }

  function read(provider: AllowanceProvider, manual: boolean) {
    const existing = pending.get(provider);
    if (existing) return existing;
    const request = refresh(provider, manual).catch(() => null).finally(() => pending.delete(provider));
    pending.set(provider, request);
    return request;
  }

  return async (provider: AllowanceProvider | null, manual = false) => {
    const ids = provider ? [provider] : Object.keys(adapters).filter(isAllowanceProvider);
    const accounts = await Promise.all(ids.map((id) => read(id, manual)));
    // Another account's slow response may have outlasted a logout or rotation.
    const current = await Promise.all(accounts.map(async account => {
      if (!account) return null;
      const cached = cache.get(account.provider);
      if (cached?.account !== account) return null;
      return await credentialKey(account.provider).catch(() => null) === cached.key ? account : null;
    }));
    return current.filter((account) => account !== null);
  };
}
