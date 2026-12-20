import assert from "node:assert/strict";
import { copyFileSync, mkdirSync, readdirSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { getActiveTestFilesystemIsolationRoot } from "../../runtime/scripts/test-filesystem-isolation.js";

const isolation = getActiveTestFilesystemIsolationRoot();
const [installations, receipts, variant] = Bun.argv.slice(2);
assert.ok(isolation && installations && receipts && (variant === "supported" || variant === "portable"));
const root = join(isolation, variant), input = join(resolve(installations), "operations");
const output = join(resolve(receipts), variant);
mkdirSync(root);
mkdirSync(output);
for (const name of readdirSync(input)) copyFileSync(join(input, name), join(root, name));
process.env.PICLAW_WORKSPACE = root;
const app = resolve(installations, variant, "install/current/app");
const { imageProcessing } = await import(pathToFileURL(join(app, "runtime/src/extensions/image-processing.ts")).href);
type Details = Record<string, unknown> & { output?: string; outputDir?: string; error?: string };
let execute: (id: string, args: Record<string, unknown>) => Promise<{ details: Details; content: { text?: string }[] }>;
imageProcessing({ on() {}, registerTool(tool: { execute: typeof execute }) { execute = tool.execute; } });
for (const { id, ...args } of JSON.parse(readFileSync(join(input, "cases.json"), "utf8"))) {
  try {
    const result = await execute!(id, args);
    const { details } = result;
    if (!details.error && details.output) copyFileSync(join(root, details.output), join(output, details.output));
    if (!details.error && details.outputDir) {
      mkdirSync(join(output, details.outputDir), { recursive: true });
      for (const name of readdirSync(join(root, details.outputDir))) copyFileSync(join(root, details.outputDir, name), join(output, details.outputDir, name));
    }
    console.log(JSON.stringify({ id, details, ...(details.error ? { message: result.content[0]?.text } : {}) }));
  } catch (error) {
    console.log(JSON.stringify({ id, thrown: error instanceof Error ? error.message : String(error) }));
  }
}
