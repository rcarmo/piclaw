# Settings Dialog & Extension System

> Added in 2.0.0

The settings dialog provides a centralized UI for configuring piclaw — identity, providers, models, appearance, tools, editor, and add-ons. Extensions can register their own settings panes.

For when to use pane extensions, timeline-native UI, settings panes, or the low-level `extension_ui_*` bridge, see [Extension UI contract](extension-ui-contract.md). Use pane extensions for substantial UI, timeline messages or A2UI surfaces for persisted conversation UI, settings panes backed by the direct add-on config API for configuration, and `extension_ui_*` for lightweight browser events.

## Opening Settings

| Method | Context |
|---|---|
| `/settings` slash command | Type in the compose box |
| Hamburger menu → Settings | Available in both workspace and chat views |

The hamburger menu button uses `position: fixed` and appears:
- **Top-right** of the chat area when workspace is collapsed
- **Top-left** of the workspace header when workspace is open

## Built-in Settings Panes

### General (order 10)
- **User name** and **avatar** (URL or file upload with preview)
- **Agent name** (auto-saves with 600ms debounce via `/agent-name`)
- **Agent avatar** (URL or file upload with preview)
- **Session auto-rotate** toggle
- **Max session size** (MB)
- **Web terminal** toggle

### Compaction (order 13)
- **Processing method** selector: **Selective** (default) or **Pipelined**. The local method is captured once per compaction generation; both choices share lifecycle, provider/auth resolution, progressive execution, exact-boundary handling, and pruning. See [Smart-compaction processing method](configuration.md#smart-compaction-processing-method), [Compaction models and deadlines](compaction-models-and-deadlines.md), and the complete [Pipelined smart-compaction guide](pipelined-compaction.md).
- **Compaction model** selects an optional strict `provider/model` for local smart compaction; empty uses the active model. The single compaction deadline covers deterministic preparation, provider connection/prefill, streaming, validation, and settlement.
- **Provider-native compaction** opt-in pre-pass and timeout. Shared source preparation and tool analysis run first; a successful supported remote attempt then completes before the local method's ledger/prompt/model-execution path, while safe failure continues into the captured Selective or Pipelined fallback. Manual `/compact` reports expose only a Piclaw-marked readable checkpoint when present, never encrypted or arbitrary provider output, and refresh the context indicator immediately from rebuilt-session or safety-adjusted report estimates. See [Provider-native remote compaction](configuration.md#provider-native-remote-compaction).
- **Enable tool-result compaction** runtime gate
- **Semantic summaries for compacted tool results** toggle
- Semantic summary controls:
  - input character cap
  - output token cap
  - timeout (sec)
- Auto-compaction controls:
  - compaction threshold %
  - compaction timeout
  - failure backoff base/max + decay
- Watchdog controls:
  - enable/disable watchdog
  - watchdog timeout
- Operational tables:
  - active compaction suppressions (with per-chat clear action)
  - live watchdog phases

### Providers (order 20)
- Lists all supported AI providers with auth state from `~/.pi/agent/auth.json`
- Green left border for configured providers; auth type badge (oauth/api_key)
- Capability badges: OAuth, API Key, Custom
- **Set up** button triggers `/login <provider>` card flow in chat
- Custom provider setup writes explicit `models` entries to `~/.pi/agent/models.json`; request auth comes from `auth.json` or configured `models.json` request fields
- **Logout** / **Reconfigure** for configured providers
- Supported: Anthropic, GitHub Copilot, OpenAI Codex, OpenAI, OpenCode, Azure OpenAI, Ollama, OpenAI-compatible

### Models (order 30)
- Searchable model table (filter in title bar) with radio buttons
- **Refresh** re-reads the current catalogue; **Update catalogues** (owner only) refetches every configured provider's model list, like `pi update --models` (`POST /agent/models/refresh`, 15 s limit): built-in providers such as OpenAI and Anthropic from the pi.dev catalogue, OpenRouter from the key's own model list, GitHub Copilot from the account's live `/models`. New models are selectable immediately, without a restart, and a `models_refreshed` event makes every open tab reload its model state. Providers whose login has expired are skipped and listed; a provider that fails is reported while the others still update.
- Model switching via `/model <label>`
- Columns: Model, Provider, Context window, Reasoning (🧠)
- **Thinking level slider** pinned to bottom footer:
  - Snapping slider with model-specific available levels
  - Non-reasoning models: "does not support thinking"
  - 5-stop scale (off→high) or 6-stop (off→xhigh/max)
  - Effort providers (Anthropic) display "max" for xhigh
  - Updates available levels when switching models

### Delegate (order 30.25)
- Built into Core and listed immediately after Models in the main group, before and after the pane loads.
- Uses the existing provider approvals and model exclusions; no Delegate add-on is required.
- The old Delegate add-on is deprecated and absent from the active catalogue. Version 0.2.22 remains byte-for-byte unchanged for older installations.

### Appearance (order 40)
- **Default theme** card at top with native color picker for tint
  - Tint applies immediately; clear button to reset
- **Theme table** with radio buttons and color swatches
  - Aligned Selected, Theme, Mode and Palette columns; a compact swatch strip stays visible at narrow widths
  - Themes apply immediately via client-side `applyThemeFromEvent()`
  - Shared catalogue of 56 presets/variants in the web UI, including all existing IDs and the approved new palette families
  - **Monokai Original** (`monokai`) and **Monokai Pro** (`monokai-pro`) remain separate identities
  - Browser-local system/light/dark preference for automatic pairs; SynthWave glow is intrinsic, with separately selectable normal (steady) and Full (pulsing neon) variants. Reduced motion stops Full animation, hidden pages pause it, and forced colours suppress decorative shadows.
  - See [Web theme palettes](theme-palettes.md) for exact IDs, contrast, semantic/terminal roles

### Editor (order 150) — Extension pane
- **Vim mode** toggle (`piclaw_vim_mode`)
- **Show whitespace** toggle (`piclaw_show_whitespace`)
- **Markdown live preview** toggle (`piclaw_md_live_preview`)
- **Font size** in pixels (`piclaw_editor_font_size`)
- **Font family** override (`piclaw_editor_font_family`)
- All stored in `localStorage`, matching CodeMirror editor extension keys

### Tools (order 80)
- Searchable (filter in title bar)
- Grouped by toolset with SVG icons from tool-status-hints vocabulary
- Group checkboxes collapse/expand tool lists
- Per-tool: name, **Compact** checkbox (tool-result compaction allowlist), kind badge (🔍 read-only / ✏️ mutating / 🔄 mixed), summary, source label
- 12 toolsets: core, discovery, attachments, model-control, data, workspace, automation, remote, browser, ui, experiments, lifecycle

### Add-ons (order 90)
- Searchable (filter in title bar)
- Card layout with left accent border for installed add-ons
- Shows version, description, tags, bundled skills
- **Install** / **Upgrade** / **Remove** buttons with spinner progress in status bar
- Fetches catalog from `rcarmo/piclaw-addons` (5-minute cache)
- Settings shows whether an add-on is installed and whether it is active in this process. A blocked add-on stays on disk and its card shows the reason.
- No Core package-name list or catalogue entry is required. Add a package as a direct dependency of `<workspace>/.pi/extensions` (for example, run `bun add <package>` there), or install a tarball through Settings. Restart PiClaw after installing or updating. Transitive dependencies are not loaded as extensions in their own right.
- PiClaw loads the factory files declared in `pi.extensions` and discovers declared skills, browser entries and runtime entries. Configure credentials for any new provider registered via `registerProvider()`, then select its model in Classic. Only install extensions you trust: their code runs with PiClaw's OS permissions.
- Loading a factory does not grant its registrations access to Durable. For example, a legacy tool or session hook without an invocation-owned binding cannot execute in a Durable session. Settings identifies these unsupported capabilities separately from the resources that are active. Pi prompt templates and themes do not override the Classic equivalents.
- Native integrations declare a supported Core range in `piclaw.compatibleVersions`. For standalone extensions the range is optional; if present it must match the running Core.

## Add-on Web Settings Pane API

For same-skin field, label, help, action and validation classes, responsive
behavior and accessible authoring, see [Settings control contract](settings-control-contract.md).
The host's `.settings-addon-pane` root scopes compatibility styles to add-ons;
it must not be used to rewrite built-in Settings controls.

Installed add-ons can contribute browser-side settings panes that appear in the dialog nav.

Important constraints:

- the **settings pane runs in the browser** as an installed add-on web entry (`pi.web.entries`)
- it does **not** share module imports with the main web bundle
- it should use the runtime-provided globals:
  - `globalThis.__piclawPreactHtm` / `globalThis.__piclawPreact`
  - `globalThis.__piclawSettingsPaneRegistry` or `globalThis.__piclaw_web?.registerSettingsPane`
- for configuration, it should call the **direct backend add-on config API** at `/agent/addons/api/<addon>/<action>`
- add-on settings panes should **not** depend on internal slash commands; slash-command dispatch is now only a legacy fallback path

### Browser-side registration

```typescript
// In addons/<slug>/web/index.ts
const ADDON_ID = "my-addon";
const API = `/agent/addons/api/${ADDON_ID}`;

const preactHtm = globalThis.__piclawPreactHtm || globalThis.__piclawPreact || null;
const html = preactHtm?.html;
const useState = preactHtm?.useState;
const useEffect = preactHtm?.useEffect;

function MySettingsPane() {
  const [cfg, setCfg] = useState(null);

  useEffect(() => {
    fetch(`${API}/config`).then(async (r) => {
      if (r.ok) setCfg(await r.json());
    });
  }, []);

  return html`<div>${cfg ? cfg.host : "Loading…"}</div>`;
}

const registry = globalThis.__piclawSettingsPaneRegistry;
registry?.registerSettingsPane?.({
  id: "my-addon",
  label: "My Addon",
  icon: html`<svg viewBox="0 0 24 24" width="16" height="16" .../>`,
  component: MySettingsPane,
  order: 200,
});
registry?.notifySettingsPanesChanged?.();
```

### Direct backend config API

The browser pane should read and write add-on config through the local authenticated backend:

| Endpoint | Method | Purpose |
|---|---|---|
| `/agent/addons/api/<addon>/config` | GET | Load non-secret config for the settings pane |
| `/agent/addons/api/<addon>/config` | POST | Save non-secret config for the settings pane |
| `/agent/addons/api/<addon>/<action>` | GET/POST | Additional add-on-specific settings actions, e.g. `browser-config` |
| `/agent/keychain` | GET/POST | Check/save secrets that belong in the keychain |

### Runtime-side registration

The add-on's runtime entry should register those handlers directly at module load time:

```typescript
// In addons/<slug>/index.ts or extension.ts
const registerAddonConfigApi = globalThis.__piclaw_registerAddonConfigApi;

registerAddonConfigApi?.("my-addon", "config", {
  get: async () => loadConfig(),
  set: async (payload) => {
    const next = saveConfig(payload);
    return { ok: true, config: next };
  },
}, import.meta.dir);
```

The runtime lazily loads installed add-on extension entries on first config request, so the settings API works without routing through extension slash commands.

`/agent/status` reports add-on config API transport use under `addon_api.transportCounts`, split into `direct_handler` and `legacy_slash_command`. Degraded endpoint entries include the selected `transport`. Structured `addon_api.transport_selected` logs contain only the add-on ID, action, chat ID, HTTP method, route path and transport; request payloads and configuration values are excluded.

### SettingsPaneDefinition

| Field | Type | Required | Description |
|---|---|---|---|
| `id` | string | yes | Unique identifier |
| `label` | string | yes | Nav label |
| `icon` | VNode | yes | SVG icon (preact html template) |
| `component` | Component | yes | Preact component `(props: { filter?: string }) => VNode` |
| `order` | number | no | Deprecated compatibility field; ignored for add-on navigation |
| `searchable` | boolean | no | Show filter in title bar |
| `searchPlaceholder` | string | no | Filter placeholder text |

Panes self-register on import. Both web skins list add-on panes alphabetically by label, using `id` to break ties; letter case does not affect either comparison. Core settings sections retain their fixed built-in order. The `order` field remains accepted so existing add-on bundles keep loading, but it does not control add-on navigation.

## Add-on Management

### Backend Endpoints

| Endpoint | Method | Description |
|---|---|---|
| `/agent/addons` | GET | Fetch catalog + installed state |
| `/agent/addons/install` | POST | Install addon by slug |
| `/agent/addons/uninstall` | POST | Uninstall addon by slug |
| `/agent/addons/web-entries` | GET | List installed add-on browser entrypoints (`pi.web.entries`) |
| `/agent/addons/assets/<package>/<path>` | GET | Serve transpiled installed add-on browser assets |
| `/agent/addons/api/<addon>/<action>` | GET / POST | Direct add-on config/settings API for browser panes |
| `/agent/settings-data` | GET | Full settings data (identity, providers, themes, toolsets, runtime versions) |
| `/agent/about` | GET | Running core versions as `{ piclaw, piAi, bun }`; also exposed as `runtimeVersions` in settings data |

### Install Flow

> **Important:** first-party `piclaw-addons` entries must use **public GitHub-hosted tarball URLs** in the catalog (`install.kind = "tarball"`, `install.spec = https://rcarmo.github.io/...tgz`).
> Do **not** route installs through npmjs.org, and do **not** depend on authenticated GitHub Packages reads for runtime install/remove.

1. Backend fetches `catalog.json`
2. Resolves the add-on's install spec from the catalog (`install.spec`)
3. Prefers public GitHub tarball / direct-download install paths
4. Stores the resolved public tarball URL in the local add-on dependency record so later remove/upgrade operations never need npm registry resolution
5. Checks installed version from `.pi/extensions/node_modules/<name>/package.json`
6. Returns success message; restart required to load the extension
7. If catalog install metadata is missing for a legacy entry, backend falls back to direct package-directory download from GitHub and runs `bun install` inside that add-on directory
8. `bun add` is a last-resort fallback only for third-party catalogs that intentionally point at a public npm registry

### Add-on Manifest Format

Add-ons use a dual manifest compatible with piclaw and agentskills.io:

```json
{
  "name": "piclaw-addon-example",
  "version": "0.1.0",
  "type": "module",
  "main": "index.ts",
  "piclaw": {
    "type": "extension",
    "compatibleVersions": ">=1.8.0",
    "tags": ["category"],
    "skills": ["skills/my-skill"]
  },
  "pi": {
    "extensions": ["index.ts"],
    "web": {
      "entries": ["web/index.ts"]
    }
  },
  "agents": {
    "skills": [
      { "name": "my-skill", "path": "./skills/my-skill" }
    ]
  }
}
```

- **`piclaw`** field: extension type, compatible versions, tags, skill paths. Privileged native integrations require `compatibleVersions`. If specified, the range must explicitly admit prereleases to match a Core prerelease.
- **`pi.extensions`**: runtime entry points loaded inside piclaw
- **`pi.web.entries`**: optional browser-side add-on web modules (settings panes, lightweight web integrations)
- **`pi.runtime.entries`**: optional runtime modules. Set `pi.runtime.load` to `startup` for modules that register routes or sockets. Existing `piclaw-addon-<id>` packages keep their URL namespace; other packages use their name, with `@scope/package` mapped to `scope.package` (long names are shortened with a hash).
- **`agents`** field: [agentskills.io](https://agentskills.io) compatible, discovered by `npx skills` and 45+ coding agents

### Catalog

Machine-readable catalog at `rcarmo/piclaw-addons/catalog.json` (v2):

```json
{
  "version": 2,
  "source": "github:rcarmo/piclaw-addons",
  "addons": [
    {
      "slug": "autoresearch",
      "name": "@rcarmo/piclaw-addon-autoresearch",
      "version": "0.1.0",
      "type": "extension",
      "description": "...",
      "path": "addons/autoresearch",
      "tags": ["experiments"],
      "skills": ["autoresearch-create"],
      "compatibleVersions": ">=1.8.0",
      "install": {
        "kind": "tarball",
        "spec": "https://rcarmo.github.io/piclaw-addons/packages/piclaw-addon-autoresearch-0.1.0.tgz"
      }
    }
  ]
}
```

Supported first-party install format: **public GitHub Pages tarball URLs**. Do not switch the catalog back to npm package specs.

## Turn Outcome Rendering

Turn failures now display as collapsible pills instead of markdown tables:

- **Post content**: only the draft text (or minimal fallback)
- **Outcome pill**: below the post, shows last action summary
  - Disclosure triangle expands to show title + detail
  - Severity-colored border (warning/error/critical/info)
  - "draft recovered" badge when applicable
- Small chip in metadata row for quick scan

## Status Bar

The settings dialog has a global status bar pinned to the bottom:

- **Info** (blue): spinner animation during operations
- **Success** (green): operation completed
- **Error** (red): operation failed
- Dismiss button for success/error states

## Responsive Layout

- **Phone portrait** (`<640px`): full-screen dialog, horizontal icon-only nav strip, stacked forms
- **Extra compact** (`<480px`): swatch columns and bundled column hidden
