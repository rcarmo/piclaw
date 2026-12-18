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
| Host context and presentation | Theme, styles, dimensions, and negotiated inline, fullscreen and picture-in-picture modes. Return the actual mode, including when a request is declined. | Pending. Inline is within the dedicated pane; test existing Classic controls and browser constraints. |
| App authority | `tools/call`, `resources/read`, supported catalogue notifications, bounded logging, `ui/open-link`, `ui/message`, `ui/update-model-context`, `ui/request-display-mode`. | Pending. Constrain resource/tool operations to the owning server; use normal input admission for messages and Durable receipts for effects. No generic RPC tunnel, second client or automatic replay. |
| Fallback and reopening | Keep ordinary tool output meaningful. An app failure, refusal or old history row leaves text usable. Reopen never reruns a tool. | Isolated SQLite receipt fixture passes two nested calls, pre-commit denial, exact lookup and reopen without a call. Browser fallback and real app interoperability remain. |

## Receipt and sandbox boundaries

Bind a pane handle to conversation, branch, exact nested task/call, connection ID, revision and credential epoch. Resolve only after committed execution, with the original input and app-specific result bounded outside model context. Two calls in one Code Mode script must not share a receipt. Setup retries may recover a connection, but cannot repeat a tool call. Mount releases and checks ownership at open, send and result publication; a reused tab or connection cannot inherit authority from a closed one.

The authenticated host fetches HTML. The sandbox origin receives only one app's HTML and approved context through its bound bridge, never credentials, host cookies, or the transcript. Resource metadata is a request for capability, not a grant. Qualify the browser boundary before enabling the handshake or wiring app requests to the native runtime.

## Receipt prototype

The SDK retires nested-call documents when their parent finishes. A nested call first stages a bounded payload in its parent task, under the SDK call key. The parent can move it to a private, conversation-scoped document and append a reference only after verifying the committed SDK result slot. Those writes share one transaction. Raw history and Code Mode results carry no UI-only payload. The current prototype is exercised by a native fixture, not exposed to live MCP calls. Before enabling it, qualify storage limits and purge, authenticate the browser route, and bind the current Classic branch and server grant.
