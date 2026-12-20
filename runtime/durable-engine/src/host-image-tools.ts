import { closeSync, constants, fstatSync, linkSync, lstatSync, mkdtempSync, openSync, readSync, realpathSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { dirname, extname, isAbsolute, join, relative, resolve } from "node:path";
import { defineTool } from "@earendil-works/pi-durable";
import { Type } from "typebox";
import { describeImageHelp, imageHelpDescription, ImageHelpParameters } from "../../src/extensions/image-help.js";
import { MAX_PREVIEW_PIXELS, usesBunImagePreview } from "../../src/utils/bun-image-preview.js";
import type { HostConversationRuntime } from "./host-runtime.js";

const actions = ["info", "resize", "convert", "optimize", "rotate", "flip"] as const;
const dimension = Type.Integer({ minimum: 1, maximum: 4096 });
const formats = Type.Union([Type.Literal("png"), Type.Literal("jpeg"), Type.Literal("webp")]);
const parameters = Type.Object({
  action: Type.Union(actions.map(action => Type.Literal(action))),
  input: Type.String({ minLength: 1, maxLength: 4096, description: "Workspace-relative JPEG, PNG or still WebP file." }),
  output: Type.Optional(Type.String({ minLength: 1, maxLength: 4096, description: "Workspace-relative destination. Omit for a new file beside input." })),
  width: Type.Optional({ ...dimension, description: "Resize target width." }),
  height: Type.Optional({ ...dimension, description: "Resize target height." }),
  fit: Type.Optional(Type.Union([Type.Literal("inside"), Type.Literal("fill")], { description: "Resize inside the target box without enlargement (default) or stretch to exact dimensions." })),
  format: Type.Optional({ ...formats, description: "Output encoding. Inferred from output extension, otherwise the input format." }),
  quality: Type.Optional(Type.Integer({ minimum: 1, maximum: 100, description: "JPEG or WebP quality. Default 80." })),
  angle: Type.Optional(Type.Union([Type.Literal(90), Type.Literal(180), Type.Literal(270)], { description: "Clockwise rotation in degrees. Default 90." })),
  overwrite: Type.Optional(Type.Boolean({ description: "Replace an existing regular file, including the input only when explicit. Default false." })),
}, { additionalProperties: false });
const MAX_INPUT_BYTES = 16 * 1024 * 1024;

function inside(root: string, logical: string) {
  const path = resolve(root, logical);
  const rel = relative(root, path);
  if (!rel || rel === ".." || rel.startsWith("../") || rel.startsWith("..\\") || isAbsolute(rel) || isAbsolute(logical)) {
    throw Error("Use a file path relative to the workspace");
  }
  return path;
}

function readInput(path: string): Buffer {
  const fd = openSync(path, constants.O_RDONLY | constants.O_NONBLOCK | constants.O_NOFOLLOW);
  try {
    const stat = fstatSync(fd);
    if (!stat.isFile() || stat.size > MAX_INPUT_BYTES) throw Error("Image input must be a regular file no larger than 16 MiB");
    const bytes = Buffer.alloc(stat.size + 1);
    let read = 0;
    for (let count; read < bytes.length && (count = readSync(fd, bytes, read, bytes.length - read, read));) read += count;
    if (read !== stat.size) throw Error("Image input changed during read");
    return bytes.subarray(0, read);
  } finally { closeSync(fd); }
}

function formatFromPath(path: string) {
  const ext = extname(path).toLowerCase();
  return ext === ".jpg" || ext === ".jpeg" ? "jpeg" : ext === ".png" ? "png" : ext === ".webp" ? "webp" : undefined;
}

function writeOutput(root: string, logical: string, bytes: Buffer, overwrite: boolean) {
  const path = inside(root, logical);
  const directory = dirname(path);
  if (realpathSync(directory) !== directory) throw Error("Output directory must not be a symlink");
  const current = lstatSync(path, { throwIfNoEntry: false });
  if (current && (!overwrite || !current.isFile())) throw Error("Output already exists; choose a different name or explicitly overwrite a regular file");
  const scratch = mkdtempSync(join(directory, ".piclaw-image-"));
  const staged = join(scratch, "image");
  try {
    writeFileSync(staged, bytes, { mode: 0o600, flag: "wx" });
    if (overwrite) renameSync(staged, path);
    else linkSync(staged, path);
  } finally { rmSync(scratch, { recursive: true, force: true }); }
}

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
      const details = describeImageHelp(args, parameters.properties, actions);
      return answer(details, "error" in details);
    },
  });
  const process = defineTool({
    name: "image_process", description: "Inspect, resize, convert, optimize, rotate or flip a workspace JPEG, PNG or still WebP. Use image_help for focused operation help and thumbnail or conversion recipes. Does not overwrite by default.",
    parameters, replay: "unsafe", callers: ["model"], executionMode: "sequential",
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
        const path = inside(root, args.input);
        if (realpathSync(path) !== path) throw Error("Image input must not be a symlink");
        const bytes = readInput(path);
        if (!usesBunImagePreview(bytes)) throw Error("Expected a JPEG, PNG or still WebP");
        // APNG uses PNG's signature but cannot be treated as a still. Reject its animation control chunk before IDAT.
        if (bytes[0] === 137) for (let offset = 8; offset + 12 <= bytes.length;) {
          const kind = bytes.toString("ascii", offset + 4, offset + 8);
          if (kind === "acTL") throw Error("Animated PNG is not supported by this tool");
          if (kind === "IDAT") break;
          offset += bytes.readUInt32BE(offset) + 12;
        }
        const image = new Bun.Image(bytes, { maxPixels: MAX_PREVIEW_PIXELS, autoOrient: true });
        const { width, height, format } = await image.metadata();
        check(); captured.native.assertCurrent();
        if (format !== "png" && format !== "jpeg" && format !== "webp") throw Error("Unsupported image format");
        if (args.action === "info") return answer({ action: args.action, input: args.input, width, height, format });
        if (args.action === "resize") {
          if (!args.width && !args.height) throw Error("Resize requires width or height");
          image.resize(args.width ?? Math.max(1, Math.round(width * args.height! / height)),
            args.height ?? Math.max(1, Math.round(height * args.width! / width)),
            { fit: args.fit ?? "inside", withoutEnlargement: args.fit !== "fill" });
        } else if (args.action === "rotate") image.rotate(args.angle ?? 90);
        else if (args.action === "flip") image.flip().flop();
        const outputFormat = args.format ?? (args.output ? formatFromPath(args.output) : format);
        if (!outputFormat || args.output && formatFromPath(args.output) !== outputFormat) throw Error("Match the output extension to PNG, JPEG or WebP");
        const output = args.output ?? `${args.input.slice(0, args.input.length - extname(args.input).length)}-${args.action}.${outputFormat === "jpeg" ? "jpg" : outputFormat}`;
        const quality = args.quality ?? 80;
        const encoded = await (outputFormat === "png" ? image.png() : outputFormat === "jpeg" ? image.jpeg({ quality }) : image.webp({ quality })).buffer();
        check(); captured.native.assertCurrent();
        writeOutput(root, output, encoded, !!args.overwrite);
        return answer({ action: args.action, input: args.input, output, width: image.width, height: image.height, format: outputFormat, bytes: encoded.byteLength });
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
