import { CodemodeSandbox, loadQuickJSWasm, type CodemodeSandboxOptions } from "@earendil-works/pi-codemode";
import { compiledCompanionPath } from "../../../src/runtime/compiled-companion.js";

export async function createHostCodemodeSandbox(options: CodemodeSandboxOptions): Promise<CodemodeSandbox> {
  const path = compiledCompanionPath("wasm/quickjs.wasm");
  return new CodemodeSandbox(path ? {
    ...options,
    wasm: await loadQuickJSWasm(path),
    workerUrl: "./codemode-worker.ts",
  } : options);
}
