export const MCP_APP_HTML_MIME = 'text/html;profile=mcp-app';
const MAX_APP_URI_CHARS = 2048;

function record(value: unknown): Record<string, unknown> | undefined {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
    ? value as Record<string, unknown> : undefined;
}

/** A resource key on the declaring MCP server, never a URL to fetch directly.
 * Preserve the exact string: normalisation can select a different resource. */
export function isMcpAppResourceUri(value: unknown): value is string {
  if (typeof value !== 'string' || value.length > MAX_APP_URI_CHARS || !value.startsWith('ui://') || /[\s\u0000-\u001f\u007f\\]/u.test(value)) return false;
  try {
    const uri = new URL(value);
    return !!uri.hostname && !uri.username && !uri.password;
  } catch { return false; }
}

/** Parse UI metadata independently of the resource's validity. An invalid URI
 * must not make an explicitly app-only tool available to the model. */
export function readMcpAppDeclaration(metadata: unknown) {
  const ui = record(record(metadata)?.ui);
  const visibility = ui?.visibility;
  const valid = Array.isArray(visibility) && visibility.every(value => value === 'model' || value === 'app');
  const uri = ui?.resourceUri;
  return {
    model: visibility === undefined || valid && visibility.includes('model'),
    app: visibility === undefined || valid && visibility.includes('app'),
    resourceUri: isMcpAppResourceUri(uri) ? uri : undefined,
  };
}
