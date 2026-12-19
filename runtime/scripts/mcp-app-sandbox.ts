import { parseMcpAppOrigins } from '../src/channels/web/http/mcp-app-origins.js';
import { createProxiedMcpAppSandboxHandler } from '../src/channels/web/http/mcp-app-sandbox.js';

// Standalone cookie-free service. The TLS reverse proxy preserves Host and
// must not mount Classic routes on this hostname. No workspace or credentials.
const args = process.argv.slice(2);
const allowLocalDynamicCode = args.at(-1) === '--allow-local-dynamic-code';
if (allowLocalDynamicCode) args.pop();
const policyFlag = args.indexOf('--csp-policy');
const policyPath = policyFlag < 0 ? undefined : args.splice(policyFlag, 2)[1];
if (policyFlag >= 0 && (!policyPath || !policyPath.startsWith('/')))
  throw Error('MCP App CSP policy must be an operator-owned absolute JSON path');
const policyFile = policyPath ? Bun.file(policyPath) : undefined;
if (policyFile && (!(await policyFile.exists()) || policyFile.size > 32 * 1024))
  throw Error('MCP App CSP policy is missing or too large');
const approvedDomains: unknown = await policyFile?.json();
const [hostOrigin, sandboxOrigin, localPort = '8791'] = args;
if (!hostOrigin || !sandboxOrigin || args.length > 3)
  throw Error('Usage: bun run mcp-app-sandbox.ts <Classic origin> <sandbox origin> [loopback port] [--csp-policy /absolute/path.json] [--allow-local-dynamic-code]');
const port = Number(localPort);
if (!Number.isInteger(port) || port < 1024 || port > 65535) throw Error('Choose a loopback port between 1024 and 65535');
const origins = parseMcpAppOrigins(hostOrigin, sandboxOrigin);
const server = Bun.serve({ hostname: '127.0.0.1', port, fetch: createProxiedMcpAppSandboxHandler({ ...origins, allowLocalDynamicCode, approvedDomains }) });
process.stdout.write(`MCP App sandbox listening on ${server.hostname}:${server.port}\n`);
