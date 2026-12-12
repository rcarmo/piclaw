/**
 * editor-vendor-route.ts — Serves editor vendor assets via the extension-route registry.
 *
 * This lets the browser-side editor bundle import CodeMirror directly from
 * /editor-vendor/* without baking the large vendor payload into classic/dist.
 *
 * Registered as a side effect when imported by request-router-service.ts.
 */

import { compiledCompanionPath } from "../../../runtime/compiled-companion.js";
import { createHash } from "node:crypto";
import { dirname, extname, resolve } from "node:path";
import { readFileSync, realpathSync, statSync } from "node:fs";
import { registerExtensionRoute } from "./extension-routes.js";
import { getRuntimeRoot } from "../../../core/config.js";
import { isRealPathWithin } from "../../../utils/path-safety.js";
import { negotiateEncoding, type NegotiableEncoding } from "./content-encoding.js";

const EXT_DIR = resolve(
  getRuntimeRoot(resolve(import.meta.dir, "..", "..", "..", "..")),
  "extensions",
  "viewers",
  "editor",
);
const VENDOR_DIR = compiledCompanionPath("editor") ?? resolve(EXT_DIR, "vendor");
const ROUTE_PREFIX = "/editor-vendor";
const VENDOR_META_PATH = resolve(VENDOR_DIR, "codemirror.meta.json");
const CONTENT_ETAG_CACHE = new Map<string, {
  dev: number;
  ino: number;
  ctimeMs: number;
  mtimeMs: number;
  size: number;
  sha256: string;
}>();
const VENDOR_META_CACHE = new Map<string, { mtimeMs: number; version: string | null }>();

const MIME_TYPES: Record<string, string> = {
  ".js": "application/javascript; charset=utf-8",
  ".map": "application/json; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".css": "text/css; charset=utf-8",
};

function getMimeType(filePath: string): string {
  return MIME_TYPES[extname(filePath).toLowerCase()] || "application/octet-stream";
}

function contentEtag(filePath: string, stats: {
  dev: number | bigint;
  ino: number | bigint;
  ctimeMs: number | bigint;
  mtimeMs: number | bigint;
  size: number | bigint;
}, tag: "br" | "gz" | "id"): string {
  const dev = Number(stats.dev);
  const ino = Number(stats.ino);
  const ctimeMs = Number(stats.ctimeMs);
  const mtimeMs = Number(stats.mtimeMs);
  const size = Number(stats.size);
  const cached = CONTENT_ETAG_CACHE.get(filePath);
  let sha256: string;
  if (cached?.dev === dev && cached.ino === ino && cached.ctimeMs === ctimeMs && cached.mtimeMs === mtimeMs && cached.size === size) {
    sha256 = cached.sha256;
  } else {
    sha256 = createHash("sha256").update(readFileSync(filePath)).digest("hex");
    CONTENT_ETAG_CACHE.set(filePath, { dev, ino, ctimeMs, mtimeMs, size, sha256 });
  }
  return `"${sha256.slice(0, 24)}-${tag}"`;
}

function matchesIfNoneMatch(req: Request, etag: string): boolean {
  if (req.method !== "GET" && req.method !== "HEAD") return false;
  const value = req.headers.get("If-None-Match") || "";
  if (/^\s*\*\s*$/.test(value)) return true;
  for (const match of value.matchAll(/(?:W\/)?"[^"]*"/g)) {
    const token = match[0];
    if (token.replace(/^W\//, "") === etag.replace(/^W\//, "")) return true;
  }
  return false;
}

function getCodemirrorVendorVersion(): string | null {
  const stats = statSync(VENDOR_META_PATH, { throwIfNoEntry: false });
  if (!stats?.isFile()) return null;
  const cached = VENDOR_META_CACHE.get(VENDOR_META_PATH);
  if (cached?.mtimeMs === stats.mtimeMs) return cached.version;

  let version: string | null = null;
  try {
    const meta = JSON.parse(readFileSync(VENDOR_META_PATH, "utf8"));
    if (typeof meta.sha256 === "string") version = meta.sha256.slice(0, 12);
  } catch {
    version = null;
  }
  VENDOR_META_CACHE.set(VENDOR_META_PATH, { mtimeMs: stats.mtimeMs, version });
  return version;
}

function handleEditorVendorRoute(req: Request, pathname: string): Response | null {
  if (req.method !== "GET" && req.method !== "HEAD") {
    return new Response("Method Not Allowed", { status: 405 });
  }

  let relative = pathname.replace(/^\/editor-vendor\/?/, "") || "codemirror.js";
  const queryIndex = relative.indexOf("?");
  if (queryIndex >= 0) relative = relative.slice(0, queryIndex);

  if (relative.includes("..") || relative.startsWith("/")) {
    return new Response("Forbidden", { status: 403 });
  }

  const filePath = resolve(VENDOR_DIR, relative);

  let realPath: string;
  try {
    realPath = realpathSync(filePath);
  } catch {
    return new Response("Not Found", { status: 404 });
  }

  const realVendorDir = realpathSync(VENDOR_DIR);
  if (!isRealPathWithin(realVendorDir, realPath)) {
    return new Response("Forbidden", { status: 403 });
  }

  const rawStat = statSync(realPath, { throwIfNoEntry: false });
  if (!rawStat?.isFile()) {
    return new Response("Not Found", { status: 404 });
  }

  const sidecars = new Map<NegotiableEncoding, { path: string; stats: ReturnType<typeof statSync> }>();
  for (const encoding of ["br", "gzip"] as const) {
    const candidatePath = `${realPath}${encoding === "br" ? ".br" : ".gz"}`;
    let realSidecarPath: string;
    try {
      realSidecarPath = realpathSync(candidatePath);
    } catch {
      continue;
    }
    if (!isRealPathWithin(realVendorDir, realSidecarPath)) continue;
    const sidecarStat = statSync(realSidecarPath, { throwIfNoEntry: false });
    if (sidecarStat?.isFile() && sidecarStat.mtimeMs >= rawStat.mtimeMs) {
      sidecars.set(encoding, { path: realSidecarPath, stats: sidecarStat });
    }
  }

  const availableEncodings: NegotiableEncoding[] = [
    ...(["br", "gzip"] as const).filter((encoding) => sidecars.has(encoding)),
    "identity",
  ];
  const encoding = negotiateEncoding(req, availableEncodings);
  const requestedVersion = new URL(req.url).searchParams.get("v");
  let cacheControl = requestedVersion
    ? "private, max-age=31536000, immutable"
    : "public, max-age=300";
  if (relative === "codemirror.js") {
    if (requestedVersion === null) {
      cacheControl = "public, max-age=300";
    } else {
      const expectedVersion = getCodemirrorVendorVersion();
      cacheControl = requestedVersion !== "" && requestedVersion === expectedVersion
        ? "private, max-age=31536000, immutable"
        : "private, no-cache";
    }
  }
  const selectedEncoding = encoding ?? "identity";
  const selectedSidecar = sidecars.get(selectedEncoding);
  const targetPath = selectedSidecar?.path ?? realPath;
  const targetEncoding = selectedEncoding === "identity" ? null : selectedEncoding;
  const targetStat = selectedSidecar?.stats ?? rawStat;
  const encodingTag = targetEncoding === "br" ? "br" : targetEncoding === "gzip" ? "gz" : "id";
  const etag = contentEtag(targetPath, targetStat, encodingTag);
  if (matchesIfNoneMatch(req, etag)) {
    return new Response(null, {
      status: 304,
      headers: {
        "Cache-Control": cacheControl,
        "ETag": etag,
        "Vary": "Accept-Encoding",
      },
    });
  }

  return new Response(req.method === "HEAD" ? null : Bun.file(targetPath), {
    status: 200,
    headers: {
      "Content-Type": getMimeType(realPath),
      "Content-Length": String(targetStat.size),
      "Cache-Control": cacheControl,
      "Vary": "Accept-Encoding",
      "ETag": etag,
      ...(targetEncoding ? { "Content-Encoding": targetEncoding } : {}),
    },
  });
}

registerExtensionRoute(ROUTE_PREFIX, handleEditorVendorRoute, dirname(VENDOR_DIR));
