#!/usr/bin/env bash
# Sourced only inside the disposable PID, mount and network namespace.
probe_installed_aot() (
  local cwd=$1 uid=$2 gid=$3 bun=$4 release=$5 addons=$6 root="$1/root"
  local endpoint=http://127.0.0.1:18149
  local store="$root/fixture/workspace/.piclaw/store/messages.db"
  local package_dir="$root/fixture/workspace/.pi/extensions/node_modules/@rcarmo/piclaw-addon-editable-table"
  local app= provider= inode
  local -a fetch=(curl --noproxy '*' --fail-with-body --silent --show-error --max-time 3) run_base
  trap 'rc=$?; if [[ -n $app ]]; then kill -TERM "$app" 2>/dev/null || true; fi; if [[ -n $provider ]]; then kill -TERM "$provider" 2>/dev/null || true; fi; if (( rc != 0 )); then for log in "$cwd"/*.log "$cwd"/provider.ndjson; do [[ ! -f $log ]] || tail -30 "$log"; done; fi' EXIT
  make_root "$cwd" "$uid" "$gid"
  mkdir "$root/tool/installed"
  mount --bind "$release/bin" "$root/tool/installed"
  mount -o remount,bind,ro "$root/tool/installed"
  [[ ! -e $root/source && ! -e $root/tool/bun && ! -e $root/node_modules ]]
  install -d -o "$uid" -g "$gid" "$root/fixture/home/agent"
  printf '%s\n' '{"providers":{"fixture":{"baseUrl":"http://127.0.0.1:18150/v1","api":"openai-completions","apiKey":"synthetic-only","models":[{"id":"offline","name":"Offline fixture","contextWindow":100000,"maxTokens":1024}]}}}' > "$root/fixture/home/agent/models.json"
  printf '%s\n' '{"defaultProvider":"fixture","defaultModel":"offline","compaction":{"enabled":false}}' > "$root/fixture/home/agent/settings.json"
  chown "$uid:$gid" "$root/fixture/home/agent/"{models,settings}.json
  install -o "$uid" -g "$gid" /dev/null "$cwd/provider.ndjson"
  /usr/bin/setpriv --reuid "$uid" --regid "$gid" --clear-groups --no-new-privs "$bun" --no-env-file "$repo/scripts/qualification/compiled-core-installed-aot.ts" "$cwd" > "$cwd/provider.log" 2>&1 & provider=$!
  for ((i=0;i<100;i++)); do
    if "${fetch[@]}" http://127.0.0.1:18150/alive >/dev/null 2>&1; then break; fi
    sleep .05
  done
  (( i < 100 ))

  set_run_base "$cwd" "$uid" "$gid"
  sql() { sqlite3 -readonly -cmd '.timeout 500' "$store" "$@"; }
  launch() {
    "${run_base[@]}" /tool/installed/piclaw --workspace /fixture/workspace --host 127.0.0.1 --port 18149 > "$cwd/$1.log" 2>&1 & app=$!
  }
  start() {
    local phase=$1
    launch "$phase"
    for ((i=0;i<250;i++)); do
      kill -0 "$app" || return 1
      if grep -Fq '"operation":"start.listen"' "$cwd/$phase.log" && "${fetch[@]}" "$endpoint/" >/dev/null; then
        [[ $(jq -er .pid "${store%/*}/runtime.lock") == "$app" && -s $store ]]
        if [[ -n ${inode:-} ]]; then [[ $(stat -c '%d:%i' "$store") == "$inode" ]]; else inode=$(stat -c '%d:%i' "$store"); fi
        return
      fi
      sleep .05
    done
    return 1
  }
  stop() {
    kill -TERM "$app"
    wait "$app"
    app=
    [[ ! -e ${store%/*}/runtime.lock ]]
  }
  turn() {
    local phase=$1 submission
    "${fetch[@]}" "$endpoint/agent/default/message" -H "Origin: $endpoint" -H 'Content-Type: application/json' \
      --data "{\"content\":\"Installed AOT fixture: $phase\"}" > "$cwd/$phase-admission.json"
    submission=$(jq -er '.submission_id | select(type=="number" and .>=1)' "$cwd/$phase-admission.json")
    for ((i=0;i<250;i++)); do
      if [[ $(sql "SELECT status FROM submissions WHERE id=$submission;") == done ]] &&
         [[ $(sql "SELECT count(*) FROM messages WHERE content='Installed AOT verified: $phase' AND is_bot_message=1;") == 1 ]]; then return; fi
      sleep .05
    done
    echo "Missing successful installed AOT turn: $phase" >&2
    return 1
  }
  install_addon() {
    local version=$1 hash=$2 file="$addons/editable-table-$1.tgz"
    printf '%s  %s\n' "$hash" "$file" | sha256sum --strict --quiet -c -
    rm -rf -- "$package_dir"
    install -d "$package_dir"
    tar -xzf "$file" --strip-components=1 --no-same-owner --no-same-permissions -C "$package_dir"
    jq -e --arg version "$version" '.name=="@rcarmo/piclaw-addon-editable-table" and .version==$version' "$package_dir/package.json" >/dev/null
    chown -R "$uid:$gid" "$root/fixture/workspace/.pi"
  }

  start clean
  grep -Fq '"operation":"workspace_bootstrap.core_addons"' "$cwd/clean.log"
  [[ -f "$root/fixture/workspace/.pi/extensions/core-addons.lock.json" ]]
  for package in code-review observability restic; do
    [[ -f "$root/fixture/workspace/.pi/extensions/node_modules/@rcarmo/piclaw-addon-$package/package.json" ]]
  done
  if grep -Fq 'Failed to seed fresh workspace core add-ons' "$cwd/clean.log"; then return 1; fi
  turn none
  turn timeout
  # A fresh execution after the cancelled script must still reach the worker.
  turn quickjs
  turn ssh
  stop
  install_addon 0.1.4 a39dd4d7f2a5c85d491abd2e165877b76e8a176f6273a1515bff99cc5f7955de
  # The older release predates Core's synchronous summary contract. Assert the
  # real compatibility failure, not a simulator or an ignored boot failure.
  launch rejected
  for ((i=0;i<200;i++)); do
    if ! kill -0 "$app" 2>/dev/null; then break; fi
    sleep .05
  done
  (( i < 200 ))
  rejected_exit=0
  wait "$app" || rejected_exit=$?
  app=
  [[ $rejected_exit == 1 ]]
  grep -Fq 'Add-on tool requires a synchronous callSummary provider: editable_table' "$cwd/rejected.log"
  if grep -Fq '"operation":"start.listen"' "$cwd/rejected.log"; then return 1; fi
  install_addon 0.1.5 09a583f65b3dfcda801dff912dc04d41e77af51b6b7632648d8082c1806f20f2
  start install
  turn install
  stop
  rm -rf -- "$package_dir"
  start remove
  turn remove
  [[ $(sql 'PRAGMA integrity_check;') == ok && -z $(sql 'PRAGMA foreign_key_check;') ]]
  stop
  jq -se '[.[].name] == ["none","timeout","timeout","quickjs","quickjs","ssh","ssh","install","install","remove"] and all(.[]; .passed)' "$cwd/provider.ndjson" >/dev/null
  jq -n --arg executable "$(sha256sum "$release/bin/piclaw" | cut -d' ' -f1)" \
    --arg companion "$(sha256sum "$release/bin/piclaw-assets/manifest.json" | cut -d' ' -f1)" \
    --slurpfile provider "$cwd/provider.ndjson" \
    '{executableSha256:$executable,companionManifestSha256:$companion,codeMode:{cancelled:true,executedAfterCancellation:true},ssh:{advertised:true,profileReadInvoked:true,remoteConnected:false},editableTable:{before:false,incompatibleRejected:"0.1.4",installedAndInvoked:"0.1.5",afterRemoval:false},sameStore:true,integrity:"ok",provider:$provider}' > "$cwd/result.json"
)
