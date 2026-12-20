#!/usr/bin/env bash
# Build once, then run with only the executable and system runtime libraries.
set -euo pipefail
repo=$(cd -- "$(dirname -- "$0")/../.." && pwd -P)
[[ $# == 1 && $1 == /* && ! -e $1 && ! -L $1 && $(id -u) != 0 && $(uname -sm) == 'Linux x86_64' ]] || exit 2
out=$(realpath -m -- "$1")
[[ $out != "$repo" && $out != "$repo/"* ]] || exit 2
bun=$(command -v bun)
[[ $("$bun" --version) == "$(cat "$repo/BUN_VERSION")" ]] || exit 2
mkdir -m 700 -- "$out"
scratch=$(mktemp -d -- "${out}.XXXXXX")
trap 'rm -rf -- "$scratch"' EXIT
src=$scratch/src
root=$scratch/root
mkdir -p "$src" "$root/lib/x86_64-linux-gnu" "$root/lib64" "$root/output" "$out/notices"

fetch() { curl --fail --silent --show-error --location --max-time 60 "$1" -o "$2"; }
check256() { printf '%s  %s\n' "$1" "$2" | sha256sum --strict -c -; }
fetch https://registry.npmjs.org/@resvg/resvg-wasm/-/resvg-wasm-2.6.2.tgz "$scratch/resvg.tgz"
printf '%s  %s\n' 16a00b98723c0f8a3a964fcb4560e7870f79cf978ef9e01ae8e463560d3d61147b06470cea83c753dbb20b482d406e6fa452ef829794e3ecc4033d87f003c737 "$scratch/resvg.tgz" | sha512sum --strict -c -
tar -xOzf "$scratch/resvg.tgz" package/index.mjs > "$src/resvg.mjs"
tar -xOzf "$scratch/resvg.tgz" package/index_bg.wasm > "$src/resvg.wasm"
fetch https://raw.githubusercontent.com/yisibl/resvg-js/v2.6.2/LICENSE "$out/notices/resvg-MPL-2.0.txt"
check256 4b89d4518bd135ab4ee154a7bce722246b57a98c3d7efc1a09409898160c2bd1 "$out/notices/resvg-MPL-2.0.txt"
fetch https://github.com/rsms/inter/releases/download/v4.1/Inter-4.1.zip "$scratch/Inter-4.1.zip"
check256 9883fdd4a49d4fb66bd8177ba6625ef9a64aa45899767dde3d36aa425756b11e "$scratch/Inter-4.1.zip"
for weight in Regular Bold; do unzip -p "$scratch/Inter-4.1.zip" "extras/ttf/Inter-$weight.ttf" > "$src/Inter-$weight.ttf"; done
unzip -p "$scratch/Inter-4.1.zip" LICENSE.txt > "$out/notices/Inter-OFL-1.1.txt"
check256 40d692fce188e4471e2b3cba937be967878f631ad3ebbbdcd587687c7ebe0c82 "$src/Inter-Regular.ttf"
check256 288316099b1e0a47a4716d159098005eef7c0066921f34e3200393dbdb01947f "$src/Inter-Bold.ttf"
check256 262481e844521b326f5ecd053e59b98c8b2da78c8ee1bdbb6e8174305e54935a "$out/notices/Inter-OFL-1.1.txt"
(cd "$src"; sha256sum resvg.mjs resvg.wasm Inter-*.ttf; stat -c '%s %n' resvg.mjs resvg.wasm Inter-*.ttf) > "$out/assets.txt"
cp "$repo/scripts/qualification/compiled-core-resvg-entry.ts" "$src/entry.ts"
(
  cd "$src"
  "$bun" build --compile --aot --compile-executable-path="$bun" --target=bun-linux-x64-baseline --format=esm \
    --metafile="$out/graph.json" --outfile="$root/resvg-probe" entry.ts
)
jq -e '(.inputs | keys | sort) == ["Inter-Bold.ttf", "Inter-Regular.ttf", "entry.ts", "resvg.mjs", "resvg.wasm"]
  and ([.inputs[].imports[]? | select(.external)] | all(.original == "node:assert/strict"))' "$out/graph.json" >/dev/null
sha256sum "$root/resvg-probe" > "$out/executable.sha256"
stat -c '%s' "$root/resvg-probe" > "$out/executable.bytes"
{
  git -C "$repo" rev-parse HEAD
  "$bun" --version
  getconf GNU_LIBC_VERSION
  awk -F ': +' '/model name/ {print $2; exit}' /proc/cpuinfo
} > "$out/environment.txt"
cp /lib64/ld-linux-x86-64.so.2 "$root/lib64/"
for lib in libc.so.6 libpthread.so.0 libdl.so.2 libm.so.6 libstdc++.so.6 libgcc_s.so.1 libresolv.so.2; do
  cp "/lib/x86_64-linux-gnu/$lib" "$root/lib/x86_64-linux-gnu/"
done
# All three runs start afresh, with no npm packages, system fonts or loose assets.
for repeat in 1 2 3; do
  timeout 30s sudo -n unshare --net --pid --fork --kill-child -- env -i PATH=/usr/sbin:/usr/bin:/bin \
    chroot --userspec="$(id -u):$(id -g)" --groups="$(id -g)" "$root" /resvg-probe /output | tee -a "$out/samples.ndjson"
  (cd "$root/output"; sha256sum -- *.png) > "$out/output-$repeat.sha256"
done
cmp "$out/output-1.sha256" "$out/output-2.sha256"
cmp "$out/output-1.sha256" "$out/output-3.sha256"
/usr/bin/python3 "$repo/scripts/qualification/compiled-core-resvg-verify.py" "$root/output" "$src" | tee "$out/verified.txt"
cp -r "$root/output" "$out/png"
