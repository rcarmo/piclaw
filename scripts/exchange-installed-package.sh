#!/usr/bin/env bash
# Swap two installed package directories. The caller owns the service and lock.
set -euo pipefail

if [[ $# != 3 || -z "$1" || -z "$2" || "$1" == "$2" || -z "$3" ]]; then
  echo 'Usage: exchange-installed-package.sh STAGE LIVE EXPECTED_VERSION' >&2
  exit 2
fi
stage=$1
live=$2
expected=$3

if [[ ! -d "$stage" || ! -d "$live" || -L "$stage" || -L "$live" || ! -r "$live/package.json" ]]; then
  echo 'Activation requires two real package directories' >&2
  exit 2
fi
if [[ $(jq -er '.version' "$stage/package.json") != "$expected" ]]; then
  echo "Staged package does not report version $expected" >&2
  exit 2
fi

# Without -T, mv treats LIVE as a parent directory if it already exists.
if ! mv --exchange --no-target-directory -- "$stage" "$live"; then
  echo 'Package exchange failed' >&2
  exit 1
fi

if [[ $(jq -er '.version' "$live/package.json") != "$expected" ]]; then
  if ! mv --exchange --no-target-directory -- "$stage" "$live"; then
    echo 'Package verification and rollback failed; do not start the service' >&2
    exit 3
  fi
  echo 'Package verification failed; restored the original package' >&2
  exit 1
fi
