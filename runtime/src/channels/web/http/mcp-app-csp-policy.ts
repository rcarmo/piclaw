export const MCP_APP_CSP_KEYS = ['connectDomains', 'resourceDomains', 'frameDomains', 'baseUriDomains'] as const;
export type McpAppCspKey = (typeof MCP_APP_CSP_KEYS)[number];
export type McpAppDomains = Readonly<Record<McpAppCspKey, readonly string[]>>;

/** Resource declarations may use a subdomain wildcard. Operator grants must
 * use exact origins: a declaration can never add a host to the allowlist. */
export function parseMcpAppCspDomains(value: unknown, allowWildcard: boolean): McpAppDomains {
  if (value !== undefined && (value === null || typeof value !== 'object' || Array.isArray(value)))
    throw Error('Invalid MCP App CSP declaration');
  const source = value as Partial<Record<McpAppCspKey, unknown>> | undefined;
  const out = {} as Record<McpAppCspKey, string[]>;
  for (const key of MCP_APP_CSP_KEYS) {
    const inputs = source && Object.hasOwn(source, key) ? source[key] : undefined;
    if (inputs === undefined) { out[key] = []; continue; }
    if (!Array.isArray(inputs) || inputs.length > 32) throw Error('Invalid MCP App CSP declaration');
    const origins = new Set<string>();
    for (const input of inputs) {
      if (typeof input !== 'string' || input.length > 256 || !/^(https?|wss?):\/\/(?:\*\.)?[a-zA-Z0-9.-]+(?::[0-9]{1,5})?$/.test(input))
        throw Error('Invalid MCP App CSP origin');
      const url = new URL(input);
      if (!url.hostname || url.hostname.endsWith('.') || (url.hostname.startsWith('*.') && !allowWildcard) ||
          (url.protocol.startsWith('ws') && key !== 'connectDomains')) throw Error('Invalid MCP App CSP origin');
      origins.add(url.origin);
    }
    out[key] = [...origins];
  }
  return out;
}

/** Intersect raw View declarations with the exact operator origins for the
 * corresponding CSP directive; never emit a wildcard. */
export function restrictMcpAppDomains(declaration: unknown, approval: unknown, excludedOrigins: readonly string[] = []): McpAppDomains {
  const requested = parseMcpAppCspDomains(declaration, true);
  const approved = parseMcpAppCspDomains(approval, false);
  const excludedHosts = new Set(excludedOrigins.map(origin => new URL(origin).hostname.replace(/\.$/, '')));
  const out = {} as Record<McpAppCspKey, string[]>;
  for (const key of MCP_APP_CSP_KEYS) {
    const patterns = requested[key].map(origin => new URL(origin));
    out[key] = approved[key].filter(origin => {
      const target = new URL(origin);
      // Do not reintroduce a privileged host on another protocol or port.
      if (excludedHosts.has(target.hostname)) return false;
      return patterns.some(pattern => {
        if (pattern.protocol !== target.protocol || pattern.port !== target.port) return false;
        return pattern.hostname.startsWith('*.')
          ? target.hostname.endsWith(pattern.hostname.slice(1))
          : target.hostname === pattern.hostname;
      });
    });
  }
  return out;
}
