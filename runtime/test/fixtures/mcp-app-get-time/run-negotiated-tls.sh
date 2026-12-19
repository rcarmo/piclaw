#!/usr/bin/env bash
set -euo pipefail
here=$(cd -- "$(dirname -- "$0")" && pwd)
root=$(git -C "$here" rev-parse --show-toplevel)
[[ $(hostname -s) != smith && $root != /workspace/piclaw ]]
candidate=${2:?supply the exact candidate commit as the second argument}
[[ $(git -C "$root" rev-parse HEAD) == "$candidate" ]]
# ci-full rebuilds assets in place. The source files must still match HEAD.
git -C "$root" diff --quiet HEAD -- runtime/src runtime/web/src runtime/durable-engine/src runtime/test package.json bun.lock
! git -C "$root" ls-files --others --exclude-standard -- runtime/src runtime/web/src runtime/durable-engine/src runtime/test | grep -q .
bun_bin=$(realpath -- "$(command -v bun)")
[[ $("$bun_bin" --version) == $(cat "$root/BUN_VERSION") ]]
engine=${1:?choose chromium or webkit}
[[ $engine == chromium || $engine == webkit ]]
browsers=$(realpath -- "${PLAYWRIGHT_BROWSERS_PATH:?use the checkout’s exact browser cache}")
[[ -d $browsers && -r $root/node_modules/playwright/index.mjs ]]
git -C "$root" show -s --format='Candidate %H tree %T'
sha256sum "$root/runtime/web/static/classic/index.html" "$root/runtime/web/static/classic/dist/app.bundle.js"
sudo -n unshare --net --mount --propagation private bash -c '
 set -euo pipefail
 [[ $(readlink /proc/self/ns/mnt) != $(readlink /proc/1/ns/mnt) && $(readlink /proc/self/ns/net) != $(readlink /proc/1/ns/net) ]]
 uid=$1 gid=$2 fixture_dir=$3 engine=$4 checkout=$5 browsers=$6 bun=$7
 ip link set lo up
 mount -t tmpfs -o size=256m,nr_inodes=20000,mode=1777,nodev,nosuid mcp-app-fixture /tmp
 printf "127.0.0.1 localhost classic.preview.test unpaired.preview.test apps.isolated.test\n::1 localhost\n" > /tmp/fixture-hosts
 mount --bind /tmp/fixture-hosts /etc/hosts
 openssl req -x509 -newkey rsa:2048 -sha256 -nodes -days 1 -subj /CN=classic.preview.test -addext "subjectAltName=DNS:classic.preview.test,DNS:apps.isolated.test,DNS:unpaired.preview.test" -keyout /tmp/fixture.key -out /tmp/fixture.crt >/dev/null 2>&1
 chown "$uid:$gid" /tmp/fixture.key
 fixture=$(mktemp -d /tmp/piclaw-mcp-apps.XXXXXX)
 chown "$uid:$gid" "$fixture"
 /usr/bin/setpriv --reuid="$uid" --regid="$gid" --init-groups mkdir -p "$fixture"/{workspace/.piclaw,home,profile,store,data,sandbox-home,xdg-config,xdg-cache,xdg-data}
 /usr/bin/setpriv --reuid="$uid" --regid="$gid" --init-groups env -i HOME="$fixture/home" PATH=/usr/local/bin:/usr/bin:/bin TMPDIR=/tmp TZ=UTC \
   MCP_APP_FIXTURE="$fixture" PICLAW_WORKSPACE="$fixture/workspace" PICLAW_RUNTIME_ROOT="$checkout/runtime" PICLAW_WEB_STATIC_DIR="$checkout/runtime/web/static" PICLAW_QUALIFIED_CHECKOUT="$checkout" \
   PICLAW_PI_AGENT_DIR="$fixture/profile" PI_CODING_AGENT_DIR="$fixture/profile" PICLAW_STORE="$fixture/store" PICLAW_DATA="$fixture/data" \
   XDG_CONFIG_HOME="$fixture/xdg-config" XDG_CACHE_HOME="$fixture/xdg-cache" XDG_DATA_HOME="$fixture/xdg-data" \
   PICLAW_TRUST_PROXY=1 PICLAW_WEB_HOST=127.0.0.1 PICLAW_WEB_PORT=35124 TEST_ENGINE="$engine" \
   PLAYWRIGHT_BROWSERS_PATH="$browsers" \
   timeout 75s "$bun" "$fixture_dir/negotiated-tls-host.ts"
' bash "$(id -u)" "$(id -g)" "$here" "$engine" "$root" "$browsers" "$bun_bin"
