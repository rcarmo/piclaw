# Native MCP Apps web-host conformance

Tracks [#2321](https://github.com/rcarmo/piclaw/issues/2321) against [stable SEP-1865, 2026-01-26](https://github.com/modelcontextprotocol/ext-apps/blob/v2.2.0/specification/2026-01-26/apps.mdx). The timeline links to the app from the committed tool result. The app runs in a Core-owned Classic pane. The CDP viewer, workspace HTML viewer and generated-widget bridge do not host it.

## Spec coverage

The rows below describe the shipped surface at merge `1fdfec48beca59c112c2c889979de8d0724b42c3`. Exact qualification sources are listed in **Hosted qualification** below.

| SEP-1865 area | Implementation, policy and evidence |
|---|---|
| Connection negotiation | Advertisement defaults to off. An explicitly listed outbound connection advertises `text/html;profile=mcp-app` with `io.modelcontextprotocol/ui` only when the exact Classic/sandbox pair exists. Session HTTP, stateless HTTP and session stdio pass official negotiation fixtures. An independent SDK server accepts the capability and exposes the Get Time App; unpaired origins keep the saved text fallback. |
| Discovery, visibility and resources | Core validates `_meta.ui.resourceUri`, `ui://` linkage, MIME type, UTF-8 and the 2 MiB decoded limit. Model discovery excludes app-only tools. The app operation gate selects only an unambiguous tool visible to the app, or an exact listed resource, on the same captured connection. Tool arguments pass the bounded JSON Schema subset before a prompt; changed catalogues and stale grants fail closed. |
| Sandbox transport | A separate cookie-free origin hosts the proxy. The inner opaque-origin View receives one host-approved HTML document through a frame- and origin-pinned bridge. Malformed, cyclic and oversized packets are rejected. The independent TLS fixture proves exact vhost, cookie/auth denial and successful reverse-proxy delivery. |
| CSP and permissions | The proxy intersects operator-approved exact origins with the resource's declarations for connect, resource, frame and base-URI directives. The default remains restrictive. Camera, microphone, geolocation and clipboard-write permissions stay denied; nested framing and dynamic compilation remain opt-in only under the documented narrow policies. Browser tests cover directive enforcement and denial across navigation. |
| Lifecycle | `ui/initialize`, initialized, ping, full input, committed result, live result/cancellation, resize context, close and bounded teardown are covered. Saved and live attachments recheck the exact conversation, branch, receipt or opaque view handle, connection revision, credential epoch, pairing and publication. A failed check closes the View and retains the saved text. Reopening never replays the original tool. |
| Presentation | Classic reports dimensions, theme and styles. User-controlled Zen maps to fullscreen only for Apps that declare it. PiP is not advertised or opened; a request for PiP returns the actual current mode. Chromium and WebKit cover both App-declared modes, inline-only Apps, responsive Zen resizing, keyboard exit and the absence of a second window. |
| App operations | Same-server `tools/call` and `resources/read` require trusted Classic approval for the exact server and complete operation. The 60-second host-only challenge is single-use. A Durable receipt is committed before the one physical SDK send; publication and source checks run again. Results go only to the mounted App. Closing, cancellation, changed state and uncertain outcomes never replay. `ui/open-link`, `ui/message` and `ui/update-model-context` return explicit policy errors. `notifications/message` records only a level/count, capped at 64; payloads are not logged or persisted. |
| Fallback and reopening | Official Get Time and Three.js Views render in Chromium and WebKit. Get Time proves one approved tool refresh, two resource reads, no replay on close/reopen, and two denied/removed-origin paths that preserve the saved output. The loopback dynamic-code trial remains an explicit disposable profile, not a production grant. |

## Hosted qualification

| Main merge | Scope | Hosted checks |
|---|---|---|
| `7a4a871ccd23f173675ac6ad43155e1b9d141f1f` | User-controlled Zen mapping | CI 50522649893; Chromium and WebKit registered-pane passes; native macOS and independent TLS. |
| `13d43c6f3b103d50ffd66f336e976f79d42d26f8` | Live running App discovery, result and cancellation | CI 50530606544; both engines, exact opaque handles and independent TLS. |
| `5306e60313d159c460a82bd9f4508157473262db` | PiP denial and responsive presentation | CI 50533345401; both engines, 390 px Zen resize, no new window and independent TLS. |
| `ca0f5a09a5cb2e4c09d770b12aba75222d7504dd` | Same-server consent, approval, cancellation and Durable one-send receipts | CI 50558537335; both engines, 24 focused and retention checks, native HTTP/stdio and both independent TLS engines. The TLS App performed one approved refresh and close/reopen added no second tool call. |
| `1fdfec48beca59c112c2c889979de8d0724b42c3` | Final link/chat/context policy and bounded logging | CI 50562879747; both engines reject the three optional host operations, retain only 64 log levels/counts and expose no payload. |

The table does not authorise a live deployment pairing. It records Core host behaviour and independent disposable qualification.

## Receipt and sandbox boundaries

Bind a pane handle to conversation, branch, exact nested task/call, connection ID, revision and credential epoch. Resolve only after committed execution, with the original input and app-specific result bounded outside model context. Two calls in one Code Mode script must not share a receipt. Setup retries may recover a connection, but cannot repeat a tool call. Mount releases and checks ownership at open, send and result publication; a reused tab or connection cannot inherit authority from a closed one.

The authenticated host fetches HTML. The sandbox origin receives only one app's HTML and approved context through its bound bridge, never credentials, host cookies, or the transcript. Resource metadata is a request for capability, not a grant. The per-conversation Durable document retains at most 64 recent approval identities with `started`, `completed` or `uncertain` state; it does not append effect entries to the ordinary history. Arguments and results stay outside Durable entries and ordinary logs. Erasing the conversation removes the receipt chain and its effect records with the normal storage ancestry. The browser boundary and native operation route are qualified by the disposable browser and separate-origin TLS fixtures.

## Receipt prototype

The SDK retires nested-call documents when their parent finishes. A nested call first stages a bounded payload in its parent task, under the SDK call key. The parent can move it to a private, conversation-scoped document and append a reference only after verifying the committed SDK result slot. Those writes share one transaction. Raw history and Code Mode results carry no UI-only payload. The native fixture verifies the commits; the opt-in preview uses the same receipt path. The retained document holds at most 16 payloads per conversation, each limited to 64 KiB; the view read rejects receipts older than one hour. Expiry and conversation erasure are tested through the normal Durable ancestry; physical database page zeroing is not claimed. The internal open port rechecks the exact receipt and current MCP publication before returning the resource. The preview HTTP handler reuses the authenticated operator request and saved-turn lookup; tests reject the wrong chat, tool step and receipt, and revoke access on branch or principal changes. The pane fixture uses the same opaque tab path and bounded close in both browsers. The handler and pane are wired to the opt-in Classic feature. Both the application route and its storage receipts have exact-host and conversation ancestry tests.

The qualification evidence for Core is hosted: Linux and native macOS jobs run the full qualification contract, and the browser fixtures run in both Chromium and WebKit. Smith-only trials are supplementary and are not used to claim completion.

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

With no negotiation allowlist, the preview does not advertise Apps to servers. A synthetic server that publishes UI metadata without negotiation exercises the full HTTP path: Code Mode commits a result, Classic projects an opaque reference, the authenticated route opens it twice without another tool call, and disabling the connection blocks further reads. The browser fixtures use the dedicated proxy handler on a distinct origin. The independent TLS vhost, expiry and publication revocation paths, and the official Get Time App are qualified in both browser engines.

## Approved external origins

By default the sandbox admits self-contained HTML only. A dedicated sidecar can be started with `--csp-policy /absolute/path.json` in addition to its two origins and loopback port. This operator-owned JSON file carries only the optional `connectDomains`, `resourceDomains`, `frameDomains`, and `baseUriDomains` arrays of exact origins. A grant is a ceiling for this pairing, not a permission for every app: an app must also declare the matching origin in the same category. Wildcards in app declarations match only exact approved subdomains. Classic and sandbox hostnames are excluded on every port and protocol; approve only dedicated cookie-free external destinations, not other authenticated services or aliases of protected hosts.

The proxy sends the ceiling as its response CSP. Before any app code runs, it adds a second, narrower CSP to the initial opaque document. An app cannot add a destination by changing its HTML or metadata. The sidecar applies the file at startup. To revoke a running deployment, remove the pairing and retire the sidecar; re-add it only with the revised policy. `camera`, `microphone`, `geolocation` and `clipboard-write` remain denied; app preferences cannot request a different sandbox hostname or grant dynamic compilation. The proxy stops delivering host data when its initial document navigates. Same-server tool and resource requests leave the View only after exact Classic consent and Durable admission; other View RPCs remain denied.

## Local Three.js compatibility trial

The published `@modelcontextprotocol/server-threejs@2.2.0` view is 1,208,506 bytes. The resource decoder and proxy share a 2 MiB decoded HTML cap. This leaves room for base64 inside the existing stdio message limit. The regular sandbox still refuses dynamic JavaScript compilation.

For a **disposable local preview only**, the operator can start the sidecar with `--allow-local-dynamic-code`. Both origins must be loopback and distinct, for example:

```sh
bun runtime/scripts/mcp-app-sandbox.ts http://127.0.0.1:8082 http://localhost:8791 8791 --allow-local-dynamic-code
```

This permits string compilation in the sandbox, not in Classic. The view stays opaque; network, nested frames and device permissions remain denied. Same-server actions still use the ordinary exact Classic consent path. Use only a trusted fixture on this sidecar and never expose this profile through a reverse proxy. It is not a production policy for arbitrary dynamic-code apps.

With those bounds, the unmodified published Three.js view rendered the reference cube through the qualified Classic pane in isolated WebKit on Smith. Headless Chromium on the same host lacks a working WebGL2 context; the cross-engine fixture qualifies the sandbox and dynamic-code policy independently of GPU availability. This trial uses an authentic view and fixed tool payload, not a live external server.

## Classic connection and sandbox selection

`connection_info` reports the HTTP(S) origin verified when the authenticated Classic request admitted this turn's exact message. It requires the browser's `Origin` to match the effective request origin and honours forwarded headers only when trusted-proxy mode is configured. The in-memory record is keyed to the committed chat/message ID, expires after at most 15 minutes (or the authenticated session's expiry, if sooner), and is not restored after a restart. No last-seen tab or raw request metadata is used. Turns without a single verified input report unavailable. The tool reports **configured**, not proof that the browser reached the sandbox.

`mcpAppsPreview` accepts either the existing single origin pair or an array of up to 16 distinct pairs. Classic matches the current request origin, not model input, and only the paired sandbox enters `frame-src`. A removed or changed pairing is rechecked before an app open response. Configuration changes affect new requests; refresh the Classic page for its document CSP to change. The sandbox service still needs a separate cookie-free origin with the expected host and a matching frame-ancestor rule. No listener, DNS record, proxy or browser permission is created by origin discovery. Advertisement defaults to off; see **Outbound negotiation** below.

## Outbound negotiation

After qualifying an approved cookie-free pairing, an operator can add the exact outbound connection IDs to `mcpAppsNegotiation` in `.piclaw/config.json`, for example `"mcpAppsNegotiation": ["reference_server"]`. Leave it unset for ordinary MCP discovery. A malformed list, an unlisted connection, or no valid `mcpAppsPreview` pair leaves the extension absent. Core advertises only `text/html;profile=mcp-app` with `io.modelcontextprotocol/ui`. The View can request the same captured server's tools and listed resources only after exact Classic consent; it cannot select a server, origin, destination or permission.

This is an outbound connection capability, not a browser or turn identity. The list applies on connection or reconnect; use **Settings → MCP → Reconnect** after changing it. Pairing and receipt permissions are checked again at the browser open boundary, so removing a route does not require reconnecting to stop app opens. Servers should continue returning meaningful text regardless of preview availability.
