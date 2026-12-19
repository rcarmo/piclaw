import type { Resource, Tool } from '@earendil-works/pi-mcp';
import { readMcpAppDeclaration } from './app-declaration.ts';
import type { McpAppWireOperation } from './app-wire-grant.ts';

/** Select from a publication captured by the host for the app's own connection.
 * A caller must recheck that publication, the operation schema and user consent
 * before committing an effect. No lookup or network access happens here. */
export function selectMcpAppOperation(
  catalogue: { tools: readonly Tool[]; resources: readonly Resource[]; appResourceUri: string },
  operation: McpAppWireOperation,
): { method: 'tools/call'; tool: Tool } | { method: 'resources/read'; uri: string } | undefined {
  if (operation.method === 'tools/call') {
    let match: Tool | undefined;
    for (const tool of catalogue.tools) {
      if (tool.name !== operation.name) continue;
      // Reject ambiguity even if only one declaration is visible to the app.
      if (match) return;
      match = tool;
    }
    if (!match || !readMcpAppDeclaration(match._meta).app || match.execution?.taskSupport === 'required') return;
    return { method: operation.method, tool: match };
  }
  const { uri } = operation;
  // SEP-1865 allows servers to omit the App's own declared URI from resources/list.
  // Other URIs need an exact listing; neither templates nor schemes imply a grant.
  if (uri === catalogue.appResourceUri || catalogue.resources.some(resource => resource.uri === uri))
    return { method: operation.method, uri };
}
