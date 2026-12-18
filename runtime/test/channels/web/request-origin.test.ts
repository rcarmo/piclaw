import { expect, test } from "bun:test";

import { getWebOrigin, rememberWebOrigin } from "../../../src/channels/web/auth/request-origin.js";

test("rememberWebOrigin stores the latest request origin", () => {
  rememberWebOrigin("chat:origin-ok", new Request("https://example.com/path", {
    headers: { host: "chat.example.com" },
  }));

  expect(getWebOrigin("chat:origin-ok")).toBe("https://chat.example.com");
});

test("rememberWebOrigin suppresses invalid request URLs without clobbering state", () => {
  rememberWebOrigin("chat:origin-stable", new Request("https://stable.example.com/path"));

  expect(() => rememberWebOrigin("chat:origin-stable", {
    url: ":not-a-valid-url:",
    headers: new Headers(),
  } as Request)).not.toThrow();

  expect(getWebOrigin("chat:origin-stable")).toBe("https://stable.example.com");
});

test("rememberWebOrigin prunes stale origins after the TTL window", () => {
  const originalNow = Date.now;
  try {
    Date.now = () => 0;
    rememberWebOrigin("chat:origin-stale", new Request("https://stale.example.com/path"));

    Date.now = () => 24 * 60 * 60 * 1000 + 1;
    rememberWebOrigin("chat:origin-fresh", new Request("https://fresh.example.com/path"));

    expect(getWebOrigin("chat:origin-stale")).toBeNull();
    expect(getWebOrigin("chat:origin-fresh")).toBe("https://fresh.example.com");
  } finally {
    Date.now = originalNow;
  }
});

test('Classic provenance belongs to one admitted request and exact committed message', async () => {
  const { admitClassicConnection, readAcceptedClassicConnection, rememberAcceptedClassicConnection } = await import('../../../src/channels/web/auth/connection-info.js');
  const chat = 'web:tabs', req = (origin: string) => new Request(`${origin}/agent/default/message`, { method: 'POST', headers: { origin } });
  const a = req('https://one.example.test'), b = req('https://two.example.test');
  admitClassicConnection(a, null, 100, false);
  admitClassicConnection(b, 600, 101, false);
  expect(readAcceptedClassicConnection(chat, 'a', 200)).toBeUndefined();
  rememberAcceptedClassicConnection(a, chat, 'a', 200);
  rememberAcceptedClassicConnection(b, chat, 'b', 201);
  expect(readAcceptedClassicConnection(chat, 'a', 300)).toEqual({ origin: 'https://one.example.test', route: 'direct' });
  expect(readAcceptedClassicConnection(chat, 'b', 300)).toEqual({ origin: 'https://two.example.test', route: 'direct' });
  expect(readAcceptedClassicConnection('web:other', 'a', 300)).toBeUndefined();
  expect(readAcceptedClassicConnection(chat, 'b', 600)).toBeUndefined();
  rememberAcceptedClassicConnection(a, chat, 'clone', 300);
  expect(readAcceptedClassicConnection(chat, 'clone', 300)).toBeUndefined();
});

test('Classic provenance honours proxy trust and does not infer a browser from missing Origin', async () => {
  const { admitClassicConnection, readAcceptedClassicConnection, rememberAcceptedClassicConnection } = await import('../../../src/channels/web/auth/connection-info.js');
  const chat = 'web:proxy';
  const req = (origin: string) => new Request('http://127.0.0.1:8080/agent/default/message', {
    headers: { ...(origin ? { origin } : {}), 'x-forwarded-proto': 'https', 'x-forwarded-host': 'public.example.test' },
  });
  for (const [source, origin, trust] of [['trusted', 'https://public.example.test', true], ['untrusted', 'https://public.example.test', false],
    ['mismatch', 'https://other.example.test', true], ['absent', '', true]] as const) {
    const request = req(origin);
    admitClassicConnection(request, null, 100, trust);
    rememberAcceptedClassicConnection(request, chat, source, 110);
  }
  expect(readAcceptedClassicConnection(chat, 'trusted', 120)).toEqual({ origin: 'https://public.example.test', route: 'trusted_proxy' });
  for (const source of ['untrusted', 'mismatch', 'absent']) expect(readAcceptedClassicConnection(chat, source, 120)).toBeUndefined();
});

test('only approved paired origins select an MCP Apps sandbox', async () => {
  const { mcpAppOriginsForClassic } = await import('../../../src/channels/web/http/security.js');
  const routes = [
    { hostOrigin: 'https://one.example.test', sandboxOrigin: 'https://sandbox.example.org' },
    { hostOrigin: 'http://127.0.0.1:8080', sandboxOrigin: 'http://localhost:8791' },
  ];
  expect(mcpAppOriginsForClassic(routes[0]!.hostOrigin, routes)).toEqual(routes[0]);
  expect(mcpAppOriginsForClassic(routes[1]!.hostOrigin, routes)).toEqual(routes[1]);
  expect(mcpAppOriginsForClassic('https://one.example.test:8080', routes)).toBeUndefined();
  expect(mcpAppOriginsForClassic(undefined, routes)).toBeUndefined();
});
