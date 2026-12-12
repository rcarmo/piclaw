/**
 * web/http/static.ts – Static file serving for the web UI.
 *
 * Serves the bundled HTML, CSS, JS, and font files from the web/static
 * directory. Handles content-type detection, caching headers, and
 * transparent response compression for compressible assets.
 *
 * Consumers: web/http/response-service.ts and web/request-router.ts.
 */

import { compiledCompanionPath } from "../../../runtime/compiled-companion.js";
import { createHash } from "node:crypto";
import { extname, relative, resolve } from "node:path";
import { readFileSync, realpathSync, statSync } from "node:fs";

import { createLogger, debugSuppressedError } from "../../../utils/logger.js";
import { APP_ASSET_VERSION_REL_PATHS, computeAssetContentVersion } from "../../../utils/asset-content-version.js";
import { WEB_RUNTIME_CONFIG } from "../../../core/config.js";
import { isPublicWidgetAssetPath } from "./route-flags.js";
import { CLASSIC_CONTENT_SECURITY_POLICY } from "./security.js";
import { negotiateEncoding, type NegotiableEncoding } from "./content-encoding.js";
import { isPathWithin, isRealPathWithin } from "../../../utils/path-safety.js";

const RUNTIME_DIR = resolve(import.meta.dir, "..", "..", "..", "..");
const STATIC_DIR = compiledCompanionPath("web") ?? resolve(
  process.env.PICLAW_WEB_STATIC_DIR || resolve(RUNTIME_DIR, "web", "static")
);
const DOCS_DIR = compiledCompanionPath("docs") ?? resolve(
  process.env.PICLAW_RUNTIME_DOCS_DIR || resolve(RUNTIME_DIR, "docs")
);
const log = createLogger("web.static");

const MIME_TYPES: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".md": "text/markdown; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".svg": "image/svg+xml",
  ".woff2": "font/woff2",
  ".ico": "image/x-icon",
  ".wasm": "application/wasm",
};

const APP_ASSET_VERSION_PLACEHOLDER = "__APP_ASSET_VERSION__";
const LOGIN_ASSET_VERSION_PLACEHOLDER = "__LOGIN_ASSET_VERSION__";
const NOTIFICATION_SOURCE_LABELS_PLACEHOLDER = "__PICLAW_NOTIFICATION_SOURCE_LABELS_FLAG__";
const SANITIZE_SVG_FENCES_PLACEHOLDER = "__PICLAW_SANITIZE_SVG_FENCES_FLAG__";
const LOGIN_VERSION_FILES = ["common/dist/login.bundle.js", "common/dist/login.bundle.css"];
const LOGIN_VERSION_SET = new Set<string>(LOGIN_VERSION_FILES);
const APP_VERSION_SET = new Set<string>(APP_ASSET_VERSION_REL_PATHS);
const TEXT_ASSET_CACHE = new Map<string, { mtimeMs: number; text: string }>();
const CONTENT_ETAG_CACHE = new Map<string, {
  dev: number;
  ino: number;
  ctimeMs: number;
  mtimeMs: number;
  size: number;
  sha256: string;
}>();

const SKIP_COMPRESSION_EXTS = new Set([
  ".avif",
  ".br",
  ".gif",
  ".gz",
  ".ico",
  ".jpeg",
  ".jpg",
  ".mp4",
  ".png",
  ".webm",
  ".webp",
  ".woff2",
  ".zip",
]);

function readAssetVersion(relPaths: string[]): string {
  const filePaths = relPaths.map((relPath) => resolve(STATIC_DIR, relPath));
  const contentVersion = computeAssetContentVersion(filePaths, (filePath, error) => {
    debugSuppressedError(log, "Static asset content-version probe skipped a missing or unreadable asset.", error, { filePath });
  });
  if (contentVersion) return contentVersion;

  let newestMtimeMs = 0;
  for (const [index, filePath] of filePaths.entries()) {
    try {
      const stats = statSync(filePath);
      newestMtimeMs = Math.max(newestMtimeMs, stats.mtimeMs || 0);
    } catch (error) {
      debugSuppressedError(log, "Static asset version probe skipped a missing or unreadable asset.", error, {
        relPath: relPaths[index],
        filePath,
      });
    }
  }
  return newestMtimeMs > 0 ? Math.floor(newestMtimeMs).toString(36) : "dev";
}

export function getAppAssetVersion(): string {
  const indexPath = resolve(STATIC_DIR, "classic/index.html");
  try {
    const indexHtml = readFileSync(indexPath, "utf8");
    const stampedVersion = indexHtml.match(/\/static\/classic\/dist\/app\.bundle\.js\?v=([a-z0-9]+)/i)?.[1];
    if (stampedVersion && stampedVersion !== APP_ASSET_VERSION_PLACEHOLDER) return stampedVersion;
  } catch (error) {
    debugSuppressedError(log, "Static app version probe could not read the stamped index.", error, { indexPath });
  }
  return readAssetVersion([...APP_ASSET_VERSION_REL_PATHS]);
}

export function getLoginAssetVersion(): string {
  return readAssetVersion(LOGIN_VERSION_FILES);
}

function renderHtmlTemplate(relPath: string, html: string): string {
  const renderedWithSharedFlags = html
    .replaceAll(NOTIFICATION_SOURCE_LABELS_PLACEHOLDER, WEB_RUNTIME_CONFIG.notificationDebugLabels ? "1" : "0")
    .replaceAll(SANITIZE_SVG_FENCES_PLACEHOLDER, WEB_RUNTIME_CONFIG.sanitizeSvgFences ? "1" : "0");
  if (relPath === "classic/index.html") {
    return renderedWithSharedFlags.replaceAll(APP_ASSET_VERSION_PLACEHOLDER, getAppAssetVersion());
  }
  if (relPath === "login.html") {
    return renderedWithSharedFlags.replaceAll(LOGIN_ASSET_VERSION_PLACEHOLDER, getLoginAssetVersion());
  }
  return renderedWithSharedFlags;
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
    CONTENT_ETAG_CACHE.set(filePath, { dev, ino, ctimeMs, size, mtimeMs, sha256 });
  }
  return `"${sha256.slice(0, 24)}-${tag}"`;
}

function matchesIfNoneMatch(req: Request | undefined, etag: string): boolean {
  if (!req || (req.method !== "GET" && req.method !== "HEAD")) return false;
  const value = req.headers.get("If-None-Match") || "";
  if (/^\s*\*\s*$/.test(value)) return true;
  for (const match of value.matchAll(/(?:W\/)?"[^"]*"/g)) {
    const token = match[0];
    if (token.replace(/^W\//, "") === etag.replace(/^W\//, "")) return true;
  }
  return false;
}

function buildCompressedHeaders(contentType: string, cacheControl: string, encoding: "br" | "gzip"): Record<string, string> {
  return {
    "Content-Type": contentType,
    "Cache-Control": cacheControl,
    "Content-Encoding": encoding,
    "Vary": "Accept-Encoding",
  };
}

function readRenderedTextAsset(filePath: string): string {
  const stats = statSync(filePath);
  const cached = TEXT_ASSET_CACHE.get(filePath);
  if (cached && cached.mtimeMs === stats.mtimeMs) {
    return cached.text;
  }

  const text = readFileSync(filePath, "utf8");
  TEXT_ASSET_CACHE.set(filePath, {
    mtimeMs: stats.mtimeMs || 0,
    text,
  });
  return text;
}

/**
 * Serve a file from the web static asset directory.
 * @param relPath Relative path inside `web/static`.
 * @param notFound Callback used when the asset path is invalid or missing.
 * @param req Optional incoming request, used for Accept-Encoding negotiation.
 * @returns Static-file response with content-type/cache headers, or the provided not-found response.
 */
export async function serveStatic(relPath: string, notFound: () => Response, req?: Request): Promise<Response> {
  const filePath = resolve(STATIC_DIR, relPath);
  if (!isPathWithin(STATIC_DIR, filePath)) return notFound();

  const rawStat = statSync(filePath, { throwIfNoEntry: false });
  if (!rawStat?.isFile()) return notFound();
  const head = req?.method === "HEAD";

  // Use the resolved path for the same narrow public-asset policy as auth routing.
  const publicWidgetAsset = isPublicWidgetAssetPath(`/static/${filePath.slice(STATIC_DIR.length + 1)}`);
  const corsHeaders: Record<string, string> = publicWidgetAsset ? { "Access-Control-Allow-Origin": "*" } : {};
  const ext = extname(filePath);
  const contentType = relPath.endsWith("manifest.json")
    ? "application/manifest+json; charset=utf-8"
    : MIME_TYPES[ext] || "application/octet-stream";

  const isDistAsset = relPath === "dist" || relPath.startsWith("dist/") || relPath.includes("/dist/");
  let isVersionPinnedDistAsset = false;
  if (isDistAsset && /-[a-z0-9]{8}\.(?:js|mjs|css|ttf|woff2?)$/i.test(relPath)) {
    isVersionPinnedDistAsset = true;
  } else if (isDistAsset && req) {
    const requestedVersion = new URL(req.url).searchParams.get("v");
    if (requestedVersion !== null) {
      const normalizedRel = relative(STATIC_DIR, filePath).replaceAll("\\", "/");
      isVersionPinnedDistAsset = LOGIN_VERSION_SET.has(normalizedRel)
        ? requestedVersion === getLoginAssetVersion()
        : APP_VERSION_SET.has(normalizedRel)
          ? requestedVersion === getAppAssetVersion()
          : false;
    }
  }

  // HTML and service workers are never retained. Authenticated app bundles
  // revalidate on each navigation unless their dist URL is version-pinned.
  // Everything else (fonts, icons, vendor libs): 1 hour cache.
  const cacheControl =
    ext === ".html"
      ? "no-cache, no-store, must-revalidate"
      : relPath === "sw.js"
        ? "no-cache, no-store, must-revalidate"
        : isDistAsset
          ? isVersionPinnedDistAsset
            ? "private, max-age=31536000, immutable"
            : "no-cache, no-store, must-revalidate"
          : "public, max-age=3600";

  const compressible = !SKIP_COMPRESSION_EXTS.has(ext.toLowerCase());
  if (ext === ".html" || relPath === "sw.js") {
    const encoding = negotiateEncoding(req, ["gzip", "identity"]);
    const acceptsGzip = encoding === "gzip";
    const responseHeaders: Record<string, string> = {
      "Content-Type": contentType,
      "Cache-Control": cacheControl,
      "Vary": "Accept-Encoding",
    };
    if (filePath === resolve(STATIC_DIR, "classic/index.html")) responseHeaders["Content-Security-Policy"] = CLASSIC_CONTENT_SECURITY_POLICY;
    if (relPath === "sw.js") responseHeaders["Service-Worker-Allowed"] = "/";
    if (acceptsGzip) responseHeaders["Content-Encoding"] = "gzip";
    const rendered = head ? null : renderHtmlTemplate(relPath, readRenderedTextAsset(filePath));
    return new Response(rendered !== null && acceptsGzip ? Bun.gzipSync(new TextEncoder().encode(rendered)) : rendered, { headers: responseHeaders });
  }

  const sidecars = new Map<NegotiableEncoding, { path: string; stats: NonNullable<ReturnType<typeof statSync>> }>();
  if (compressible) {
    const realStaticDir = realpathSync(STATIC_DIR);
    for (const encoding of ["br", "gzip"] as const) {
      const sidecarPath = `${filePath}${encoding === "br" ? ".br" : ".gz"}`;
      let sidecarRealPath: string;
      try {
        sidecarRealPath = realpathSync(sidecarPath);
      } catch {
        continue;
      }
      if (!isRealPathWithin(realStaticDir, sidecarRealPath)) continue;
      const sidecarStat = statSync(sidecarRealPath, { throwIfNoEntry: false });
      if (sidecarStat?.isFile()) sidecars.set(encoding, { path: sidecarRealPath, stats: sidecarStat });
    }
  }
  const availableEncodings: NegotiableEncoding[] = [
    ...(["br", "gzip"] as const).filter((encoding) => sidecars.has(encoding)),
    "identity",
  ];
  const encoding = negotiateEncoding(req, availableEncodings) ?? "identity";
  const selectedSidecar = sidecars.get(encoding);
  if (selectedSidecar && (encoding === "br" || encoding === "gzip")) {
    const etag = contentEtag(selectedSidecar.path, selectedSidecar.stats, encoding === "br" ? "br" : "gz");
    if (matchesIfNoneMatch(req, etag)) {
      return new Response(null, {
        status: 304,
        headers: { "Cache-Control": cacheControl, "ETag": etag, "Vary": "Accept-Encoding", ...corsHeaders },
      });
    }
    return new Response(head ? null : Bun.file(selectedSidecar.path), {
      headers: { ...buildCompressedHeaders(contentType, cacheControl, encoding), "ETag": etag, ...corsHeaders },
    });
  }

  // Static compression belongs to the build. With no selected sidecar, serve
  // the original file rather than spending CPU or memory on each request.
  const targetStat = rawStat;
  const etag = contentEtag(filePath, targetStat, "id");
  const responseHeaders: Record<string, string> = {
    "Content-Type": contentType,
    "Cache-Control": cacheControl,
    "ETag": etag,
    ...corsHeaders,
  };
  if (compressible) responseHeaders["Vary"] = "Accept-Encoding";
  if (matchesIfNoneMatch(req, etag)) {
    const notModifiedHeaders: Record<string, string> = { "Cache-Control": cacheControl, "ETag": etag, ...corsHeaders };
    if (compressible) notModifiedHeaders["Vary"] = "Accept-Encoding";
    return new Response(null, { status: 304, headers: notModifiedHeaders });
  }

  return new Response(head ? null : Bun.file(filePath), { headers: responseHeaders });
}

/**
 * Serve a file from the bundled docs directory.
 * @param relPath Relative path inside the docs root.
 * @param notFound Callback used when the docs asset path is invalid or missing.
 * @returns Docs static-file response, or the provided not-found response.
 */
export async function serveDocsStatic(relPath: string, notFound: () => Response): Promise<Response> {
  const filePath = resolve(DOCS_DIR, relPath);
  if (!isPathWithin(DOCS_DIR, filePath)) return notFound();

  const file = Bun.file(filePath);
  if (!(await file.exists())) return notFound();

  const contentType = MIME_TYPES[extname(filePath)] || "application/octet-stream";
  return new Response(file, {
    headers: {
      "Content-Type": contentType,
    },
  });
}
