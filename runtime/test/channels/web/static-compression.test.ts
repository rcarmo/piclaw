import { expect, test } from "bun:test";
import { mkdirSync, readdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { withTempWorkspaceEnv } from "../../helpers.js";

import { negotiateEncoding } from "../../../src/channels/web/http/content-encoding.js";
import { getAppAssetVersion, serveStatic } from "../../../src/channels/web/http/static.js";
import { getRouteFlags, isPublicWidgetAssetPath, shouldSkipAuthCheck } from "../../../src/channels/web/http/route-flags.js";

test("negotiateEncoding handles RFC 9110 aliases, weights, wildcard and duplicates", () => {
  const negotiate = (header: string, available: ("br" | "gzip" | "identity")[]) =>
    negotiateEncoding(new Request("https://example.test", { headers: { "Accept-Encoding": header } }), available);

  expect(negotiate("x-gzip", ["gzip"])).toBe("gzip");
  expect(negotiate(" \tgzip \t; \tq=0.9 \t, br ; q=0.8 ", ["br", "gzip"])).toBe("gzip");
  expect(negotiate("\u00A0gzip;q=1", ["gzip"])).toBeNull();
  expect(negotiateEncoding({ headers: { get: () => " \t " } } as unknown as Request, ["gzip"])).toBeNull();
  for (const malformed of ["gzip;q", "gzip;q=1.2345", "gzip;q=1=0", "gzip;q=1;foo=bar"]) {
    expect(negotiate(malformed, ["gzip", "identity"])).toBe("identity");
  }
  expect(negotiate("*;q=0.5", ["br", "gzip", "identity"])).toBe("identity");
  expect(negotiate("gzip;q=0, gzip", ["gzip"])).toBeNull();
  expect(negotiate("gzip;\u00A0q=1", ["gzip"])).toBeNull();
  expect(negotiate("x-gzip;q=0, gzip", ["gzip"])).toBeNull();
  expect(negotiate("*;q=0, *;q=1", ["gzip"])).toBeNull();
  expect(negotiate("*;q=0", ["gzip", "identity"])).toBeNull();
  expect(negotiate("*;q=0, identity;q=1", ["gzip", "identity"])).toBe("identity");
  expect(negotiate("gzip;q=0.9, br;q=0.8", ["br", "gzip"])).toBe("gzip");
  expect(negotiate("gzip;q=0.8, br;q=0.8", ["br", "gzip"])).toBe("br");

  expect(negotiateEncoding(undefined, ["gzip"])).toBe("gzip");
  expect(negotiateEncoding(undefined, ["gzip", "identity"])).toBe("identity");
  expect(negotiate("", ["gzip"])).toBeNull();
  expect(negotiate("", ["gzip", "identity"])).toBe("identity");
});

for (const asset of ['common/js/vendor/three/three.module.min.js', 'common/js/vendor/three/three.core.min.js', 'common/js/vendor/remote-display-decoder.wasm', 'common/js/vendor/xterm/xterm.css', 'common/fonts/KaTeX_Main-Regular.woff2']) {
  test(`opaque widget dependency is public and credential-free CORS: ${asset}`, async () => {
    for (const encoding of ['', 'gzip', 'br, gzip']) {
      const req = new Request(`https://example.test/static/${asset}`, {headers: {Origin:'null', 'Accept-Encoding':encoding}});
      expect(shouldSkipAuthCheck(getRouteFlags(req, new URL(req.url).pathname), false)).toBe(true);
      const response = await serveStatic(asset, notFound, req);
      expect(response.status).toBe(200);
      expect(response.headers.get('Access-Control-Allow-Origin')).toBe('*');
      expect(response.headers.get('Access-Control-Allow-Credentials')).toBeNull();
    }
  });
}

test('widget CORS never exposes authenticated bundles, API data, metadata or traversal', async () => {
  for (const path of ['/static/classic/dist/app.bundle.js', '/static/common/dist/family.bundle.js', '/agent/keychain', '/workspace/secret.js', '/static/common/js/vendor/three/three.meta.json', '/static/common/js/vendor/../../../classic/dist/app.bundle.js', '/static/common/js/vendor/%2e%2e/secret.js']) {
    expect(isPublicWidgetAssetPath(path)).toBe(false);
    expect(shouldSkipAuthCheck(getRouteFlags(new Request('https://example.test'), path), false)).toBe(false);
  }
  const response = await serveStatic('classic/dist/app.bundle.css', notFound);
  expect(response.headers.get('Access-Control-Allow-Origin')).toBeNull();
});

function notFound(): Response {
  return new Response("not found", { status: 404 });
}

test("large static assets use build-time sidecars or stream original bytes; HEAD never compresses", async () => {
  await withTempWorkspaceEnv("static-gzip-stream-", {}, async workspace => {
    const path = join(workspace.workspace, "bundle.js");
    const text = "/* vendor fixture */\n".repeat(200_000);
    writeFileSync(path, text);
    writeFileSync(join(workspace.workspace, "packed.js"), text);
    writeFileSync(join(workspace.workspace, "packed.js.gz"), Bun.gzipSync(new TextEncoder().encode(text)));
    // A fresh process reads the fixture's static root at module evaluation.
    const moduleUrl = new URL("../../../src/channels/web/http/static.ts", import.meta.url).href;
    const child = Bun.spawn([process.execPath, "--no-env-file", "-e", `
      import assert from 'node:assert/strict';
      const {serveStatic:serve} = await import(${JSON.stringify(moduleUrl)});
      Bun.gzipSync = () => { throw Error('Static fallback must not compress whole-file buffers'); };
      const request = (name, method) => new Request('https://example.test/static/'+name, {method, headers:{'Accept-Encoding':'br, gzip'}});
      const notFound = () => new Response(null,{status:404});
      for (const [name, encoding] of [['bundle.js',null],['packed.js','gzip']]) {
        const head = await serve(name, notFound, request(name,'HEAD'));
        assert.equal(head.status,200); assert.equal(head.headers.get('Content-Encoding'),encoding); assert.equal(head.body,null);
        for (let i=0;i<2;i++) {
          const get = await serve(name, notFound, request(name,'GET'));
          assert.equal(get.headers.get('Content-Encoding'),encoding);
          assert.equal(get.headers.get('Vary'),'Accept-Encoding');
          const body = encoding ? new Response(get.body.pipeThrough(new DecompressionStream('gzip'))) : get;
          assert.equal(await body.text(),'/* vendor fixture */\\n'.repeat(200_000));
        }
      }
    `], {env:{...process.env,PICLAW_WEB_STATIC_DIR:workspace.workspace},stderr:"pipe",stdout:"ignore"});
    const [exit, error] = await Promise.all([child.exited, new Response(child.stderr).text()]);
    expect(exit, error).toBe(0);
  });
});

test("serveStatic serves vendored ESM modules with a JavaScript MIME type", async () => {
  const response = await serveStatic("common/js/vendor/xterm/xterm.mjs", notFound);

  expect(response.status).toBe(200);
  expect(response.headers.get("Content-Encoding")).toBeNull();
  expect(response.headers.get("Content-Type")).toBe("text/javascript; charset=utf-8");
  expect(response.headers.get("Vary")).toBe("Accept-Encoding");
});

test("serveStatic preserves the wasm MIME type and bytes", async () => {
  const req = new Request("https://example.test/static/common/js/vendor/remote-display-decoder.wasm", {
    headers: { "Accept-Encoding": "gzip" },
  });

  const response = await serveStatic("common/js/vendor/remote-display-decoder.wasm", notFound, req);

  expect(response.status).toBe(200);
  expect(response.headers.get("Vary")).toBe("Accept-Encoding");
  expect(response.headers.get("Content-Type")).toBe("application/wasm");
  const body = response.headers.get("Content-Encoding") === "gzip"
    ? new Response(response.body!.pipeThrough(new DecompressionStream("gzip"))) : response;
  const wasm = new Uint8Array(await body.arrayBuffer());
  expect(Array.from(wasm.slice(0, 4))).toEqual([0x00, 0x61, 0x73, 0x6d]);
});

test("serveStatic leaves already-compressed assets unencoded", async () => {
  const req = new Request("https://example.test/static/favicon.ico", {
    headers: { "Accept-Encoding": "gzip" },
  });

  const response = await serveStatic("favicon.ico", notFound, req);

  expect(response.status).toBe(200);
  expect(response.headers.get("Content-Encoding")).toBeNull();
  expect(response.headers.get("Vary")).toBeNull();
});

test("serveStatic adds Vary for compressible assets even without compression", async () => {
  const response = await serveStatic("classic/dist/app.bundle.css", notFound);

  expect(response.status).toBe(200);
  expect(response.headers.get("Content-Encoding")).toBeNull();
  expect(response.headers.get("Vary")).toBe("Accept-Encoding");
});

test("app bundles revalidate with encoding-specific ETags", async () => {
  const revalidate = "no-cache, no-store, must-revalidate";
  const appVersion = getAppAssetVersion();
  const unversioned = await serveStatic("classic/dist/app.bundle.css", notFound, new Request(
    "https://example.test/static/classic/dist/app.bundle.css",
  ));
  expect(unversioned.headers.get("Cache-Control")).toBe(revalidate);
  const stale = await serveStatic("classic/dist/app.bundle.css", notFound, new Request(
    "https://example.test/static/classic/dist/app.bundle.css?v=stale",
  ));
  expect(stale.headers.get("Cache-Control")).toBe(revalidate);
  const uncovered = await serveStatic("classic/dist/plan-pane.bundle.js", notFound, new Request(
    `https://example.test/static/classic/dist/plan-pane.bundle.js?v=${appVersion}`,
  ));
  expect(uncovered.headers.get("Cache-Control")).toBe(revalidate);

  const distDir = join(import.meta.dir, "../../../web/static/classic/dist");
  const chunkName = readdirSync(distDir).find((name) => /-[a-z0-9]{8}\.js$/i.test(name));
  expect(chunkName).toBeDefined();
  const chunk = await serveStatic(`classic/dist/${chunkName!}`, notFound);
  expect(chunk.headers.get("Cache-Control")).toBe("private, max-age=31536000, immutable");

  const url = `https://example.test/static/classic/dist/app.bundle.css?v=${appVersion}`;
  const response = await serveStatic("classic/dist/app.bundle.css", notFound, new Request(url));
  const etag = response.headers.get("ETag");

  expect(response.headers.get("Cache-Control")).toBe("private, max-age=31536000, immutable");
  expect(etag).toMatch(/-id"$/);
  const matched = await serveStatic("classic/dist/app.bundle.css", notFound, new Request(url, {
    headers: { "If-None-Match": etag! },
  }));
  expect(matched.status).toBe(304);
  expect(matched.headers.get("Content-Type")).toBeNull();
  expect(matched.headers.get("Content-Encoding")).toBeNull();
  expect(matched.headers.get("Content-Length")).toBeNull();

  const weakMatched = await serveStatic("classic/dist/app.bundle.css", notFound, new Request(url, {
    headers: { "If-None-Match": `W/${etag}` },
  }));
  expect(weakMatched.status).toBe(304);

  const afterBackslashTerminatedTag = await serveStatic("classic/dist/app.bundle.css", notFound, new Request(url, {
    headers: { "If-None-Match": `"prev\\", W/${etag}` },
  }));
  expect(afterBackslashTerminatedTag.status).toBe(304);

  const quotedWildcard = await serveStatic("classic/dist/app.bundle.css", notFound, new Request(url, {
    headers: { "If-None-Match": '"a,*,b"' },
  }));
  expect(quotedWildcard.status).toBe(200);

  const otherEncodingEtag = etag!.replace(/-id"$/, '-gz"');
  const different = await serveStatic("classic/dist/app.bundle.css", notFound, new Request(url, {
    headers: { "If-None-Match": otherEncodingEtag },
  }));
  expect(different.status).toBe(200);
});

test("editor vendor route serves gzip sidecars with conditional and HEAD support", async () => {
  await withTempWorkspaceEnv("editor-vendor-gzip-", {}, async workspace => {
    const vendorDir = join(workspace.workspace, "extensions", "viewers", "editor", "vendor");
    const source = "/* codemirror fixture */";
    mkdirSync(vendorDir, { recursive: true });
    writeFileSync(join(vendorDir, "codemirror.js"), source);
    writeFileSync(join(vendorDir, "codemirror.js.gz"), Bun.gzipSync(new TextEncoder().encode(source)));

    const registryUrl = new URL("../../../src/channels/web/http/extension-routes.ts", import.meta.url).href;
    const routeUrl = new URL("../../../src/channels/web/http/editor-vendor-route.ts", import.meta.url).href;
    const child = Bun.spawn([process.execPath, "--no-env-file", "-e", `
      import assert from 'node:assert/strict';
      const {handleExtensionRoutes} = await import(${JSON.stringify(registryUrl)});
      await import(${JSON.stringify(routeUrl)});
      const url = 'https://example.test/editor-vendor/codemirror.js';
      const gzip = await handleExtensionRoutes(new Request(url, {headers:{'Accept-Encoding':'gzip'}}), '/editor-vendor/codemirror.js');
      assert.equal(gzip?.status, 200);
      assert.equal(gzip?.headers.get('Content-Encoding'), 'gzip');
      assert.equal(await new Response(gzip.body.pipeThrough(new DecompressionStream('gzip'))).text(), ${JSON.stringify(source)});
      const etag = gzip.headers.get('ETag');
      assert.ok(etag);
      const matched = await handleExtensionRoutes(new Request(url, {headers:{'Accept-Encoding':'gzip','If-None-Match':etag}}), '/editor-vendor/codemirror.js');
      assert.equal(matched?.status, 304);
      const head = await handleExtensionRoutes(new Request(url, {method:'HEAD',headers:{'Accept-Encoding':'gzip'}}), '/editor-vendor/codemirror.js');
      assert.equal(head?.status, 200);
      assert.equal(head?.headers.get('Content-Encoding'), 'gzip');
      assert.equal(head?.body, null);
    `], {
      env: { ...process.env, PICLAW_RUNTIME_ROOT: workspace.workspace },
      stderr: "pipe",
      stdout: "ignore",
    });
    const [exit, error] = await Promise.all([child.exited, new Response(child.stderr).text()]);
    expect(exit, error).toBe(0);
  });
});
