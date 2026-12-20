#!/usr/bin/env bash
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
curl --fail --silent --show-error --location --max-time 60 \
  https://registry.npmjs.org/@imagemagick/magick-wasm/-/magick-wasm-0.0.47.tgz -o "$scratch/magick.tgz"
printf '%s  %s\n' 45a16ccaa44dc76a3a45f2c455d60ba23f476c41b7bced1ba198d0a153c1be4e0ef2b40f8d7cde879e2db4b0d6f117d38fd58662c86d09c72cd03fa484fb1819 "$scratch/magick.tgz" | sha512sum --strict -c -
tar -xOzf "$scratch/magick.tgz" package/dist/index.js > "$src/magick.mjs"
tar -xOzf "$scratch/magick.tgz" package/dist/x86/magick.wasm > "$src/magick.wasm"
for name in LICENSE NOTICE; do tar -xOzf "$scratch/magick.tgz" "package/$name" > "$out/notices/$name"; done
(cd "$src"; sha256sum magick.mjs magick.wasm; stat -c '%s %n' magick.mjs magick.wasm) > "$out/assets.txt"
cp "$repo/scripts/qualification/compiled-core-magick-entry.ts" "$src/entry.ts"
cp "$repo/qualification/native/delegate-image-fixtures.ts" "$src/"
(cd "$src"; "$bun" build --compile --aot --compile-executable-path="$bun" --target=bun-linux-x64-baseline --format=esm \
    --metafile="$out/graph.json" --outfile="$root/magick-probe" entry.ts)
sha256sum "$root/magick-probe" > "$out/executable.sha256"
stat -c '%s' "$root/magick-probe" > "$out/executable.bytes"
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
timeout 30s sudo -n unshare --net --pid --fork --kill-child -- env -i PATH=/usr/sbin:/usr/bin:/bin \
  chroot --userspec="$(id -u):$(id -g)" --groups="$(id -g)" "$root" /magick-probe | tee "$out/result.json"
cp -r "$root/output" "$out/images"
/usr/bin/python3 - "$out/images" <<'PY' | tee "$out/decoded.txt"
from pathlib import Path
from sys import argv
from PIL import Image
root = Path(argv[1])
for name in ('still.png', 'still.jpeg', 'still.webp', 'still.tiff', 'still.gif', 'animated.gif', 'animated.webp', 'composite.png'):
    path = root / name
    if not path.exists():
        print(f'{name}: missing')
        continue
    with Image.open(path) as image:
        pixels = []
        for frame in range(image.n_frames):
            image.seek(frame)
            pixels.append(image.convert('RGB').getpixel((0, 0)))
        print(f'{name}: {image.format} {image.size} frames={image.n_frames} pixels={pixels}')
PY
