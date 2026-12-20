/** Workspace image operations for the CLI extension host. */
import type { AgentToolResult, ExtensionAPI, ExtensionFactory } from "@earendil-works/pi-coding-agent";
import { basename } from "node:path";
import { getWorkspaceDir } from "../core/config.js";
import { ImageProcessSchema, type ImageProcessParams } from "../utils/image-operation-schema.js";
import { processWorkspaceImage } from "../utils/workspace-images.js";

type ImageProcessUiContext = {
  hasUI?: boolean;
  ui?: {
    setWorkingIndicator: (options?: { frames?: string[]; intervalMs?: number }) => void;
    setWorkingMessage: (message?: string) => void;
  };
};

const IMAGE_PROCESS_WORKING_FRAMES = ["⠋", "⠙", "⠹", "⠸", "⠼", "⠴", "⠦", "⠧", "⠇", "⠏"];

function startImageProcessUiProgress(ctx: ImageProcessUiContext | undefined, message: string): void {
  if (!ctx?.hasUI || !ctx.ui) return;
  ctx.ui.setWorkingIndicator({ frames: IMAGE_PROCESS_WORKING_FRAMES, intervalMs: 90 });
  ctx.ui.setWorkingMessage(message);
}

function finishImageProcessUiProgress(ctx: ImageProcessUiContext | undefined): void {
  if (!ctx?.hasUI || !ctx.ui) return;
  ctx.ui.setWorkingMessage(undefined);
  ctx.ui.setWorkingIndicator({ frames: [] });
}

function describeImageProcessAction(action: string, inputPath: string): string {
  const file = basename(inputPath);
  switch (action) {
    case "resize": return `Image: resizing ${file}…`;
    case "crop": return `Image: cropping ${file}…`;
    case "convert": return `Image: converting ${file}…`;
    case "optimize": return `Image: optimizing ${file}…`;
    case "trim": return `Image: trimming transparent edges from ${file}…`;
    case "rotate": return `Image: rotating ${file}…`;
    case "flip": return `Image: flipping ${file}…`;
    case "blur": return `Image: blurring ${file}…`;
    case "sharpen": return `Image: sharpening ${file}…`;
    case "composite": return `Image: compositing ${file}…`;
    case "svg_render": return `Image: rendering SVG ${file}…`;
    case "frames": return `Image: extracting animation frames from ${file}…`;
    case "spritesheet_to_gif": return `Image: assembling animated GIF from ${file}…`;
    case "metadata": return `Image: inspecting metadata for ${file}…`;
    default: return `Image: processing ${file} (${action})…`;
  }
}

async function executeImageProcess(
  _toolCallId: string,
  params: ImageProcessParams,
  signal?: AbortSignal,
  _update?: unknown,
  ctx?: ImageProcessUiContext,
): Promise<AgentToolResult<Record<string, unknown>>> {
  const showUiProgress = params.action !== "info";
  if (showUiProgress) startImageProcessUiProgress(ctx, describeImageProcessAction(params.action, params.input));
  try {
    const details = await processWorkspaceImage({ cwd: getWorkspaceDir(), args: params, signal, allowAbsolute: true,
      check() { signal?.throwIfAborted(); } });
    const text = details.error === "not_found" ? `File not found: ${params.input}`
      : details.error === "unsupported_action" ? "Deep Zoom tile export has been retired. Use resize or crop for a standalone image."
      : JSON.stringify(details);
    return { content: [{ type: "text", text }], details };
  } catch (error) {
    signal?.throwIfAborted();
    return { content: [{ type: "text", text: error instanceof Error ? error.message : "Image processing failed" }], details: { error: "image_processing_failed" } };
  } finally {
    if (showUiProgress) finishImageProcessUiProgress(ctx);
  }
}

/** Register the same image primitives as the native model host. */
export const imageProcessing: ExtensionFactory = (pi: ExtensionAPI) => {
  pi.on("before_agent_start", async event => ({
    systemPrompt: `${event.systemPrompt}\n\nUse image_process for workspace image edits; keep the original unless asked to overwrite it.`,
  }));
  pi.registerTool({
    name: "image_process",
    label: "image_process",
    description: "Inspect, resize, crop, convert or composite a workspace image; supports SVG, transparency and GIF workflows.",
    promptSnippet: "image_process: work with workspace photos, thumbnails, icons, SVG and GIF files.",
    parameters: ImageProcessSchema,
    execute: executeImageProcess,
  });
};
