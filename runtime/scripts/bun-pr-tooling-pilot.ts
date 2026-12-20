import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { getActiveTestFilesystemIsolationRoot } from "./test-filesystem-isolation.js";

const root = resolve(import.meta.dir, "../..");
const config = "runtime/tsconfig.web-login.json";
const files = ["runtime/web/src/login.ts", "runtime/web/src/login-policy.ts", "runtime/web/src/login-safety.ts"];
const bun = process.execPath;
const lintFlags = ["lint", "--no-script", "--type-aware", "--rule", "typescript/no-floating-promises: error"];
const fmtFlags = ["fmt", "--no-script", "--check"];

function run(args: string[], cwd = root) {
  const start = performance.now();
  const child = Bun.spawnSync(args, { cwd, stdout: "pipe", stderr: "pipe" });
  const output = child.stdout.toString() + child.stderr.toString();
  return { code: child.exitCode, ms: Math.round(performance.now() - start), output };
}
function demand(result: ReturnType<typeof run>, ok: boolean, text?: RegExp) {
  if ((result.code === 0) !== ok || (text && !text.test(result.output))) {
    throw Error(`Unexpected tool result (exit ${result.code}):\n${result.output}`);
  }
}
function git(dir: string, ...args: string[]) {
  const result = run(["git", "-c", "user.name=CI fixture", "-c", "user.email=ci@example.invalid", ...args], dir);
  demand(result, true);
  return result.output.trim();
}
const cachePath = (dir: string, version: string) => join(dir, `bun-${version}.tsbuildinfo`);
const checker = (project: string, cache: string) => [bun, "check", "--no-script", "--threads=1", "--noEmit", "--no-pretty", "-i", "-p", project, "--tsBuildInfoFile", cache];
const compiler = (project: string) => [bun, join(root, "node_modules/typescript/bin/tsc"), "--noEmit", "--pretty", "false", "-p", project];
function diagnostics(text: string) {
  return [...new Set(text.match(/\bTS\d+\b/g) ?? [])].sort().join(",");
}
function fixtures(dir: string) {
  const fixture = join(dir, "fixture");
  mkdirSync(fixture);
  git(fixture, "init", "-q");
  const put = (path: string, value: string) => writeFileSync(join(fixture, path), value);
  const cfg = (strict: boolean) => JSON.stringify({ compilerOptions: { strict, noEmit: true, target: "es2022", module: "esnext", types: [] }, files: ["app.ts"] });
  put("tsconfig.json", cfg(true));
  put("app.ts", 'import { answer } from "./value";\nexport const result: number = answer;\n');
  put("value.ts", "export const answer = 1;\n");
  git(fixture, "add", ".");
  git(fixture, "commit", "-qm", "base");
  const base = git(fixture, "rev-parse", "HEAD");
  const changedLint = [...lintFlags, `--changed=${base}`, "app.ts"];
  const changedFormat = [...fmtFlags, `--changed=${base}`, "app.ts"];
  put("app.ts", "Promise.resolve(1);\nexport const value=1;\n");
  put("unrelated.ts", "debugger;\n");
  git(fixture, "add", ".");
  git(fixture, "commit", "-qm", "regressions");
  demand(run([bun, ...changedLint], fixture), false, /no-floating-promises/);
  demand(run([bun, ...changedFormat], fixture), false, /app\.ts/);
  put("app.ts", 'import { answer } from "./value";\nexport const result: number = answer + 1;\n');
  git(fixture, "add", "app.ts");
  git(fixture, "commit", "-qm", "fix selected path");
  demand(run([bun, ...changedLint], fixture), true);
  demand(run([bun, ...changedFormat], fixture), true);

  const cache = cachePath(dir, Bun.version);
  const type = () => run(checker("tsconfig.json", cache), fixture);
  demand(type(), true);
  demand(type(), true);
  put("value.ts", 'export const answer = "text";\n');
  const fromBun = type(), fromTsc = run(compiler("tsconfig.json"), fixture);
  demand(fromBun, false, /TS2322/);
  demand(fromTsc, false, /TS2322/);
  if (diagnostics(fromBun.output) !== diagnostics(fromTsc.output)) throw Error("Imported-file diagnostic parity failed");
  put("value.ts", "export const answer = 1;\n");
  put("app.ts", "export function method(value) { return value; }\n");
  demand(type(), false, /TS7006/);
  put("tsconfig.json", cfg(false));
  demand(type(), true);
  const otherVersion = cachePath(dir, `${Bun.version}-other-version`);
  if (cache === otherVersion) throw Error("Bun versions must not share build information");
  demand(run(checker("tsconfig.json", otherVersion), fixture), true);
  console.log("Fixture passed: explicit PR base, lint and format failures, scoped clean change, imported-file and tsconfig invalidation, versioned checker cache");
}

const base = Bun.argv[2];
if (!base || !/^[a-f0-9]{40}$/.test(base)) throw Error("Usage: run through test:local with the explicit 40-character PR base SHA");
git(root, "cat-file", "-e", `${base}^{commit}`);
const isolationRoot = getActiveTestFilesystemIsolationRoot();
if (!isolationRoot) throw Error("Use the isolated test launcher");
const temp = mkdtempSync(join(isolationRoot, "bun-pr-tooling-"));
try {
  fixtures(temp);
  const gitSelection = git(root, "diff", "--name-only", base, "--", ...files).split("\n").filter(Boolean);
  const oxlint = [bun, "x", "--no-install", "oxlint", "-c", ".oxlintrc.json"];
  const configuredRules = (result: ReturnType<typeof run>) => {
    demand(result, true);
    const config = JSON.parse(result.output) as { rules: Record<string, string | unknown[]> };
    return Object.keys(config.rules).filter(name => {
      const entry = config.rules[name];
      const level = Array.isArray(entry) ? entry[0] : entry;
      return level !== "allow" && level !== "off" && level !== 0;
    }).sort();
  };
  const bunRules = configuredRules(run([bun, ...lintFlags, `--tsconfig=${config}`, "--print-config", files[0]!]));
  const oxlintRules = configuredRules(run([...oxlint, "--print-config"]));
  const ruleCoverage = { bunConfigured: bunRules.length, oxlintConfigured: oxlintRules.length,
    bunOnlyConfigured: bunRules.filter(rule => !oxlintRules.includes(rule)), oxlintOnlyConfigured: oxlintRules.filter(rule => !bunRules.includes(rule)),
    explicitBunPilotRule: "typescript/no-floating-promises", note: "Configured rule names only; shared names do not prove semantic parity." };
  const results = {
    lint: run([bun, ...lintFlags, `--changed=${base}`, `--tsconfig=${config}`, ...files]),
    format: run([bun, ...fmtFlags, `--changed=${base}`, ...files]),
    bunLintAllPilotFiles: run([bun, ...lintFlags, `--tsconfig=${config}`, ...files]),
    oxlintAllPilotFiles: run([...oxlint, ...files]),
  };
  const typeRuns = Array.from({length: 3}, (_, i) => {
    const cache = cachePath(temp, `${Bun.version}-${i}`);
    const cold = run(checker(config, cache));
    const warm = run(checker(config, cache));
    const tsc = run(compiler(config));
    return { cold, warm, tsc, diagnosticCodesMatch: diagnostics(cold.output) === diagnostics(tsc.output) };
  });
  console.log(JSON.stringify({ base, bun: Bun.version, project: config, selection: gitSelection, advisory: true, ruleCoverage, results, typeRuns }, null, 2));
} finally { rmSync(temp, { recursive: true, force: true }); }
