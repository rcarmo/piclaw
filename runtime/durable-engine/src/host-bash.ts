import { createBashTool, type BashToolOptions } from "../../src/durable-legacy-sdk.js";
import { defineTool } from "@earendil-works/pi-durable";
import {retainBashOutputFile} from './saved-bash-output.ts';
import {projectBashOutput} from './bash-output.ts';
import { captureBashDiagnostics } from './bash-diagnostics.ts';
import type { JsonValue } from "@earendil-works/chord/json";
import { createTrackedBashOperations, TrackedBashTimeoutError, type TrackedBashOperationsOptions } from "../../../runtime/src/tools/tracked-bash.ts";

/** Opt-in local tracked-bash port only. Does not qualify arbitrary tools, SSH,
 * context-output persistence or the untouched public SDK local backend.
 * A fresh tool/operations closure is bound per invocation, never globally.
 */
export function createHostBashTool(options: {
  cwd: string;
  authority: { assertAllowed(): void };
  shellPath?: TrackedBashOperationsOptions["shellPath"];
  toolOptions?: Omit<BashToolOptions, "operations" | "shellPath">;
  captureSourceGuard?: (call: { conversationId: import("@earendil-works/pi-durable").ConversationId; taskId: import("@earendil-works/pi-durable").TaskId; toolCallId: string }) => Promise<() => void>;
}) {
  const schema = createBashTool(options.cwd, options.toolOptions);
  return defineTool({
    name: schema.name, description: schema.description, parameters: schema.parameters,
    structuredOutputSchema: schema.outputSchema,
    callers: options.captureSourceGuard ? ["model", "tools"] : ["model"], replay: "unsafe",
    async execute(args, api, context) {
      let sourceGuard: (() => void) | undefined;
      try {
        if (options.captureSourceGuard) {
          sourceGuard = await options.captureSourceGuard({ conversationId: api.conversationId, taskId: api.taskId, toolCallId: api.callId });
        }
      } catch {
        throw new Error("Bash execution no longer authorized");
      }
      let active = true;
      let progressFailed = false;
      const controller = new AbortController();
      const signal = context.abortSignal ? AbortSignal.any([context.abortSignal, controller.signal]) : controller.signal;
      const failProgress = () => {
        progressFailed = true;
        controller.abort(new Error("Bash execution failed"));
      };
      const assertAllowed = () => {
        if (!active || progressFailed || signal.aborted) throw new Error("Bash execution no longer authorized");
        try { options.authority.assertAllowed(); sourceGuard?.(); }
        catch { throw new Error("Bash execution no longer authorized"); }
      };
      const diagnostics = captureBashDiagnostics();
      const operations = createTrackedBashOperations({
        shellPath: options.shellPath,
        captureOutput: diagnostics.append,
        validateSpawn: () => { assertAllowed(); return true; },
      });
      let timeoutFailure: Error | undefined;
      const tool = createBashTool(options.cwd, {
        ...options.toolOptions,
        operations: {
          async exec(...args) {
            try { return await operations.exec(...args); }
            catch (error) {
              // Identify the timeout before the legacy tool can flatten it into
              // an error string containing command output. The Harness retains
              // bounded streamed output separately from this diagnostic.
              if (!(error instanceof TrackedBashTimeoutError) || !Number.isFinite(error.seconds)) throw error;
              const unit = error.seconds === 1 ? 'second' : 'seconds';
              timeoutFailure = new Error(`Command timed out after ${error.seconds} ${unit}`);
              throw timeoutFailure;
            }
          },
        },
      });
      let text = "";
      let updates = Promise.resolve();
      try {
        assertAllowed();
        const result = await tool.execute(api.callId, args, signal, update => {
          if (progressFailed || !active) return;
          try {
            assertAllowed();
            const next = update.content.filter(item => item.type === "text").map(item => item.text).join("");
            if (next.length > text.length && next.startsWith(text)) api.output(next.slice(text.length));
            text = next;
            // Output may revoke authority synchronously. Do not ACK it afterward.
            assertAllowed();
            updates = updates.then(async () => {
              if (progressFailed || !active) return;
              assertAllowed();
              await api.details((update.details ?? null) as JsonValue, context);
            }).catch(() => { failProgress(); });
          } catch {
            failProgress();
          }
        });
        await updates;
        if (progressFailed) throw new Error("Bash execution failed");
        assertAllowed();
        if(result.details?.fullOutputPath)await retainBashOutputFile(api,result.details.fullOutputPath,assertAllowed);
        assertAllowed();
        const execution=projectBashOutput(result.structuredContent,result.details);
        const preview = execution && diagnostics.preview(execution.exitCode === 0);
        const output = !preview ? result.content : [{ type: 'text' as const, text: [
          preview.text.trimEnd() || '(no output)',
          execution.fullOutputPath && `[Saved shell output (capture is bounded): ${execution.fullOutputPath}]`,
          result.details?.fullOutputError && '[Shell output could not be saved.]',
          execution.exitCode !== 0 && `Command exited with code ${execution.exitCode}`,
        ].filter(Boolean).join('\n\n') }];
        return { output, details: execution?{...result.details,exitCode:execution.exitCode,truncated:!!(execution.truncated || result.details?.truncation?.truncated || preview?.omitted)}:result.details as JsonValue | undefined,
          structuredOutput: result.structuredContent as JsonValue | undefined, isError: result.isError };
      } catch (error) {
        await updates;
        if (progressFailed) throw new Error("Bash execution failed");
        assertAllowed();
        if (timeoutFailure && error === timeoutFailure) throw timeoutFailure;
        throw new Error("Bash execution failed");
      } finally { active = false; }
    },
  });
}
