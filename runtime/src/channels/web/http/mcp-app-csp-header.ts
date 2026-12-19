import { parseMcpAppCspDomains, type McpAppDomains } from './mcp-app-csp-policy.js';

/** Validate approved domains at the HTTP CSP sink. */
export function mcpAppContentPolicy(granted?: unknown, allowLocalDynamicCode = false): string {
  return formatExactMcpAppCsp(parseMcpAppCspDomains(granted, false), allowLocalDynamicCode);
}

/** Pure formatter for validated exact origins. Also embedded in the proxy. */
export function formatExactMcpAppCsp({ resourceDomains, connectDomains, frameDomains, baseUriDomains }: McpAppDomains, allowLocalDynamicCode = false): string {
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
