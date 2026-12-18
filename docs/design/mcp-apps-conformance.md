# Native MCP Apps web-host conformance

Tracks [#2321](https://github.com/rcarmo/piclaw/issues/2321) against [stable SEP-1865, 2026-01-26](https://github.com/modelcontextprotocol/ext-apps/blob/v2.2.0/specification/2026-01-26/apps.mdx). The timeline links to the app from the committed tool result. The app runs in a Core-owned Classic pane. The CDP viewer, workspace HTML viewer and generated-widget bridge do not host it.

## Spec coverage

| Area | Host requirement or policy | Evidence / remaining work |
|---|---|---|
| Connection negotiation | `io.modelcontextprotocol/ui`, `mimeTypes`; advertise only when the host can mount an app. | Public `pi-mcp` transport can carry metadata on both supported protocol revisions. Advertisement remains off. Test enabled and disabled negotiations end to end. |
| Tool discovery and visibility | Honour `model` and `app` visibility independently of UI URI validity. No cross-server app dispatch. | #2322 tests the model side; app-side discovery and invocation are open. |
| App resource | Read the exact `ui://` resource through its owning MCP connection; verify MIME and bound text/blob decoding. | Native synthetic session and stateless HTTP tests cover identity, UTF-8, MIME, size and CSP origin parsing. The scoped read authority rejects a different URI, tool effects, late reuse and revoked results. No browser route or user-visible fetch yet. |
| Web sandbox | Different origin for proxy, nested sandboxed view, mandatory ready exchanges, authenticated frame identity and bounded JSON-RPC. | Isolated Chromium and WebKit fixture proves a distinct proxy origin, opaque inner view, and denied undeclared fetch. Production listener, cookie-free sandbox hostname, reverse proxy and stale-frame qualification remain. |
| Network and permissions | Resource-origin declaration, policy intersection and enforced CSP. Optional browser permissions and server domain preferences cannot choose a trusted origin or grant themselves access. | Resource parser retains declarations as data only. Browser enforcement, approval policy, wildcard rules and denial tests remain. |
| View lifecycle | `ui/initialize`, `ui/notifications/initialized`, `ping`, complete tool input, result/cancellation, size and context changes, `ui/resource-teardown`. Partial tool input is optional and cannot drive critical actions. | Display-only browser prototype initialises, sends input/result, denies app tools, and tears down in both engines. Live attachment, cancellation, sizing, host context notifications and authenticated wiring remain. |
| Host context and presentation | Theme, styles, dimensions, and negotiated inline, fullscreen and picture-in-picture modes. Return the actual mode, including when a request is declined. | Display-only preview sends fixed pane dimensions, Classic theme and a small set of style variables; Chromium/WebKit fixtures verify live theme changes. Fullscreen, picture-in-picture and remaining host context are open. |
| App authority | `tools/call`, `resources/read`, supported catalogue notifications, bounded logging, `ui/open-link`, `ui/message`, `ui/update-model-context`, `ui/request-display-mode`. | Pending. Constrain resource/tool operations to the owning server; use normal input admission for messages and Durable receipts for effects. No generic RPC tunnel, second client or automatic replay. |
| Fallback and reopening | Keep ordinary tool output meaningful. An app failure, refusal or old history row leaves text usable. Reopen never reruns a tool. | Isolated SQLite receipt fixture passes two nested calls, pre-commit denial, exact lookup and reopen without a call. Browser fallback and real app interoperability remain. |

## Receipt and sandbox boundaries

Bind a pane handle to conversation, branch, exact nested task/call, connection ID, revision and credential epoch. Resolve only after committed execution, with the original input and app-specific result bounded outside model context. Two calls in one Code Mode script must not share a receipt. Setup retries may recover a connection, but cannot repeat a tool call. Mount releases and checks ownership at open, send and result publication; a reused tab or connection cannot inherit authority from a closed one.

The authenticated host fetches HTML. The sandbox origin receives only one app's HTML and approved context through its bound bridge, never credentials, host cookies, or the transcript. Resource metadata is a request for capability, not a grant. Qualify the browser boundary before enabling the handshake or wiring app requests to the native runtime.

## Receipt prototype

The SDK retires nested-call documents when their parent finishes. A nested call first stages a bounded payload in its parent task, under the SDK call key. The parent can move it to a private, conversation-scoped document and append a reference only after verifying the committed SDK result slot. Those writes share one transaction. Raw history and Code Mode results carry no UI-only payload. The current prototype is exercised by a native fixture, not exposed to live MCP calls. The retained document holds at most 16 payloads per conversation, each limited to 64 KiB; the view read rejects receipts older than one hour. Reclaim and physical deletion are not yet qualified. The internal open port rechecks the exact receipt and current MCP publication before returning the resource. The preview HTTP handler reuses the authenticated operator request and saved-turn lookup; tests reject the wrong chat, tool step and receipt, and revoke access on branch or principal changes. The pane fixture uses the same opaque tab path and bounded close in both browsers. The handler and pane are wired to the opt-in Classic preview. Before enabling negotiated Apps, qualify storage reclaim and deployment on a dedicated cookie-free sandbox origin with the Classic CSP allowing only that origin.

Local verification on Smith: the focused native tests, the runtime and focused native typechecks, and Chromium/WebKit sandbox tests passed. The full local native typecheck on the latest draft was killed under memory pressure. A separate WebKit launch timed out once; the isolated rerun and subsequent combined checks passed. Do not treat either result as full hosted qualification.

## Isolated deployment preview

Use a disposable workspace. Store the following top-level object in its `.piclaw/config.json` before startup:

```json
{
  "mcpAppsPreview": {
    "hostOrigin": "https://classic.example.test",
    "sandboxOrigin": "https://sandbox.example.net"
  }
}
```

Run the sandbox as a separate, unprivileged process with no Piclaw profile, authentication material, or application routes:

```sh
bun runtime/scripts/mcp-app-sandbox.ts https://classic.example.test https://sandbox.example.net 8791
```

Serve the sandbox hostname on a separate cookie-free site. Reverse-proxy only `/mcp-app-sandbox` to `127.0.0.1:8791`, preserving the configured public `Host`. Do not send Classic cookies or authorization headers to that service; it rejects either header. Do not mount Classic, its login routes, or a service worker on the sandbox origin. The Classic document's CSP adds only the configured sandbox origin to `frame-src`, and only on the configured host. The open endpoint uses the same authenticated operator admission as Core Settings and accepts only a saved tool-history reference. Remove the preview object and stop the sidecar to disable the preview; do not make a configuration change on a live soak host to test this.

The preview does not negotiate Apps with servers yet. A synthetic server that publishes UI metadata without negotiation exercises the full HTTP path: Code Mode commits a result, Classic projects an opaque reference, the authenticated route opens it twice without another tool call, and disabling the connection blocks further reads. The browser fixtures use the dedicated proxy handler on a distinct origin. Production TLS vhost deployment, expiry-triggered frame revocation, physical purge and independent reference-app qualification remain open.

## Local Three.js compatibility trial

The published `@modelcontextprotocol/server-threejs@2.2.0` view is 1,208,506 bytes. The resource decoder and proxy share a 2 MiB decoded HTML cap. This leaves room for base64 inside the existing stdio message limit. The regular sandbox still refuses dynamic JavaScript compilation.

For a **disposable local preview only**, the operator can start the sidecar with `--allow-local-dynamic-code`. Both origins must be loopback and distinct, for example:

```sh
bun runtime/scripts/mcp-app-sandbox.ts http://127.0.0.1:8082 http://localhost:8791 8791 --allow-local-dynamic-code
```

This permits string compilation in the sandbox, not in Classic. The view stays opaque; network, nested frames, device permissions and app-initiated effects remain denied. Use only a trusted fixture on this sidecar and never expose this profile through a reverse proxy. It is not a production policy for arbitrary dynamic-code apps.

With those bounds, the unmodified published Three.js view rendered the reference cube through the draft Classic pane in isolated WebKit on Smith. Headless Chromium on the same host lacks a working WebGL2 context; the cross-engine fixture qualifies the sandbox and dynamic-code policy independently of GPU availability. This trial uses an authentic view and fixed tool payload, not a live external server.

## Classic connection and sandbox selection

`connection_info` reports the HTTP(S) origin verified when the authenticated Classic request admitted this turn's exact message. It requires the browser's `Origin` to match the effective request origin and honours forwarded headers only when trusted-proxy mode is configured. The in-memory record is keyed to the committed chat/message ID, expires after at most 15 minutes (or the authenticated session's expiry, if sooner), and is not restored after a restart. No last-seen tab or raw request metadata is used. Turns without a single verified input report unavailable. The tool reports **configured**, not proof that the browser reached the sandbox.

`mcpAppsPreview` accepts either the existing single origin pair or an array of up to 16 distinct pairs. Classic matches the current request origin, not model input, and only the paired sandbox enters `frame-src`. A removed or changed pairing is rechecked before an app open response. Configuration changes affect new requests; refresh the Classic page for its document CSP to change. The sandbox service still needs a separate cookie-free origin with the expected host and a matching frame-ancestor rule. No listener, DNS record, proxy or browser permission is created by origin discovery. The production capability handshake remains off.
