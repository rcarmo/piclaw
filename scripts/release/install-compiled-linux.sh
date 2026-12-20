#!/usr/bin/env bash
# Install or select an immutable release. This script never modifies a workspace,
# installs a system launcher, or starts/stops a service.
set -euo pipefail

usage() {
  printf '%s\n' 'Usage: install.sh --install PREFIX | --activate PREFIX RELEASE' \
    'Use a trusted install prefix; verify the archive checksum before extraction.'
}
fail() { printf '%s\n' "$*" >&2; exit 1; }
case "${1:-}" in
  --help|-h) usage; exit 0 ;;
  --install) [[ $# == 2 ]] || { usage >&2; exit 2; } ;;
  --activate) [[ $# == 3 ]] || { usage >&2; exit 2; } ;;
  *) usage >&2; exit 2 ;;
esac
[[ $2 == /* && $2 != / ]] || fail 'Use an absolute, non-root install prefix.'

source_dir=$(cd -- "$(dirname -- "$0")" && pwd -P)
if [[ $1 == --install ]]; then
  name=$(<"$source_dir/RELEASE")
  [[ $name == *-linux-x64-compiled || $name == *-linux-x64-compiled-aot ]] || fail 'Not a compiled Linux release.'
else
  name=$3
fi
[[ $name =~ ^piclaw-[0-9]+\.[0-9]+\.[0-9]+(-[A-Za-z0-9][A-Za-z0-9.-]*)?-linux-x64(-baseline|-compiled|-compiled-aot)?$ ]] || fail 'Invalid release name.'

mkdir -p -- "$2"
prefix=$(cd -- "$2" && pwd -P)
[[ $prefix != / ]] || fail 'Use a non-root install prefix.'
releases=$prefix/releases
[[ ! -L $releases && ! -L $prefix/.install.lock ]] || fail 'Invalid install prefix layout.'
mkdir -p -- "$releases"
exec 9>"$prefix/.install.lock"
flock -x 9
[[ ! -e $prefix/current || -L $prefix/current ]] || fail 'current is not a release symlink.'

dest=$releases/$name
stage=
switch=
cleanup() {
  if [[ -n $stage ]]; then rm -rf -- "$stage"; fi
  if [[ -n $switch ]]; then rm -rf -- "$switch"; fi
}
trap cleanup EXIT
trap 'exit 130' INT
trap 'exit 143' TERM

verify() (
  cd -- "$1"
  [[ -f RELEASE && $(<RELEASE) == "$name" ]] || fail 'Compiled release identity mismatch.'
  sha256sum --strict --quiet -c SHA256SUMS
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
    mv -T -- "$stage" "$dest"
    stage=
  fi
else
  [[ -d $dest && ! -L $dest && -x $dest/bin/piclaw ]] || fail 'Release is not installed.'
  if [[ $name == *-compiled || $name == *-compiled-aot ]]; then verify "$dest"; fi
fi

switch=$(mktemp -d -- "$prefix/.switch.XXXXXX")
ln -s -- "releases/$name" "$switch/current"
mv -Tf -- "$switch/current" "$prefix/current"
printf 'Selected %s at %s/current\n' "$name" "$prefix"
