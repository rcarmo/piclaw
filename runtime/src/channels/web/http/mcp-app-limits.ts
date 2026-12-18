// Bound the decoded HTML at both the MCP resource and sandbox boundaries.
// A 2 MiB limit also leaves room for base64 and the RPC envelope within the
// existing 4 MiB stdio message limit.
export const MAX_MCP_APP_HTML_BYTES = 2 * 1024 * 1024;
