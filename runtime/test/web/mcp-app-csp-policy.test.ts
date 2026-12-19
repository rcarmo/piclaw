import { expect, test } from 'bun:test';
import { runInNewContext } from 'node:vm';
import { parseMcpAppCspDomains, restrictMcpAppDomains } from '../../src/channels/web/http/mcp-app-csp-policy.js';
import { mcpAppContentPolicy } from '../../src/channels/web/http/mcp-app-csp-header.js';
import { createMcpAppSandboxHandler } from '../../src/channels/web/http/mcp-app-sandbox.js';

const none = { connectDomains: [], resourceDomains: [], frameDomains: [], baseUriDomains: [] };

test('CSP grants require both the resource declaration and operator approval in the same category', () => {
  const domains = { resourceDomains: ['https://cdn.example.test'], connectDomains: ['wss://api.example.test'] };
  expect(restrictMcpAppDomains(domains, undefined)).toEqual(none);
  expect(restrictMcpAppDomains(undefined, domains)).toEqual(none);
  expect(restrictMcpAppDomains(domains, { frameDomains: domains.resourceDomains })).toEqual(none);
  expect(restrictMcpAppDomains(domains, domains)).toEqual({ ...none, ...domains });
});

test('resource wildcards match only explicit approved subdomains with the same scheme and port', () => {
  const declaration = { resourceDomains: ['https://*.example.test', 'https://exact.example.test:8443'] };
  expect(restrictMcpAppDomains(declaration, { resourceDomains: [
    'https://example.test', 'https://one.example.test', 'https://two.deep.example.test',
    'https://one.notexample.test', 'https://one.example.test.other.test', 'https://one.example.test:9443',
    'http://one.example.test', 'https://exact.example.test:8443',
  ] })).toEqual({ ...none, resourceDomains: ['https://one.example.test', 'https://two.deep.example.test', 'https://exact.example.test:8443'] });
});

test('CSP configuration rejects wildcard grants, directives, paths and misplaced websocket origins', () => {
  for (const bad of ['*', 'https://*.example.test', 'https://x.test/path', 'https://x.test; script-src *', 'https://u@x.test', 'wss://x.test']) {
    expect(() => parseMcpAppCspDomains({ resourceDomains: [bad] }, false)).toThrow();
  }
  expect(() => parseMcpAppCspDomains({ resourceDomains: Array(33).fill('https://x.test') }, false)).toThrow();
  expect(parseMcpAppCspDomains({ connectDomains: ['https://X.test:443', 'https://x.test'] }, false))
    .toEqual({ ...none, connectDomains: ['https://x.test'] });
});

test('privileged Classic and sandbox hostnames cannot be granted on another port or protocol', () => {
  const targets = { connectDomains: ['wss://classic.example.test:9443'], resourceDomains: [
    'https://classic.example.test:8443', 'https://sandbox.example.test:8443', 'https://cdn.example.test',
  ] };
  expect(restrictMcpAppDomains(targets, targets, ['https://Classic.example.test.', 'https://sandbox.example.test']))
    .toEqual({ ...none, resourceDomains: ['https://cdn.example.test'] });
  expect(() => parseMcpAppCspDomains({ resourceDomains: ['https://classic.example.test.'] }, false)).toThrow();
  expect(parseMcpAppCspDomains(Object.create(targets), true)).toEqual(none);
});

test('serialization places exact approved sources in the correct directives without relaxing fallback', () => {
  const csp = mcpAppContentPolicy({ connectDomains: ['wss://socket.example.test'], resourceDomains: ['https://cdn.example.test'],
    frameDomains: ['https://embed.example.test'], baseUriDomains: ['https://base.example.test'] });
  const directives = new Set(csp.split('; '));
  expect(directives).toContain("default-src 'none'");
  expect(directives).toContain("script-src 'unsafe-inline' https://cdn.example.test");
  expect(directives).toContain('connect-src wss://socket.example.test');
  expect(directives).toContain('frame-src https://embed.example.test');
  expect(directives).toContain('base-uri https://base.example.test');
  expect(directives).toContain("object-src 'none'");
  expect(directives).toContain("form-action 'none'");
  expect(csp).not.toContain('unsafe-eval');
  expect(() => mcpAppContentPolicy({ resourceDomains: ['https://*.example.test'] })).toThrow();
});

test('the deployed sandbox still sends the strict policy and denies device grants', () => {
  const handle = createMcpAppSandboxHandler({ hostOrigin: 'https://classic.example.test', sandboxOrigin: 'https://isolated.example.test' });
  const headers = handle(new Request('https://isolated.example.test/mcp-app-sandbox')).headers;
  expect(headers.get('content-security-policy')).toBe("default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data:; font-src data:; media-src data:; connect-src 'none'; frame-src 'none'; object-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors https://classic.example.test");
  expect(headers.get('permissions-policy')).toBe('camera=(), microphone=(), geolocation=(), clipboard-write=()');
});

test('proxy puts the per-view restriction before app HTML and keeps the operator ceiling in its header', async () => {
  const hostOrigin = 'https://classic.fixture.test', sandboxOrigin = 'https://apps.isolated.test';
  const allowed = 'https://api.example.test', undeclared = 'https://other.example.test';
  const handle = createMcpAppSandboxHandler({ hostOrigin, sandboxOrigin, approvedDomains: { connectDomains: [allowed, undeclared, hostOrigin] } });
  const reply = handle(new Request(`${sandboxOrigin}/mcp-app-sandbox`));
  const header = reply.headers.get('content-security-policy');
  expect(header).toContain(`connect-src ${allowed} ${undeclared};`);
  expect(header).not.toContain(`connect-src ${allowed} ${undeclared} ${hostOrigin}`);
  const script = (await reply.text()).match(/<script>([\s\S]+)<\/script>/)?.[1];
  expect(script).toBeString();
  let receive: ((event: Record<string, unknown>) => void) | undefined;
  const parent = { postMessage() {} };
  const frame = { srcdoc: '', addEventListener() {} };
  const window = { parent, addEventListener(_type: string, listener: typeof receive) { receive = listener; } };
  runInNewContext(script!, { window, location: { origin: sandboxOrigin }, TextEncoder, URL, crypto,
    document: { createElement() { return frame; }, body: { append() {} } } });
  const html = '<!doctype html><title>Untrusted view</title>';
  receive!({ source: parent, origin: hostOrigin, data: { jsonrpc: '2.0', method: 'ui/notifications/sandbox-resource-ready',
    params: { html, csp: { connectDomains: [allowed, hostOrigin, 'https://unapproved.example.test'] } },
  } });
  expect(frame.srcdoc).toStartWith('<!doctype html><meta http-equiv="Content-Security-Policy"');
  expect(frame.srcdoc).toContain(`connect-src ${allowed}; frame-src 'none'`);
  expect(frame.srcdoc).not.toContain(undeclared);
  expect(frame.srcdoc).not.toContain('https://unapproved.example.test');
  expect(frame.srcdoc).toEndWith(html);
});
