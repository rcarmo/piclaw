# Compiled Core qualification

On Linux x64, the PiClaw server can compile with the real Durable engine, serve Classic, and reopen its SQLite store without an installed Bun or a `node_modules` tree. It uses a separate read-only web asset directory. This is a development probe; the current portable and Docker installers are unchanged.

## Build and smoke-test

Use a disposable checkout with a frozen root install. PiClaw, Durable and the modular CLI share one patched Earendil install. No install under `runtime/durable-engine` is needed.

```sh
bun install --frozen-lockfile --ignore-scripts
bash scripts/qualification/compiled-core-smoke.sh "$(command -v bun)" /workspace/tmp/piclaw/runs/compiled-core-new
```

The output directory must be new and outside the checkout. The probe requires Linux x64, a Debian-style glibc layout, `curl`, `jq`, `sqlite3`, and permission to use `sudo -n unshare` with mount, PID and network namespaces. The build verifies the pinned SDK manifests and both private patches against the checked-in provenance, then embeds the build identity. Source installs still verify the on-disk SDK before opening native storage. The compiled executable rejects absent or mismatched identity; an environment variable or installed package cannot substitute for it.

The server runs without privileges in fresh disposable roots with an empty inherited environment and loopback only. Only the source root sees the checkout and Bun executable. The compiled root contains the binary, minimal harness and libc support, and a read-only copy of `runtime/web/static` exposed through `PICLAW_WEB_STATIC_DIR`. It contains no system Bun/Node, server source, `node_modules`, real HOME or live SQLite store. The harness keeps logs outside the roots and discards test stores as the namespace exits.

Exit `0` requires the exact version, HTTP 200 for Classic, the expected JavaScript bundle, and clean shutdown. It checks runtime-lock/SQLite ownership and verifies the compiled process reopens the same database inode without changing the inventory of Durable conversations, tasks, submissions or documents. The probe starts without a pending turn; it does not prove execution or recovery of an interrupted model/tool call. A failed compiled probe exits nonzero and keeps the logs.

`build.json` is Bun's metafile. `inventory.json` records the revision and checkout status, build command, lock digest, embedded identity, output graph, startup and reopen results, and hashes of the staged web assets and candidate `.wasm`/`.node` files. The source scan separates erased `import()` types from dynamic runtime imports and flags file, worker and subprocess edges. It reports syntax and graph inclusion; it does not prove every dependency is used at runtime.

## Baseline and remaining edges

The unmodified 4.0.7 baseline at `42e71eaaa` produced a 142,567,600-byte executable (3,627 metafile inputs). It printed `unknown` and exited before listening, because the SDK verifier tried to resolve `@earendil-works/pi-coding-agent/package.json` from `/`. The computed URL in bootstrap left `default-application-runtime.ts` out of the bundle. A literal lazy import now includes it and preserves startup ordering.

The first compiled build with the engine and verified identity contained 4,163 metafile inputs and weighed 164,333,744 bytes. It served Classic and its bundle with a separately staged web tree. These single-run sizes do not establish startup or RSS improvements over the portable package.

- [#2230](https://github.com/rcarmo/piclaw/issues/2230): run a synthetic durable turn with a counted tool effect, then exercise reopen, fork, compaction, erasure and recovery using the compiled runtime.
- [#2231](https://github.com/rcarmo/piclaw/issues/2231): prove the compiled Codex SSE wire path.
- [#2232](https://github.com/rcarmo/piclaw/issues/2232): make checkpoint/GPU workers and static assets relocatable; determine the exact QuickJS, image, Sharp and Iroh files used on each target. The current smoke does not qualify production WAL checkpoint workers or the full Classic interaction suite.
- [#2233](https://github.com/rcarmo/piclaw/issues/2233): keep approved add-on entrypoints behind the existing runtime loader. The smoke does not admit independently installed add-ons or invoke providers.
