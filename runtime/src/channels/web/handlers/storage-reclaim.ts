import { canPrincipalAct } from "../auth/principal.js";
import { captureWebRequestAuthority } from "../auth/auth-gateway.js";
import type { WebChannelLike } from "../core/web-channel-contracts.js";
import { captureHostDatabaseBinding } from "../../../db/connection.js";
import { reclaimOnlineDatabasePages, SqliteVacuumOutcomeUnknown } from "../../../db/sqlite-incremental-vacuum.js";

export const STORAGE_RECLAIM_PATH = "/agent/settings/storage/reclaim";

class StorageReclaimAccessDenied extends Error {}

function currentOwner(channel: WebChannelLike, req: Request, refresh = false) {
  const principal = channel.authGateway.getPrincipal?.(req, refresh) ?? null;
  return principal && principal.mode === "single-user" && canPrincipalAct(principal, "instance.configure")
    ? principal
    : null;
}

/** Read no more than one byte: this operator action intentionally has no input. */
async function requireEmptyBody(req: Request): Promise<void> {
  if (!req.body) return;
  req.signal.throwIfAborted();
  const reader = req.body.getReader();
  try {
    const first = await reader.read();
    req.signal.throwIfAborted();
    if (!first.done && (first.value?.byteLength ?? 0) > 0) {
      throw new TypeError("Storage reclamation does not accept a request body.");
    }
    if (!first.done && (await reader.read()).done !== true) {
      throw new TypeError("Storage reclamation does not accept a request body.");
    }
  } finally {
    reader.releaseLock();
  }
}

/** Owner-only, bounded online SQLite space reclamation. No checkpoint or retry is performed. */
export async function handleStorageReclaimSettings(
  channel: WebChannelLike,
  req: Request,
  url: URL,
): Promise<Response> {
  if (url.pathname !== STORAGE_RECLAIM_PATH) return channel.json({ error: "Not found" }, 404);
  if (req.method !== "POST") return channel.json({ error: "Method not allowed." }, 405);
  if (url.search) return channel.json({ error: "Storage reclamation does not accept query parameters." }, 400);

  const gateway = channel.authGateway;
  const owner = currentOwner(channel, req);
  if (!owner) return channel.json({ error: "Storage settings are owner-only." }, 403);

  try {
    const ownerKey = JSON.stringify(owner);
    const binding = captureHostDatabaseBinding();
    const requestAuthority = captureWebRequestAuthority(gateway, req);
    const authorize = () => {
      if (channel.authGateway !== gateway) throw new StorageReclaimAccessDenied("Storage request authority changed.");
      binding();
      requestAuthority();
      req.signal.throwIfAborted();
      const current = currentOwner(channel, req, true);
      if (!current || JSON.stringify(current) !== ownerKey) throw new StorageReclaimAccessDenied("Storage settings are owner-only.");
    };
    authorize();
    await requireEmptyBody(req);
    authorize();

    // The primitive uses its fixed 32-page default, one IMMEDIATE transaction,
    // and busy_timeout=0. The same synchronous authority guard is re-entered
    // inside the writer transaction immediately before COMMIT.
    const receipt = reclaimOnlineDatabasePages(undefined, authorize);
    return channel.json({ ok: true, receipt }, 200);
  } catch (error) {
    if (error instanceof SqliteVacuumOutcomeUnknown) {
      return channel.json({ error: error.message, outcome: "unknown", retryable: false }, 503);
    }
    if (error instanceof StorageReclaimAccessDenied) {
      return channel.json({ error: error.message || "Storage settings are owner-only." }, 403);
    }
    // Authority helpers also fail closed with ordinary Error objects after a
    // session/configuration revocation during the body read or COMMIT boundary.
    if (/authority|principal|binding changed|owner-only/i.test(error instanceof Error ? error.message : String(error))) {
      return channel.json({ error: "Storage reclamation authority is no longer valid." }, 403);
    }
    const message = error instanceof Error ? error.message : String(error);
    return channel.json({ error: message || "Storage reclamation failed." }, 400);
  }
}
