import type { Database } from "bun:sqlite";
import { randomUUID } from "node:crypto";
import { closeSync, constants, fstatSync, linkSync, lstatSync, mkdirSync, openSync, realpathSync, unlinkSync } from "node:fs";
import { open } from "node:fs/promises";
import { join } from "node:path";
import { promisify } from "node:util";
import { gunzip } from "node:zlib";
import { defineTool, type ToolExecutionResult } from "@earendil-works/pi-durable";
import { Type } from "typebox";
import { readAccessConfig } from "../../src/core/config-access.js";
import { DATABASE_ATTACHMENT_MAX_BYTES, isSafeUploadFilename } from "../../src/core/upload-limits.js";
import { assertStillImageEnvelope, resizeBunStillImage, usesBunImagePreview } from "../../src/utils/bun-image-preview.js";
import { isNativeMessageInput, type HostConversationRuntime } from "./host-runtime.js";

const MAX_MEDIA_BYTES = DATABASE_ATTACHMENT_MAX_BYTES;
const MAX_RESULT_BYTES = 5 * 1024 * 1024;
const DEFAULT_RESULT_BYTES = 64 * 1024;
const decodeGzip = promisify(gunzip);
const id = Type.Integer({ minimum: 1, maximum: Number.MAX_SAFE_INTEGER, description: "Media ID from messages in this chat." });
const readParameters = Type.Object({
  id,
  mode: Type.Optional(Type.Union([Type.Literal("auto"), Type.Literal("text"), Type.Literal("image"), Type.Literal("base64")])),
  max_bytes: Type.Optional(Type.Integer({ minimum: 1, maximum: MAX_RESULT_BYTES, description: "Maximum result bytes before base64 encoding (default 64 KiB, max 5 MiB)." })),
}, { additionalProperties: false });
const exportParameters = Type.Object({
  id,
  filename: Type.Optional(Type.String({ minLength: 1, maxLength: 220, description: "Optional filename, not a path." })),
}, { additionalProperties: false });

const text = (value: string) => [{ type: "text" as const, text: value }];
const failed = (value: string): ToolExecutionResult => ({ output: text(value), isError: true });
const unavailable = "No such attachment in this chat. Use messages to find an attachment ID on a user message here.";
const tooLarge = `Attachment exceeds the ${MAX_MEDIA_BYTES / 1024 ** 2} MiB storage read limit. Use the original attachment download in Classic.`;

// A media ID is not a grant. Resolve it through an inbound timeline link, not
// upload metadata, outbound staging, an inline image, or a global media lookup.
const inbound = `FROM media WHERE id=?1 AND EXISTS (
  SELECT 1 FROM message_media AS link JOIN messages AS message ON message.rowid=link.message_rowid
  WHERE link.media_id=?1 AND message.chat_jid=?2 AND message.is_bot_message=0
)`;

type Options = {
  root: Database;
  cwd: string;
  assertOwner(): void;
  runtime(): Pick<HostConversationRuntime, "captureToolSource" | "assertCapturedSourceCurrent">;
};

async function openInbound(options: Options, call: Parameters<HostConversationRuntime["captureToolSource"]>, id: number, signal?: AbortSignal) {
  const checkAccess = () => {
    options.assertOwner(); signal?.throwIfAborted();
    if (readAccessConfig().mode !== "single-user") throw Error("Native attachments require single-user authority");
  };
  checkAccess();
  const runtime = options.runtime();
  const captured = await runtime.captureToolSource(...call);
  const native = captured.native;
  const chat = captured.operation.chatJid;
  const primary = captured.inputs.find(input => input.sourceSeq === captured.operation.primarySourceSeq);
  if (!native || captured.delegateModel || !primary?.submissionId || !chat.startsWith("web:") || captured.inputs.some(input =>
    !isNativeMessageInput(input) || input.chatJid !== chat || input.branchId !== primary.branchId || input.conversationId !== call[0]))
    throw Error("Native attachments require a foreground web message");
  const check = () => { checkAccess(); native.assertCurrent(); runtime.assertCapturedSourceCurrent(captured.inputs); };
  const checkLink = () => {
    check();
    if (!options.root.query(`SELECT 1 ${inbound}`).get(id, chat)) throw Error(unavailable);
  };
  check();
  const row = options.root.query<{ filename: string; content_type: string; gzip: number; data: Uint8Array | null }, [number, string, number]>(
    `SELECT filename,content_type,CASE WHEN json_valid(metadata) THEN json_extract(metadata,'$.compressed')='gzip' ELSE 0 END AS gzip,
      CASE WHEN length(data)<=?3 THEN data END AS data ${inbound}`,
  ).get(id, chat, MAX_MEDIA_BYTES);
  if (!row) throw Error(unavailable);
  if (!row.data) throw Error(tooLarge);
  let bytes: Uint8Array = row.data;
  if (row.gzip) {
    try { bytes = await decodeGzip(bytes, { maxOutputLength: MAX_MEDIA_BYTES }); }
    catch (error) {
      checkLink();
      if ((error as NodeJS.ErrnoException).code === "ERR_BUFFER_TOO_LARGE") throw Error(tooLarge);
      throw Error("This attachment cannot be decoded. Try downloading it from Classic.");
    }
  }
  checkLink();
  const contentType = row.content_type.split(";", 1)[0]!.trim().toLowerCase();
  return { bytes, checkLink, filename: isSafeUploadFilename(row.filename) ? row.filename : `attachment-${id}`,
    contentType: /^[a-z0-9][a-z0-9.+_-]*\/[a-z0-9][a-z0-9.+_-]*$/.test(contentType) ? contentType : "application/octet-stream" };
}

/** Write privately, then publish the complete file without following or replacing an existing name. */
async function exportFile(cwd: string, name: string, bytes: Uint8Array, check: () => void): Promise<string> {
  const workspace = realpathSync(cwd);
  const tmp = join(workspace, "tmp");
  mkdirSync(tmp, { recursive: true });
  if (realpathSync(tmp) !== tmp || !lstatSync(tmp).isDirectory()) throw Error("Workspace tmp must be a real directory, not a symlink.");
  // Linux can pin the directory through publication, even while the pathname
  // changes. Other targets retain the same named directory identity checks.
  const directory = process.platform === "linux" ? openSync(tmp, constants.O_RDONLY | constants.O_DIRECTORY | constants.O_NOFOLLOW) : undefined;
  try {
    const opened = directory === undefined ? lstatSync(tmp) : fstatSync(directory);
    const verifyDirectory = () => {
      const named = lstatSync(tmp);
      if (!named.isDirectory() || opened.dev !== named.dev || opened.ino !== named.ino || realpathSync(cwd) !== workspace || realpathSync(tmp) !== tmp)
        throw Error("Workspace tmp changed during export.");
    };
    const anchor = directory === undefined ? tmp : `/proc/self/fd/${directory}`;
    verifyDirectory(); check();
    const staging = join(anchor, `.attachment-${randomUUID()}.tmp`);
    const file = await open(staging, "wx", 0o600);
    try {
      try { verifyDirectory(); check(); await file.writeFile(bytes); } finally { await file.close(); }
      verifyDirectory(); check();
      linkSync(staging, join(anchor, name));
    } finally { unlinkSync(staging); }
    return `tmp/${name}`;
  } finally { if (directory !== undefined) closeSync(directory); }
}

export function createHostInboundAttachmentTools(options: Options) {
  return [defineTool<typeof readParameters>({
    name: "read_attachment",
    description: "Read an uploaded attachment from a user message in this Classic chat. Use a media ID from messages. Returns bounded text, a raster image, or base64 without writing a file.",
    parameters: readParameters, callers: ["model"], replay: "safe", executionMode: "sequential",
    async execute(args, api, context) {
      const media = await openInbound(options, [api.conversationId, api.taskId, api.callId], args.id, context.abortSignal);
      const limit = args.max_bytes ?? DEFAULT_RESULT_BYTES;
      const { bytes, filename, contentType } = media;
      const mode = args.mode ?? "auto";
      const truncated = bytes.length > limit;
      const details = { id: args.id, filename, content_type: contentType, size: bytes.length, truncated };
      if (mode === "image" || mode === "auto" && contentType.startsWith("image/") && contentType !== "image/svg+xml") {
        if (truncated) return failed("Image exceeds max_bytes. Increase the limit or use export_attachment for the original file.");
        const signature = Buffer.from(bytes.subarray(0, 12));
        if (!(signature.subarray(0, 8).equals(Buffer.from([137,80,78,71,13,10,26,10])) || signature.subarray(0, 3).equals(Buffer.from([255,216,255])) ||
          /^GIF8[79]a/.test(signature.toString("ascii")) || signature.toString("ascii", 0, 4) === "RIFF" && signature.toString("ascii", 8, 12) === "WEBP"))
          return failed("Image must be JPEG, PNG, GIF or WebP. Use export_attachment for the original file.");
        let raster: Buffer;
        try {
          const source = Buffer.isBuffer(bytes) ? bytes : Buffer.from(bytes);
          if (usesBunImagePreview(source)) {
            assertStillImageEnvelope(source);
            ({ data: raster } = await resizeBunStillImage(source, 1600, 1600, { format: "png" }));
          } else {
            const { default: sharp } = await import("sharp");
            raster = await sharp(source, { limitInputPixels: 16_000_000 }).rotate().resize(1600, 1600, { fit: "inside", withoutEnlargement: true }).png().toBuffer();
          }
        } catch {
          media.checkLink();
          return failed("Image could not be decoded. Use export_attachment for the original file.");
        }
        media.checkLink();
        if (raster.length > limit) return failed("Decoded image exceeds max_bytes. Increase the limit or export the original file.");
        return { output: [...text(filename), { type: "image" as const, data: raster.toString("base64"), mimeType: "image/png" }],
          details: { ...details, mode: "image" } };
      }
      const slice = bytes.subarray(0, limit);
      const asText = mode === "text" || mode === "auto" && (contentType.startsWith("text/") || contentType === "image/svg+xml" ||
        /(?:json|xml|yaml|csv|javascript|typescript)$/.test(contentType) || filename.toLowerCase().endsWith(".vtt"));
      const value = asText ? new TextDecoder().decode(slice, { stream: truncated }) : Buffer.from(slice).toString("base64");
      return { output: text(truncated ? `${value}\n\n[truncated to ${limit} bytes]` : value), details: { ...details, mode: asText ? "text" : "base64" } };
    },
  }), defineTool<typeof exportParameters>({
    name: "export_attachment",
    description: "Explicitly copy an uploaded attachment from this Classic chat to workspace tmp. Returns its relative path. Does not overwrite an existing file.",
    parameters: exportParameters, callers: ["model"], replay: "unsafe", executionMode: "sequential",
    async execute(args, api, context) {
      if (args.filename !== undefined && !isSafeUploadFilename(args.filename)) return failed("Provide a safe filename, not a path.");
      const media = await openInbound(options, [api.conversationId, api.taskId, api.callId], args.id, context.abortSignal);
      const filename = args.filename ?? media.filename;
      let path: string;
      try { path = await exportFile(options.cwd, `${args.id}-${filename}`, media.bytes, media.checkLink); }
      catch (error) {
        media.checkLink();
        if ((error as NodeJS.ErrnoException).code === "EEXIST") return failed("That export already exists. Choose a different filename to make another copy.");
        return failed("Could not export into workspace tmp. Check that tmp is a writable local directory, not a symlink.");
      }
      media.checkLink();
      return { output: text(`Exported ${filename} (${media.bytes.length} bytes) to ${path}.`),
        details: { id: args.id, filename, size: media.bytes.length, content_type: media.contentType, output_path: path } };
    },
  })];
}
