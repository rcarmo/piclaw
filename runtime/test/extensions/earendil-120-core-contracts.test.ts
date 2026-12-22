import { expect, test } from "bun:test";
import { existsSync, readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { createMcpExtension, createToolSearchExtension, createCodemodeExtension, SessionManager } from "@earendil-works/pi-coding-agent";
import { getBuiltinImageModels } from "@earendil-works/pi-ai/providers/all";
import { mcpServerBaseProperties } from "@earendil-works/pi-mcp/config-schema";
import { checkMcpPublic1110, matchNegativeDiagnostics, missingSeams } from "../../../scripts/check-earendil-mcp-public-160.ts";
import historicalHarnessEvidence from "../../../docs/design/earendil-agent-harness-integration-adr/evidence/receipts/earendil-harness-compatibility-schema6.json";

const root = resolve(import.meta.dir, "../../..");
const pkg = JSON.parse(readFileSync(resolve(root, "package.json"), "utf8"));
const lock = readFileSync(resolve(root, "bun.lock"), "utf8");
const family = ["chord", "pi-agent-core", "pi-ai", "pi-codemode", "pi-coding-agent", "pi-durable", "pi-mcp", "pi-telemetry", "pi-tui"].map(name => "@earendil-works/" + name);

const closure = [...family, '@earendil-works/pi-schema']; // SDK-owned exact dependency, no redundant host override.
// Current target checks are unconditional; historical archive receipts remain immutable.
test("exact 1.11.0 root closure includes SDK schema and durable", () => {
  for (const name of ["chord", "pi-agent-core", "pi-ai", "pi-coding-agent"].map(name => "@earendil-works/" + name)) {
    expect(pkg.dependencies[name], name).toBe("1.11.0");
  }
  for (const name of family) expect(pkg.overrides[name], name).toBe("1.11.0");
  // Parse Bun's JSON-with-trailing-delimiters lock and inspect package values.
  const parsed = JSON.parse(lock.replace(/,\s*([}\]])/g, "$1"));
  const resolved = Object.values(parsed.packages).map((entry: any) => entry[0] as string).filter(id => id.startsWith("@earendil-works/") && !id.startsWith("@earendil-works/pi-images@"));
  expect(parsed.packages["@earendil-works/pi-images"][0]).toBe("@earendil-works/pi-images@0.1.1");
  expect(resolved.sort()).toEqual(closure.map(name => name + "@1.11.0").sort());
  for (const name of ["chord", "pi-agent-core", "pi-ai", "pi-coding-agent"].map(name => "@earendil-works/" + name)) {
    expect(parsed.workspaces[""].dependencies[name], name).toBe("1.11.0");
  }
  for (const name of closure) {
    const installed = JSON.parse(readFileSync(resolve(root, "node_modules", name, "package.json"), "utf8"));
    expect(installed.name).toBe(name);
    expect(installed.version, name).toBe("1.11.0");
  }
  expect(pkg.dependencies["@earendil-works/pi-durable"]).toBe("1.11.0");
  expect(existsSync(resolve(root, "runtime/durable-engine/node_modules/@earendil-works"))).toBe(false);
  const codingAgent = dirname(Bun.resolveSync("@earendil-works/pi-coding-agent", root));
  const minimatch = Bun.resolveSync("minimatch/package.json", codingAgent);
  expect(JSON.parse(readFileSync(minimatch, "utf8")).version).toBe("11.0.13");
});

test("1.11.0 CLI extension usage stays outside model context", () => {
  const session = SessionManager.inMemory();
  const usage = { input: 5, output: 2, cacheRead: 0, cacheWrite: 0, totalTokens: 7,
    cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 } };
  const entry = session.appendUsage("subagent", "fixture", "local", usage, "synthetic");
  expect(entry).toMatchObject({ type: "usage", kind: "subagent", usage });
  expect(session.getEntries()).toContainEqual(entry);
  expect(session.buildSessionContext().messages).toEqual([]);
});

test("1.11.0 exposes stateless MCP configuration and both OpenRouter image APIs", () => {
  const example = JSON.parse(readFileSync(resolve(root, "skel/.mcp.json.example"), "utf8"));
  expect(example.$schema).toBe("https://pi.dev/schemas/mcp.schema.json");
  expect(JSON.stringify(mcpServerBaseProperties.protocol)).toContain("2026-07-28");
  expect(getBuiltinImageModels("openrouter").map(model => model.api)).toEqual(expect.arrayContaining(["openrouter-chat-images", "openrouter-images"]));
});

test("1.11.0 native MCP composition excludes the retired session constructor and generic adapter", () => {
  expect(pkg.dependencies["pi-mcp-adapter"]).toBe("github:piclaw-bot/pi-mcp-adapter#dddfcf630508f42c169889c11dee94e69b746e7c");
  expect(existsSync(resolve(root, "runtime/src/agent-pool/session.ts"))).toBe(false);
  expect(existsSync(resolve(root, 'runtime/durable-engine/src/host-mcp.ts'))).toBe(false);
  expect(existsSync(resolve(root, 'runtime/durable-engine/src/application-optimizer-mcp.ts'))).toBe(false);
  const host = readFileSync(resolve(root, 'runtime/durable-engine/src/mcp/application.ts'), 'utf8');
  expect(host).toContain('createMcpRuntime');
  expect(host).not.toMatch(/pi-mcp-adapter|createAgentSession|AgentHarness|Pico3|TokenOptimizer/);
  const migration = readFileSync(resolve(root, 'runtime/durable-engine/src/mcp/legacy-config.ts'), 'utf8');
  expect(migration).toContain('Read-only, one-shot migration parser');
  expect(typeof createMcpExtension).toBe("function");
  expect(typeof createToolSearchExtension).toBe("function");
  expect(typeof createCodemodeExtension).toBe("function");
  expect(historicalHarnessEvidence.authority.currentRuntimeVersion).toBe("0.99.1"); // Frozen as-of evidence, not installed target.
  expect(historicalHarnessEvidence.authority.harnessActivation).toBe("latent_only");
  expect(historicalHarnessEvidence.experimentalPico3.productionImport).toBe(false);
  expect(historicalHarnessEvidence.experimentalPico3.productionActivation).toBe(false);
  expect(historicalHarnessEvidence.currentRuntime.productionImport).toBe(false);
  expect(historicalHarnessEvidence.currentRuntime.productionActivation).toBe(false);
});

test("1.11.0 public SDK, MCP and ToolLoadout.getPromptGuidelines types compile with all ten measured gaps retained", () => {
  const receipt = checkMcpPublic1110(root);
  const fresh = JSON.parse(readFileSync(resolve(root, "docs/design/earendil-agent-harness-integration-adr/evidence/receipts/earendil-1110-mcp-public.json"), "utf8"));
  expect(fresh.compile.runtime).toBe("Bun 1.5.0");
  expect(receipt).toEqual({ ...fresh.compile, runtime: `Bun ${Bun.version}` });
  expect(receipt).toMatchObject({ version: "1.11.0", referenceGitHead: "968e93846beaa5c881d32ed95dd8b7be072e323f", positive: "pass", scope: "public_type_contract_only", nativeParity: "not_qualified", productionActivation: false });
  expect(receipt.packages).toEqual(["pi-coding-agent", "pi-mcp", "pi-codemode"].map(name => ({ name: "@earendil-works/" + name, version: "1.11.0" })));
  expect(receipt.negative).toEqual([
    { symbol: "lazy", code: "TS2353", requirement: "MCP-08" },
    { symbol: "statusObserver", code: "TS2353", requirement: "MCP-12" },
    { symbol: "resourceFilter", code: "TS2353", requirement: "MCP-06" },
    { symbol: "authStart", code: "TS2353", requirement: "MCP-10" },
    { symbol: "appRenderer", code: "TS2353", requirement: "MCP-11" },
    { symbol: "absoluteDeadlineMs", code: "TS2353", requirement: "MCP-07" },
    { symbol: "McpOAuthCredentialStore", code: "TS2740", requirement: "MCP-03" },
    { symbol: "socket", code: "TS2322", requirement: "MCP-08" },
    { symbol: "listPrompts", code: "TS2339", requirement: "MCP-11" },
    { symbol: "getPrompt", code: "TS2339", requirement: "MCP-11" },
  ]);
  expect(receipt.positiveSourceSha256).toMatch(/^[0-9a-f]{64}$/);
  expect(receipt.negativeSourceSha256).toMatch(/^[0-9a-f]{64}$/);
}, 65_000);

test("1.11.0 diagnostic matching rejects missing, extra, changed and ambiguous gaps", () => {
  const lines = missingSeams.map(row => `error ${row.code}: ${row.symbol}`);
  expect(matchNegativeDiagnostics(lines.join("\n"))).toEqual(missingSeams);
  expect(() => matchNegativeDiagnostics(lines.slice(1).join("\n"))).toThrow("Expected exactly 10");
  expect(() => matchNegativeDiagnostics([...lines, "error TS9999: unrelated"].join("\n"))).toThrow("Expected exactly 10");
  expect(() => matchNegativeDiagnostics(["error TS2339: lazy", ...lines.slice(1)].join("\n"))).toThrow("Missing or ambiguous TS2353 for lazy");
  expect(() => matchNegativeDiagnostics([lines[0], lines[0], ...lines.slice(2)].join("\n"))).toThrow("Missing or ambiguous TS2353 for lazy");
});
