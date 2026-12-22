import { accessSync, constants, existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from "node:fs";
import { delimiter, extname, join } from "node:path";
import {
  createReadToolDefinition, createWriteToolDefinition, createEditToolDefinition,
  createLsToolDefinition, createFindToolDefinition, type ToolDefinition,
} from "../../src/durable-legacy-sdk.js";
import type { JsonValue } from "@earendil-works/chord/json";
import type { TSchema } from "typebox";
import { createHostTool } from "./host-tools.js";
import { createHostBashTool } from "./host-bash.js";
import { runHostToolProcess } from "../../src/agent-pool/host-tool-process.js";
import { createHostGrepDefinition } from "../../src/agent-pool/host-grep.js";
import { createHostSshFileTool } from './host-ssh-files.js';
import type { HostSshConnection } from './host-ssh-transport.js';
import type { SshCall } from './host-ssh-tool.js';

export type HostSshRoute = (source: (() => void) | undefined, call: SshCall, assert: () => void, signal?: AbortSignal) => Promise<HostSshConnection | undefined>;

const EDIT_EXCERPT_CHARS = 3000;

/** Existing public host definitions, with fresh invocation-local operation ports.
 * Synchronous filesystem calls deliberately close the check/async-write gap: the
 * owner check and syscall share one JS turn, even after SDK path/queue awaits.
 * Single-user root policy permits absolute paths, as does the legacy host SDK;
 * this is not a new filesystem sandbox or family-mode permission grant.
 */
export function createHostBuiltinTools(options: {
  cwd: string;
  authority: { assertAllowed(): void };
  shellPath?: () => string | undefined;
  signal?: AbortSignal;
  names?: readonly string[];
  connectSsh?: HostSshRoute;
  captureSourceGuard?: (call: { conversationId: import("@earendil-works/pi-durable").ConversationId; taskId: import("@earendil-works/pi-durable").TaskId; toolCallId: string }) => Promise<() => void>;
}) {
  // Capture the approved callback, not a mutable caller-owned options object.
  // Its closure still observes live owner/lifetime state on every effect.
  const { cwd, shellPath, signal: lifetime, connectSsh } = options;
  const assertAuthority = options.authority.assertAllowed.bind(options.authority);
  const names = [...(options.names ?? ["read", "bash", "edit", "write", "find", "ls", "grep"])];
  type Definition = ToolDefinition<TSchema, JsonValue>;
  const build = (name: string, assert: () => void, signal?: AbortSignal, track: (pending: Promise<unknown>) => void = () => {}): Definition => {
    const readFile = async (path: string) => { assert(); return readFileSync(path); };
    const writeFile = async (path: string, content: string) => { assert(); writeFileSync(path, content, "utf8"); };
    const exists = (path: string) => { assert(); return existsSync(path); };
    const stat = (path: string) => { assert(); return statSync(path); };
    switch (name) {
      case "read": {
        const definition = createReadToolDefinition(cwd, { operations: {
          readFile, access: async path => { assert(); accessSync(path, constants.R_OK); },
          detectImageMimeType: async path => {
            assert();
            const mime: Record<string, string> = { ".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".gif": "image/gif", ".webp": "image/webp", ".bmp": "image/bmp" };
            return mime[extname(path).toLowerCase()];
          },
        } });
        // Model-only bridge retains native text/image blocks, not codemode's
        // structured-content channel (which this bridge does not implement).
        const { outputSchema: _schema, ...modelDefinition } = definition;
        return modelDefinition as unknown as Definition;
      }
      case "write": return createWriteToolDefinition(cwd, { operations: {
        writeFile, mkdir: async path => { assert(); mkdirSync(path, { recursive: true }); },
      } }) as unknown as Definition;
      case "edit": {
        let validating = false;
        const edit = createEditToolDefinition(cwd, { operations: {
          async readFile(path) {
            assert();
            const bytes = readFileSync(path);
            validating = true;
            return bytes;
          },
          writeFile(path, content) {
            validating = false;
            return writeFile(path, content);
          },
          access: async path => { assert(); accessSync(path, constants.R_OK | constants.W_OK); },
        } });
        const execute: typeof edit.execute = async (...call) => {
          try { return await edit.execute(...call); }
          catch (error) {
            // The pinned SDK validates inside its mutation queue, after the
            // authorised read and before any write. Do not reinterpret a
            // filesystem or authority failure, even with identical spelling.
            if (!validating || signal?.aborted || !(error instanceof Error)) throw error;
            const suffix = ` overlap in ${call[1].path}. Merge them into one edit or target disjoint regions.`;
            if (!error.message.endsWith(suffix) || !/^edits\[\d+\] and edits\[\d+\]$/.test(error.message.slice(0, -suffix.length))) throw error;
            assert();
            return { isError: true, details: undefined, content: [{ type: "text", text: "Edit replacements overlap. Merge them into one edit or target disjoint regions." }] };
          }
        };
        return { ...edit, execute } as unknown as Definition;
      }
      case "ls": return createLsToolDefinition(cwd, { operations: {
        exists, stat, readdir: path => { assert(); return readdirSync(path); },
      } }) as unknown as Definition;
      case "grep": return createHostGrepDefinition(cwd, assert) as unknown as Definition;
      case "find": return createFindToolDefinition(cwd, { operations: {
        exists, glob(pattern, cwd, { ignore, limit }) {
          const pending = (async () => {
          // Use the existing host fd binary only; never SDK auto-downloads.
          const binary = (process.env.PATH ?? "").split(delimiter).flatMap(dir => [join(dir, "fd"), join(dir, "fdfind")]).find(exists);
          if (!binary) throw Error("Host find requires an installed fd binary");
          const args = ["--glob", "--color=never", "--hidden", "--no-require-git", "--max-results", String(limit)];
          for (const item of ignore) args.push("--exclude", item);
          if (pattern.includes("/")) { args.push("--full-path"); if (!pattern.startsWith("/") && !pattern.startsWith("**/")) pattern = `**/${pattern}`; }
          args.push("--", pattern, cwd);
          // No shell or SDK download path. Admission and the actual spawn share
          // one turn; the invocation/lifetime signal owns the tracked group.
          const result = await runHostToolProcess(binary, args, cwd, assert, signal);
          if (result.code !== 0) throw Error("Host find failed");
          return result.stdout.trim().split("\n").filter(Boolean);
          })();
          track(pending);
          return pending;
        },
      } }) as unknown as Definition;
      default: throw Error(`Host builtin unavailable: ${name}: no qualified effect port`);
    }
  };
  return names.map(name => {
    if (name === 'bash' || name === 'local_bash') return createHostBashTool({ cwd, shellPath, name,
      connectSsh: name === 'bash' ? connectSsh : undefined,
      authority: { assertAllowed: assertAuthority }, captureSourceGuard: options.captureSourceGuard });
    const schema = build(name, assertAuthority);
    return createHostTool(schema, {
      authority: { check: assertAuthority }, effectFence: "host-effect-port",
      async invoke(args, call) {
        const signals = [lifetime, call.signal].filter((signal): signal is AbortSignal => !!signal);
        const signal = signals.length ? AbortSignal.any(signals) : undefined;
        const pending = new Set<Promise<unknown>>();
        const track = <T>(operation: Promise<T>) => {
          pending.add(operation);
          void operation.finally(() => pending.delete(operation)).catch(() => {});
          return operation;
        };
        const sourceGuard = options.captureSourceGuard ? await options.captureSourceGuard(call) : undefined;
        const assert = () => { call.assertAllowed(); sourceGuard?.(); signal?.throwIfAborted(); };
        assert();
        const remote = connectSsh ? await connectSsh(sourceGuard, call, assert, signal) : undefined;
        // Recheck after asynchronous routing. Without a router, keep the
        // original local admission sequence and let the effect port recheck.
        try {
          if (connectSsh) assert();
          const tool = remote ? createHostSshFileTool(name, cwd, remote, track) as unknown as Definition
            : build(name, assert, signal, track);
          const result = await tool.execute(call.toolCallId, args, signal, call.onUpdate, undefined as never);
          assert();
          if (result.isError) return result;
          if (name === "edit" && result.details && typeof result.details === "object" && !Array.isArray(result.details)) {
            const { diff } = result.details;
            if (typeof diff === "string" && diff) {
              let excerpt = diff;
              if (diff.length > EDIT_EXCERPT_CHARS) {
                // Prefer a complete line, but do not spend the entire receipt
                // on context when the first changed line alone is very wide.
                const end = diff.lastIndexOf("\n", EDIT_EXCERPT_CHARS);
                excerpt = diff.slice(0, Math.max(0, end));
                if (!/^[+-]/m.test(excerpt)) {
                  const start = diff.search(/^[+-]/m);
                  excerpt = diff.slice(Math.max(0, start), Math.max(0, start) + EDIT_EXCERPT_CHARS).replace(/[\uD800-\uDBFF]$/, "");
                }
                excerpt += "\n[Diff excerpt limited.]";
              }
              return { ...result, content: [...result.content, { type: "text" as const, text: excerpt }] };
            }
          }
          if (name === "read" && args && typeof args === "object" && "path" in args && typeof args.path === "string" && result.content.some(item => item.type === "image")) {
            const filename = JSON.stringify(args.path).slice(0, 1024);
            return { ...result, content: result.content.map(item => item.type === "text" && item.text.startsWith("Read image file [")
              ? { ...item, text: `Read image ${filename} ${item.text.slice("Read image file ".length)}` } : item) };
          }
          return result;
        } finally {
          // SDK tools can reject on abort while an operation is finishing.
          // Join the physical work before retiring connection material.
          await Promise.allSettled(pending);
          remote?.dispose();
        }
      },
    }, { callers: options.captureSourceGuard ? ["model", "tools"] : ["model"] });
  });
}
