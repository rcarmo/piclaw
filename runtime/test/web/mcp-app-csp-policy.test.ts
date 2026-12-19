import { expect, test } from 'bun:test';
import { parseMcpAppCspDomains, restrictMcpAppDomains } from '../../src/channels/web/http/mcp-app-csp-policy.js';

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
