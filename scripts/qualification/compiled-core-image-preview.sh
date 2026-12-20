#!/usr/bin/env bash
# Linux x64; no system interpreter, Sharp or source tree in the AOT probe's root.
set -euo pipefail
repo=$(cd -- "$(dirname -- "$0")/../.." && pwd -P)
cd "$repo"
[[ $# == 1 && $1 == /* && ! -e $1 && ! -L $1 && $(id -u) != 0 && $(uname -sm) == 'Linux x86_64' ]] || exit 2
out=$(realpath -m -- "$1")
[[ $out != "$repo" && $out != "$repo/"* ]] || exit 2
bun=$(command -v bun)
[[ $("$bun" --version) == "$(cat BUN_VERSION)" ]] || exit 2
mkdir -m 700 -- "$out"
scratch=$(mktemp -d -- "${out}.XXXXXX")
trap 'rm -rf -- "$scratch"' EXIT
root="$scratch/root"
mkdir -p "$root/lib/x86_64-linux-gnu" "$root/lib64" "$root/output"
launcher=("$bun" runtime/scripts/local-test-priority.ts -- "$bun" scripts/qualification/compiled-core-image-preview.ts)
"${launcher[@]}" prepare "$root/input"
cp /lib64/ld-linux-x86-64.so.2 "$root/lib64/"
for lib in libc.so.6 libpthread.so.0 libdl.so.2 libm.so.6 libstdc++.so.6 libgcc_s.so.1 libresolv.so.2; do
  cp "/lib/x86_64-linux-gnu/$lib" "$root/lib/x86_64-linux-gnu/"
done
"$bun" build --compile --aot --compile-executable-path="$bun" --target=bun-linux-x64-baseline --format=esm \
  --metafile="$out/graph.json" --outfile="$root/preview" scripts/qualification/compiled-core-image-preview-entry.ts
jq -e '
  (.inputs | keys | any(endswith("runtime/src/utils/bun-image-preview.ts")))
  and (.inputs | keys | all(test("(^|/)node_modules/|sharp|libvips"; "i") | not))
  and ([.inputs[].imports[]? | select(.external)] | all(.path == "path" and .original == "node:path"))
' "$out/graph.json" >/dev/null || { echo 'Unexpected external dependency or missing preview encoder in the AOT graph' >&2; exit 1; }
sha256sum "$root/preview" | cut -d' ' -f1 > "$out/executable.sha256"
# The packaged executable only sees the seven system libs, input corpus and
# writable result directory. The network namespace has no external interfaces.
timeout 30s sudo -n unshare --net -- env -i PATH=/usr/sbin:/usr/bin:/bin \
  chroot --userspec="$(id -u):$(id -g)" --groups="$(id -g)" "$root" /preview /input /output | tee "$out/aot.txt"
"${launcher[@]}" verify "$root/input" "$root/output" | tee "$out/decoded.txt"
"${launcher[@]}" measure "$root/input" | tee "$out/samples.ndjson"
cp "$root/input/performance.json" "$out/"
sha256sum "$root/input/"*.{jpg,png,webp,svg} | sed -E 's#  .*/#  #' > "$out/corpus.sha256"
