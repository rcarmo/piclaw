import { cpSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { gzipSync } from "node:zlib";
import { COMPANION_MANIFEST, companionSha256, listCompanionFiles } from "../../runtime/src/runtime/compiled-companion.js";
import { WORKSPACE_BOOTSTRAP_ENTRIES } from "../../runtime/src/runtime/workspace-bootstrap-entries.js";

const repo = resolve(import.meta.dir, "../..");
const root = process.argv[2];
if (!root) throw Error("A new companion destination is required");
mkdirSync(root);
const copy = (from: string, to: string) => {
  const path = join(root, to);
  mkdirSync(dirname(path), { recursive: true });
  cpSync(join(repo, from), path, { recursive: true, verbatimSymlinks: true });
};
copy("runtime/web/static", "web");
copy("runtime/docs", "docs");
for (const name of ["codemirror.js", "codemirror.meta.json"]) {
  copy(`runtime/extensions/viewers/editor/vendor/${name}`, `editor/${name}`);
}
for (const entry of WORKSPACE_BOOTSTRAP_ENTRIES) copy(`skel/${entry}`, `skel/${entry}`);
const wasm = "node_modules/quickjs-wasi/quickjs.wasm";
if (!WebAssembly.validate(readFileSync(join(repo, wasm)))) throw Error("Invalid installed QuickJS WASM");
copy(wasm, "wasm/quickjs.wasm");
copy("node_modules/quickjs-wasi/LICENSE", "wasm/LICENSE");
for (const name of ["README.md", "Inter-OFL-1.1.txt", "resvg-MPL-2.0.txt"]) {
  copy(`runtime/src/utils/svg-fonts/${name}`, `notices/svg/${name}`);
}
copy("runtime/src/utils/raster-codec-notices", "notices/raster-codec");
for (const name of ["sharp-linux-x64", "sharp-libvips-linux-x64"]) {
  const from = `node_modules/@img/${name}`;
  const pkg = JSON.parse(readFileSync(join(repo, from, "package.json"), "utf8"));
  const native = name.startsWith("sharp-libvips") ? pkg.exports["./binary"]
    : `./lib/sharp-linux-x64-${pkg.version}.node`;
  if (!/^\.\/lib\/[\w.-]+\.(?:node|so(?:\.[\d.]+)?)$/.test(native)) throw Error(`Unexpected ${name} binding path`);
  copy(`${from}/${native}`, `native/${name}/${native}`);
  copy(`${from}/README.md`, `native/${name}/README.md`);
}
copy("node_modules/@img/sharp-linux-x64/LICENSE", "native/sharp-linux-x64/LICENSE");
for (const asset of ["web/classic/dist/app.bundle.js", "web/common/dist/login.bundle.js", "editor/codemirror.js"]) {
  const path = join(root, asset);
  writeFileSync(`${path}.gz`, gzipSync(readFileSync(path)));
}
const manifest = listCompanionFiles(root).map(path => ({ path, sha256: companionSha256(readFileSync(join(root, path))) }));
writeFileSync(join(root, COMPANION_MANIFEST), JSON.stringify(manifest) + "\n", { flag: "wx" });
