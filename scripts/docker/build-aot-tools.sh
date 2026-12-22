#!/usr/bin/env bash
set -euo pipefail
case "${TARGETARCH:?TARGETARCH is required}" in
  amd64) bun_target=bun-linux-x64-baseline; dip_arch=linux-x64;;
  arm64) bun_target=bun-linux-arm64; dip_arch=linux-arm64;;
  *) echo "Unsupported container architecture: $TARGETARCH" >&2; exit 1;;
esac
: "${DIP_VERSION:?DIP_VERSION is required}"
[[ $DIP_VERSION == 1.11.0 ]] || { echo "DIP_VERSION $DIP_VERSION has no pinned image checksums" >&2; exit 1; }
repo=${PICLAW_REPO:-/home/agent/piclaw}
out=${PICLAW_AOT_OUT:-/home/agent/piclaw-aot}
bun=${BUN:-$(command -v bun)}
mkdir -p "$out/bin" "$out/dip"
"$bun" --no-env-file "$repo/scripts/release/prepare-core-addons.ts"
trap '"$bun" --no-env-file "$repo/scripts/release/clean-core-addons.ts" >/dev/null 2>&1 || true' EXIT
PICLAW_CORE_ADDON_SEED="$repo/skel/.piclaw/core-addons/defaults" "$bun" --no-env-file "$repo/scripts/qualification/compiled-core-companion.ts" "$out/piclaw-assets"
"$bun" --no-env-file "$repo/scripts/qualification/compiled-core-identity.ts" "$out/piclaw-assets/manifest.json" > "$out/identity.json"
"$bun" --no-env-file "$repo/scripts/qualification/compiled-core-build.ts" "$out" "$bun" "$bun_target" aot
"$bun" --no-env-file "$repo/scripts/qualification/compiled-imgcat-build.ts" "$out" "$bun" "$bun_target"

asset="dip-$DIP_VERSION-$dip_arch.tar.gz"
archive="$out/dip/$asset"
curl -fsSL --fail "https://github.com/rcarmo/dip/releases/download/v$DIP_VERSION/$asset" -o "$archive"
case "$asset" in
  *linux-x64*) expected=ceca3cf158000516f32837a384b2f77b67ae1fc8e657602594d0e27fba0572cc;;
  *linux-arm64*) expected=6722d1d419b8eaa6e57a6d987847c5b9b3b425f2fb3a3fa1fc541daec7e82a17;;
esac
printf '%s  %s\n' "$expected" "$archive" | sha256sum -c -
tar -xzf "$archive" -C "$out/dip"
install -m 0755 "$out/dip/dip-$DIP_VERSION-$dip_arch" "$out/bin/dip"
install -m 0755 "$out/piclaw" "$out/bin/piclaw"
install -m 0755 "$out/imgcat" "$out/bin/imgcat"
mv "$out/piclaw-assets" "$out/bin/piclaw-assets"
rm -rf "$out/identity.json" "$out/build.json" "$out/build-command.txt" "$out/imgcat-build.json" "$out/dip" "$out/piclaw" "$out/imgcat"
"$out/bin/piclaw" --verify-compiled-install
"$out/bin/imgcat" --version
"$out/bin/dip" --version
