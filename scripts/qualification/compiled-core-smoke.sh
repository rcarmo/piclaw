#!/usr/bin/env bash
# Linux x64 compile and startup qualification.
set -euo pipefail
export PATH=/usr/bin:/bin
repo=$(cd -- "$(dirname -- "$0")/../.." && pwd -P)

observe_workers() {
  local cwd=$1 owner=$2 store=$3 root="$1/root" watchdog i
  local -a fetch=(curl --noproxy '*' -fsS -m 5)
  local log="$cwd/server.log"
  for ((i=0;i<100;i++)); do
    if [[ $(sqlite3 -readonly -cmd '.timeout 500' "$store/messages.db" "SELECT count(*) FROM workspace_files WHERE path='notes/compiler-fixture.md';") == 1 ]]; then break; fi
    sleep .05
  done
  [[ $(sqlite3 -readonly -cmd '.timeout 500' "$store/messages.db" "SELECT count(*) FROM workspace_files WHERE path='notes/compiler-fixture.md';") == 1 ]] || return 1
  watchdog=$(jq -Rr 'fromjson? | select(.operation=="progress_watchdog_supervisor.start") | .pid' "$log")
  [[ $watchdog =~ ^[0-9]+$ && $watchdog != "$owner" ]] || return 1
  grep -Eq "^PPid:[[:space:]]+$owner$" "$root/proc/$watchdog/status" || return 1
  tr '\0' '\n' < "$root/proc/$watchdog/cmdline" | grep -Fx -- --internal-watchdog >/dev/null || return 1
  # Require the known sample from the test library, not the same unavailable
  # state that a worker import failure would return.
  for ((i=0;i<20;i++)); do
    "${fetch[@]}" http://127.0.0.1:18149/agent/system-metrics > "$cwd/system-metrics.json" || return 1
    if jq -e '.gpu_provider=="nvml-v1" and .vram_total_bytes==4096 and .vram_used_bytes==1024 and .vram_percent==25' "$cwd/system-metrics.json" >/dev/null; then break; fi
    sleep .05
  done
  (( i < 20 )) || return 1
  printf '%s\n' "$watchdog" > "$cwd/watchdog.pid"
}

set_run_base() {
  local cwd=$1 uid=$2 gid=$3
  run_base=(/usr/bin/env -i HOME=/fixture/home TMPDIR=/fixture/tmp PATH=/nonexistent
    PICLAW_WORKSPACE=/fixture/workspace PICLAW_STORE=/fixture/store PICLAW_DATA=/fixture/data
    PICLAW_PI_AGENT_DIR=/fixture/home/agent PI_CODING_AGENT_DIR=/fixture/home/agent PI_OFFLINE=1 OTEL_SDK_DISABLED=true
    /usr/sbin/chroot --userspec="$uid:$gid" --groups="$gid" "$cwd/root" /tool/setpriv --no-new-privs)
}

probe() {
  local mode=$1 cwd=$2 uid=$3 gid=$4 root="$2/root"
  shift 4
  local prove_workers=false
  if [[ ${1:-} == --prove-workers ]]; then prove_workers=true; shift; fi
  local -a run_base
  set_run_base "$cwd" "$uid" "$gid"
  local -a run=("${run_base[@]}" "$@")
  local version_exit=0 start_exit=0 http=000 asset=000 pid started deadline status owns_store=false
  /usr/bin/timeout 15s "${run[@]}" --version > "$cwd/version.log" 2>&1 || version_exit=$?
  started=$(date +%s%3N)
  /usr/bin/timeout --signal=TERM --kill-after=8s 55s "${run[@]}" \
    --workspace /fixture/workspace --host 127.0.0.1 --port 18149 > "$cwd/server.log" 2>&1 &
  pid=$!
  deadline=$((SECONDS + 45))
  while kill -0 "$pid" 2>/dev/null && (( SECONDS < deadline )); do
    if grep -Fq '"operation":"start.listen"' "$cwd/server.log"; then
      http=$(curl --noproxy '*' -sS -m 2 -o "$cwd/index.html" -w '%{http_code}' http://127.0.0.1:18149/ || true)
      asset=$(curl --noproxy '*' -sS -m 2 -o "$cwd/app.bundle.js" -w '%{http_code}' http://127.0.0.1:18149/static/classic/dist/app.bundle.js || true)
      local store="$root/fixture/workspace/.piclaw/store" owner=""
      owner=$(jq -er '.pid|select(type=="number" and .>=2)' "$store/runtime.lock" 2>/dev/null || true)
      if [[ $owner =~ ^[0-9]+$ && -s $store/messages.db ]]; then
        local fd
        for fd in "$root/proc/$owner/fd/"*; do
          if [[ $fd -ef $store/messages.db ]]; then owns_store=true; break; fi
        done
      fi
      break
    fi
    sleep .1
  done
  local elapsed=$(( $(date +%s%3N) - started ))
  local workers_ok=false assets_ok=false
  if [[ $prove_workers == true && $owns_store == true ]]; then
    if observe_workers "$cwd" "$owner" "$store"; then workers_ok=true; fi
    if observe_assets "$cwd"; then assets_ok=true; fi
  fi
  local startup_peak_rss_kib=null
  if [[ ${owner:-} =~ ^[0-9]+$ && -r $root/proc/$owner/status ]]; then
    local measured
    measured=$(awk '/^VmHWM:/ { print $2 }' "$root/proc/$owner/status")
    [[ $measured =~ ^[0-9]+$ ]] && startup_peak_rss_kib=$measured
  fi
  local timed_out=false
  if kill -0 "$pid" 2>/dev/null; then
    [[ $http != 000 ]] || timed_out=true
    kill -TERM "$pid" 2>/dev/null || true
  fi
  wait "$pid" || start_exit=$?
  if [[ -s $cwd/watchdog.pid && -e $root/proc/$(cat "$cwd/watchdog.pid") ]]; then workers_ok=false; fi
  if [[ $prove_workers == true ]]; then
    jq -n --argjson assets "$assets_ok" --argjson passed "$workers_ok" '{passed:$passed,workspaceIndex:$passed,gpuWorker:$passed,watchdogJoined:$passed,assets:$assets}' > "$cwd/workers.json"
  fi
  status=$(sed -n '1p' "$cwd/version.log")
  jq -n --arg variant "$mode" --arg version "$status" --arg http "$http" --arg asset "$asset" \
    --argjson versionExit "$version_exit" --argjson startExit "$start_exit" --argjson elapsedMs "$elapsed" \
    --argjson timedOut "$timed_out" --argjson ownsStore "$owns_store" --argjson peakRssKiB "$startup_peak_rss_kib" \
    '{variant:$variant, version:$version, versionExit:$versionExit, startExit:$startExit, http:$http, asset:$asset, elapsedMs:$elapsedMs, timedOut:$timedOut, ownsStore:$ownsStore, peakRssKiB:$peakRssKiB}' > "$cwd/result.json"
}

mount_companion() {
  local payload=$1 path="$2/piclaw-assets"
  mkdir -p "$path"
  mount --bind "$payload" "$path"
  mount -o remount,bind,ro "$path"
}

make_root() {
  local output=$1 uid=$2 gid=$3 root="$1/root"
  mkdir "$root"
  mount -t tmpfs -o size=512m,mode=755,nosuid,nodev tmpfs "$root"
  mkdir -p "$root"/{dev,etc,lib/x86_64-linux-gnu,lib64,proc,tool,fixture}
  # The host harness supplies only the OS libraries used by the pinned Bun ELF
  # and setpriv. No /home, /workspace, system binaries, or host /proc are bound.
  local lib
  for lib in libc.so.6 libpthread.so.0 libdl.so.2 libm.so.6 libcap-ng.so.0 libstdc++.so.6 libgcc_s.so.1 libresolv.so.2; do
    install -m 755 "/lib/x86_64-linux-gnu/$lib" "$root/lib/x86_64-linux-gnu/$lib"
  done
  install -m 755 /lib64/ld-linux-x86-64.so.2 "$root/lib64/"
  install -m 755 /usr/bin/setpriv "$root/tool/"
  for lib in null urandom; do
    touch "$root/dev/$lib"
    mount --bind "/dev/$lib" "$root/dev/$lib"
  done
  mount -t proc -o nosuid,nodev,noexec proc "$root/proc"
  printf '127.0.0.1 localhost\n' > "$root/etc/hosts"
  printf 'fixture:x:%s:%s:Fixture:/fixture/home:/nonexistent\n' "$uid" "$gid" > "$root/etc/passwd"
  install -d -o "$uid" -g "$gid" "$root/fixture/"{home,workspace,store,data,tmp}
  install -d -o "$uid" -g "$gid" "$root/fixture/workspace/notes" "$root/fixture/workspace/notes/memory"
  for lib in MEMORY.md current-state.md recent-context.md; do
    printf '# Disposable smoke profile\n' > "$root/fixture/workspace/notes/memory/$lib"
    chown "$uid:$gid" "$root/fixture/workspace/notes/memory/$lib"
  done
}

if [[ ${1:-} == --installed-namespace ]]; then
  [[ $(id -u) == 0 && $$ == 1 && $# == 7 && $3 =~ ^[1-9][0-9]*$ && $4 =~ ^[1-9][0-9]*$ ]] || exit 2
  [[ $(/usr/bin/ip -o link show | wc -l) == 1 ]] || exit 2
  /usr/bin/ip link set lo up
  source "$repo/scripts/qualification/compiled-core-installed-aot.sh"
  probe_installed_aot "$2" "$3" "$4" "$5" "$6" "$7"
  exit
fi

if [[ ${1:-} == --installed-aot ]]; then
  [[ $(id -u) != 0 && $(uname -sm) == 'Linux x86_64' && $# == 5 && $4 == /* && ! -e $4 && ! -L $4 ]] || exit 2
  bun=$(realpath -e -- "$2"); release=$(realpath -e -- "$3"); out=$(realpath -m -- "$4"); addons=$(realpath -e -- "$5")
  [[ $out != "$repo" && $out != "$repo/"* && $("$bun" --version) == "$(cat "$repo/BUN_VERSION")" ]] || exit 2
  jq -e '.platform == "linux" and .arch == "x64" and .compilation == "aot"' "$release/MANIFEST.json" >/dev/null
  (cd "$release" && sha256sum --strict --quiet -c SHA256SUMS)
  mkdir -m 700 -- "$out"
  /usr/bin/timeout --signal=TERM --kill-after=8s 120s sudo -n /usr/bin/unshare --mount --pid --fork --kill-child --net --propagation private /usr/bin/env -i PATH=/usr/bin:/bin \
    /bin/bash "$repo/scripts/qualification/compiled-core-smoke.sh" --installed-namespace "$out" "$(id -u)" "$(id -g)" "$bun" "$release" "$addons"
  exit
fi

if [[ ${1:-} == --namespace ]]; then
  [[ $(id -u) == 0 && $$ == 1 && $# == 6 && ( $6 == baseline || $6 == recovery || $6 == codex ) && $3 =~ ^[1-9][0-9]*$ && $4 =~ ^[1-9][0-9]*$ ]] || exit 2
  out=$2; uid=$3; gid=$4; bun=$5
  source "$repo/scripts/qualification/compiled-core-assets-probe.sh"
  source "$repo/scripts/qualification/compiled-core-addon-probe.sh"
  [[ $(/usr/bin/ip -o link show | wc -l) == 1 ]] || exit 2
  /usr/bin/ip link set lo up
  for mode in source compiled; do (
    cwd="$out/$mode"; root="$cwd/root"
    make_root "$cwd" "$uid" "$gid"
    if [[ $mode == source ]]; then
      /usr/bin/install -m 755 "$bun" "$root/tool/bun"
      /usr/bin/mkdir "$root/source"
      /usr/bin/mount --bind "$repo" "$root/source"
      /usr/bin/mount -o remount,bind,ro "$root/source"
      probe "$mode" "$cwd" "$uid" "$gid" /tool/bun --no-env-file /source/runtime/src/index.ts
    else
      mkdir -p "$root/tool/bin with spaces" "$root/fixture/workspace/.piclaw"
      /usr/bin/install -m 755 "$out/piclaw" "$root/tool/bin with spaces/piclaw"
      /usr/bin/install -m 644 "$out/libnvidia-ml.so.1" "$root/lib/x86_64-linux-gnu/"
      printf '%s\n' '{"domains":{"watchdog":{"enabled":true,"timeoutMs":300000,"externalMonitorEnabled":true},"identity":{"assistantAvatar":"/fixture/workspace/avatar.svg"}}}' > "$root/fixture/workspace/.piclaw/config.json"
      printf '%s\n' '<svg xmlns="http://www.w3.org/2000/svg" width="64" height="32"><rect width="64" height="32" fill="navy"/></svg>' > "$root/fixture/workspace/avatar.svg"
      printf '# Compiled worker fixture\nIndexed from a fresh workspace.\n' > "$root/fixture/workspace/notes/compiler-fixture.md"
      chown "$uid:$gid" "$root/fixture/workspace/.piclaw" "$root/fixture/workspace/.piclaw/config.json" "$root/fixture/workspace/notes/compiler-fixture.md"
      [[ ! -e $root/source && ! -e $root/tool/bun && ! -e $root/workspace && ! -e $root/usr && ! -e $root/node_modules ]]
      set_run_base "$cwd" "$uid" "$gid"
      probe_companion_refusal "$cwd" "/tool/bin with spaces/piclaw"
      mount_companion "$out/piclaw-assets" "$root/tool/bin with spaces"
      probe "$mode" "$cwd" "$uid" "$gid" --prove-workers "/tool/bin with spaces/piclaw"
      if jq -e '.http=="200" and .asset=="200" and .startExit==0' "$cwd/result.json" >/dev/null; then
        store="$root/fixture/workspace/.piclaw/store/messages.db"
        lock="$root/fixture/workspace/.piclaw/store/runtime.lock"
        state='SELECT id, owner_conversation_id, owner_task_id FROM conversations ORDER BY id; SELECT id, conversation_id, kind, status FROM tasks ORDER BY id; SELECT id, conversation_id, status FROM submissions ORDER BY id; SELECT id, owner_id, kind FROM documents ORDER BY id;'
        [[ -s $store && ! -e $lock ]]
        inode=$(stat -c '%d:%i' "$store")
        [[ $(sqlite3 -readonly "$store" 'SELECT count(*) FROM durable_schema;') -gt 0 ]]
        sqlite3 -readonly "$store" "$state" > "$cwd/before-reopen.tsv"
        # A returning workspace must not have a template recreated or overwritten.
        cmp -s "$out/piclaw-assets/skel/AGENTS.md" "$root/fixture/workspace/AGENTS.md"
        rm "$root/fixture/workspace/AGENTS.md"
        printf 'operator-owned\n' > "$root/fixture/workspace/.piclaw/README.md"
        mkdir "$cwd/reopen"
        # The second run uses the exact same root and database; only its logs differ.
        ln -s ../root "$cwd/reopen/root"
        probe "$mode" "$cwd/reopen" "$uid" "$gid" "/tool/bin with spaces/piclaw"
        rm "$cwd/reopen/root"
        [[ ! -e $root/fixture/workspace/AGENTS.md ]]
        probe_login "$cwd" "$uid" "$gid" "/tool/bin with spaces/piclaw"
        grep -Fxq 'operator-owned' "$root/fixture/workspace/.piclaw/README.md"
        [[ $(stat -c '%d:%i' "$store") == "$inode" && ! -e $lock ]]
        sqlite3 -readonly "$store" "$state" > "$cwd/after-reopen.tsv"
        cmp "$cwd/before-reopen.tsv" "$cwd/after-reopen.tsv"
        jq -n --arg inode "$inode" '{inode:$inode, unchangedNativeWork:true}' > "$cwd/reopen-store.json"
      fi
    fi
  ); done
  probe_compiled_addons "$out/addons" "$uid" "$gid"
  if [[ $6 == recovery ]]; then
    source "$repo/scripts/qualification/compiled-core-recovery.sh"
    probe_recovery "$out/recovery" "$uid" "$gid" "$bun"
  elif [[ $6 == codex ]]; then (
    cwd="$out/codex"; root="$cwd/root"
    make_root "$cwd" "$uid" "$gid"
    install -d -o "$uid" -g "$gid" "$root/fixture/home/agent"
    install -m 755 "$out/codex-wire" "$root/tool/codex-wire"
    /usr/bin/timeout 15s env -i HOME=/fixture/home TMPDIR=/fixture/tmp PATH=/nonexistent PI_OFFLINE=1 \
      /usr/sbin/chroot --userspec="$uid:$gid" --groups="$gid" "$root" /tool/setpriv --no-new-privs \
      /tool/codex-wire /fixture/home/agent > "$cwd/result.json" 2> "$cwd/probe.log"
  ); fi
  exit
fi

qualification=baseline
mode=jit
if [[ ${1:-} == --aot ]]; then mode=aot; shift; fi
case ${1:-} in
  --recovery-zfs) qualification=recovery; shift ;;
  --codex-wire) qualification=codex; shift ;;
esac
[[ $(id -u) != 0 && $(uname -sm) == 'Linux x86_64' && $# == 2 ]] || {
  echo 'Usage: compiled-core-smoke.sh [--aot] [--recovery-zfs|--codex-wire] /absolute/path/to/bun /absolute/path/to/new-output-directory' >&2; exit 2;
}
bun=$(realpath -e -- "$1")
[[ -f $bun && -x $bun && $2 == /* && ! -e $2 && ! -L $2 ]] || exit 2
out=$(realpath -m -- "$2")
[[ $out != "$repo" && $out != "$repo/"* ]] || exit 2
cd "$repo"
[[ $("$bun" --version) == "$(cat BUN_VERSION)" ]] || { echo 'Bun must match BUN_VERSION' >&2; exit 2; }
[[ -d node_modules && ! -e runtime/durable-engine/node_modules && -s runtime/web/static/classic/dist/app.bundle.js ]] || exit 2
# Compare both modes against the same checkout. Record candidate changes in the receipt.
mkdir -m 700 -- "$out"
mkdir -- "$out/source" "$out/compiled" "$out/tmp"
if [[ $qualification == recovery ]]; then
  [[ $(stat -fc '%T' "$out") == zfs ]] || { echo 'Recovery qualification requires a new output directory on ZFS' >&2; exit 2; }
  mkdir -- "$out/recovery"
elif [[ $qualification == codex ]]; then
  mkdir -- "$out/codex"
fi
# Stage read-only companion files; the SDK and server code stay in the executable.
"$bun" --no-env-file scripts/qualification/compiled-core-companion.ts "$out/piclaw-assets"
export TMPDIR="$out/tmp"
cc -std=c99 -Wall -Wextra -Werror -fPIC -shared -o "$out/libnvidia-ml.so.1" scripts/qualification/compiled-core-nvml-fixture.c
"$bun" --no-env-file scripts/qualification/compiled-core-identity.ts "$out/piclaw-assets/manifest.json" > "$out/identity.json"
identity=$(jq -ec . "$out/identity.json")
nice -n 10 "$bun" --no-env-file scripts/qualification/compiled-core-build.ts "$out" "$bun" bun-linux-x64-baseline "$mode" > "$out/build.log" 2>&1 || { tail -100 "$out/build.log" >&2; exit 1; }
nice -n 10 "$bun" --no-env-file build --compile --target=bun-linux-x64 --format=esm --bytecode \
  --define "__PICLAW_COMPILED_IDENTITY__=$identity" --no-compile-autoload-dotenv --no-compile-autoload-bunfig \
  --compile-executable-path="$bun" --outfile="$out/addon-probe" scripts/qualification/compiled-core-addon-probe.ts > "$out/addon-probe-build.log" 2>&1
if [[ $qualification == codex ]]; then
  nice -n 10 "$bun" --no-env-file build --compile --target=bun-linux-x64 --format=esm --bytecode \
    --define "__PICLAW_COMPILED_IDENTITY__=$identity" --no-compile-autoload-dotenv --no-compile-autoload-bunfig \
    --compile-executable-path="$bun" --outfile="$out/codex-wire" scripts/qualification/compiled-core-codex-wire.ts > "$out/codex/build.log" 2>&1
fi
/usr/bin/timeout --signal=TERM --kill-after=8s 170s sudo -n /usr/bin/unshare --mount --pid --fork --kill-child --net --propagation private /usr/bin/env -i PATH=/usr/bin:/bin \
  /bin/bash "$repo/scripts/qualification/compiled-core-smoke.sh" --namespace "$out" "$(id -u)" "$(id -g)" "$bun" "$qualification"
"$bun" --no-env-file scripts/qualification/compiled-core-inventory.ts "$out"
expected=$(jq -er .version package.json)
ready() {
  jq -e --arg v "$expected" '.version == $v and .versionExit == 0 and .http == "200" and .asset == "200" and .startExit == 0 and .ownsStore' "$out/$1/result.json" >/dev/null &&
    cmp -s "$out/piclaw-assets/web/classic/dist/app.bundle.js" "$out/$1/app.bundle.js"
}
if ! ready source; then
  echo "Source control failed; see $out/inventory.json" >&2
  exit 2
fi
if ! ready compiled || ! ready compiled/reopen || [[ ! -s $out/compiled/reopen-store.json ]]; then
  echo "Compiled version, startup or same-store reopen failed; see $out/inventory.json" >&2
  exit 1
fi
if ! jq -e '.passed and .assets' "$out/compiled/workers.json" >/dev/null; then
  echo "Compiled workers or assets failed; see $out/compiled/server.log and workers.json" >&2
  exit 1
fi
if ! jq -e '.none and .installed and .updated and .incompatibleRejected and .shadowRejected and .removed and .tool=="editable_table"' "$out/addons/result.json" >/dev/null; then
  echo "Compiled add-on lifecycle failed; see $out/addons" >&2
  exit 1
fi
if [[ $qualification == codex ]]; then
  jq -e '.explicitUtf8Sse and .websocketFallback and .compressionFallback' "$out/codex/result.json" >/dev/null
fi
printf 'Source and compiled startup passed; compiled SQLite reopened: %s\n' "$out/inventory.json"
