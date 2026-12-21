#!/usr/bin/env bash
set -euo pipefail
case "${TARGETARCH:?TARGETARCH is required}" in
  amd64) bun_target=bun-linux-x64-baseline; dip_arch=linux-x64;;
  arm64) bun_target=bun-linux-arm64; dip_arch=linux-arm64;;
  *) echo "Unsupported container architecture: $TARGETARCH" >&2; exit 1;;
esac
: "${DIP_VERSION:?DIP_VERSION is required}"
[[ $DIP_VERSION == 0.1.2 ]] || { echo "DIP_VERSION $DIP_VERSION has no pinned image checksums" >&2; exit 1; }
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
  *linux-x64*) expected=37a0cd12c6d5193eae5fd51ef328b1d3b01a18d727cb168e2aa0e948a47449d8;;
  *linux-arm64*) expected=b7176fdeb47321080d6ede91aa418f0310694e40cfdddd43963f300c0d3ecb15;;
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
