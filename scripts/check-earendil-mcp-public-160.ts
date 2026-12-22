#!/usr/bin/env bun
/** Bun-only compile admission of exact 1.6.0 public MCP seams. No runtime mocks or MCP connections. */
import { createHash } from "node:crypto";
import { mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { resolve, join } from "node:path";

export const MCP_VERSION = "1.6.0";
export const MCP_GIT_HEAD = "faac585884ae2c013a6b1400f3e9e77f10b34bac";
export const missingSeams = [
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
] as const;
const positive = `
import { createMcpExtension, createToolSearchExtension, createCodemodeExtension } from '@earendil-works/pi-coding-agent';
import type { McpExtensionOptions, McpTransportFactory, McpServerConfig, ToolLoadout, AgentSession, AgentSessionEvent, CreateAgentSessionOptions, CreateAgentSessionResult } from '@earendil-works/pi-coding-agent';
import { createAgentSession, SessionManager, ModelRuntime, SettingsManager, DefaultResourceLoader } from '@earendil-works/pi-coding-agent';
import { McpClient, StdioTransport, StreamableHttpTransport } from '@earendil-works/pi-mcp';
import * as oauth from '@earendil-works/pi-mcp/oauth';
const factory: McpTransportFactory=()=>new StdioTransport({command:'synthetic-not-executed'});
const config:McpServerConfig={type:'http',url:'https://example.invalid/mcp',enabled:false,exposure:'deferred',toolExposure:{read:'direct',write:'hidden'}};
const options:McpExtensionOptions={loadConfig:()=>({servers:[{name:'synthetic',config,source:'fixture'}],errors:[],autoEnableCodemode:false}),createTransport:factory,updateConfig:()=>{},startupWaitMs:0,openUrl:()=>{}};
void createMcpExtension(options);void createToolSearchExtension();void createCodemodeExtension({mode:'on',models:false});void StreamableHttpTransport;
void oauth.startAuthorization;void oauth.refreshAuthorization;void oauth.MemoryOAuthStateStore;
const client=new McpClient({name:'probe',version:'0'});void client.listTools;void client.listResources;void client.listResourceTemplates;void client.readResource;void client.callTool;void client.request;void client.close;
// The new seam must be reachable by its public type name with the exact readonly signature.
type Equal<A,B>=(<T>()=>T extends A?1:2) extends (<T>()=>T extends B?1:2)?true:false;
const promptGuidelinesSignature:Equal<ToolLoadout['getPromptGuidelines'],(name:string)=>readonly string[]>=true;
declare const loadout:ToolLoadout;const guidelines:readonly string[]=loadout.getPromptGuidelines('synthetic');void guidelines;void promptGuidelinesSignature;
// Compile only: no session, provider, credential or filesystem operations execute.
const sessionFactorySignature:Equal<typeof createAgentSession,(options?:CreateAgentSessionOptions)=>Promise<CreateAgentSessionResult>>=true;
const idleSignature:Equal<AgentSession['waitForIdle'],()=>Promise<void>>=true;
const disposeSignature:Equal<AgentSession['dispose'],()=>void>=true;
const settledEvent:Equal<Extract<AgentSessionEvent,{type:'agent_settled'}>,{type:'agent_settled';aborted:boolean}>=true;
declare const session:AgentSession;const unsubscribe:()=>void=session.subscribe(event=>{if(event.type==='agent_settled'){const aborted:boolean=event.aborted;void aborted;}});
void unsubscribe;void sessionFactorySignature;void idleSignature;void disposeSignature;void settledEvent;void SessionManager.inMemory;void ModelRuntime;void SettingsManager.inMemory;void DefaultResourceLoader;
`;
const negative = `
import type { McpExtensionOptions, McpServerConfig } from '@earendil-works/pi-coding-agent';
import { McpClient } from '@earendil-works/pi-mcp';
const lazy:McpExtensionOptions={lazy:true};
const status:McpExtensionOptions={statusObserver:()=>{}};
const resources:McpExtensionOptions={resourceFilter:()=>true};
const headless:McpExtensionOptions={authStart:async()=>({})};
const apps:McpExtensionOptions={appRenderer:()=>{}};
const deadline:McpExtensionOptions={absoluteDeadlineMs:1};
const credentials:McpExtensionOptions={credentials:{}};
const socket:McpServerConfig={type:'socket',socket:'/tmp/mcp.sock'};
const client=new McpClient({name:'probe',version:'0'});client.listPrompts();client.getPrompt('name');
void lazy;void status;void resources;void headless;void apps;void deadline;void credentials;void socket;
`;
const digest = (value: string | Buffer) => createHash("sha256").update(value).digest("hex");
export function matchNegativeDiagnostics(text: string) {
  const rows = [...text.matchAll(/error (TS\d+): ([^\n]+)/g)].map(match => ({ code: match[1]!, message: match[2]! }));
  if (rows.length !== missingSeams.length) throw new Error(`Expected exactly ${missingSeams.length} public seam diagnostics; got ${rows.length}.`);
  const used = new Set<number>();
  for (const expected of missingSeams) {
    const indexes = rows.flatMap((row, index) => row.code === expected.code && row.message.includes(expected.symbol) ? [index] : []);
    if (indexes.length !== 1 || used.has(indexes[0]!)) throw new Error(`Missing or ambiguous ${expected.code} for ${expected.symbol}.`);
    used.add(indexes[0]!);
  }
  return missingSeams.map(row => ({ ...row }));
}

function checkMcpPublic(repoRoot: string, version: string, referenceGitHead: string) {
  if (!process.versions.bun) throw new Error("Bun execution is required.");
  const root = resolve(repoRoot);
  const packages = ["pi-coding-agent", "pi-mcp", "pi-codemode"].map(name => {
    const file = join(root, "node_modules/@earendil-works", name, "package.json");
    const pkg = JSON.parse(readFileSync(file, "utf8"));
    if (pkg.version !== version) throw new Error(`Exact ${version} required for ${name}.`);
    return { name: pkg.name as string, version: pkg.version as string };
  });
  const scratch = mkdtempSync(join(tmpdir(), "mcp-api-120-"));
  try {
    symlinkSync(join(root, "node_modules"), join(scratch, "node_modules"), process.platform === "win32" ? "junction" : "dir");
    const compile = (name: string, source: string) => {
      writeFileSync(join(scratch, name + ".ts"), source);
      writeFileSync(join(scratch, name + ".json"), JSON.stringify({ compilerOptions: { target: "ES2024", module: "NodeNext", moduleResolution: "NodeNext", strict: true, noEmit: true, skipLibCheck: true }, files: [name + ".ts"] }));
      const child = Bun.spawnSync([process.execPath, join(root, "node_modules/typescript/bin/tsc"), "--pretty", "false", "-p", join(scratch, name + ".json")], { cwd: scratch, env: { PATH: process.env.PATH, HOME: scratch }, stdout: "pipe", stderr: "pipe", timeout: 30000 });
      if (child.signalCode) throw new Error(`Compiler did not settle normally: ${name}.`);
      return { exit: child.exitCode, text: child.stdout.toString() + child.stderr.toString() };
    };
    const supported = compile("positive", positive);
    if (supported.exit !== 0) throw new Error(`Public MCP positive compile failed: ${supported.text}`);
    const unsupported = compile("negative", negative);
    if (unsupported.exit !== 1 && unsupported.exit !== 2) throw new Error(`Negative compile must exit with diagnostics, got ${unsupported.exit}: ${unsupported.text}`);
    const diagnostics = matchNegativeDiagnostics(unsupported.text);
    return { version, referenceGitHead, archiveIntegrity: "not_remeasured_by_compile_probe", runtime: `Bun ${Bun.version}`, packages, positive: "pass", negative: diagnostics,
      positiveSourceSha256: digest(positive), negativeSourceSha256: digest(negative),
      scope: "public_type_contract_only", lifecycle: "separate_real_session_fixture", nativeParity: "not_qualified", productionActivation: false };
  } finally { rmSync(scratch, { recursive: true, force: true }); }
}
export function checkMcpPublic160(repoRoot = resolve(import.meta.dir, "..")) {
  return checkMcpPublic(repoRoot, MCP_VERSION, MCP_GIT_HEAD);
}
export function checkMcpPublic161(repoRoot = resolve(import.meta.dir, "..")) {
  return checkMcpPublic(repoRoot, "1.6.1", "ef4a1cfcca62b77ad3558337ff3e1c7f6beeadfe");
}
export function checkMcpPublic170(repoRoot = resolve(import.meta.dir, "..")) {
  return checkMcpPublic(repoRoot, "1.7.0", "fb0fe823539f6d04850f6e34748c01f01f212e1f");
}
export function checkMcpPublic180(repoRoot = resolve(import.meta.dir, "..")) {
  return checkMcpPublic(repoRoot, "1.8.0", "867444aa64f64a5dd69efe74a620530fa5fd37ea");
}
export function checkMcpPublic190(repoRoot = resolve(import.meta.dir, "..")) {
  return checkMcpPublic(repoRoot, "1.9.0", "1a6ac0bd5f435e21e35f1f9314ac24765664820d");
}
export function checkMcpPublic191(repoRoot = resolve(import.meta.dir, "..")) {
  return checkMcpPublic(repoRoot, "1.9.1", "85d8aa1104042064da11f68c1f77cbd931dbb769");
}
export function checkMcpPublic1100(repoRoot = resolve(import.meta.dir, "..")) {
  return checkMcpPublic(repoRoot, "1.10.0", "23b38e60d3506a7fefc2b31db65e680f4d7a8350");
}
export function checkMcpPublic1110(repoRoot = resolve(import.meta.dir, "..")) {
  return checkMcpPublic(repoRoot, "1.11.0", "968e93846beaa5c881d32ed95dd8b7be072e323f");
}
if (import.meta.main) {
  const check = process.argv.includes('--release=1.11.0') ? checkMcpPublic1110 : process.argv.includes('--release=1.10.0') ? checkMcpPublic1100 : process.argv.includes('--release=1.9.1') ? checkMcpPublic191 : process.argv.includes('--release=1.9.0') ? checkMcpPublic190 : process.argv.includes('--release=1.8.0') ? checkMcpPublic180 : process.argv.includes('--release=1.7.0') ? checkMcpPublic170 : process.argv.includes('--release=1.6.1') ? checkMcpPublic161 : checkMcpPublic160;
  console.log(JSON.stringify(check(), null, 2));
}
