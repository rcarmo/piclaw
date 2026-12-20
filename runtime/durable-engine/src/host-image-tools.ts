import { realpathSync } from "node:fs";
import { defineTool } from "@earendil-works/pi-durable";
import { describeImageHelp, imageHelpDescription, ImageHelpParameters } from "../../src/extensions/image-help.js";
import { ImageProcessSchema } from "../../src/utils/image-operation-schema.js";
import { imageActions, processWorkspaceImage } from "../../src/utils/workspace-images.js";
import type { HostConversationRuntime } from "./host-runtime.js";

const answer = (value: object, isError = false) => ({ output: [{ type: "text" as const, text: JSON.stringify(value) }], isError });

export function createHostImageTools(options: {
  cwd: string;
  assertOwner(): void;
  runtime(): Pick<HostConversationRuntime, "captureToolSource" | "assertCapturedSourceCurrent">;
}) {
  const root = realpathSync(options.cwd);
  const help = defineTool({
    name: "image_help", description: imageHelpDescription, parameters: ImageHelpParameters, replay: "safe", callers: ["model"], executionMode: "sequential",
    async execute(args, api, context) {
      const check = () => { options.assertOwner(); context.abortSignal?.throwIfAborted(); };
      check();
      const agent = await api.agent(context);
      check();
      if (!agent.tools.some(tool => tool.name === "image_process")) {
        return answer({ available: false, reason: "image_process is not offered in this turn." });
      }
      const details = describeImageHelp(args, ImageProcessSchema, imageActions);
      return answer(details, "error" in details);
    },
  });
  const process = defineTool({
    name: "image_process", description: "Inspect, resize, crop, convert or composite workspace images; supports SVG, transparency and GIF workflows. Use image_help for focused operation parameters and recipes.",
    parameters: ImageProcessSchema, replay: "unsafe", callers: ["model"], executionMode: "sequential",
    async execute(args, api, context) {
      const checkOwner = () => { options.assertOwner(); context.abortSignal?.throwIfAborted(); };
      checkOwner();
      const runtime = options.runtime();
      const captured = await runtime.captureToolSource(api.conversationId, api.taskId, api.callId);
      const check = () => { checkOwner(); runtime.assertCapturedSourceCurrent(captured.inputs); };
      check();
      // This native port is foreground model-only and does not inherit tools into delegates.
      if (!captured.native || captured.delegateModel) throw Error("Image tools require a foreground model invocation");
      captured.native.assertCurrent();
      try {
        const details = await processWorkspaceImage({ cwd: root, args, signal: context.abortSignal, autoOrient: true,
          check() { check(); captured.native!.assertCurrent(); } });
        return answer(details, !!details.error);
      } catch (error) {
        check(); captured.native.assertCurrent();
        // Keep host path details out of failures from filesystem syscalls.
        const reason = error instanceof Error && !("code" in error) ? error.message : "Unable to read or write the workspace image";
        return answer({ error: reason }, true);
      }
    },
  });
  return [help, process];
}
