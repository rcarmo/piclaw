import { isMcpAppResourceUri } from './app-declaration.ts';
import { MAX_MCP_APP_HTML_BYTES as MAX_HTML_BYTES } from '../../../src/channels/web/http/mcp-app-limits.js';

const MIME = 'text/html;profile=mcp-app';
const MAX_BLOB_CHARS = 4 * Math.ceil(MAX_HTML_BYTES / 3);
const CSP_KEYS = ['connectDomains', 'resourceDomains', 'frameDomains', 'baseUriDomains'] as const;
const PERMISSIONS = ['camera', 'microphone', 'geolocation', 'clipboardWrite'] as const;
type CspKey = (typeof CSP_KEYS)[number];
type Permission = (typeof PERMISSIONS)[number];

function object(value: unknown): Record<string, unknown> | undefined {
  return value !== null && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : undefined;
}

/** Parse a declared origin as data, never as an interpolated CSP fragment. */
function origin(value: unknown, key: CspKey): string {
  if (typeof value !== 'string' || value.length > 256 || !/^(https?|wss?):\/\/(?:\*\.)?[a-zA-Z0-9.-]+(?::[0-9]{1,5})?$/.test(value))
    throw Error('Invalid MCP App CSP origin');
  const parsed = new URL(value);
  if (!parsed.hostname || (parsed.protocol.startsWith('ws') && key !== 'connectDomains')) throw Error('Invalid MCP App CSP origin');
  return parsed.origin;
}

export type McpAppResource = Readonly<{
  html: string;
  origins: Readonly<Record<CspKey, readonly string[]>>;
  requestedPermissions: readonly Permission[];
  requestedDomain?: string;
  prefersBorder?: boolean;
}>;

/** Decode only the exact resource requested from the owning connection. This
 * validates the wire envelope, not the safety of HTML; it must still be sandboxed. */
export function readMcpAppResource(uri: string, value: unknown): McpAppResource {
  const contents = object(value)?.contents;
  if (!isMcpAppResourceUri(uri) || !Array.isArray(contents) || contents.length !== 1)
    throw Error('Expected one MCP App resource');
  const item = object(contents[0]);
  if (!item || item.uri !== uri || item.mimeType !== MIME) throw Error('MCP App resource identity or content type did not match');
  let html: string;
  if (typeof item.text === 'string' && item.blob === undefined) {
    html = item.text;
    if (html.length > MAX_HTML_BYTES || Buffer.byteLength(html) > MAX_HTML_BYTES) throw Error('MCP App resource is too large');
  } else if (typeof item.blob === 'string' && item.text === undefined) {
    if (item.blob.length > MAX_BLOB_CHARS) throw Error('MCP App resource is too large');
    const bytes = Buffer.from(item.blob, 'base64');
    if (bytes.length > MAX_HTML_BYTES) throw Error('MCP App resource is too large');
    if (bytes.toString('base64') !== item.blob) throw Error('MCP App resource must contain valid base64');
    try { html = new TextDecoder('utf-8', { fatal: true }).decode(bytes); }
    catch { throw Error('MCP App resource must contain UTF-8'); }
  } else throw Error('MCP App resource must contain text or base64 HTML');
  if (!html.trim()) throw Error('MCP App resource is empty');
  const ui = object(object(item._meta)?.ui);
  const csp = object(ui?.csp);
  if (ui?.csp !== undefined && !csp) throw Error('Invalid MCP App CSP declaration');
  const origins = {} as Record<CspKey, readonly string[]>;
  for (const key of CSP_KEYS) {
    const declared = csp?.[key];
    if (declared === undefined) { origins[key] = []; continue; }
    if (!Array.isArray(declared) || declared.length > 32) throw Error('Invalid MCP App CSP declaration');
    origins[key] = [...new Set(declared.map(value => origin(value, key)))];
  }
  const permissions = object(ui?.permissions);
  return { html, origins, requestedPermissions: PERMISSIONS.filter(key => object(permissions?.[key]) !== undefined),
    requestedDomain: typeof ui?.domain === 'string' && ui.domain.length <= 253 ? ui.domain : undefined,
    prefersBorder: typeof ui?.prefersBorder === 'boolean' ? ui.prefersBorder : undefined };
}
