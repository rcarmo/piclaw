import { readFileSync } from "node:fs";
import { resolve } from "node:path";

const supportedTargets = new Set(["bun-linux-x64", "bun-linux-x64-baseline", "bun-linux-arm64", "bun-darwin-arm64", "bun-windows-x64"]);
const [out, bun, target = "bun-linux-x64", ...extra] = process.argv.slice(2);
if (!out || !bun || extra.length || !supportedTargets.has(target)) {
  throw Error("Expected the output directory, pinned Bun executable and supported Bun target");
}
const repo = resolve(import.meta.dir, "../..");
process.chdir(repo);
const executable = target === "bun-windows-x64" ? "imgcat.exe" : "imgcat";
const build: Bun.BuildConfig = {
  entrypoints: ["runtime/scripts/imgcat.ts"],
  format: "esm",
  naming: { entry: "[name].[ext]" },
  metafile: true,
  define: { __PICLAW_VERSION__: JSON.stringify(JSON.parse(readFileSync(resolve(repo, "package.json"), "utf8")).version) },
  compile: {
    aot: true,
    aotAllowCodeFromDisk: true,
    target: target as Bun.Build.CompileTarget,
    outfile: resolve(out, executable),
    executablePath: bun,
    autoloadDotenv: false,
    autoloadBunfig: false,
  },
};
const result = await Bun.build(build);
if (!result.success || !result.metafile) throw Error("AOT imgcat build failed");
if (Object.keys(result.metafile.inputs).some(path => /(?:^|\/)sharp(?:\/|$)|@img\/sharp|libvips/i.test(path))) {
  throw Error("Unexpected Sharp or libvips input in AOT imgcat");
}
await Bun.write(resolve(out, "imgcat-build.json"), JSON.stringify(result.metafile));
