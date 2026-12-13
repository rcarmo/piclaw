import { appendFileSync, realpathSync } from "node:fs";
import { join } from "node:path";
import { SettingsManager } from "@earendil-works/pi-coding-agent";
import { loadApplicationExtensionCatalog, qualifyInstalledEditableTable, auditInstalledApplicationAddonSources } from "../../runtime/durable-engine/src/host-extension-catalog.js";
import { isCompiledCore } from "../../runtime/src/runtime/compiled-build-identity.js";

const workspace = Bun.argv[2];
if (!isCompiledCore() || workspace !== "/fixture/workspace" || realpathSync(workspace) !== workspace) {
  throw Error("Expected the disposable compiled add-on profile");
}
const audit = auditInstalledApplicationAddonSources(workspace);
const installed = audit.profiles.find(profile => profile.kind === "editable_table");
if (!installed) {
  console.log(JSON.stringify({ installed: false, tool: false }));
  process.exit();
}
const settings = SettingsManager.create(workspace, join(workspace, ".piclaw", "agent"));
const catalog = await loadApplicationExtensionCatalog({ cwd: workspace, agentDir: join(workspace, ".piclaw", "agent"), settingsManager: settings });
const qualified = await qualifyInstalledEditableTable(catalog, workspace);
if (!qualified) {
  console.log(JSON.stringify({ installed: false, tool: false, rejected: true }));
  process.exit();
}
const tool = qualified.addon.createEditableTableTool({
  available: true,
  publishWidget(key, content, options) {
    if (key !== "fixture:open" || content[0] !== "fixture" || options.markdown_table !== "fixture") throw Error("Fixture port did not receive the invocation");
  },
});
if (tool.name !== "editable_table") throw Error("Wrong approved tool identity");
const result = await tool.execute!("fixture-call", { markdown: "fixture" }, new AbortController().signal, undefined, undefined as never);
qualified.assertCurrent();
appendFileSync(qualified.source.entry, "\n// post-load mutation\n");
let revoked = false;
try { qualified.assertCurrent(); } catch (error) { revoked = error instanceof Error && error.name === "InstalledAddonSourceChanged"; }
if (!revoked) throw Error("Installed add-on mutation did not revoke its qualified source");
console.log(JSON.stringify({ installed: true, version: qualified.source.version, tool: tool.name, result, revoked }));
