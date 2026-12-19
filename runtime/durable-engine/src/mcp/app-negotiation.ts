import { getConfigPath } from '../../../src/core/config-context.js';
import { readJsonConfig } from '../../../src/core/config-store.js';
import { parseMcpAppOriginPairs } from '../../../src/channels/web/http/security.js';
import { MCP_APP_HTML_MIME } from './app-declaration.ts';

/** Negotiation is per outbound connection, not per tool call or browser tab.
 * Only the operator's configuration can opt a connection into advertisement.
 * The pane still enforces exact per-request origin pairing and receipt authority. */
export function shouldAdvertiseMcpApps(connectionId: string, configPath = getConfigPath()): boolean {
  const config = readJsonConfig(configPath);
  const allowed = config.mcpAppsNegotiation;
  return Array.isArray(allowed) && allowed.length <= 100 &&
    allowed.every(id => typeof id === 'string' && /^[A-Za-z0-9_]{1,128}$/.test(id)) &&
    allowed.includes(connectionId) && parseMcpAppOriginPairs(config.mcpAppsPreview).length > 0;
}

export function mcpAppsClientCapabilities(enabled: boolean | undefined) {
  return enabled === true ? { extensions: { 'io.modelcontextprotocol/ui': { mimeTypes: [MCP_APP_HTML_MIME] } } } : undefined;
}
