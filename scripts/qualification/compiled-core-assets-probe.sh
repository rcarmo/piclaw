#!/usr/bin/env bash
# Sourced in the disposable compiled smoke namespace.
check_asset() {
  local cwd=$1 route=$2 file=$3 mime=$4 encoding=${5:-identity}
  local -a fetch=(curl --noproxy '*' -fsS -m 5)
  "${fetch[@]}" -D "$cwd/headers" -o "$cwd/body" -H "Accept-Encoding: $encoding" "http://127.0.0.1:18149$route" || return 1
  grep -Eiq "^Content-Type: $mime" "$cwd/headers" || return 1
  if [[ $encoding == gzip ]]; then
    grep -Eiq '^Content-Encoding: gzip' "$cwd/headers" || return 1
    grep -Eiq '^Vary:.*Accept-Encoding' "$cwd/headers" || return 1
    cmp -s "$file.gz" "$cwd/body" || return 1
    gzip -dc "$cwd/body" > "$cwd/decoded" && cmp -s "$file" "$cwd/decoded" || return 1
  else
    ! grep -qi '^Content-Encoding:' "$cwd/headers" && cmp -s "$file" "$cwd/body" || return 1
  fi
  printf '%s %s\n' "$encoding" "$route" >> "$cwd/routes.txt"
}

observe_assets() (
  local cwd=$1 assets="$1/root/tool/bin with spaces/piclaw-assets" route
  mkdir "$cwd/assets"
  cwd="$cwd/assets"
  check_asset "$cwd" /static/classic/dist/app.bundle.js "$assets/web/classic/dist/app.bundle.js" 'text/javascript;' gzip || return 1
  check_asset "$cwd" /static/classic/dist/app.bundle.css "$assets/web/classic/dist/app.bundle.css" 'text/css;' || return 1
  check_asset "$cwd" /static/common/fonts/KaTeX_Main-Regular.woff2 "$assets/web/common/fonts/KaTeX_Main-Regular.woff2" 'font/woff2' || return 1
  check_asset "$cwd" /static/common/js/vendor/remote-display-decoder.wasm "$assets/web/common/js/vendor/remote-display-decoder.wasm" 'application/wasm' || return 1
  check_asset "$cwd" /editor-vendor/codemirror.js "$assets/editor/codemirror.js" 'application/javascript;' gzip || return 1
  check_asset "$cwd" /docs/README.md "$assets/docs/README.md" 'text/markdown;' || return 1
  for route in image data video pdf html; do
    curl --noproxy '*' -fsS -m 5 -D "$cwd/headers" -o "$cwd/body" "http://127.0.0.1:18149/${route}-viewer?path=fixture" || return 1
    grep -Eiq '^Content-Type: text/html;' "$cwd/headers" && grep -iq '<!doctype html>' "$cwd/body" || return 1
    printf 'html /%s-viewer\n' "$route" >> "$cwd/routes.txt"
  done
  curl --noproxy '*' -fsS -m 5 -D "$cwd/avatar.headers" -o "$cwd/avatar.png" 'http://127.0.0.1:18149/avatar/agent?format=png&size=32' || return 1
  grep -Eiq '^Content-Type: image/png' "$cwd/avatar.headers" || return 1
  # PNG signature and IHDR width/height, without a second image implementation.
  [[ $(od -An -tx1 -N8 "$cwd/avatar.png" | xargs) == '89 50 4e 47 0d 0a 1a 0a' ]] || return 1
  [[ $(od -An -tx1 -j16 -N8 "$cwd/avatar.png" | xargs) == '00 00 00 20 00 00 00 20' ]] || return 1
  printf 'png /avatar/agent (resvg-wasm worker, SVG -> 32x32 PNG)\n' >> "$cwd/routes.txt"
)

probe_login() (
  local cwd=$1 uid=$2 gid=$3 binary=$4 root="$1/root"
  local assets="$root/tool/bin with spaces/piclaw-assets"
  mkdir "$cwd/login"
  local output="$cwd/login" child
  # This is public synthetic fixture data; no real authentication is attempted.
  jq '.web.totpSecret="AAAAAAAAAAAAAAAA"' "$root/fixture/workspace/.piclaw/config.json" > "$output/config.json"
  install -m 600 -o "$uid" -g "$gid" "$output/config.json" "$root/fixture/workspace/.piclaw/config.json"
  /usr/bin/timeout --signal=TERM --kill-after=5s 22s "${run_base[@]}" "$binary" \
    --workspace /fixture/workspace --host 127.0.0.1 --port 18149 > "$output/server.log" 2>&1 & child=$!
  trap 'kill -TERM "$child" 2>/dev/null || true; wait "$child" || true' EXIT
  for ((i=0;i<150;i++)); do
    kill -0 "$child" || return 1
    if grep -Fq '"operation":"start.listen"' "$output/server.log"; then break; fi
    sleep .05
  done
  curl --noproxy '*' -fsS -m 5 -D "$output/login.headers" -o "$output/login.html" http://127.0.0.1:18149/login
  grep -Eiq '^Content-Type: text/html;' "$output/login.headers"
  grep -Eq '/static/common/dist/login\.bundle\.js\?v=[a-z0-9]+' "$output/login.html"
  ! grep -Fq '__LOGIN_ASSET_VERSION__' "$output/login.html"
  check_asset "$output" /static/common/dist/login.bundle.js "$assets/web/common/dist/login.bundle.js" 'text/javascript;' gzip
  check_asset "$output" /static/common/dist/login.bundle.css "$assets/web/common/dist/login.bundle.css" 'text/css;'
  kill -TERM "$child"; wait "$child"
  trap - EXIT
  [[ ! -e $root/fixture/workspace/.piclaw/store/runtime.lock ]]
)

probe_companion_refusal() (
  local cwd=$1 binary=$2 path="$1/root/tool/bin with spaces/piclaw-assets"
  local err
  for err in missing tampered; do
    if [[ $err == tampered ]]; then
      cp -a "$out/piclaw-assets" "$path"
      printf '\nfixture change\n' >> "$path/web/classic/dist/app.bundle.js"
    fi
    local rc=0
    /usr/bin/timeout 15s "${run_base[@]}" "$binary" --workspace /fixture/workspace \
      --host 127.0.0.1 --port 18149 > "$cwd/$err-companion.log" 2>&1 || rc=$?
    [[ $rc == 1 && ! -e $cwd/root/fixture/workspace/.piclaw/store/messages.db ]]
    grep -Fq 'Reinstall the matching executable and piclaw-assets directory together.' "$cwd/$err-companion.log"
    if [[ $err == tampered ]]; then
      grep -Fq 'Digest mismatch: web/classic/dist/app.bundle.js' "$cwd/$err-companion.log"
      rm -rf -- "$path"
    else
      grep -Fq 'no such file or directory' "$cwd/$err-companion.log"
    fi
  done
)
