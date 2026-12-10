import { isAllowanceProvider } from "../../../agent-pool/subscription-allowances/index.js";
import type { WebChannelLike } from "../core/web-channel-contracts.js";

export async function handleSubscriptionAllowances(channel: WebChannelLike, req: Request, url: URL): Promise<Response> {
  const gateway = channel.authGateway;
  const owner = (refresh = false) => {
    const principal = gateway.getPrincipal?.(req, refresh);
    return principal?.mode === "single-user" && principal.role === "admin" ? principal : null;
  };
  const respond = (data: unknown, status: number) => Response.json(data, {
    status, headers: { "Cache-Control": "private, no-store", Vary: "Cookie" },
  });
  const principal = owner();
  if (!principal) return respond({ error: "Allowances are owner-only." }, 403);
  const provider = url.searchParams.get("provider");
  if (provider !== null && !isAllowanceProvider(provider)) return respond({ accounts: [] }, 200);
  const accounts = await channel.agentPool.getSubscriptionAllowances(provider, url.searchParams.get("refresh") === "1");
  const current = owner(true);
  if (req.signal.aborted || channel.authGateway !== gateway || !current || current.userId !== principal.userId
    || current.kind !== principal.kind || current.authentication.sessionId !== principal.authentication.sessionId) {
    return respond({ error: "Allowances are owner-only." }, 403);
  }
  return respond({ accounts }, 200);
}
