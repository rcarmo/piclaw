#!/usr/bin/env bash
# Sourced only by compiled-core-smoke.sh inside its disposable PID/network namespace.
probe_recovery() (
  local cwd=$1 uid=$2 gid=$3 bun=$4 root="$1/root" out=$1
  [[ $(id -u) == 0 && $$ == 1 && $(stat -fc '%T' "$cwd") == zfs ]] || return 2
  make_root "$cwd" "$uid" "$gid"
  install -m 755 "$cwd/../piclaw" "$root/tool/piclaw"
  mount_companion "$cwd/../piclaw-assets" "$root/tool"
  install -d -o "$uid" -g "$gid" "$root/fixture/home/agent"
  printf '%s\n' '{"providers":{"fixture":{"baseUrl":"http://127.0.0.1:18150/v1","api":"openai-completions","apiKey":"synthetic-only","models":[{"id":"offline","name":"Offline fixture","contextWindow":100000,"maxTokens":1024}]}}}' > "$root/fixture/home/agent/models.json"
  printf '%s\n' '{"defaultProvider":"fixture","defaultModel":"offline","compaction":{"enabled":false,"keepRecentTokens":1}}' > "$root/fixture/home/agent/settings.json"
  chown "$uid:$gid" "$root/fixture/home/agent/"{models,settings}.json
  # The ZFS-backed store is created under the new evidence directory, never in the checkout.
  install -d -o "$uid" -g "$gid" "$out/disposable-store" "$root/fixture/workspace/.piclaw" "$root/fixture/workspace/.piclaw/store"
  mount --bind "$out/disposable-store" "$root/fixture/workspace/.piclaw/store"
  provider= app=
  cleanup() {
    if [[ -n $app ]]; then kill -TERM "$app" 2>/dev/null || true; fi
    if [[ -n $provider ]]; then kill -TERM "$provider" 2>/dev/null || true; wait "$provider" || true; fi
  }
  trap cleanup EXIT
  /usr/bin/setpriv --reuid "$uid" --regid "$gid" --clear-groups --no-new-privs "$bun" --no-env-file "$repo/scripts/qualification/compiled-core-recovery-provider.ts" "$out" >"$out/provider.log" 2>&1 & provider=$!
  endpoint=http://127.0.0.1:18149
  store=$root/fixture/workspace/.piclaw/store/messages.db
  lock=$(dirname "$store")/runtime.lock
  curl_base=(curl --noproxy '*' --fail-with-body -sS -m 5)
  for i in {1..100}; do if "${curl_base[@]}" http://127.0.0.1:18150/alive >/dev/null 2>&1; then break; fi; sleep .05; done
  run=(env -i HOME=/fixture/home TMPDIR=/fixture/tmp PATH=/nonexistent PICLAW_WORKSPACE=/fixture/workspace
    PICLAW_DATA=/fixture/data PICLAW_PI_AGENT_DIR=/fixture/home/agent PI_CODING_AGENT_DIR=/fixture/home/agent PI_OFFLINE=1
    OTEL_SDK_DISABLED=true /usr/sbin/chroot --userspec="$uid:$gid" --groups="$gid"
    "$root" /tool/setpriv --no-new-privs /tool/piclaw --workspace /fixture/workspace --host 127.0.0.1 --port 18149)
  start() {
    "${run[@]}" > "$out/app-$1.log" 2>&1 & app=$!
    for i in {1..250}; do
      kill -0 "$app" || return 1
      if grep -Fq '"operation":"start.listen"' "$out/app-$1.log" && "${curl_base[@]}" "$endpoint/" >/dev/null; then
        [[ $(jq -er .pid "$lock") == "$app" && -s $store ]]
        if grep -Fq '"operation":"sqlite_checkpoint.ready"' "$out/app-$1.log"; then return; fi
      fi
      sleep .05
    done
    return 1
  }
  sql() { sqlite3 -readonly -cmd '.timeout 500' "$store" "$@"; }
  row_count() { sql "SELECT count(*) FROM scheduled_tasks WHERE prompt='compiled-recovery-single-effect';"; }
  start first
  # The crash is about a held native turn, not an in-flight index writer.
  # The compiled indexer can now start; let its startup work finish first.
  local index_pid
  for i in {1..100}; do
    index_pid=$(jq -Rr 'fromjson? | select(.operation=="workspace_index_process.launch") | .pid' "$out/app-first.log")
    if [[ $index_pid =~ ^[0-9]+$ && ! -e $root/proc/$index_pid ]]; then break; fi
    sleep .05
  done
  [[ $index_pid =~ ^[0-9]+$ && ! -e $root/proc/$index_pid ]]
  if timeout 3s "${run[@]}" > "$out/concurrent-owner.log" 2>&1; then exit 1; else refused=$?; fi
  [[ $refused == 1 && $(jq -er .pid "$lock") == "$app" ]]
  grep -Eiq 'runtime lock|already.*running|ownership.*busy' "$out/concurrent-owner.log"
  inode=$(stat -c '%d:%i' "$store")
  "${curl_base[@]}" "$endpoint/agent/default/message" -H "Origin: $endpoint" -H 'Content-Type: application/json' --data '{"content":"Run the compiled recovery fixture"}' > "$out/admission.json"
  for i in {1..300}; do if [[ -f $out/provider.ndjson ]] && jq -se 'length==2 and .[0].offered and .[1].toolResult' "$out/provider.ndjson" >/dev/null; then break; fi; sleep .05; done
  jq -se 'length==2 and .[0].offered and .[1].toolResult' "$out/provider.ndjson" >/dev/null
  [[ $(row_count) == 1 ]]
  sql 'SELECT id,status FROM submissions ORDER BY id;' > "$out/pre-crash-submissions.tsv"
  effect=$(sql "SELECT id FROM scheduled_tasks WHERE prompt='compiled-recovery-single-effect';")
  set +e
  kill -KILL "$app"; wait "$app"; killed=$?
  set -e
  [[ $killed == 137 && -s $lock ]]
  app=
  touch "$out/restart"
  start reopened
  [[ $(stat -c '%d:%i' "$store") == "$inode" ]]
  grep -Fq '"operation":"runtime_lock.recovered"' "$out/app-reopened.log"
  submission=$(jq -er '.submission_id|select(type=="number" and .>=1)' "$out/admission.json")
  for i in {1..300}; do if [[ $(sql "SELECT count(*) FROM messages WHERE content='Recovered compiled turn' AND is_bot_message=1;") == 1 ]]; then break; fi; sleep .05; done
  [[ $(sql "SELECT status FROM submissions WHERE id=$submission;") == done ]]
  [[ $(sql "SELECT count(*) FROM messages WHERE content='Recovered compiled turn' AND is_bot_message=1;") == 1 ]]
  sql 'SELECT id,status FROM submissions ORDER BY id;' > "$out/post-recovery-submissions.tsv"
  [[ $(row_count) == 1 && $(sql "SELECT id FROM scheduled_tasks WHERE prompt='compiled-recovery-single-effect';") == "$effect" ]]
  [[ $(sql 'PRAGMA integrity_check;') == ok && -z $(sql 'PRAGMA foreign_key_check;') ]]
  jq -se 'length==3 and all(.[1:][]; .toolResult)' "$out/provider.ndjson" >/dev/null
  touch "$out/fresh"
  post() { "${curl_base[@]}" "$endpoint$1" -H "Origin: $endpoint" -H 'Content-Type: application/json' --data "$2"; }
  post /agent/default/message "$(jq -cn '{content:("Fixture text for compaction. " * 3100)}')" > "$out/follow-up.json"
  for i in {1..100}; do if [[ $(sql "SELECT count(*) FROM messages WHERE content='Compiled follow-up reply';") == 1 ]]; then break; fi; sleep .05; done
  [[ $(sql "SELECT count(*) FROM messages WHERE content='Compiled follow-up reply';") == 1 ]]
  post /agent/default/message '{"content":"A recent input that should survive compaction"}' > "$out/recent.json"
  for i in {1..100}; do if [[ $(sql "SELECT count(*) FROM messages WHERE content='Compiled follow-up reply';") == 2 ]]; then break; fi; sleep .05; done
  [[ $(sql "SELECT count(*) FROM messages WHERE content='Compiled follow-up reply';") == 2 ]]
  post /agent/default/message '{"content":"/compact Preserve the original recovery evidence"}' > "$out/compact.json"
  jq -e '.command.status=="success" and .command.message=="Context compacted."' "$out/compact.json" >/dev/null
  [[ $(sql "SELECT count(*) FROM entries WHERE json_extract(record,'$.kind')='pi.compaction';") == 1 ]]
  post /agent/side-prompt '{"chat_jid":"web:default","prompt":"Synthetic private fork; return the fixture reply"}' > "$out/fork.json"
  jq -e '.status=="success" and .result=="Compiled follow-up reply"' "$out/fork.json" >/dev/null
  sql "SELECT conversation_id,source_id FROM piclaw_durable_bindings_v1 WHERE source_id LIKE 'side-prompt:%';" > "$out/fork-binding.tsv"
  [[ $(sql "SELECT count(*) FROM piclaw_durable_bindings_v1 WHERE source_id LIKE 'side-prompt:%' AND conversation_id<>(SELECT conversation_id FROM submissions WHERE id=$submission);") == 1 ]]
  post /agent/root-session '{"agent_name":"compiled-erase"}' > "$out/erase-target.json"
  child=$(jq -er '.branch.chat_jid | select(startswith("web:"))' "$out/erase-target.json")
  [[ $child == web:compiled-erase ]]
  post '/agent/compiled-erase/message?chat_jid=web:compiled-erase' '{"content":"Erasure fixture input"}' > "$out/erase-input.json"
  erase_submission=$(jq -er .submission_id "$out/erase-input.json")
  for i in {1..100}; do if [[ $(sql "SELECT status FROM submissions WHERE id=$erase_submission;") == done ]]; then break; fi; sleep .05; done
  [[ $(sql "SELECT status FROM submissions WHERE id=$erase_submission;") == done ]]
  erase_conv=$(sql "SELECT conversation_id FROM submissions WHERE id=$erase_submission;")
  payload=$(jq -cn --arg chat "$child" '{chat_jid:$chat}')
  post /agent/branch-prune "$payload" > "$out/prune.json"
  post /agent/branch-purge "$payload" > "$out/purge.json"
  [[ $(sql "SELECT count(*) FROM conversations WHERE id=$erase_conv;") == 0 ]]
  [[ $(sql "SELECT count(*) FROM messages WHERE content='Recovered compiled turn' AND chat_jid='web:default';") == 1 && $(row_count) == 1 ]]
  [[ $(sql 'PRAGMA integrity_check;') == ok && -z $(sql 'PRAGMA foreign_key_check;') ]]
  for i in {1..100}; do if grep -Fq '"operation":"sqlite_checkpoint.progress"' "$out/app-reopened.log"; then break; fi; sleep .05; done
  grep -Fq '"operation":"sqlite_checkpoint.progress"' "$out/app-reopened.log"
  [[ $(stat -c '%d:%i' "$store") == "$inode" ]]
  kill -TERM "$app"; wait "$app"; app=
  [[ ! -e $lock ]]
  # Reopen once more with no pending turn. The maintenance effects must persist
  # and there must be no new provider call or tool effect.
  local provider_before
  provider_before=$(sha256sum "$out/provider.ndjson")
  start verified
  [[ $(stat -c '%d:%i' "$store") == "$inode" ]]
  [[ $(sql "SELECT count(*) FROM entries WHERE json_extract(record,'$.kind')='pi.compaction';") == 1 ]]
  [[ $(sql "SELECT count(*) FROM conversations WHERE id=$erase_conv;") == 0 && $(row_count) == 1 ]]
  [[ $(sql "SELECT conversation_id,source_id FROM piclaw_durable_bindings_v1 WHERE source_id LIKE 'side-prompt:%';") == "$(cat "$out/fork-binding.tsv")" ]]
  [[ $(sql "SELECT status FROM submissions WHERE id=$submission;") == done ]]
  [[ $(sha256sum "$out/provider.ndjson") == "$provider_before" ]]
  codemode_turn() {
    local marker=$1 reply=$2 submission
    touch "$out/$marker"
    post /agent/default/message "{\"content\":\"Run the compiled $marker fixture\"}" > "$out/$marker-admission.json"
    submission=$(jq -er .submission_id "$out/$marker-admission.json")
    for i in {1..150}; do if [[ $(sql "SELECT status FROM submissions WHERE id=$submission;") == done && $(sql "SELECT count(*) FROM messages WHERE content='$reply';") == 1 ]]; then break; fi; sleep .05; done
    [[ $(sql "SELECT status FROM submissions WHERE id=$submission;") == done ]]
    [[ $(sql "SELECT count(*) FROM messages WHERE content='$reply';") == 1 ]]
    jq -se 'length==2 and all(.[]; .codemodeOffered) and (.[0].codemodeResult|not) and .[1].codemodeResult' "$out/$marker.ndjson" >/dev/null
  }
  codemode_turn codemode 'Compiled QuickJS tool reply'
  codemode_turn codemode-timeout 'Compiled QuickJS cancelled reply'
  [[ $(sql 'PRAGMA integrity_check;') == ok && -z $(sql 'PRAGMA foreign_key_check;') ]]
  kill -TERM "$app"; wait "$app"; app=
  [[ ! -e $lock ]]
  if grep -Fq '"operation":"sqlite_checkpoint.fallback"' "$out"/app-*.log; then return 1; fi
  jq -n --arg inode "$inode" --arg effect "$effect" --argjson submission "$submission" --slurpfile provider "$out/provider.ndjson" '{inode:$inode,submissionId:$submission,toolEffectId:$effect,retainedEffectCount:1,provider:$provider,integrity:"ok",lockRecovered:true,checkpointWorker:true,compacted:true,codemodeWorker:true,codemodeCancelled:true,privateFork:true,erasedOnlySelectedSession:true}' > "$out/result.json"
  chown "$uid:$gid" "$out"/*.log "$out"/*.tsv "$out"/*.json
  # Keep the receipts, not live files from the scenario.
  umount "$root/fixture/workspace/.piclaw/store"
  rm -rf -- "$out/disposable-store"
)
