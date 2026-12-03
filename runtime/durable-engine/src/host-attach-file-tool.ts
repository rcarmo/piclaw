import type { Database } from "bun:sqlite";
import { createHash } from "node:crypto";
import { constants } from "node:fs";
import { lstat, open, realpath } from "node:fs/promises";
import { basename, isAbsolute, relative, resolve, sep } from "node:path";
import { defineTool } from "@earendil-works/pi-durable";
import { Type } from "typebox";
import { readAccessConfig } from "../../src/core/config-access.js";
import { getWebRuntimeConfig } from "../../src/core/config.js";
import { DATABASE_ATTACHMENT_MAX_BYTES, isSafeUploadFilename } from "../../src/core/upload-limits.js";
import { admitSqliteWrite } from "../../src/db/sqlite-async-admission.js";
import { resolveAudioContentType } from "../../src/utils/audio-media.js";
import { resolveAcceptedMessageThread } from "./host-message-thread.js";
import { isNativeMessageInput, type HostConversationRuntime, type HostInputBinding } from "./host-runtime.js";

const MAX_FILES = 8;
const MAX_STAGED_FILES = 64;
const MAX_STAGED_BYTES = 8 * DATABASE_ATTACHMENT_MAX_BYTES;
const parameters = Type.Object({
  path: Type.String({ minLength: 1, maxLength: 4096, description: "Local file inside the workspace." }),
  name: Type.Optional(Type.String({ minLength: 1, maxLength: 220, description: "Optional download filename, not a path." })),
}, { additionalProperties: false });

/** Snapshot a regular workspace file without an open-ended read or following a
 * final symlink. Do not return or log absolute paths from filesystem errors. */
async function snapshot(cwd: string, path: string, limit: number, check: () => void) {
  const inside = (root: string, file: string) => {
    const rel = relative(root, file);
    return rel && rel !== ".." && !rel.startsWith(`..${sep}`) && !isAbsolute(rel);
  };
  try {
    check();
    const lexical = resolve(cwd, path);
    if (!inside(cwd, lexical) || /[\p{Cc}\p{Cf}]/u.test(path)) throw Error();
    const root = await realpath(cwd);
    const target = resolve(root, relative(cwd, lexical));
    if (await realpath(target) !== target) throw Error();
    const named = await lstat(target, { bigint: true });
    if (!named.isFile() || named.nlink !== 1n) throw Error();
    if (named.size > BigInt(limit)) throw new AttachmentSizeError(limit);
    check();
    const handle = await open(target, constants.O_RDONLY | constants.O_NONBLOCK | constants.O_NOFOLLOW);
    try {
      const same = (stat: typeof named) => stat.isFile() && stat.nlink === 1n && stat.dev === named.dev && stat.ino === named.ino &&
        stat.size === named.size && stat.mtimeNs === named.mtimeNs && stat.ctimeNs === named.ctimeNs;
      if (!same(await handle.stat({ bigint: true }))) throw Error();
      if (process.platform === "linux" && await realpath(`/proc/self/fd/${handle.fd}`) !== target) throw Error();
      check();
      const data = Buffer.alloc(Number(named.size));
      let offset = 0;
      while (offset < data.length) {
        const { bytesRead } = await handle.read(data, offset, Math.min(1024 * 1024, data.length - offset), offset);
        check();
        if (!bytesRead) throw Error();
        offset += bytesRead;
      }
      if (!same(await handle.stat({ bigint: true })) || await realpath(cwd) !== root || await realpath(target) !== target ||
          !same(await lstat(target, { bigint: true }))) throw Error();
      check();
      const mime = Bun.file(target).type.split(";", 1)[0]?.toLowerCase();
      const contentType = resolveAudioContentType(mime, target) || mime || "application/octet-stream";
      return { data, contentType };
    } finally { await handle.close(); }
  } catch (error) {
    check();
    if (error instanceof AttachmentSizeError) throw error;
    throw Error("Attachment must be a readable, unchanged regular file inside the workspace (no symlinks or hard links).");
  }
}

class AttachmentSizeError extends Error {
  constructor(limit: number) { super(`Attachment exceeds the ${limit}-byte limit. Give the workspace path instead.`); }
}

const match = "chat_jid=? AND source_id=? AND incarnation=? AND conversation_id=? AND submission_id=?";
const identity = (source: HostInputBinding) => [source.chatJid, source.sourceId, source.incarnation, source.conversationId, source.submissionId] as const;

export function createHostAttachFileTool(options: {
  root: Database;
  cwd: string;
  assertOwner(): void;
  runtime(): Pick<HostConversationRuntime, "captureToolSource">;
}) {
  return defineTool<typeof parameters>({
    name: "attach_file",
    description: "Stage a local workspace file as a download card on this turn's final Classic reply. No separate post is sent. Give the workspace path if the tool is unavailable or rejects the file.",
    parameters, callers: ["model"], replay: "unsafe", executionMode: "sequential",
    async execute(args, api, context) {
      const assertAccess = () => {
        options.assertOwner(); context.abortSignal?.throwIfAborted();
        if (readAccessConfig().mode !== "single-user") throw Error("Native attachments require single-user authority");
      };
      assertAccess();
      const captured = await options.runtime().captureToolSource(api.conversationId, api.taskId, api.callId);
      const source = captured.inputs[0], native = captured.native;
      if (!native || captured.delegateModel || !source || !source.submissionId || source.conversationId !== api.conversationId ||
          !source.chatJid.startsWith("web:") || captured.inputs.some(input => !isNativeMessageInput(input) ||
            input.chatJid !== source.chatJid || input.branchId !== source.branchId || input.conversationId !== source.conversationId))
        throw Error("Native attachments require a foreground web message");
      const check = () => { assertAccess(); native.assertCurrent(); };
      check();
      const filename = args.name ?? basename(args.path);
      if (!isSafeUploadFilename(filename)) throw Error("Provide a safe download filename");
      const limit = Math.min(DATABASE_ATTACHMENT_MAX_BYTES, Math.max(1, Math.round(getWebRuntimeConfig().workspaceUploadLimitMb * 1024 * 1024)));
      const { data, contentType } = await snapshot(options.cwd, args.path, limit, check);
      check();
      const digest = createHash("sha256").update(data).digest("hex");
      const invocation = createHash("sha256").update(JSON.stringify([api.taskId, api.callId])).digest("hex");
      const { root } = options;
      await admitSqliteWrite(root, () => {
        resolveAcceptedMessageThread(root, source);
        const prior = root.query<{ invocation: string; filename: string; content_type: string; sha256: string; size: number }, [string, string, string, number, number | null]>(
          `SELECT invocation,filename,content_type,sha256,length(data) AS size FROM native_answer_attachments WHERE ${match}`).all(...identity(source));
        const duplicate = prior.find(row => row.invocation === invocation);
        if (duplicate) {
          if (duplicate.filename !== filename || duplicate.content_type !== contentType || duplicate.sha256 !== digest || duplicate.size !== data.length)
            throw Error("Attachment invocation identity changed");
          return;
        }
        if (prior.length >= MAX_FILES || prior.reduce((total, row) => total + row.size, data.length) > DATABASE_ATTACHMENT_MAX_BYTES)
          throw Error("Reply attachment limit reached (8 files, 32 MiB total)");
        const { files, bytes } = root.query<{ files: number; bytes: number }, []>(
          "SELECT count(*) AS files,coalesce(sum(length(data)),0) AS bytes FROM native_answer_attachments").get()!;
        if (files >= MAX_STAGED_FILES || bytes + data.length > MAX_STAGED_BYTES) throw Error("Pending attachment storage is full");
        root.query(`INSERT INTO native_answer_attachments (chat_jid,source_id,incarnation,conversation_id,submission_id,invocation,filename,content_type,sha256,data)
          VALUES (?,?,?,?,?,?,?,?,?,?)`).run(...identity(source), invocation, filename, contentType, digest, data);
      }, check, context.abortSignal, undefined, options.assertOwner);
      return { output: [{ type: "text", text: `Staged ${filename} (${data.length} bytes) for this reply. It will be published only with the final reply.` }],
        details: { staged: true, filename, size: data.length, content_type: contentType } };
    },
  });
}

export function hasNativeAnswerAttachments(root: Database, source: HostInputBinding): boolean {
  return source.chatJid.startsWith("web:") && !!root.query(`SELECT 1 FROM native_answer_attachments WHERE ${match} LIMIT 1`).get(...identity(source));
}

/** Called in the same writer transaction as the verified terminal projection.
 * Until this commits, staged bytes cannot be read through the media endpoint. */
export function takeNativeAnswerAttachments(root: Database, source: HostInputBinding, publish: boolean) {
  if (!root.inTransaction) throw Error("Native attachments require a publication transaction");
  const mediaIds: number[] = [];
  const blocks: { type: "file"; name: string; filename: string; mime_type: string; size: number }[] = [];
  if (!source.chatJid.startsWith("web:")) return { mediaIds, blocks };
  if (publish) {
    const rows = root.query<{ rowid: number; filename: string; content_type: string; size: number }, [string, string, string, number, number | null]>(
      `SELECT rowid,filename,content_type,length(data) AS size FROM native_answer_attachments WHERE ${match} ORDER BY rowid`).all(...identity(source));
    for (const row of rows) {
      const result = root.query(`INSERT INTO media (filename,content_type,data,metadata)
        SELECT filename,content_type,data,json_object('size',length(data),'kind','file') FROM native_answer_attachments WHERE rowid=?`).run(row.rowid);
      if (result.changes !== 1) throw Error("Staged attachment disappeared");
      mediaIds.push(Number(result.lastInsertRowid));
      blocks.push({ type: "file", name: row.filename, filename: row.filename, mime_type: row.content_type, size: row.size });
    }
  }
  root.query(`DELETE FROM native_answer_attachments WHERE ${match}`).run(...identity(source));
  return { mediaIds, blocks };
}
