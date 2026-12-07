# Earendil 1.8.0 migration qualification

Piclaw pins both SDK graphs to [Earendil 1.8.0](https://github.com/earendil-works/pi/releases/tag/v1.8.0), tag commit `867444aa64f64a5dd69efe74a620530fa5fd37ea`. The direct OpenAI pin remains 7.52.0. The private root-session erasure and Codex SSE patches remain in place. The root SDK package stays unpatched on disk; qualification compares the loader's transformation to the private patch.

## CLI compatibility

- The coding agent resolves `minimatch` 11.0.9, which includes the pattern-cache memory fix. This does not establish a Piclaw RSS reduction.
- Pi extensions can call [`pi.appendUsage()`](https://github.com/earendil-works/pi/blob/v1.8.0/packages/coding-agent/docs/extensions.md#piappendusagerecord) to record usage from a separate session. Piclaw’s Durable runtime keeps its existing usage accounting; it does not add a second entry for native Delegate calls.
- For a standard `mcp.json`, add `"$schema": "https://pi.dev/schemas/mcp.schema.json"` for editor completion. The native MCP host allows stateless discovery under the existing authority rules; see [Outbound MCP](../mcp.md).
- Extensions spawning Windows Git Bash via `getShellConfig()` must use `SHELL_COMMAND_ENV_VAR` when `commandTransport === "env"`. Pass an explicit `sessionDir` to `SessionManager.open()` if new or forked sessions must stay beside the opened file. Piclaw does not call either API in its production runtime.
- In a custom Pi `models.json`, change the API of OpenRouter chat-completions image models to `openrouter-chat-images`. `openrouter-images` now selects the dedicated `/images` endpoint. Pi migrates its own 1.7.0 model store on load.

## SQLite compatibility

The upstream SDK migrates its own SQLite ledger to version 3 and rewrites indexed task kinds, submission request IDs, document kinds and document keys as plain text. JSON record payloads stay unchanged. Piclaw reads the existing ledger before SDK open so it can validate old route and background documents without writing. After migration, SQL against live SDK indexes uses plain text.

The SDK refuses migration if an indexed string contains a lone surrogate or NUL. Test an offline copy before a production rollout. If rollout fails after migration, do not point 1.7.0 at the migrated database. Reconcile any work first, then use a matching pre-upgrade checkpoint or a separately qualified forward repair.

## Reproduce the checks

Use the separate frozen dependency graphs and disposable add-on checkouts in [Native validation](../native-validation.md). Run `make ci-full` and an isolated install smoke at the exact candidate. To refresh the release-specific evidence:

```sh
bun scripts/qualification/pi160/generate-current-contracts.ts --allow-network --release=1.8.0
bun run test:local -- bun --no-env-file scripts/qualification/pi160/finish-auth-160.ts --release=1.8.0
bun run test:local -- bun --no-env-file scripts/qualification/pi160/measure-cli-remaining.ts --release=1.8.0
bun qualification/native/src/provenance.ts --record
```

The root registrar checks tag and archive digest in registry-served attestations; it does not independently verify their signatures. The native recorder checks registry digests, applies the checked-in patches to fresh archives, and compares the results with the installed private graph. The normal native gate uses the existing receipts offline.
