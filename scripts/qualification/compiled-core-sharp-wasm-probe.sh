#!/usr/bin/env bash
# First-operation gate and paired benchmarks. No package scripts, host profile or production files.
set -euo pipefail
repo=$(cd -- "$(dirname -- "$0")/../.." && pwd -P)
[[ $# == 1 && $1 == /* && ! -e $1 && ! -L $1 && $(id -u) != 0 && $(uname -sm) == 'Linux x86_64' ]] || exit 2
out=$(realpath -m -- "$1")
[[ $out != "$repo" && $out != "$repo/"* ]] || exit 2
bun=$(command -v bun)
node=$(command -v node)
[[ $("$bun" --version) == "$(cat "$repo/BUN_VERSION")" && $("$node" --version) == v22.14.0 ]]
ulimit -c 0
mkdir -m 700 -- "$out"
scratch=$(mktemp -d -- "${out}.XXXXXX")
trap 'rm -rf -- "$scratch"' EXIT
mkdir -p "$scratch/common/node_modules"
uid=$(id -u); gid=$(id -g)

package() {
  local name=$1 version=$2 root=$3 expected actual base=${1##*/}
  # The repository lock has a single top-level entry for each requested package.
  expected=$(awk -v prefix="    \"$name\": [\"$name@$version\"," 'index($0,prefix)==1 { if(match($0,/sha512-[A-Za-z0-9+\/=]+/)) print substr($0,RSTART,RLENGTH); exit }' "$repo/bun.lock")
  [[ $expected == sha512-* ]]
  curl -fsSL --max-time 40 "https://registry.npmjs.org/$name/-/$base-$version.tgz" -o "$scratch/pkg.tgz"
  actual="sha512-$(openssl dgst -sha512 -binary "$scratch/pkg.tgz" | openssl base64 -A)"
  [[ $actual == "$expected" ]] || { echo "Integrity mismatch for $name@$version" >&2; return 1; }
  printf '%s\t%s\t%s\n' "$name" "$version" "$actual" >> "$out/packages.tsv"
  mkdir -p "$root/node_modules/$name"
  tar -xzf "$scratch/pkg.tgz" --strip-components=1 --no-same-owner --no-same-permissions -C "$root/node_modules/$name"
}
copy_runtime() {
  local bin=$1 name=$2 root=$3 path
  install -D -m 755 "$bin" "$root/bin/$name"
  ldd "$bin" | awk '$2 == "=>" && $3 ~ /^\// {print $3}; $1 ~ /^\// {print $1}' > "$scratch/$name.libs"
  while IFS= read -r path; do install -D -m 755 "$path" "$root$path"; done < "$scratch/$name.libs"
}

common=$scratch/common
cp "$repo/scripts/qualification/compiled-core-sharp-wasm-probe.cjs" "$common/probe.cjs"
printf '%s\n' '<svg xmlns="http://www.w3.org/2000/svg" width="80" height="50"><rect width="80" height="50" fill="navy"/><circle cx="30" cy="24" r="14" fill="orange"/></svg>' > "$common/fixture.svg"
sha256sum "$common/fixture.svg" | awk '{print $1 "  fixture.svg"}' > "$out/fixture.sha256"
for spec in 'sharp 0.35.5' '@img/colour 1.1.0' 'detect-libc 2.1.2' 'semver 7.8.6'; do
  read -r name version <<< "$spec"
  package "$name" "$version" "$common"
done
native=$scratch/native; wasm=$scratch/wasm
cp -a "$common" "$native"; cp -a "$common" "$wasm"
package @img/sharp-linux-x64 0.35.5 "$native"
package @img/sharp-libvips-linux-x64 1.3.4 "$native"
package @img/sharp-wasm32 0.35.5 "$wasm"
package @emnapi/runtime 1.11.3 "$wasm"
package tslib 2.8.1 "$wasm"
[[ -z $(find "$wasm" -type f \( -name '*.node' -o -name 'libvips*.so*' \) -print -quit) ]]
(cd "$wasm"; sha256sum node_modules/@img/sharp-wasm32/lib/*.wasm) > "$out/wasm.sha256"
(cd "$native"; find node_modules/@img -type f \( -name '*.node' -o -name 'libvips*.so*' \) -exec sha256sum {} +) > "$out/native.sha256"
copy_runtime "$bun" bun "$native"
# The dlopen()ed native Sharp/libvips libraries do not appear in Bun's link map.
# Copy their system dependencies; package-local libraries are already staged.
for binding in "$native/node_modules/@img/sharp-linux-x64/lib/"*.node "$native/node_modules/@img/sharp-libvips-linux-x64/lib/"*.so.*; do
  ldd "$binding" | awk '$2 == "=>" && $3 ~ /^\// {print $3}; $1 ~ /^\// {print $1}' > "$scratch/native-dependencies.txt"
  while IFS= read -r path; do
    if [[ $path != "$native/"* ]]; then install -D -m 755 "$path" "$native$path"; fi
  done < "$scratch/native-dependencies.txt"
done
copy_runtime "$bun" bun "$wasm"
copy_runtime "$node" node "$wasm"
mkdir "$native/output" "$wasm/output"
{
  git -C "$repo" rev-parse HEAD
  uname -sm
  getconf GNU_LIBC_VERSION
  "$bun" --version
  "$node" --version
} > "$out/environment.txt"

printf 'runtime\tbackend\toperation\texit\tloaded\tcompleted\n' > "$out/result.tsv"
controls=0
no_go=0
for pair in 'bun native' 'node wasm' 'bun wasm'; do
  read -r runtime backend <<< "$pair"
  root=$scratch/$backend
  for op in metadata resize; do
    log=$out/$runtime-$backend-$op.log
    rc=0
    timeout --signal=TERM --kill-after=2s 18s sudo -n unshare --net --pid --fork --kill-child -- \
      env -i PATH=/usr/sbin:/usr/bin:/bin chroot --userspec="$uid:$gid" --groups="$gid" "$root" \
      "/bin/$runtime" /probe.cjs "$backend" "$op" > "$log" 2>&1 || rc=$?
    cat "$log"
    loaded=false; completed=false
    if jq -Rse --arg runtime "$runtime" --arg backend "$backend" --arg op "$op" 'split("\n")|map(fromjson?)|any(.stage=="loaded" and .runtime==$runtime and .backend==$backend and .operation==$op)' "$log" >/dev/null; then loaded=true; fi
    if [[ $rc == 0 ]] && jq -Rse --arg backend "$backend" --arg op "$op" 'split("\n")|map(fromjson?)|any(.stage=="complete" and .backend==$backend and .operation==$op)' "$log" >/dev/null; then completed=true; fi
    printf '%s\t%s\t%s\t%d\t%s\t%s\n' "$runtime" "$backend" "$op" "$rc" "$loaded" "$completed" | tee -a "$out/result.tsv"
    if [[ $completed == true && $loaded == true ]]; then
      if [[ $op == resize ]]; then mv "$root/output/resize.png" "$out/$runtime-$backend-resize.png"; fi
    elif [[ $runtime == bun && $backend == wasm && $loaded == true && $rc == 124 ]]; then
      no_go=1
    else
      controls=1
    fi
  done
done
(( controls == 0 )) || { echo 'A control or fixture failed; do not infer WASM compatibility' >&2; exit 1; }
if (( no_go )); then
  echo 'NO-GO: stock WASM first-operation timeout on pinned Bun; keep native Sharp.' | tee "$out/decision.txt"
else
  echo 'PRELIMINARY PASS: stock WASM first operations completed; compiled and feature parity remain unqualified.' | tee "$out/decision.txt"
fi

# Bench in fresh processes, on this runner, with the same bytes and request concurrency.
if (( no_go )); then exit 1; fi
for root in "$native" "$wasm"; do
  cp "$repo/scripts/qualification/compiled-core-sharp-benchmark.cjs" "$root/benchmark.cjs"
done
bench() {
  local backend=$1; shift
  timeout --signal=TERM --kill-after=2s 40s sudo -n unshare --net --pid --fork --kill-child -- \
    env -i PATH=/usr/sbin:/usr/bin:/bin chroot --userspec="$uid:$gid" --groups="$gid" "$scratch/$backend" \
    /bin/bun /benchmark.cjs "$backend" "$@"
}
bench native prepare
for ext in jpg png; do
  cp "$native/output/input.$ext" "$native/input.$ext"
  cp "$native/input.$ext" "$wasm/input.$ext"
done
(cd "$native"; sha256sum fixture.svg input.jpg input.png) > "$out/benchmark-fixtures.sha256"
for repetition in 1 2 3; do
  order=(native wasm)
  if (( repetition % 2 == 0 )); then order=(wasm native); fi
  for operation in metadata avatar preview attachment; do
    for concurrency in 1 4; do
      for backend in "${order[@]}"; do
        bench "$backend" "$operation" "$concurrency" "$repetition" | tee -a "$out/benchmark.ndjson"
      done
    done
  done
done
jq -se 'length == 48 and (group_by([.operation, .concurrency, .backend]) | length == 16 and all(length == 3 and map(.repetition) == [1,2,3]))' "$out/benchmark.ndjson" >/dev/null
{ lscpu | awk '/^Model name:/ {print}'; nproc; } >> "$out/environment.txt"
