#!/usr/bin/env bash
# Disposable hosted proof: rebuild the wasm32 codec with a changed libheif.
# This does not publish an artifact or certify redistribution.
set -euo pipefail

out=${1:?pass an empty output directory}
[[ -d "$out" && -z "$(ls -A "$out")" ]] || { echo 'Expected an empty output directory' >&2; exit 1; }
cd "$out"

fetch_source() {
  local repo=$1 commit=$2 destination=$3
  git init -q "$destination"
  git -C "$destination" fetch --quiet --depth=1 "https://github.com/$repo.git" "$commit"
  git -C "$destination" -c advice.detachedHead=false checkout -q --detach FETCH_HEAD
  [[ "$(git -C "$destination" rev-parse HEAD)" == "$commit" ]]
  printf '%s %s\n' "$repo" "$commit" | tee -a provenance.txt
}

fetch_source dlemstra/Magick.Native 98779fb8702a8e7d34bb9da1b9c511b9b5e97166 native
fetch_source ImageMagick/ImageMagick 7f2697b5372ddd9ee47a8ee9ddedfa996090b07f native/src/ImageMagick/ImageMagick
fetch_source ImageMagick/Dependencies 5f59e23e0040366394e38a568be219c561e8bacf dependencies
fetch_source ImageMagick/heif 498042a72e805c50e5e84b57e15327f3cfdf6a63 dependencies/Dependencies/heif
curl -fsSL --retry 2 --max-time 120 'https://github.com/ImageMagick/Dependencies/releases/download/2026.12.05.2320/wasm-x86-static.zip' -o wasm-x86-static.zip
printf '%s  %s\n' dd831741805d92de0a8d576a3d33d18a37837b3f198bd2dfb717529827bafffc wasm-x86-static.zip | sha256sum --strict -c -
[[ ! -e /tmp/dependencies ]]
unzip -q wasm-x86-static.zip -d /tmp/dependencies
emcc --version | tee -a provenance.txt

header=libheif/api/libheif/heif_version.h.in
marker=piclaw-recombine-probe
sed -i "/^#define LIBHEIF_VERSION /s/\"$/-$marker\"/" "dependencies/Dependencies/heif/$header"
git -C dependencies/Dependencies/heif diff > libheif-probe.patch
[[ -s libheif-probe.patch ]]
(
  cd dependencies
  # Same wasm32 compiler/configuration as Dependencies' upstream build. Limit
  # CPU to the hosted VM's available runners, and replace only libheif.
  export FLAGS='-O3 -fPIC -DNDEBUG -m32' INSTALL_PREFIX=/tmp/dependencies CMAKE_BUILD_TYPE=Release
  export CMAKE_PREFIX_PATH=$INSTALL_PREFIX CPPFLAGS="-I$INSTALL_PREFIX/include" LDFLAGS="-L$INSTALL_PREFIX/lib"
  export PKG_CONFIG_PATH="$INSTALL_PREFIX/lib/pkgconfig" EM_PKG_CONFIG_PATH="$INSTALL_PREFIX/lib/pkgconfig"
  export CC=emcc CXX=em++ CMAKE_COMMAND='emcmake cmake' CMAKE_OPTIONS='' MAKE='emmake make -j2'
  export HEIF_OPTIONS='-DENABLE_MULTITHREADING_SUPPORT=false'
  bash .github/build/shared/heif.sh
)
LC_ALL=C grep -aqF "$marker" /tmp/dependencies/lib/libheif.a
(
  cd native/src/ImageMagick/ImageMagick
  bash ../../../build/shared/build.imagemagick.sh wasm x86 Q8
)
(
  cd native/src/Magick.Native
  bash ../../build/shared/build.native.sh wasm x86 Q8
)
cp native/src/Magick.Native/Q8/magick.wasm magick.wasm
LC_ALL=C grep -aqF "$marker" magick.wasm
sha256sum wasm-x86-static.zip magick.wasm | tee -a provenance.txt
