import { afterEach, expect, test } from "bun:test";
import "../../helpers.js";
import { withTempWorkspaceEnv } from "../../helpers.js";
import { handleAgentRoutes } from "../../../src/channels/web/http/dispatch-agent.js";

const PATH = "https://local/agent/settings/storage/reclaim";
const owner = Object.freeze({
  kind: "local", userId: "default", username: "default", displayName: "Owner",
  role: "admin", mode: "single-user", homeChatJid: "web:default",
  authentication: Object.freeze({ method: "local", sessionId: null, expiresAt: null }),
});

let closeDatabase: (() => void | Promise<void>) | undefined;
afterEach(async () => { await closeDatabase?.(); closeDatabase = undefined; });

function channel(principal: unknown = owner) {
  const gateway = {
    isAuthEnabled: () => false,
    isInternalSecretEnabled: () => false,
    verifyInternalSecret: () => false,
    isAuthenticated: () => principal !== null,
    getPrincipal: (_req: Request, _refresh = false) => principal,
  };
  return {
    authGateway: gateway,
    json: (body: unknown, status = 200) => Response.json(body, { status }),
  } as any;
}

async function dispatch(target: any, request: Request) {
  return handleAgentRoutes(target, request, new URL(request.url).pathname, new URL(request.url));
}

test("storage reclaim dispatch is owner-only, has no body/query/path inputs, and returns its bounded receipt", async () => {
  await withTempWorkspaceEnv("storage-reclaim-api-", {}, async () => {
    process.env.PICLAW_DB_IN_MEMORY = "0"; // Exercise the file-backed host singleton in this owned fixture only.
    const db = await import("../../../src/db/connection.js");
    closeDatabase = db.closeDatabase;
    db.initDatabase();

    const denied = await dispatch(channel(null), new Request(PATH, { method: "POST" }));
    expect(denied?.status).toBe(403);
    const query = await dispatch(channel(), new Request(`${PATH}?maxPages=999`, { method: "POST" }));
    expect(query?.status).toBe(400);
    const body = await dispatch(channel(), new Request(PATH, { method: "POST", body: "{}" }));
    expect(body?.status).toBe(400);
    expect(await dispatch(channel(), new Request(`${PATH}/other`, { method: "POST" }))).toBeNull();

    const response = await dispatch(channel(), new Request(PATH, { method: "POST" }));
    expect(response?.status).toBe(200);
    const payload = await response!.json();
    expect(payload).toMatchObject({
      ok: true,
      receipt: { status: "completed", maxPages: 32 },
    });
    expect(Number.isSafeInteger(payload.receipt.reclaimedPages)).toBe(true);
    expect(payload.receipt.maxPages).toBeLessThanOrEqual(128);
    expect(payload.receipt.logicalBytesReclaimed).toBe(payload.receipt.reclaimedPages * payload.receipt.pageSize);
  });
}, 20_000);

test("writer contention returns one writer-blocked receipt without retrying or waiting", async () => {
  await withTempWorkspaceEnv("storage-reclaim-contention-", {}, async () => {
    process.env.PICLAW_DB_IN_MEMORY = "0";
    const db = await import("../../../src/db/connection.js");
    closeDatabase = db.closeDatabase;
    db.initDatabase();
    db.getDb().exec("BEGIN IMMEDIATE");
    try {
      const started = performance.now();
      const response = await dispatch(channel(), new Request(PATH, { method: "POST" }));
      expect(response?.status).toBe(200);
      expect(await response!.json()).toMatchObject({
        ok: true,
        receipt: { status: "writer-blocked", maxPages: 32, reclaimedPages: 0, logicalBytesReclaimed: 0 },
      });
      expect(performance.now() - started).toBeLessThan(500);
    } finally { db.getDb().exec("ROLLBACK"); }
  });
}, 20_000);

test("dispatch rechecks the same owner and current request authority after reading the body", async () => {
  await withTempWorkspaceEnv("storage-reclaim-revoked-", {}, async () => {
    process.env.PICLAW_DB_IN_MEMORY = "0";
    const db = await import("../../../src/db/connection.js");
    closeDatabase = db.closeDatabase;
    db.initDatabase();
    const target = channel();
    let admitted = true;
    let refreshes = 0;
    target.authGateway.getPrincipal = (_req: Request, refresh = false) => {
      if (refresh) refreshes += 1;
      return !refresh || admitted ? owner : null;
    };
    const stream = new ReadableStream({
      pull(controller) { admitted = false; controller.close(); },
    });
    const response = await dispatch(target, new Request(PATH, { method: "POST", body: stream, duplex: "half" } as RequestInit));
    expect(response?.status).toBe(403);
    expect(refreshes).toBeGreaterThan(1);
  });
}, 20_000);
