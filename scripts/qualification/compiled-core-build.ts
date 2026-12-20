import { readFileSync, realpathSync } from "node:fs";
import { resolve } from "node:path";
import { listCompanionFiles } from "../../runtime/src/runtime/compiled-companion.js";

const [out, bun, target = 'bun-linux-x64', mode = 'jit', ...extra] = process.argv.slice(2);
if (!out || !bun || extra.length || (mode !== 'jit' && mode !== 'aot') || (target !== 'bun-linux-x64' && target !== 'bun-linux-x64-baseline')) {
  throw Error('Expected the output directory, pinned Bun executable and optional Linux x64 compile target and mode (jit or aot)');
}
const repo = resolve(import.meta.dir, "../..");
process.chdir(repo);
const identity = JSON.stringify(JSON.parse(readFileSync(resolve(out, "identity.json"), "utf8")));
const files = listCompanionFiles(resolve(out, "piclaw-assets"));
const binding = files.filter(path => /^native\/sharp-linux-x64\/lib\/sharp-linux-x64-[\d.]+\.node$/.test(path));
if (binding.length !== 1) throw Error("Expected one Linux x64 Sharp binding in the companion");
const entrypoints = ["runtime/src/index.ts", "runtime/src/db/sqlite-checkpoint-worker.ts",
  "runtime/src/channels/web/agent/gpu-metrics-worker.ts", "runtime/durable-engine/src/mcp/codemode-worker.ts",
  "runtime/durable-engine/src/sqlite-entry-reader-worker.ts", "runtime/src/utils/svg-raster-worker.ts", "runtime/src/utils/raster-codec-worker.ts"];
const sharpLoader = realpathSync(resolve(repo, "node_modules/sharp/dist/sharp.mjs"));
const companionModule = resolve(repo, "runtime/src/runtime/compiled-companion.ts");
// Installed add-on code remains behind the existing verified loader.
const aotOptions = mode === 'aot' ? { aot: true, aotAllowCodeFromDisk: true } : {};
const build: Bun.BuildConfig = {
  entrypoints, format: "esm", ...(mode === 'jit' ? { bytecode: true } : {}), naming: { entry: "[name].[ext]" }, metafile: true,
  define: { __PICLAW_COMPILED_IDENTITY__: identity },
  compile: { ...aotOptions, target, outfile: resolve(out, "piclaw"), executablePath: bun,
    autoloadDotenv: false, autoloadBunfig: false },
  plugins: [{ name: "load verified Sharp binding", setup(builder) {
    builder.onLoad({ filter: /[/\\]sharp[/\\]dist[/\\]sharp\.mjs$/ }, ({ path }) => {
      if (realpathSync(path) !== sharpLoader) throw Error("Unexpected Sharp loader in the compiled graph");
      // Preserve the upstream JS pipeline. Only replace the platform package
      // search; its N-API module and libvips must be adjacent on disk.
      return { loader: "js", contents: `
import {createRequire} from "node:module";
import {compiledCompanionPath} from ${JSON.stringify(companionModule)};
const binding = createRequire(import.meta.url)(compiledCompanionPath(${JSON.stringify(binding[0])}));
if (!binding._isUsingX64V2()) throw Error("The compiled Sharp binding requires an x86-64-v2 CPU");
export default binding;
` };
    });
  } }],
};
const result = await Bun.build(build);
if (!result.success || !result.metafile) throw Error("Compiled Core build failed");
await Bun.write(resolve(out, "build.json"), JSON.stringify(result.metafile));
const quote = (arg: string) => `'${arg.replaceAll("'", "'\\''")}'`;
await Bun.write(resolve(out, "build-command.txt"), `${[process.execPath, "--no-env-file", "scripts/qualification/compiled-core-build.ts", out, bun, target, mode].map(quote).join(" ")}\n`);
