# Compiled Core qualification

On Linux x64, the PiClaw server can compile with the real Durable engine, serve Classic, and reopen its SQLite store without an installed Bun or a `node_modules` tree. It uses a separate read-only web asset directory. This is a development probe; the current portable and Docker installers are unchanged.

## Build and smoke-test

Use a disposable checkout with a frozen root install. PiClaw, Durable and the modular CLI share one patched Earendil install. No install under `runtime/durable-engine` is needed.

```sh
bun install --frozen-lockfile --ignore-scripts
bash scripts/qualification/compiled-core-smoke.sh "$(command -v bun)" /workspace/tmp/piclaw/runs/compiled-core-new
```

The output directory must be new and outside the checkout. The probe requires Linux x64, a Debian-style glibc layout, `curl`, `jq`, `sqlite3`, a C compiler, and permission to use `sudo -n unshare` with mount, PID and network namespaces. The build verifies the pinned SDK manifests and both private patches against the checked-in provenance, then embeds the build identity. Source installs still verify the on-disk SDK before opening native storage. The compiled executable rejects absent or mismatched identity; an environment variable or installed package cannot substitute for it.

The server runs without privileges in fresh disposable roots with an empty inherited environment and loopback only. Only the source root sees the checkout and Bun executable. The compiled root contains the binary, minimal harness and libc support, and a read-only copy of `runtime/web/static` exposed through `PICLAW_WEB_STATIC_DIR`. It contains no system Bun/Node, server source, `node_modules`, real HOME or live SQLite store. The harness keeps logs outside the roots and discards test stores as the namespace exits.

Exit `0` requires the exact version, HTTP 200 for Classic, the expected JavaScript bundle, and clean shutdown. It checks runtime-lock/SQLite ownership and verifies the compiled process reopens the same database inode without changing the inventory of Durable conversations, tasks, submissions or documents. The default probe starts without a pending turn. A failed compiled probe exits nonzero and keeps the logs.

`build.json` is Bun's metafile. `inventory.json` records the revision and checkout status, build command, lock digest, embedded identity, output graph, startup and reopen results, and hashes of the staged web assets and candidate `.wasm`/`.node` files. The source scan separates erased `import()` types from dynamic runtime imports and flags file, worker and subprocess edges. It reports syntax and graph inclusion; it does not prove every dependency is used at runtime.

## Qualify recovery on ZFS

Run the same harness with `--recovery-zfs` and a new output directory on ZFS. The build embeds `sqlite-checkpoint-worker` as a named entrypoint. Listing the worker merely as a build input is insufficient: Bun resolves the worker from its compiled root, so its entry name must match.

The recovery probe starts an offline test provider on loopback and serves it to the real compiled process. It verifies that a competing process cannot acquire the store. A scheduled-task tool call commits one effect; the probe kills the disposable server while the provider holds its next response and the submission is still active. The reopened server must acquire the stale lock through normal recovery, finish the exact submission and keep the original task ID with no duplicate effect. A subsequent cold reopen must preserve the compaction entry, a private side prompt's fork and the erasure of a separate selected session. The probe requires the managed checkpoint worker and a PASSIVE checkpoint observation, with no fallback. It records the result in `recovery/result.json`.

## Qualify the Codex wire

Use `--codex-wire` to build a separate test executable against the same verified SDK as the server. It exercises the production model factory's compiled OAuth registration and runs the same wire cases as the installed-source smoke: explicit UTF-8 SSE, rejected WebSocket upgrade, and refusal by the zstd compressor. All provider responses are synthetic. The test binary runs in a separate loopback-only root without an installed SDK, and records its digest and results in `inventory.json`.

Earendil now ships literal lazy OAuth loaders for bundles. Compiled Core registers them through the public SDK before model preparation. Source Core keeps the installed resolver, and the standalone Pi launcher is unchanged. The build rejects mismatched source or patch bytes before emitting either binary.

## Qualify worker entrypoints

The server probe uses a binary path containing spaces, starts in the disposable root, and verifies that the indexer writes a fixture note and the watchdog exits with its parent. Those two workers re-execute the compiled binary through fixed internal modes. The GPU and SQLite checkpoint workers are named build entrypoints. A test-only NVML library returns a known GPU reading so a missing embedded worker cannot pass as an unavailable device. It is not a package dependency or a hardware test. Arbitrary workspace Bun scripts still require a separately installed Bun executable on `PATH`.

## Baseline and remaining edges

The unmodified 4.0.7 baseline at `42e71eaaa` produced a 142,567,600-byte executable (3,627 metafile inputs). It printed `unknown` and exited before listening, because the SDK verifier tried to resolve `@earendil-works/pi-coding-agent/package.json` from `/`. The computed URL in bootstrap left `default-application-runtime.ts` out of the bundle. A literal lazy import now includes it and preserves startup ordering.

The first compiled build with the engine and verified identity contained 4,163 metafile inputs and weighed 164,333,744 bytes. It served Classic and its bundle with a separately staged web tree. These single-run sizes do not establish startup or RSS improvements over the portable package.

- [#2232](https://github.com/rcarmo/piclaw/issues/2232): finish the runtime asset manifest and companion file verification; determine the exact QuickJS, image, Sharp and Iroh files used on each target. The recovery probe covers the SQLite checkpoint worker on ZFS, not the other workers or the full Classic interaction suite.
- [#2233](https://github.com/rcarmo/piclaw/issues/2233): keep approved add-on entrypoints behind the existing runtime loader. The smoke does not admit independently installed add-ons or invoke real providers.
