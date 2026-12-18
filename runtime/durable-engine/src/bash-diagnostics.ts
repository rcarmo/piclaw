import { DEFAULT_MAX_LINES } from "@earendil-works/pi-coding-agent";

const HEAD_BYTES = 4 * 1024;
const TAIL_BYTES = 8 * 1024;
// Leave room for the omission marker, spool state and exit status.
const PREVIEW_LINES = DEFAULT_MAX_LINES - 10;
const HEAD_LINES = Math.floor(PREVIEW_LINES / 3);
const TAIL_LINES = PREVIEW_LINES - HEAD_LINES;
const lineCount = (text: string) => text.split("\n").length;

function renderFrames(text: string, collapse: boolean) {
  const normalized = text.replaceAll("\r\n", "\n");
  return collapse ? collapseProgress(normalized) : normalized.replaceAll("\r", "\n");
}

// Normalise CRLF and keep the last displayed frame of a progress line. Do not
// touch the live stream, saved output, or Codemode's structured output.
function collapseProgress(text: string): string {
  if (!text.includes("\r")) return text;
  return text.split("\n").map(line => {
    const frame = line.replace(/\r+$/, "");
    return frame.slice(frame.lastIndexOf("\r") + 1);
  }).join("\n");
}

/** Fixed-size byte capture before the tracked shell's live-output cap. */
export function captureBashDiagnostics() {
  const head = Buffer.alloc(HEAD_BYTES), tail = Buffer.alloc(TAIL_BYTES);
  let received = 0, cursor = 0, sawStderr = false;
  return {
    append(chunk: Buffer, stream: "stdout" | "stderr") {
      sawStderr ||= stream === "stderr" && chunk.length > 0;
      if (received < HEAD_BYTES) chunk.copy(head, received, 0, HEAD_BYTES - received);
      received += chunk.length;
      if (chunk.length >= TAIL_BYTES) {
        chunk.copy(tail, 0, chunk.length - TAIL_BYTES);
        cursor = 0;
      } else {
        const first = Math.min(chunk.length, TAIL_BYTES - cursor);
        chunk.copy(tail, cursor, 0, first);
        if (first < chunk.length) chunk.copy(tail, 0, first);
        cursor = (cursor + chunk.length) % TAIL_BYTES;
      }
    },
    preview(succeeded: boolean): { text: string; omitted: boolean } | undefined {
      // A CR can separate real diagnostics in combined streams or failing
      // commands. Keep those frames as separate lines instead of erasing them.
      const collapse = succeeded && !sawStderr;
      if (received <= HEAD_BYTES + TAIL_BYTES) {
        const prefix = head.subarray(0, Math.min(received, HEAD_BYTES));
        const remainder = Math.max(0, received - HEAD_BYTES);
        const start = (cursor + TAIL_BYTES - remainder) % TAIL_BYTES;
        const rest = remainder ? Buffer.concat([tail.subarray(start, start + remainder), tail.subarray(0, Math.max(0, start + remainder - TAIL_BYTES))]) : Buffer.alloc(0);
        const text = Buffer.concat([prefix, rest]).toString("utf8");
        const rendered = renderFrames(text, collapse);
        const lines = rendered.split("\n");
        if (lines.length > PREVIEW_LINES) return {
          text: `${lines.slice(0, HEAD_LINES).join("\n")}\n\n[Middle omitted; ${lines.length - PREVIEW_LINES} preview lines omitted.]\n\n${lines.slice(-TAIL_LINES).join("\n")}`,
          omitted: true,
        };
        return rendered !== text ? { text: rendered, omitted: false } : undefined;
      }
      const headEnd = head.lastIndexOf(0x0a);
      const firstText = new TextDecoder().decode(headEnd >= HEAD_BYTES / 2 ? head.subarray(0, headEnd + 1) : head, { stream: true });
      const last = Buffer.concat([tail.subarray(cursor), tail.subarray(0, cursor)]);
      const newline = last.indexOf(0x0a);
      let start = newline >= 0 && newline < TAIL_BYTES / 2 ? newline + 1 : 0;
      while ((last[start]! & 0xc0) === 0x80) start++;
      const beginning = renderFrames(firstText, collapse).trimEnd();
      const end = renderFrames(last.toString("utf8", start), collapse).trimEnd();
      const first = lineCount(beginning) > HEAD_LINES ? beginning.split("\n").slice(0, HEAD_LINES).join("\n") : beginning;
      const final = lineCount(end) > TAIL_LINES ? end.split("\n").slice(-TAIL_LINES).join("\n") : end;
      return { text: `${first}\n\n[Middle omitted; showing the beginning and end of ${received} source bytes.]\n\n${final}`, omitted: true };
    },
  };
}
