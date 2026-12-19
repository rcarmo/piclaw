import { parseMcpAppCspDomains } from './mcp-app-csp-policy.js';

/** Serialize an already approved exact-origin policy, revalidating at the CSP
 * sink as well. This function does not confer approval. The sandbox currently
 * calls it without a grant until the browser boundary qualifies grants. */
export function mcpAppContentPolicy(granted?: unknown, allowLocalDynamicCode = false): string {
  const { resourceDomains, connectDomains, frameDomains, baseUriDomains } = parseMcpAppCspDomains(granted, false);
  const directive = (name: string, sources: readonly string[]) => `${name} ${sources.length ? sources.join(' ') : "'none'"}`;
  return [
    "default-src 'none'",
    directive('script-src', ["'unsafe-inline'", ...(allowLocalDynamicCode ? ["'unsafe-eval'"] : []), ...resourceDomains]),
    directive('style-src', ["'unsafe-inline'", ...resourceDomains]),
    directive('img-src', ['data:', ...resourceDomains]),
    directive('font-src', ['data:', ...resourceDomains]),
    directive('media-src', ['data:', ...resourceDomains]),
    directive('connect-src', connectDomains),
    directive('frame-src', frameDomains),
    "object-src 'none'",
    directive('base-uri', baseUriDomains),
    "form-action 'none'",
  ].join('; ');
}
