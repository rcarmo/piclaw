#!/usr/bin/env bash
# Run the official installed verifier with an emulated CPU that lacks AVX.
set -euo pipefail
binary=$(realpath "${1:?pass the installed Linux x64 baseline executable}")
[[ -x $binary && $(uname -m) == x86_64 ]]
qemu=$(command -v qemu-x86_64)
home=$(mktemp -d "${RUNNER_TEMP:-${TMPDIR:-/tmp}}/piclaw-no-avx.XXXXXXXX")
trap 'rmdir "$home"' EXIT
"$qemu" --version
printf 'Installed verification with QEMU CPU Nehalem (no AVX or AVX2)\n'
env -i HOME="$home" PATH=/usr/bin:/bin "$qemu" -cpu Nehalem "$binary" --verify-compiled-install
