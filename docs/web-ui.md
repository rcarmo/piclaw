# Web UI

Piclaw ships with a single-user streaming web UI that combines chat, workspace,
editor, terminal, viewers, and lightweight control surfaces in one app.

The UI supports one user across multiple sessions and browser tabs. Family account and invitation pages have been removed.

## Layout

Classic uses a workbench layout. On desktop screens (at least 1024 px wide, landscape), an activity bar on the left selects the view shown in the side bar, the chat is in the middle, and editor and viewer tabs are on the right. Dividers can be dragged or focused. Focused dividers respond to the arrow keys (Shift for larger steps), Home and End. Enter hides or shows the pane, and double-clicking a divider resets it.

- **Activity bar:** the global menu sits at the top, then **Sessions** and **Explorer**, then **Plan**, with **Settings** at the bottom. Clicking the active view hides the side bar; the activity bar stays. Ctrl/Cmd+Shift+B shows Sessions and Ctrl/Cmd+Shift+E shows the Explorer; pressing either again hides the side bar. Both shortcuts can be changed in Settings → Keyboard. When space is short, the side bar narrows, then hides itself without changing the saved preference.
- **Sessions:** current, active, pinned, this session tree, other and archived sessions. The sidebar and compose session picker list the latest message activity first within each group. They share search and pinning. The activity bar badge counts active sessions.
  - Each row shows the session's age or activity, its latest reply and, when known, its context use.
  - Other active sessions show their live draft, thinking or running tool, polled every 3 seconds. The list refreshes every 15 seconds and when the window regains focus, only while the Sessions view is visible.
  - Ctrl/Cmd-click or middle-click opens a session in a new tab.
  - The header has **New session**, **Fork the current session** and **Refresh**. Each row has a menu (right-click or its ⋯ button) with **Open in new tab**, **Open in new window** and **Archive**, plus **Rename…** and **Fork** on the current session.
  - Archived sessions are listed in a collapsed **Archived** section with **Restore** and **Delete permanently**.
- **Explorer:** the workspace file tree, rendered with [Pierre Trees](https://trees.software/) and loaded on first use. It has a filter box, file icons, keyboard navigation, folders that load as they are expanded, inline rename, drag-to-move and a context menu (right-click or the row's action button). Selecting a file opens it straight into the matching viewer or editor tab; there is no preview pane under the tree. The bar under the tree holds the selected item's actions, including add-on actions, and a **Folder sizes** chart that loads only when opened.
- **Plan:** opens the current chat's plan as a tab in the editor area, with its progress, **Edit**, **Refresh**, **Reset** and **Submit to model**. It updates when the model changes the plan. Core owns Plan storage, the `plan` tool and model context; no add-on is required. Saving uses the loaded revision and refuses stale writes while retaining your draft.
- **Settings:** opens as a tab in the editor area, widened to 720 px when there is room, from the activity bar, the global menu, the keyboard shortcut or compose commands. Requests for a specific section switch the open tab to it. **Delegate** is a Core-owned section for approving exact models. Search the current native catalogue and use **+** to add an exact model ID. With an empty whitelist, Delegate uses the current chat model. With a whitelist, an unnamed call uses the chat model if approved and available; otherwise it uses the highest-ranked available approved model. A named call must match the whitelist or, when the list is empty, the chat model. A selection error tells the calling agent which exact IDs it can retry and marks approved models that are currently unavailable. Each row shows its rank below the model name. Sorting the pane does not change model selection. On upgrade, existing provider approvals and exclusions are converted once to the models that qualified under the previous policy.
- **Chat:** keeps at least 320 px.
- **Editor:** collapsing it keeps its tabs open.
- **System meters:** always on. They sit at the foot of the side bar while it is visible, and in the status bar along the bottom of the window otherwise. Click them to collapse or expand. **Free** shows available space on the filesystem that contains the configured workspace, excluding reserved blocks. The chart tracks available space as a share of capacity. While a visible HUD requests metrics, the server samples CPU every two seconds and the HUD polls at the interval the server reports. Status requests and other tabs do not add CPU samples. Late browser polls still receive the retained samples; missed server samples are left blank.
- **Allowances:** the gauge in the activity bar toggles the account panel above System meters at the foot of the sidebar. It follows the active session’s provider and shows its most pressing applicable window, when one is reported. Hover for usage, pace, reset and the last check. A generic gauge appears when no window applies.
  - The panel lists the owner’s connected Anthropic, ChatGPT / Codex, xAI, Radius and GitHub Copilot OAuth accounts, and OpenCode Go subscription keys. The active session’s account appears first and opens when you switch sessions. Usage is shared across sessions and tools using that account. The instance’s system meters are independent.
  - The panel labels estimates and leaves unreported timings unknown. **Refresh allowances** requests an update; cached data is marked stale if the provider check fails. PiClaw respects provider back-off and does not send an inference request to measure an allowance.

Below that width, the chat fills the screen and the side bar opens as a drawer from the left, for example from **Show workspace** in the global menu; the drawer has its own activity bar. On phones (under 640 px) an open editor covers the chat; **Chat** returns to the conversation and **Editor** brings the editor back. Phones have no status bar; the meters appear in the drawer.

There is no separate chat-only mode. For an uncluttered chat, hide the side bar and close or collapse the editor. Pop-out chat windows start that way; each window keeps its own side bar and workspace state, and the shared setting is only the default for new windows.

Add-ons that dock on the right edge can reserve space; see the [extension UI contract](extension-ui-contract.md#right-edge-docking).

## Login

The login shell loads public method flags before enabling credential inputs. Code login sends only the six-digit code. Passkey-only and code-only policies hide unsupported controls. Explicit actions cancel competing passkey work; failed policy loading offers retry.

## UX guidelines

**Do not reinvent the UX paradigm.** Extend the established interface using its existing interaction patterns, components, visual styles and terminology. Before changing an interaction, inspect the equivalent behaviour in the web UI and reuse its implementation where possible.

- Conversation input and accepted steering belong in the timeline. Pending follow-ups use the existing queue UI. Ongoing activity uses the native agent-status surface.
- Give each state one appropriate presentation. Do not add parallel banners, persistent acknowledgement notices or custom spinners for states already represented by the timeline, queue or agent status.
- Keep transient submission and error feedback consistent with existing controls. End transient feedback when its operation finishes; do not leave it beside newer authoritative activity.
- Repair event ordering, persistence and lifecycle handoffs at their source. Additional status text is not a substitute for correct state transitions.
- Preserve keyboard, touch, focus, accessibility, theme and responsive-layout conventions. Classic is the only web UI; reuse its established interactions.
- Introduce a new interaction paradigm only when existing patterns cannot meet the requirement. Explain the limitation and obtain explicit user approval before implementing it.

These rules apply to core UI, add-ons and generated interactive surfaces. Visual consistency does not replace correct acceptance, cancellation or error semantics. See the [project instructions](../AGENTS.md#ux-conventions) and [extension UI contract](extension-ui-contract.md).

## Chat and status surfaces

### Streaming chat

- **Working** shows committed commentary, available thinking and tool calls in order when expanded. The live draft below it shows only text from the current generation.
- **Worked for…** keeps the committed activity on the final reply after the turn ends.
- live steering and queued follow-ups
- A2UI Express forms with revision-bound submissions
- `/btw` side conversations
- file attachments, link previews, and threaded turns
- syntax-highlighted previews for common text/code attachments
- theme and tint controls via `/theme` and `/tint`

### Model selection

Both model pickers and Models settings send the selection to the backend. Catalogue context windows describe model capacity; the browser does not infer whether the current conversation fits. Models settings shows candidate fit as unknown until the backend checks the switch.

Backend refusals leave the current selection unchanged. Successful selections require confirmation from `/agent/models` and apply to the next model request. Selecting a model never implicitly compacts or replays conversation input. Use the existing explicit compaction control when needed.

In **Settings → Models → Enabled models**, the instance owner can choose exact `provider/model` IDs for the Classic composer picker. **Apply** saves one list for all sessions. Turning the filter off shows the full available list without clearing the selection. Models that later become unavailable stay in the saved list until removed; they do not appear in the picker. The same list limits new selections through `set_model`, `/model` and model cycling, and filters `list_models`. Inspecting the current model or changing only its thinking level remains possible even if it is excluded. This filter does not switch any session’s model, override Pi’s existing `enabledModels` scope, or change Delegate approvals.

### Fork a chat

In single-user mode, **Fork** creates a child of the current, idle chat. The child starts with the parent’s committed conversation history and model selection. It starts its own timeline for new posts; existing posts and attachments stay in the source chat. Later turns and queued work are not shared. For a chat without inherited context, use **New session**.

### Native reply threads

A native terminal reply uses the thread root of its accepted user message. The host resolves that message from the immutable source ID and payload reference. It never selects the latest timeline message. Existing null-rooted and self-threaded roots are valid; cross-chat and nested roots are rejected.

Queued compose input starts a new thread unless the request supplies `thread_id`. An explicit selection survives both busy-input admission and a turn becoming busy during storage. Native settlement publishes the reply once through the terminal commit. Message-reference pills open and highlight the referenced timeline post.

[Native queue ownership](development/native-queue-boundaries.md) defines source admission, steering, exact-row cancellation and the conflict response for historical unaccepted queue items. SDK queue injection and content-based clear/replay are retired from the web queue interface.

The resolver is in [`host-message-thread.ts`](../runtime/durable-engine/src/host-message-thread.ts). [`application-web.test.ts`](../qualification/native/application-web.test.ts) covers normal and queued publication with the real pool and channel.

### Tool and turn status

The status surface is designed to keep the most useful in-flight context visible
instead of collapsing everything into generic waiting copy.

Current behavior:

- active `tool_call` / `tool_status` rows stay visible during silence probing
  instead of being replaced immediately by `Waiting for model…`
- recent-activity restore keeps the last meaningful status payload when the web
  UI reconnects or when you return to an active chat
- tool-status rows can show an age hint in the meta row, alongside git/status
  metadata, using a small clock icon and labels like `10s ago` or `2m 3s ago`
- intent panels can also show an elapsed-time hint once they have been active
  for at least 10 seconds
- recovered turns can render a compact `recovered` chip in the message metadata
  row
- timed-out turns can render a compact `timeout` chip in the message metadata
  row, plus a salvaged partial draft in the timeline fallback post

### Timeout and recovery UX

When a turn stalls or times out, Piclaw preserves partial context where possible:

- preserve the last visible tool action when possible
- preserve the last draft in the draft panel when the turn stalls
- append a local fallback timeline post containing the salvaged partial draft
- attach a visible timeout marker so the fallback is distinguishable from a
  normal answer

See [runtime-flows.md](runtime-flows.md) for the runtime-level details.

## Workspace

- file tree between the chat and the editor, with auto-refresh
- drag-and-drop upload progress
- client-side 256 MB upload guard before the request starts
- file-reference pills in prompts
- folder sizes in the starburst explorer
- workspace search index status with one-click reindex from the explorer header

## Editor

- CodeMirror 6 editor
- syntax highlighting for JS/TS, Python, Go, JSON, CSS, HTML, YAML, SQL,
  XML/SVG, Markdown, and Shell
- search and replace
- dirty-state tracking
- line wrapping
- lazy-loaded local bundle with no CDN dependency
- editor, Markdown preview, search, diff and selection colours follow the active theme; widget inputs keep native text selection
- file-reference pills can be added from an open editor tab; closing a referenced file tab removes that file from the compose references

Bundled palette selection aims to keep prose legible; authored syntax and imported selection colours remain under their theme's control. See the [editor theme audit](reviews/editor-highlight-theme.md) for test scope and native iOS limits.

## Terminal

- bundled xterm.js web terminal
- authenticated shell session in the browser
- dock panel or standalone tab
- detachable into popout windows with live session transfer
- enabled by default on Linux and macOS
- disabled by default on Windows unless explicitly enabled
- optional Ghostty renderer available through the `@rcarmo/piclaw-addon-ghostty-terminal` add-on

Configuration details live in [configuration.md](configuration.md).

## Viewers and panes

- **Draw.io add-on** — optional self-hosted editor with SVG/PNG/XML export back to workspace
- **Office viewer add-on** — `.docx`, `.xlsx`, `.pptx`, `.odt`, `.ods`, `.odp`; backend supplied by the optional Office add-on
- **CSV/TSV** — dedicated table viewer
- **PDF, images, video** — inline viewers
- **Text/code attachments** — timeline preview modal for common code/config
  formats
- **Kanban boards** — `*.kanban.md` in a drag-and-drop board editor via the
  `kanban-editor` add-on (Obsidian Kanban compatible)
- **VNC remote display** — connect to allowlisted targets from a tab; direct
  targets are enabled by default on Linux/macOS/Windows and can be disabled
  with `PICLAW_WEB_VNC_ALLOW_DIRECT=0`

## Automation and integrations

- **`/image` and `/flux`** — workspace-backed image generation commands for
  Azure OpenAI / Foundry; `/image` supports `--transparent` when the selected
  model can generate transparent PNG output
- **`image_help` and `image_process`** — discover and run workspace image operations,
  including resize, crop, conversion, metadata inspection, text and overlays,
  SVG rasterisation, and GIF assembly and frame extraction
- **`cdp_browser`** — list, open, navigate, inspect, click and screenshot tabs in
  the running Classic-managed Browser pane. The tool does not attach to personal
  browser profiles or execute arbitrary JavaScript.
- **`mcp` via `pi-mcp-adapter`** — token-efficient MCP access through
  shared `.mcp.json` plus optional Pi-specific `.pi/mcp.json` overrides
- **Remote Peer add-on** — optional paired-instance messaging and mediated work through generic core add-on transport APIs
- **[Microsoft 365 add-on](https://rcarmo.github.io/piclaw-addons/addons/m365/)** — optional browser-auth automation for Teams, Graph, OneDrive, SharePoint, and calendar flows
- **`win_*` tools** — Windows-only desktop automation via Win32 FFI

## Related docs

- [configuration.md](configuration.md) — ports, auth, terminal, VNC, runtime
  knobs, and workspace env hook
- [tools-and-skills.md](tools-and-skills.md) — internal tools, skills, and
  slash commands
- [Remote Peer add-on](https://rcarmo.github.io/piclaw-addons/addons/remote-peer/) — pairing, signed messaging, policy, and mediated work
- [Microsoft 365 add-on](https://rcarmo.github.io/piclaw-addons/addons/m365/) — Teams, Graph, Outlook, OneDrive, SharePoint, Calendar, and To Do tools
- [runtime-flows.md](runtime-flows.md) — session lifecycle, reconnect behavior,
  recovery, and timeout handling
- [web-pane-extensions.md](web-pane-extensions.md) — pane extension model
- [extension-ui-contract.md](extension-ui-contract.md) — event bridge contract
