import { parse } from '@babel/parser';
import { createHash } from 'node:crypto';
import { readFileSync, statSync } from 'node:fs';
import { resolve } from 'node:path';

const repo = resolve(import.meta.dir, '../..');
const read = (file: string) => readFileSync(file, 'utf8');
const load = (file: string) => JSON.parse(read(file));
const sha256 = (file: string) => createHash('sha256').update(readFileSync(file)).digest('hex');

type Finding = { file: string; line: number; kind: string; operand?: string; inCompiledGraph: boolean };
type Ast = { type: string; start: number; end: number; loc: { start: { line: number } }; source?: Ast; argument?: Ast;
  value?: string; callee?: Ast; arguments?: Ast[]; meta?: { name: string }; property?: Ast; object?: Ast; name?: string; computed?: boolean };

function spelling(node?: Ast): string {
  if (node?.type === 'Identifier') return node.name ?? '';
  if (node?.type === 'MetaProperty') return `${node.meta?.name}.${node.property?.name}`;
  if (node?.type === 'MemberExpression' && !node.computed) return `${spelling(node.object)}.${spelling(node.property)}`;
  return '';
}

/** Report syntax, not a proof of runtime reachability or a proposed shipping list. */
export function inventorySource(file: string, text: string, inCompiledGraph: boolean): Finding[] {
  const ast = parse(text, { sourceType: 'unambiguous', sourceFilename: file,
    plugins: file.endsWith('.tsx') ? ['typescript', 'jsx'] : file.endsWith('.ts') ? ['typescript'] : [],
    createImportExpressions: true });
  const rows: Finding[] = [];
  const add = (node: Ast, kind: string, operand?: Ast) => rows.push({ file, line: node.loc.start.line, kind,
    ...(operand ? { operand: text.slice(operand.start, operand.end).slice(0, 240) } : {}), inCompiledGraph });
  function visit(value: unknown): void {
    if (Array.isArray(value)) { value.forEach(visit); return; }
    if (typeof value !== 'object' || value === null || !('type' in value)) return;
    const node = value as Ast;
    if (node.type === 'ImportExpression') add(node, node.source?.type === 'StringLiteral' ? 'literal-runtime-import' : 'computed-runtime-import', node.source);
    if (node.type === 'TSImportType') add(node, 'erased-type-import', node.argument ?? node.source);
    if (node.type === 'CallExpression' || node.type === 'NewExpression') {
      const callee = spelling(node.callee);
      if (['Bun.resolveSync', 'Bun.resolve', 'import.meta.resolve', 'require.resolve', 'createRequire'].includes(callee)) add(node, 'runtime-resolution', node.arguments?.[0]);
      if (['spawn', 'spawnSync', 'execFile', 'execFileSync', 'Bun.spawn', 'Bun.spawnSync', 'Bun.$'].includes(callee)) add(node, 'child-process', node.arguments?.[0]);
      if (callee === 'Worker') add(node, 'worker', node.arguments?.[0]);
      if (callee === 'URL' && spelling(node.arguments?.[1]) === 'import.meta.url') add(node, 'module-relative-url', node.arguments?.[0]);
    }
    if (node.type === 'MemberExpression' && ['import.meta.dir', 'import.meta.filename', 'import.meta.path'].includes(spelling(node))) add(node, 'module-relative-path', node);
    if (node.type === 'StringLiteral' && /(?:^|\/)(?:package\.json|[^/]+\.(?:wasm|node))$/.test(node.value ?? '')) add(node, 'metadata-or-native-asset', node);
    for (const [key, child] of Object.entries(node)) {
      if (!['loc', 'leadingComments', 'innerComments', 'trailingComments', 'extra'].includes(key)) visit(child);
    }
  }
  visit(ast.program);
  return rows;
}

function packageName(file: string): string {
  const parts = file.split('node_modules/').at(-1)!.split('/');
  return parts.slice(0, parts[0]?.startsWith('@') ? 2 : 1).join('/');
}

if (import.meta.main) {
  if (Bun.argv.length !== 3) throw Error('Expected the compiled-core smoke output directory');
  const out = resolve(Bun.argv[2]!);
  const git = (...args: string[]) => {
    const child = Bun.spawnSync(['git', ...args], { cwd: repo });
    if (child.exitCode !== 0) throw Error(child.stderr.toString());
    return child.stdout.toString().trim();
  };
  const metadata = load(resolve(out, 'build.json'));
  const buildIdentity = load(resolve(out, 'identity.json'));
  const outputs = Object.values(metadata.outputs) as { inputs: Record<string, { bytesInOutput: number }>; imports: unknown[] }[];
  const graph = new Set(outputs.flatMap(output => Object.keys(output.inputs)));
  const requiredInputs = [
    'runtime/durable-engine/src/default-application-runtime.ts',
    'runtime/src/db/sqlite-checkpoint-worker.ts',
    'runtime/durable-engine/src/sqlite-entry-reader-worker.ts',
    'runtime/src/channels/web/agent/gpu-metrics-worker.ts',
    'node_modules/@earendil-works/pi-durable/dist/harness/harness.js',
    'node_modules/@earendil-works/pi-ai/dist/api/openai-codex-json-bytes.js',
    'node_modules/@earendil-works/pi-ai/dist/lazy-oauth.js',
    'node_modules/@earendil-works/pi-ai/dist/auth/oauth/openai-codex.js',
  ];
  for (const file of requiredInputs) if (!graph.has(file)) throw Error(`Compiled graph omits ${file}`);
  const modules = new Map<string, number>();
  for (const file of graph) {
    if (!file.includes('node_modules/')) continue;
    const pkg = packageName(file);
    modules.set(pkg, (modules.get(pkg) ?? 0) + 1);
  }
  const files = git('ls-files', 'runtime/src', 'runtime/durable-engine/src').split('\n').filter(file => /\.(?:ts|tsx|js|mjs)$/.test(file));
  const sourceCandidates = files.flatMap(file => inventorySource(file, read(resolve(repo, file)), graph.has(file)));
  const installedAssetCandidates = [...new Bun.Glob('**/*.{wasm,node}').scanSync({ cwd: resolve(repo, 'node_modules'), dot: true })]
    .sort().map(path => {
      const file = `node_modules/${path}`;
      return { file, bytes: statSync(resolve(repo, file)).size, sha256: sha256(resolve(repo, file)), inCompiledGraph: graph.has(file) };
    });
  const binary = resolve(out, 'piclaw');
  const probe = (mode: string) => {
    const result = load(resolve(out, mode, 'result.json'));
    const log = read(resolve(out, mode, 'server.log')).trimEnd().split('\n');
    const fatal = log.flatMap(line => { try { return [JSON.parse(line)]; } catch { return []; } }).find(row => row.operation === 'piclaw.main' && row.level === 'error');
    return { ...result, ...(fatal ? { fatal: fatal.err?.message ?? fatal.message, cause: fatal.err?.cause?.message ?? null } : {}) };
  };
  await Bun.write(resolve(out, 'inventory.json'), JSON.stringify({
    schemaVersion: 1, revision: git('rev-parse', 'HEAD'), version: load(resolve(repo, 'package.json')).version,
    bun: Bun.version, platform: process.platform, arch: process.arch, lockSha256: sha256(resolve(repo, 'bun.lock')),
    candidateStatus: git('status', '--porcelain'), buildIdentity,
    build: { command: read(resolve(out, 'build-command.txt')).trim(), bytes: statSync(binary).size, sha256: sha256(binary),
      metafileInputs: Object.keys(metadata.inputs).length, outputInputs: graph.size, outputImports: outputs.flatMap(output => output.imports),
      includedPackages: Object.fromEntries([...modules].sort(([a], [b]) => a.localeCompare(b))),
      durableEntrypointIncluded: graph.has('runtime/durable-engine/src/default-application-runtime.ts') },
    isolation: { checkoutVisibleInSourceOnly: true, network: 'private loopback', uid: 'unprivileged',
      compiledFixture: ['libc.so.6', 'libpthread.so.0', 'libdl.so.2', 'libm.so.6', 'libcap-ng.so.0', 'libstdc++.so.6', 'libgcc_s.so.1', 'libresolv.so.2', 'ld-linux-x86-64.so.2', 'setpriv (harness only)', '/dev/null', '/dev/urandom', 'private /proc'] },
    companion: load(resolve(out, 'piclaw-assets/manifest.json')),
    boot: [probe('source'), probe('compiled')],
    workers: { ...load(resolve(out, 'compiled/workers.json')), nvmlFixtureSha256: sha256(resolve(out, 'libnvidia-ml.so.1')) },
    ...(await Bun.file(resolve(out, 'compiled/reopen-store.json')).exists() ? {
      reopen: { result: probe('compiled/reopen'), ...load(resolve(out, 'compiled/reopen-store.json')) },
    } : {}),
    routes: ['assets/routes.txt', 'login/routes.txt'].flatMap(file => (Bun.file(resolve(out, 'compiled', file)).size > 0) ? read(resolve(out, 'compiled', file)).trim().split('\n') : []),
    addons: load(resolve(out, 'addons/result.json')),
    ...(await Bun.file(resolve(out, 'recovery/result.json')).exists() ? {
      recovery: load(resolve(out, 'recovery/result.json')),
    } : {}),
    ...(await Bun.file(resolve(out, 'codex/result.json')).exists() ? {
      codexWire: { sha256: sha256(resolve(out, 'codex-wire')), ...load(resolve(out, 'codex/result.json')) },
    } : {}),
    // External flags on build inputs include erased imports and built-ins. Only
    // outputImports describes emitted import records, and it misses runtime lookups.
    sourceCandidates,
    // Installed or bundled assets are candidates; neither observation proves the server opens them.
    installedAssetCandidates,
  }, null, 2) + '\n');
}
