#!/usr/bin/env bash
# Install or select an immutable AOT release. It does not modify a workspace or
# start/stop a service.
set -euo pipefail
usage() { printf '%s\n' 'Usage: install.sh --install PREFIX | --activate PREFIX RELEASE' 'Verify the archive checksum before extraction.'; }
fail() { printf '%s\n' "$*" >&2; exit 1; }
case "${1:-}" in --help|-h) usage; exit 0;; --install) [[ $# == 2 ]] || { usage >&2; exit 2; };; --activate) [[ $# == 3 ]] || { usage >&2; exit 2; };; *) usage >&2; exit 2;; esac
[[ $2 == /* && $2 != / ]] || fail 'Use an absolute, non-root install prefix.'
source_dir=$(cd -- "$(dirname -- "$0")" && pwd -P)
name=$([[ $1 == --install ]] && cat "$source_dir/RELEASE" || printf '%s' "$3")
[[ $name =~ ^piclaw-[0-9]+\.[0-9]+\.[0-9]+(-[A-Za-z0-9][A-Za-z0-9.-]*)?-(linux-x64|linux-x64-baseline|linux-arm64|macos-arm64)-aot$ ]] || fail 'Invalid AOT release name.'
mkdir -p -- "$2"
prefix=$(cd -- "$2" && pwd -P)
[[ $prefix != / ]] || fail 'Use a non-root install prefix.'
releases=$prefix/releases
lock=$prefix/.install.lock
[[ ! -e $lock && ! -L $lock ]] || fail 'Install is already running.'
[[ ! -L $releases ]] || fail 'Invalid releases layout.'
mkdir -p -- "$releases"
mkdir -- "$lock" || fail 'Cannot lock install prefix.'
[[ ! -e $prefix/current || -L $prefix/current ]] || { rmdir -- "$lock"; fail 'current is not a release symlink.'; }
dest=$releases/$name stage= switch=
cleanup() { [[ -z $stage ]] || rm -rf -- "$stage"; [[ -z $switch ]] || rm -rf -- "$switch"; rmdir -- "$lock" 2>/dev/null || true; }
trap cleanup EXIT
trap 'exit 130' INT
trap 'exit 143' TERM
verify() (
  cd -- "$1"
  [[ -f RELEASE && $(<RELEASE) == "$name" ]] || fail 'AOT release identity mismatch.'
  if command -v sha256sum >/dev/null 2>&1; then sha256sum --strict --quiet -c SHA256SUMS; else shasum -a 256 -c SHA256SUMS; fi
  ./bin/piclaw --verify-compiled-install
)
if [[ $1 == --install ]]; then
  if [[ -e $dest || -L $dest ]]; then
    [[ -d $dest && ! -L $dest ]] || fail 'Invalid existing release directory.'
    cmp -s -- "$source_dir/SHA256SUMS" "$dest/SHA256SUMS" || fail 'Release name already belongs to different bytes.'
    verify "$dest"
  else
    stage=$(mktemp -d -- "$releases/.stage.XXXXXX")
    cp -a -- "$source_dir/." "$stage/"
    verify "$stage"
    chmod 755 -- "$stage"
    mv -- "$stage" "$dest"
    stage=
  fi
else
  [[ -d $dest && ! -L $dest && -x $dest/bin/piclaw ]] || fail 'Release is not installed.'
  verify "$dest"
fi
switch=$(mktemp -d -- "$prefix/.switch.XXXXXX")
ln -s -- "releases/$name" "$switch/current"
if [[ $(uname -s) == Darwin ]]; then mv -fh -- "$switch/current" "$prefix/current"; else mv -Tf -- "$switch/current" "$prefix/current"; fi
printf 'Selected %s at %s/current\n' "$name" "$prefix"
