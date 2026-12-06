# Offline session history import

`piclaw session-import` imports explicitly selected, self-contained v3 JSONL
session history into a **fresh, separate native v4 SQLite destination**. It never
converts a resident store or performs a live cutover.

```sh
mkdir -p /new-workspace/.piclaw/store
piclaw session-import \
  --source /offline/export/session.jsonl \
  --destination /new-workspace/.piclaw/store/messages.db \
  --leaf source-leaf-a --leaf source-leaf-b
```

The destination file must not exist. Its parent directory must already exist.
There is no default source, directory discovery, forced overwrite, in-place
schema cleanup, general account/config migration or import during startup. Source and
destination aliases, including hardlinks/symlinks to existing files, are refused.

Pass a separate `--source` for each offline export to import several sessions into
one fresh destination. Put each source's `--leaf` and optional `--name` after that source:

```sh
piclaw session-import --destination /new-workspace/.piclaw/store/messages.db \
  --source /offline/main.jsonl --leaf main-leaf --name default-history \
  --source /offline/project.jsonl
```

List only the exports and leaves you want. The command does not discover files
or look up archive status in the v3 database. A batch accepts up to 32 sources
and 128 MiB total, in addition to the per-source limits below. Duplicate session
IDs are rejected. Every selection is validated before the destination is created,
and the destination receives its completion record only after the entire batch
commits. The JSON result is an array in source order for multiple sources; a
single source still returns an object.

`--name` overrides the names of all selected leaves for that source. Otherwise,
each leaf uses the latest `session_info` name on its ancestry, falling back to
the source filename (without `.jsonl`) if the title is absent or cleared. Initial
handles use normal branch naming rules and deterministic collision suffixes
(`-2`, `-3`, …); the default handle is reserved. Names do not affect conversation
IDs or rewrite existing handles on reopen.

Use `--history-only` for exported sessions with legacy custom records, context
edits, dangling historical metadata references, or unfinished tool-call chains.
It preserves source records for history browsing but supplies **no imported model
context**, so new turns start without the old transcript in their prompt. The
importer still validates entry ancestry and known record shapes. It never follows
external paths or activates imported extension state.

## Planning a Classic timeline migration

The JSONL importer does not transfer Classic timeline rows or preserve PiClaw
chat handles automatically. Use the read-only planner to inventory the timelines
and original names in a consistent offline v3 SQLite copy:

```sh
bun runtime/scripts/plan-v3-timeline-migration.ts \
  --source /offline/v3/messages.db
```

The planner includes all non-archived web sessions, including inactive sessions
and sessions with no timeline rows. There is no age or session-count limit.
The JSONL command’s per-batch limit does not affect this inventory. Each
session reports its complete timeline row count, original handle and title,
and whether its parent is also selected. The planner reports unregistered
chats. Missing ancestors and handle conflicts block the plan with exit status 2.
The report contains no message bodies. The planner changes neither store.

## Restoring Classic timelines and usable model context

Run this operator helper on a **separate, private offline copy** of a v4 store
that has completed normal initialisation. Keep the original v3 store and any
live v4 store intact. Make a consistent SQLite copy that preserves row IDs,
including committed WAL data. This helper never switches the live service.

Create a JSON array with one record per planned session. `sourceChatJid` and
`handle` come from the v3 plan. Set `targetChatJid` to the verified existing v4
route when keeping a post-cutover session, or to the new route to register.
Do not guess a mapping from a generated name.

```json
[{"sourceChatJid":"web:notes","targetChatJid":"web:notes","handle":"notes"}]
```

```sh
bun runtime/scripts/migrate-v3-sessions.ts \
  --source /offline/v3/messages.db --candidate /private/v4-copy/messages.db \
  --mapping /private/session-mapping.json
```

The helper preserves original names, restores complete timelines before any
newer v4 messages, remaps same-session threads and copies available media.
An empty timeline keeps positive legacy row IDs so the next Classic post can
allocate a positive ID. On a populated timeline, copied rows use negative IDs
to sort before existing posts without changing their IDs.
Missing attachments and thread targets appear in the report. References to
missing media or media linked only to other chats are disabled so that old
numeric IDs cannot open unrelated files in the candidate. A post with a missing
thread root becomes its own thread root. Newly registered sessions are separate
roots; the helper does not reconstruct the legacy branch tree. Existing v4
conversation bindings, settings and schedules remain intact. The helper does
not transfer v3 credentials, schedules or other application settings; arrange
those separately if required for a cutover.

The helper adds a bounded excerpt of pre-migration user and final assistant
text to active model context in each conversation that has such dialogue. It
quotes the text as history; it does not restore executable instructions,
replay calls or recreate legacy tasks. `--max-context-bytes` sets the excerpt
budget (32 KiB by default). Choose a budget that leaves room for native
messages, instructions and replies. The report counts omitted or clipped
text; the full timeline remains available in Classic.

Completion requires reading every affected conversation through the SDK and
verifying that its excerpt is in the active model context, with the original
v4 model messages unchanged. No provider request is made. The command
reports `complete: true` only after both phases pass. If either phase fails,
do not activate the candidate. A matching rerun verifies already copied
messages and attachment bytes without duplicating them, and refuses edited
or missing copied rows or files.
Test Classic's picker and timeline on the
candidate before switching the service.

## Optional avatar settings

Pass `--avatar-config /offline/v3-state/config.json` to carry only the agent
and user images and the compatible user background setting into a fresh
`.piclaw/config.json`. With this option the database must be at
`.piclaw/store/messages.db` and neither destination file may already exist.

The importer can embed a bounded inline raster image or a matching archived
`avatars/agent.*` or `avatars/user.*` cache. It ignores paths recorded in cache
metadata. It retains compatible HTTP(S) hostname URLs as settings without
fetching them; normal runtime URL checks still apply. Local paths, legacy media
URLs without matching cached images, and invalid images are skipped. No other
settings, identities or credentials are copied. The profile is written before
the completion marker; if the import fails, review the output files and choose
another fresh destination rather than retrying in place.

## Supported source

- One UTF-8 JSONL file with a v3 session header, complete records and explicit
  source parent IDs. External `parentSession` references require a self-contained
  export; the importer does not follow other files.
- User, assistant, historical tool-result and system messages. Historical system
  messages are retained as data and never installed as current instructions.
- Model/thinking changes, compaction and branch summaries, labels and session names
  remain historical records. Session names can seed initial chat handles only. Supported recorded thinking levels are `off`,
  `minimal`, `low`, `medium`, `high`, `xhigh` and `max`. They never configure a
  current actor or invoke the old compaction algorithm.
- Text and declared inline PNG/JPEG/GIF/WebP/BMP message payloads are preserved.
  No image resampling, external file dereference, download or PDF/archive/media
  conversion occurs. Relative text references remain text references; their files
  are not imported implicitly.
- Extension/custom state, unknown entry/message/block formats, unsupported versions,
  malformed parents/IDs and selected unfinished or mismatched tool-call/result chains
  are refused. No unsupported record is silently dropped.

Bounds are 32 MiB, 4,096 source entries and 16 leaves. Whole-input shape and resource
checks precede selection or destination creation. A single-leaf source can omit
`--leaf`; multiple leaves require explicit selection. Selected paths share their
actual ancestors. Counts report total, imported and excluded entries.

## Native data and identity

The public SDK Session kernel appends `app.imported-history` entries and creates
ownerless conversations/forks. Native parent references preserve shared ancestry.
The completion document records source session/entry IDs, exact source SHA-256 and
source-to-native conversation/entry mappings. No native execution receipt is invented.

No Harness, model registry, provider request, tool, task, submission, lease, queue,
credential or add-on state is imported or dispatched by this operation. Runtime
settings are untouched unless you explicitly request avatar migration. The source is opened read-only and checked again before completion.
The source must be genuinely offline/quiescent: these checks are not a filesystem
lock against an adversarial external writer.

After a successful import, ordinary v4 startup can bind the **already-native**
conversations to new Core session identities using current target defaults. It never
reopens the v3 source or runs the importer. Imported content is retained in native
context/history and available through the established session-tree/history surface.
The command does not fabricate Root timeline message rows or accepted-input records.
Only a later explicit user input may start new model/tool work.

## Completion and interruption

Each bounded branch is committed before another forks its committed ancestry.
The final SDK commit alone writes the completion document. A cancelled/failed
operation retains its destination, including any partial native history; it does
not delete, reset or automatically roll back that file. Absence of completion
metadata means the import is incomplete. Ordinary startup refuses that incomplete
store before schema/execution work.

Repeating the command against any existing destination is refused, even after
success. It never resumes a partial import or silently duplicates entries. Choose
another fresh destination only after reviewing the prior result. Successful command
output contains counts/provenance/IDs, not message contents or credentials.

## Store boundary

Normal Core startup attempts exclusive file creation without a prior existence
check. If a file already exists or another creator wins, startup validates it
read-only before root WAL/schema work. An unstamped empty winner is refused intact;
a recognised native winner can reopen through the normal SQLite ownership and
transaction checks. There is no creation retry, automatic adoption or reset.
Other filesystem errors propagate unchanged. The PIC4 header also preserves a
native creator's format intent after a failed first schema transaction; it grants
no execution authority.
An unsupported v3 store is refused intact and points to the explicit one-shot command.
Fresh native stores carry the PIC4 SQLite application ID; supported pre-existing
native application metadata remains valid. This format discriminator grants no
execution/configuration rights and does not replace native ownership/recovery checks.
Ordinary supported native/public SDK schema evolution is separate from v3 conversion.

## Retired constructor and test disposition

The shipped `agent-pool/session.ts` constructor and `benchmark-cold-session.ts`
CLI are removed. They had no production caller after resident manager retirement.
Their automatic recent-file discovery, source sanitisation/rewrites, destructive
pre-compaction trimming, implicit resume and generic extension/MCP execution are
outside the one-shot import boundary.

| Removed constructor scenarios | Retained supported checks |
| --- | --- |
| JSONL rewrite, trim, cold hydration and future append sanitisation | Import source bytes stay unchanged; supported payload/history/lineage checks; partial/native reopen refusal |
| Generic MCP proxy reload, resources/prompts/slash commands, anonymous Parallel preset and lazy discovery | `factory-mcp-maintenance` and `host-mcp-http`: actual native public client, invocation-local abort/revocation, sibling survival, unsupported-profile refusal and uncertain close retaining credential leases |
| Legacy automatic-compaction disable flag and same-turn `activate_tools` mutation | Native factory compaction/settings and native registry/loadout qualification; SDK owns current execution |
| Arbitrary installed extension execution, legacy command-context trust and channel/platform bootstrap gating | `installed-tool-catalog`: unknown packages refuse before top-level I/O; `host-addon-resources`: qualified static viewer routes remain |
| Legacy thinking policy in status | Existing SDK-only policy tests remain; native status reads native metadata and ignores legacy session policy |

Native tests cover their named supported profiles. Generic adapter features and
arbitrary v3 extension command contexts have no native parity certification.
Path-only callers use `session-paths.ts`. Existing ownership, branch restore,
filesystem non-mutation and public SDK-constructor fences remain tested.

The four protected #1875 preparation metadata files remain unchanged. Their exact
rows, protected selectors, strict unknown/missing registration checks and original
retention classifications remain. A frozen JSON fixture retains only the original
optional-extension/MCP composition excerpts from `00700001a`, with source and
fixture hashes. Test-only AST oracles combine those historical declarations with
the retained registry; current native composition is qualified separately. The
fixture is not executable, is outside package inputs, and moved declarations earn
no production deletion credit. Historical `currentSource` fields retain their
as-of references, including the removed constructor.

## Delivery checkpoint

This procedure describes the implemented import and refusal boundaries under #2017.
The wider removal/schema census, exact-source full/package qualification and
acceptance reconciliation must finish before #2017 or #1650 closes. No live import, installation, restart, backup/restore,
provider call or source-store mutation has been performed by this source work.
