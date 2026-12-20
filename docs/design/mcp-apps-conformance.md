# Native MCP Apps web-host conformance

Tracks [#2321](https://github.com/rcarmo/piclaw/issues/2321) against [stable SEP-1865, 2026-01-26](https://github.com/modelcontextprotocol/ext-apps/blob/v2.2.0/specification/2026-01-26/apps.mdx). The timeline links to the app from the committed tool result. The app runs in a Core-owned Classic pane. The CDP viewer, workspace HTML viewer and generated-widget bridge do not host it.

## Spec coverage

| SEP-1865 area | Current behaviour and evidence | Required before closing #2321 |
|---|---|---|
| Connection negotiation | Advertisement defaults to off. An explicitly listed outbound connection may advertise the HTML MIME capability if an approved preview pairing is configured. Wire fixtures qualify session and stateless HTTP and session stdio with and without advertisement. | Qualify an independent server that gates its tools on the capability through an approved TLS browser pairing. Unpaired browsers must keep usable text results. |
| Discovery, visibility and resources | Durable excludes app-only tools from model discovery. The open route reads the exact `ui://` URI over the owning connection, validates MIME/UTF-8 and bounds decoded HTML at 2 MiB. Native tests cover session and stateless HTTP. | Enforce app visibility on same-server discovery and invocation, including catalogue changes and a stale grant. Keep app-only descriptors out of the model catalogue. |
| Sandbox transport | A separate cookie-free origin hosts the proxy; the inner frame has an opaque origin. The bridge pins origin and frame identity, and rejects malformed, cyclic and oversized View packets without forwarding them. Browser fixtures check strict defaults, denial and bounded local-only dynamic code. | Qualify an operator-approved TLS deployment and navigation/revocation of an already mounted view. Record audit events without paths, payloads or credentials. |
| CSP and permissions | The sidecar accepts an optional operator-owned ceiling of exact origins. The inner document enforces only origins in that ceiling and the resource declaration for the same directive. With no approval, restrictions stay unchanged. Device permissions and server-selected domains are denied. | Verify browser enforcement across navigation, the operator ceiling in the standalone TLS service, and the consent path for any added permission. |
| Lifecycle | The saved-result pane verifies initialization, sends complete saved input and result, handles ping and requests teardown. A mounted saved view rechecks the exact receipt, connection and pairing without fetching HTML or renewing the receipt; a failed check or replaced connection publication requests teardown and leaves the text fallback. Chromium and WebKit verify acknowledgements on close, tab switch and revocation, plus bounded removal when the view does not reply. | Qualify normal close, tab switch, abort and bounded revocation under an approved TLS deployment. Add an exact live attachment with cancellation; advertise partial arguments only if implemented. Test that a stale frame cannot resume with the next app's data. |
| Presentation | Classic reports the pane dimensions, theme and styles. Its user-controlled Zen mode maps to fullscreen only when the app declares it. Picture-in-picture is optional under SEP-1865; Classic does not advertise it. Requests for it return the current mode without opening a window or altering layout. | Verify both browsers keep the existing inline or Zen mode when an app declares and requests picture-in-picture. Check keyboard and responsive behaviour. Keep fullscreen unadvertised in standalone panes and for inline-only apps. |
| App operations | `ping` and display-mode response stay local. A View may request a listed same-server resource or an `app`-visible tool. Core validates the complete bounded JSON arguments, takes an opaque 60-second host-only challenge, and shows the exact server and operation in trusted Classic chrome. Approval consumes the challenge once, commits a private Durable effect marker, then sends one exact SDK request. A pane close, changed publication, pairing, receipt, source or connection denies the send. Results return only to the App. `ui/open-link`, `ui/message` and `ui/update-model-context` return explicit policy errors. `notifications/message` records only level metadata, capped at 64 entries; its payload is never logged or persisted. | Approved and denied tools, cancellation, policy errors, payload-free log metadata and no replay pass the Chromium/WebKit and separate TLS fixtures. Add a new operator-approved policy before links, chat admission or untrusted model context can be enabled. |
| Fallback and reopening | The installed backend plus the #2332 Classic assets passed saved result → Open app → pane with the official Get Time and Three.js views in Chromium and WebKit. Model and MCP replies were synthetic. Get Time reopened with two resource reads and one tool call, its refresh was denied, and an unmatched or removed pairing preserved saved text. | Keep the browser assertion around the actual registered pane and action. Qualify the remaining capabilities with independent apps and deployment fixtures. Do not count the loopback Three.js dynamic-code opt-in as a production grant. |

The display-only preview is a milestone. Full issue closure requires the remaining rows, a passing exact-source hosted gate and independent positive and negative app evidence. No live pairing is authorised by this checklist.

## Receipt and sandbox boundaries

Bind a pane handle to conversation, branch, exact nested task/call, connection ID, revision and credential epoch. Resolve only after committed execution, with the original input and app-specific result bounded outside model context. Two calls in one Code Mode script must not share a receipt. Setup retries may recover a connection, but cannot repeat a tool call. Mount releases and checks ownership at open, send and result publication; a reused tab or connection cannot inherit authority from a closed one.

The authenticated host fetches HTML. The sandbox origin receives only one app's HTML and approved context through its bound bridge, never credentials, host cookies, or the transcript. Resource metadata is a request for capability, not a grant. The per-conversation Durable document retains at most 64 recent approval identities with `started`, `completed` or `uncertain` state; it does not append effect entries to the ordinary history. Arguments and results stay outside Durable entries and ordinary logs. Erasing the conversation removes the receipt chain and its effect records with the normal storage ancestry. Qualify the browser boundary before enabling the handshake or wiring app requests to the native runtime.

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

With no negotiation allowlist, the preview does not advertise Apps to servers. A synthetic server that publishes UI metadata without negotiation exercises the full HTTP path: Code Mode commits a result, Classic projects an opaque reference, the authenticated route opens it twice without another tool call, and disabling the connection blocks further reads. The browser fixtures use the dedicated proxy handler on a distinct origin. Production TLS vhost deployment, expiry-triggered frame revocation, physical purge and independent reference-app qualification remain open.

## Approved external origins

By default the sandbox admits self-contained HTML only. A dedicated sidecar can be started with `--csp-policy /absolute/path.json` in addition to its two origins and loopback port. This operator-owned JSON file carries only the optional `connectDomains`, `resourceDomains`, `frameDomains`, and `baseUriDomains` arrays of exact origins. A grant is a ceiling for this pairing, not a permission for every app: an app must also declare the matching origin in the same category. Wildcards in app declarations match only exact approved subdomains. Classic and sandbox hostnames are excluded on every port and protocol; approve only dedicated cookie-free external destinations, not other authenticated services or aliases of protected hosts.

The proxy sends the ceiling as its response CSP. Before any app code runs, it adds a second, narrower CSP to the initial opaque document. An app cannot add a destination by changing its HTML or metadata. The sidecar applies the file at startup. To revoke a running deployment, remove the pairing and retire the sidecar; re-add it only with the revised policy. `camera`, `microphone`, `geolocation` and `clipboard-write` remain denied; app preferences cannot request a different sandbox hostname or grant dynamic compilation. The proxy stops delivering host data when its initial document navigates. Existing View RPCs still grant no server effects.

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

`mcpAppsPreview` accepts either the existing single origin pair or an array of up to 16 distinct pairs. Classic matches the current request origin, not model input, and only the paired sandbox enters `frame-src`. A removed or changed pairing is rechecked before an app open response. Configuration changes affect new requests; refresh the Classic page for its document CSP to change. The sandbox service still needs a separate cookie-free origin with the expected host and a matching frame-ancestor rule. No listener, DNS record, proxy or browser permission is created by origin discovery. Advertisement defaults to off; see **Outbound negotiation** below.

## Outbound negotiation

After qualifying an approved cookie-free pairing, an operator can add the exact outbound connection IDs to `mcpAppsNegotiation` in `.piclaw/config.json`, for example `"mcpAppsNegotiation": ["reference_server"]`. Leave it unset for ordinary MCP discovery. A malformed list, an unlisted connection, or no valid `mcpAppsPreview` pair leaves the extension absent. Core advertises only `text/html;profile=mcp-app` with `io.modelcontextprotocol/ui`; the View still receives display-only capabilities. No permissions, app-side tool routing or server-selected origin is granted.

This is an outbound connection capability, not a browser or turn identity. The list applies on connection or reconnect; use **Settings → MCP → Reconnect** after changing it. Pairing and receipt permissions are checked again at the browser open boundary, so removing a route does not require reconnecting to stop app opens. Servers should continue returning meaningful text regardless of preview availability.
