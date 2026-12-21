import { readFileSync } from "node:fs";
import { resolve } from "node:path";

const supportedTargets = new Set([
  "bun-linux-x64",
  "bun-linux-x64-baseline",
  "bun-linux-arm64",
  "bun-darwin-arm64",
  "bun-windows-x64",
]);
const [out, bun, target = "bun-linux-x64", mode = "jit", ...extra] = process.argv.slice(2);
if (!out || !bun || extra.length || (mode !== "jit" && mode !== "aot") || !supportedTargets.has(target)) {
  throw Error("Expected the output directory, pinned Bun executable, supported Bun target and mode (jit or aot)");
}
const repo = resolve(import.meta.dir, "../..");
process.chdir(repo);
const identity = JSON.stringify(JSON.parse(readFileSync(resolve(out, "identity.json"), "utf8")));
const entrypoints = [
  "runtime/src/index.ts",
  "runtime/src/db/sqlite-checkpoint-worker.ts",
  "runtime/src/channels/web/agent/gpu-metrics-worker.ts",
  "runtime/durable-engine/src/mcp/codemode-worker.ts",
  "runtime/durable-engine/src/sqlite-entry-reader-worker.ts",
  "runtime/src/utils/svg-raster-worker.ts",
  "runtime/src/utils/raster-codec-worker.ts",
];
// Installed add-on code remains behind the verified loader.
const aotOptions = mode === "aot" ? { aot: true, aotAllowCodeFromDisk: true } : {};
const executable = target === "bun-windows-x64" ? "piclaw.exe" : "piclaw";
const build: Bun.BuildConfig = {
  entrypoints,
  format: "esm",
  ...(mode === "jit" ? { bytecode: true } : {}),
  naming: { entry: "[name].[ext]" },
  metafile: true,
  define: { __PICLAW_COMPILED_IDENTITY__: identity },
  compile: {
    ...aotOptions,
    target: target as Bun.Build.CompileTarget,
    outfile: resolve(out, executable),
    executablePath: bun,
    autoloadDotenv: false,
    autoloadBunfig: false,
  },
};
const result = await Bun.build(build);
if (!result.success || !result.metafile) throw Error("Compiled Core build failed");
if (Object.keys(result.metafile.inputs).some(path => /(?:^|\/)sharp(?:\/|$)|@img\/sharp|libvips/i.test(path))) {
  throw Error("Unexpected Sharp or libvips input in compiled Core");
}
await Bun.write(resolve(out, "build.json"), JSON.stringify(result.metafile));
const quote = (arg: string) => `'${arg.replaceAll("'", "'\\''")}'`;
await Bun.write(resolve(out, "build-command.txt"), `${[process.execPath, "--no-env-file", "scripts/qualification/compiled-core-build.ts", out, bun, target, mode].map(quote).join(" ")}\n`);
