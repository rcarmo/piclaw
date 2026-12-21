import { createHash } from "node:crypto";
import { copyFileSync, existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { basename, join, resolve } from "node:path";
import { spawnSync } from "node:child_process";
import { tmpdir } from "node:os";
import { listCompanionFiles } from "../../runtime/src/runtime/compiled-companion.js";
import { downloadBunReleaseBinary } from "./build-portable-artifact.js";
import { prepareCoreAddons } from "./prepare-core-addons.js";

const repo = resolve(import.meta.dir, "../..");
type Target = "linux-x64" | "linux-x64-baseline" | "linux-arm64" | "macos-arm64" | "windows-x64";
const targets: Record<Target, { bun: string; platform: string; arch: string; archive: "tar.gz" | "zip"; executable: string }> = {
  "linux-x64": { bun: "linux-x64", platform: "linux", arch: "x64", archive: "tar.gz", executable: "piclaw" },
  "linux-x64-baseline": { bun: "linux-x64-baseline", platform: "linux", arch: "x64", archive: "tar.gz", executable: "piclaw" },
  "linux-arm64": { bun: "linux-arm64", platform: "linux", arch: "arm64", archive: "tar.gz", executable: "piclaw" },
  "macos-arm64": { bun: "darwin-arm64", platform: "macos", arch: "arm64", archive: "tar.gz", executable: "piclaw" },
  "windows-x64": { bun: "windows-x64", platform: "windows", arch: "x64", archive: "zip", executable: "piclaw.exe" },
};

function run(command: string, args: string[], cwd = repo) {
  const result = spawnSync(command, args, { cwd, stdio: "inherit", shell: false });
  if (result.error) throw result.error;
  if (result.status !== 0) throw Error(`${command} exited ${result.status}`);
}
function hostTarget(): Target {
  if (process.platform === "linux" && process.arch === "x64") return "linux-x64";
  if (process.platform === "linux" && process.arch === "arm64") return "linux-arm64";
  if (process.platform === "darwin" && process.arch === "arm64") return "macos-arm64";
  if (process.platform === "win32" && process.arch === "x64") return "windows-x64";
  throw Error(`Unsupported build host ${process.platform}/${process.arch}`);
}
function digest(path: string) {
  return createHash("sha256").update(readFileSync(path)).digest("hex");
}
function packageSums(root: string) {
  return listCompanionFiles(root).map(path => `${digest(join(root, path))}  ${path}\n`).join("");
}
function archiveZip(root: string, bundle: string, destination: string) {
  const ps = "Compress-Archive -Path \"" + join(root, bundle).replaceAll("'", "''") + "\" -DestinationPath \"" + destination.replaceAll("'", "''") + "\" -Force";
  run("powershell.exe", ["-NoLogo", "-NoProfile", "-NonInteractive", "-Command", ps]);
}

export function parseAotOptions(argv = process.argv.slice(2)) {
  let target: Target | undefined;
  let outputDir = join(repo, "artifacts", "release");
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === "--target") target = argv[++i] as Target;
    else if (arg.startsWith("--target=")) target = arg.slice(9) as Target;
    else if (arg === "--output-dir") outputDir = resolve(argv[++i]);
    else if (arg.startsWith("--output-dir=")) outputDir = resolve(arg.slice(13));
    else throw Error(`Unknown option: ${arg}`);
  }
  target ??= hostTarget();
  if (!(target in targets)) throw Error(`Unsupported AOT target: ${target}`);
  return { target, outputDir };
}

export async function buildAotArtifact(options = parseAotOptions()) {
  const spec = targets[options.target];
  const version = JSON.parse(readFileSync(join(repo, "package.json"), "utf8")).version;
  const name = `piclaw-${version}-${options.target}-aot`;
  mkdirSync(options.outputDir, { recursive: true });
  const work = join(process.env.RUNNER_TEMP ?? tmpdir(), `piclaw-aot-${process.pid}-${options.target}`);
  const build = join(work, "build");
  const bundle = join(work, name);
  if (existsSync(work)) rmSync(work, { recursive: true, force: true });
  mkdirSync(build, { recursive: true });
  mkdirSync(join(bundle, "bin"), { recursive: true });
  const coreAddons = join(work, "core-addons");
  await prepareCoreAddons({
    outputDir: coreAddons,
    install: cwd => run(process.execPath, ["install", "--production", "--frozen-lockfile", "--omit=peer", "--ignore-scripts"], cwd),
  });
  const companion = Bun.spawnSync([process.execPath, "--no-env-file", "scripts/qualification/compiled-core-companion.ts", join(build, "piclaw-assets")], {
    cwd: repo, env: { ...process.env, PICLAW_CORE_ADDON_SEED: coreAddons }, stdout: "inherit", stderr: "inherit", stdin: "ignore",
  });
  if (!companion.success) throw Error("Cannot build the AOT companion");
  const identity = Bun.spawnSync([process.execPath, "--no-env-file", "scripts/qualification/compiled-core-identity.ts", join(build, "piclaw-assets", "manifest.json")], {
    cwd: repo, stdout: "pipe", stderr: "inherit", stdin: "ignore",
  });
  if (!identity.success) throw Error("Cannot verify the AOT Core identity");
  writeFileSync(join(build, "identity.json"), identity.stdout);
  // Download the exact release target even on a native runner. This prevents a
  // baseline setup executable from accidentally producing the AVX artifact.
  const compileBun = downloadBunReleaseBinary(spec.bun, work);
  run(process.execPath, ["--no-env-file", "scripts/qualification/compiled-core-build.ts", build, compileBun, `bun-${spec.bun}`, "aot"]);
  renameSync(join(build, spec.executable), join(bundle, "bin", spec.executable));
  renameSync(join(build, "piclaw-assets"), join(bundle, "bin", "piclaw-assets"));
  copyFileSync(join(repo, "LICENSE"), join(bundle, "LICENSE"));
  copyFileSync(join(repo, "docs/development/compiled-package.md"), join(bundle, "README.md"));
  if (spec.platform === "windows") copyFileSync(join(repo, "scripts/release/install-aot-windows.ps1"), join(bundle, "install.ps1"));
  else copyFileSync(join(repo, "scripts/release/install-aot-unix.sh"), join(bundle, "install.sh"));
  const { sdkVersion, companionSha256 } = JSON.parse(readFileSync(join(build, "identity.json"), "utf8"));
  writeFileSync(join(bundle, "RELEASE"), `${name}\n`);
  writeFileSync(join(bundle, "VERSION"), `${version}\n`);
  writeFileSync(join(bundle, "MANIFEST.json"), JSON.stringify({
    name, version, target: options.target, platform: spec.platform, arch: spec.arch,
    variant: "aot", compilation: "aot", bunTarget: spec.bun, sdkVersion, companionSha256,
    launchers: [`bin/${spec.executable}`], externals: ["pi", "imgcat", "dip", "workspace Bun"],
  }, null, 2) + "\n");
  writeFileSync(join(bundle, "SHA256SUMS"), packageSums(bundle));
  const file = `${name}.${spec.archive}`;
  const archive = join(options.outputDir, file);
  rmSync(archive, { force: true });
  if (spec.archive === "zip") archiveZip(work, name, archive);
  else run("tar", ["-czf", archive, "-C", work, name]);
  writeFileSync(`${archive}.sha256`, `${digest(archive)}  ${basename(archive)}\n`);
  console.log(JSON.stringify({ artifact: archive, target: options.target, version, compilation: "aot", bytes: Bun.file(archive).size }, null, 2));
  rmSync(work, { recursive: true, force: true });
}

if (import.meta.main) await buildAotArtifact();
