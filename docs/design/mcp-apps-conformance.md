# Native MCP Apps web-host conformance

Tracks [#2321](https://github.com/rcarmo/piclaw/issues/2321) against [stable SEP-1865, 2026-01-26](https://github.com/modelcontextprotocol/ext-apps/blob/v2.2.0/specification/2026-01-26/apps.mdx). The timeline links to the app from the committed tool result. The app runs in a Core-owned Classic pane. The CDP viewer, workspace HTML viewer and generated-widget bridge do not host it.

## Spec coverage

| SEP-1865 area | Current behaviour and evidence | Required before closing #2321 |
|---|---|---|
| Connection negotiation | Production advertisement is off. The SDK can carry the extension and MIME settings; the preview uses fixture servers that publish UI metadata without negotiation. | Advertise only for qualified approved host routes. Test negotiation and text-only fallback for both MCP protocol revisions and supported transports, including an independent server that gates its tools on the capability. |
| Discovery, visibility and resources | Durable excludes app-only tools from model discovery. The open route reads the exact `ui://` URI over the owning connection, validates MIME/UTF-8 and bounds decoded HTML at 2 MiB. Native tests cover session and stateless HTTP. | Enforce app visibility on same-server discovery and invocation, including catalogue changes and a stale grant. Keep app-only descriptors out of the model catalogue. |
| Sandbox transport | A separate cookie-free origin hosts the proxy; the inner frame has an opaque origin. The bridge pins origin and frame identity, and rejects malformed, cyclic and oversized View packets without forwarding them. Browser fixtures check strict defaults, denial and bounded local-only dynamic code. | Qualify an operator-approved TLS deployment and navigation/revocation of an already mounted view. Record audit events without paths, payloads or credentials. |
| CSP and permissions | The decoder validates declared domains. The preview grants no external domains or device permissions; it denies undeclared fetch, nested frames and base-URI changes. | Implement declaration intersection with explicit host policy for `connectDomains`, `resourceDomains`, `frameDomains` and `baseUriDomains`. Test allowed and disallowed origins and wildcard matching. Document and test decisions for camera, microphone, geolocation and clipboard. Server preferences cannot grant permission or select an origin. |
| Lifecycle | The saved-result pane verifies initialization, sends complete saved input and result, handles ping and requests teardown. A mounted saved view rechecks the exact receipt, connection and pairing without fetching HTML or renewing the receipt; a failed check or replaced connection publication requests teardown and leaves the text fallback. Browser tests verify acknowledgement on revocation. Graceful acknowledgement under every Classic tab unmount path is not yet qualified. | Qualify normal close, tab switch, abort and bounded revocation under a real TLS/browser deployment. Add an exact live attachment with cancellation; advertise partial arguments only if implemented. Test that a stale frame cannot resume with the next app's data. |
| Presentation | Inline in the existing Classic pane, fixed width/height, theme and styles; Chromium and WebKit check context changes. An unsupported display mode returns the current mode. | Qualify accessibility, sizing and responsive behaviour; map supported fullscreen and picture-in-picture to established Classic controls. No app-selected mode can bypass host or view capabilities. |
| App operations | `ping` and display-mode response are local. Server effects, resource reads from the View, links, chat and context writes are unavailable; none is advertised. | Add a per-pane grant bound to the exact receipt and owning connection; deny unapproved operations. Cover successful and denied same-server tools/resources, bounded logging and notifications, and explicit policy/consent for links, chat admission and untrusted model context. Mutations need Durable-owned receipts, cancellation, and no automatic replay. |
| Fallback and reopening | The installed backend plus the #2332 Classic assets passed saved result → Open app → pane with the official Get Time and Three.js views in Chromium and WebKit. Model and MCP replies were synthetic. Get Time reopened with two resource reads and one tool call, its refresh was denied, and an unmatched or removed pairing preserved saved text. | Keep the browser assertion around the actual registered pane and action. Qualify the remaining capabilities with independent apps and deployment fixtures. Do not count the loopback Three.js dynamic-code opt-in as a production grant. |

The display-only preview is a milestone. Full issue closure requires the remaining rows, a passing exact-source hosted gate and independent positive and negative app evidence. No live pairing is authorised by this checklist.

## Receipt and sandbox boundaries

Bind a pane handle to conversation, branch, exact nested task/call, connection ID, revision and credential epoch. Resolve only after committed execution, with the original input and app-specific result bounded outside model context. Two calls in one Code Mode script must not share a receipt. Setup retries may recover a connection, but cannot repeat a tool call. Mount releases and checks ownership at open, send and result publication; a reused tab or connection cannot inherit authority from a closed one.

The authenticated host fetches HTML. The sandbox origin receives only one app's HTML and approved context through its bound bridge, never credentials, host cookies, or the transcript. Resource metadata is a request for capability, not a grant. Qualify the browser boundary before enabling the handshake or wiring app requests to the native runtime.

## Receipt prototype

The SDK retires nested-call documents when their parent finishes. A nested call first stages a bounded payload in its parent task, under the SDK call key. The parent can move it to a private, conversation-scoped document and append a reference only after verifying the committed SDK result slot. Those writes share one transaction. Raw history and Code Mode results carry no UI-only payload. The native fixture verifies the commits; the opt-in preview uses the same receipt path. The retained document holds at most 16 payloads per conversation, each limited to 64 KiB; the view read rejects receipts older than one hour. Reclaim and physical deletion are not yet qualified. The internal open port rechecks the exact receipt and current MCP publication before returning the resource. The preview HTTP handler reuses the authenticated operator request and saved-turn lookup; tests reject the wrong chat, tool step and receipt, and revoke access on branch or principal changes. The pane fixture uses the same opaque tab path and bounded close in both browsers. The handler and pane are wired to the opt-in Classic preview. Before enabling negotiated Apps, qualify storage reclaim and deployment on a dedicated cookie-free sandbox origin with the Classic CSP allowing only that origin.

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
