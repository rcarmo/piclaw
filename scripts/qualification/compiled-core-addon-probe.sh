#!/usr/bin/env bash
# Sourced only inside compiled-core-smoke.sh's disposable PID/network namespace.
write_addon_fixture() {
  local package_dir=$1 version=$2 peer_range=${3:-'*'}
  mkdir -p "$package_dir"
  cat > "$package_dir/package.json" <<EOF
{"name":"@rcarmo/piclaw-addon-editable-table","version":"$version","type":"module","piclaw":{"type":"extension","compatibleVersions":">=4.0.0"},"peerDependencies":{"typebox":"$peer_range"},"pi":{"extensions":["index.ts"]}}
EOF
  cat > "$package_dir/tool.ts" <<EOF
import { Type } from "typebox";
const VERSION = "$version";
export function createEditableTableTool(port) {
  return {
    name: "editable_table", label: "editable_table", description: "Compiled add-on fixture",
    promptSnippet: "compiled fixture", promptGuidelines: [], callSummary: () => "compiled fixture",
    parameters: Type.Object({ markdown: Type.String() }),
    async execute(_id, args) {
      if (args.markdown !== "fixture") throw Error("Wrong fixture input");
      port.publishWidget("fixture:open", ["fixture"], { extension: "editable-table", surface: "fixture", title: VERSION, instructions: "fixture", markdown_table: "fixture", headers: ["fixture"], rows: [["fixture"]] });
      return { content: [{ type: "text", text: VERSION }], details: { version: VERSION, ok: true } };
    },
  };
}
EOF
  cat > "$package_dir/index.ts" <<EOF
import { createEditableTableTool } from "./tool.ts";
export { createEditableTableTool } from "./tool.ts";
export default function fixture(pi) { pi.registerTool(createEditableTableTool({ available: false, publishWidget() {} })); pi.on("resources_discover", () => ({})); }
EOF
}

probe_compiled_addons() (
  local cwd=$1 uid=$2 gid=$3 root="$1/root" out=$1 package_dir
  [[ $(id -u) == 0 && $$ == 1 ]] || return 2
  mkdir -m 700 "$cwd"
  make_root "$cwd" "$uid" "$gid"
  install -m 755 "$out/../addon-probe" "$root/tool/addon-probe"
  install -d -o "$uid" -g "$gid" "$root/fixture/workspace/.piclaw/agent"
  package_dir="$root/fixture/workspace/.pi/extensions/node_modules/@rcarmo/piclaw-addon-editable-table"
  local -a run=(env -i HOME=/fixture/home TMPDIR=/fixture/tmp PATH=/nonexistent PICLAW_WORKSPACE=/fixture/workspace
    PICLAW_STORE=/fixture/store PICLAW_DATA=/fixture/data PICLAW_PI_AGENT_DIR=/fixture/home/agent PI_CODING_AGENT_DIR=/fixture/home/agent
    PI_OFFLINE=1 OTEL_SDK_DISABLED=true /usr/sbin/chroot --userspec="$uid:$gid" --groups="$gid" "$root"
    /tool/setpriv --no-new-privs /tool/addon-probe /fixture/workspace)
  "${run[@]}" > "$cwd/none.json"
  jq -e '.installed==false and .tool==false' "$cwd/none.json" >/dev/null

  write_addon_fixture "$package_dir" 1.0.0
  chown -R "$uid:$gid" "$root/fixture/workspace/.pi"
  "${run[@]}" > "$cwd/install-v1.json"
  jq -e '.installed and .version=="1.0.0" and .tool=="editable_table" and .result.details.version=="1.0.0" and .result.details.ok and .revoked' "$cwd/install-v1.json" >/dev/null

  write_addon_fixture "$package_dir" 1.1.0
  chown -R "$uid:$gid" "$root/fixture/workspace/.pi"
  "${run[@]}" > "$cwd/install-v2.json"
  jq -e '.version=="1.1.0" and .result.details.version=="1.1.0"' "$cwd/install-v2.json" >/dev/null

  write_addon_fixture "$package_dir" 1.2.0 '^99.0.0'
  chown -R "$uid:$gid" "$root/fixture/workspace/.pi"
  "${run[@]}" > "$cwd/incompatible.json" 2> "$cwd/incompatible.log"
  jq -e '.installed==false and .tool==false and .rejected' "$cwd/incompatible.json" >/dev/null
  grep -Fq 'excludes the compiled Core' "$cwd/incompatible.log"

  write_addon_fixture "$package_dir" 1.3.0
  mkdir -p "$package_dir/node_modules/typebox"
  printf '{"name":"typebox","version":"0.0.0"}\n' > "$package_dir/node_modules/typebox/package.json"
  chown -R "$uid:$gid" "$root/fixture/workspace/.pi"
  "${run[@]}" > "$cwd/shadow.json" 2> "$cwd/shadow.log"
  jq -e '.installed==false and .tool==false and .rejected' "$cwd/shadow.json" >/dev/null
  grep -Fq 'Shadowed Core peer package is forbidden' "$cwd/shadow.log"

  rm -rf "$root/fixture/workspace/.pi/extensions/node_modules/@rcarmo/piclaw-addon-editable-table"
  "${run[@]}" > "$cwd/removed.json"
  jq -e '.installed==false and .tool==false' "$cwd/removed.json" >/dev/null
  jq -n '{none:true,installed:true,updated:true,incompatibleRejected:true,shadowRejected:true,removed:true,tool:"editable_table"}' > "$cwd/result.json"
  chown "$uid:$gid" "$cwd" "$cwd"/*.json "$cwd"/*.log 2>/dev/null || true
)
