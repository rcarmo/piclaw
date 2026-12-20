import { expect, test } from "bun:test";
import "../../helpers.js";
import { mkdirSync, rmSync, writeFileSync } from "fs";
import { join } from "path";

import { handleWorkspaceRaw } from "../../../src/channels/web/handlers/workspace.js";
import { WORKSPACE_DIR } from "../../../src/core/config.js";

function setupWorkspaceFile(filename = "download me.txt", content = "hello\n") {
  const prefix = `workspace-raw-handler-${Date.now()}-${Math.random().toString(36).slice(2)}`;
  const base = join(WORKSPACE_DIR, prefix);
  mkdirSync(base, { recursive: true });
  const filePath = join(base, filename);
  writeFileSync(filePath, content, "utf8");
  return {
    prefix,
    filename,
    cleanup: () => rmSync(base, { recursive: true, force: true }),
  };
}

test("handleWorkspaceRaw adds attachment headers when download=1", async () => {
  const { prefix, filename, cleanup } = setupWorkspaceFile();
  try {
    const response = handleWorkspaceRaw(new Request(
      `https://example.com/workspace/raw?path=${encodeURIComponent(`${prefix}/${filename}`)}&download=1`,
      { method: "GET" },
    ));

    expect(response.status).toBe(200);
    expect(response.headers.get("Content-Disposition")).toBe(`attachment; filename="${filename}"`);
    expect(await response.text()).toBe("hello\n");
  } finally {
    cleanup();
  }
});

test("handleWorkspaceRaw allows inline HTML styling and scripts for workspace HTML previews", async () => {
  const { prefix, filename, cleanup } = setupWorkspaceFile(
    "styled-preview.html",
    '<!doctype html><html><head><style>body{background:#123;color:#fff}</style></head><body><script>window.__ok=1</script><h1>Styled</h1></body></html>',
  );
  try {
    const response = handleWorkspaceRaw(new Request(
      `https://example.com/workspace/raw?path=${encodeURIComponent(`${prefix}/${filename}`)}`,
      { method: "GET" },
    ));

    expect(response.status).toBe(200);
    expect(response.headers.get("Content-Type")).toBe("text/html");
    expect(response.headers.get("Content-Security-Policy")).toContain("script-src 'self' 'unsafe-inline'");
    expect(response.headers.get("Content-Security-Policy")).toContain("style-src 'self' 'unsafe-inline'");
    expect(await response.text()).toContain("Styled");
  } finally {
    cleanup();
  }
});

test("GET workspace file ranges use exact byte offsets; stale resume and HEAD do not return a partial body", async () => {
  const { prefix, filename, cleanup } = setupWorkspaceFile("range.txt", "0123456789");
  const url = `http://127.0.0.1/workspace/raw?path=${encodeURIComponent(`${prefix}/${filename}`)}`;
  const server = Bun.serve({ hostname: "127.0.0.1", port: 0, fetch: handleWorkspaceRaw });
  const fetchRange = (range: string, method = "GET", extra: Record<string, string> = {}) =>
    fetch(new URL(new URL(url).pathname + new URL(url).search, server.url), { method, headers: { Range: range, ...extra } });
  try {
    for (const [range, contentRange, value] of [["bytes=2-4", "bytes 2-4/10", "234"], ["bytes=7-", "bytes 7-9/10", "789"], ["bytes=-3", "bytes 7-9/10", "789"]] as const) {
      const response = await fetchRange(range);
      expect(response.status).toBe(206);
      expect(response.headers.get("Content-Range")).toBe(contentRange);
      expect(await response.text()).toBe(value);
    }
    const unsatisfiable = await fetchRange("bytes=10-");
    expect(unsatisfiable.status).toBe(416);
    expect(unsatisfiable.headers.get("Content-Range")).toBe("bytes */10");
    await unsatisfiable.text();
    const multipart = await fetchRange("bytes=0-1,4-5");
    expect(multipart.status).toBe(200);
    expect(await multipart.text()).toBe("0123456789");
    writeFileSync(join(WORKSPACE_DIR, prefix, filename), "changed file");
    const stale = await fetchRange("bytes=2-4", "GET", { "If-Range": '"old"' });
    expect(stale.status).toBe(200);
    expect(await stale.text()).toBe("changed file");
    const head = await fetchRange("bytes=2-4", "HEAD");
    expect(head.status).toBe(200);
    expect(head.headers.get("Content-Length")).toBe("12");
    expect(await head.text()).toBe("");
  } finally { server.stop(true); cleanup(); }
});
