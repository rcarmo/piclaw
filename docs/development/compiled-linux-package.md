# Experimental compiled Linux server package

This opt-in package runs PiClaw Core on Linux glibc x86-64. It contains `bin/piclaw` and its verified `bin/piclaw-assets` directory, including native Sharp/libvips. It is not a replacement for the existing portable packages. The CPU and system-library floor must be qualified before publication. No arm64, macOS, Windows, musl or pre-x86-64-v2 support is claimed.

The archive contains the server only. Use the existing portable for the bundled modular `pi` CLI, or the ordinary PiClaw package for `pi` and `imgcat`. Workspace scripts that call `bun` still need a separately installed Bun. Optional system tools and independently installed add-ons retain their own prerequisites.

## Build and install

Build from a checkout with pinned Bun and frozen root dependencies. Both experimental targets require `EXPERIMENTAL_AOT=1` and write outside the release directory.

| Target | Compiler | Archive suffix |
| --- | --- | --- |
| `make portable-compiled-linux EXPERIMENTAL_AOT=1` | JIT with bundled bytecode | `-linux-x64-compiled.tar.gz` |
| `make portable-aot-linux EXPERIMENTAL_AOT=1` | Bun machine-code AOT | `-linux-x64-compiled-aot.tar.gz` |

With current Classic assets, run `bun run release:build-portable --experimental-jit-linux` or `--experimental-aot-linux` directly. The old `--experimental-aot` spelling still selects JIT bytecode. Both include the verified Sharp/libvips companion and preserve the existing add-on loader. AOT allows runtime code loading for installed add-ons through that loader. The builder verifies the downloaded Bun executable; installing the artifact requires no download.

```sh
make portable-compiled-linux EXPERIMENTAL_AOT=1
cd artifacts/experimental-aot
archive=piclaw-VERSION-linux-x64-compiled.tar.gz
sha256sum -c "$archive.sha256"
tar -xzf "$archive"
prefix="$HOME/.local/opt/piclaw-compiled"
bash "${archive%.tar.gz}/install.sh" --install "$prefix"
"$prefix/current/bin/piclaw" --version
```

Use a trusted prefix owned by the installer account. The installer takes a lock, verifies the copied release and its native binding, and atomically switches `current`. It never overwrites different bytes under an existing release name. It does not write system shims, modify the workspace, or stop or start a service. Stop the old process cleanly before starting a new process on the same workspace. Keep a verified store backup and the old release until the upgrade is accepted.

To roll back, stop the running server and select an existing release directory by its exact name:

```sh
bash "$prefix/current/install.sh" --activate "$prefix" piclaw-PREVIOUS-linux-x64-compiled
```

This selects files only; it does not revert database changes. Use a matching store backup if a different release requires a database rollback. Keep the executable and its adjacent `piclaw-assets` together and read-only to the service account.

## Installed AOT qualification

The hosted Linux x64 job runs the installed archive in a disposable, loopback-only namespace without a source tree or system Bun. It forces a Code Mode timeout and executes a second QuickJS script. On the same store, it checks that the server rejects incompatible Editable Table 0.1.4, then loads and invokes 0.1.5, and stops offering the tool after removal. The synthetic provider checks whether the tool is advertised and consumes its real result; no credentials or external model are used. The job reports the archive, executable and companion manifest digests. This is coverage on Ubuntu 24.04, not qualification of the minimum CPU/glibc target or of all add-ons.

## Image backend boundary

The Classic 320 px tool thumbnail and supported link-preview paths use `Bun.Image` for still JPEG, PNG and WebP. The [compiled Linux check](../../.github/workflows/compiled-linux.yml) runs the production still-image encoder as a standalone AOT probe in a filesystem without Sharp, libvips or a checkout. An independent decoder checks the output afterwards. The check also records throughput, output bytes and peak RSS for both source-mode preview implementations on the same fixtures, with a two-encode concurrency limit. This qualifies the encoder, not a Sharp-free server or every camera/web format.

| Retained Sharp caller | Behaviour still required |
| --- | --- |
| Preview fallback (`runtime/src/utils/image-processing.ts`) | Rasterise SVG and handle uncommon or animated inputs outside the built-in still path. A failed or oversized built-in decode does not retry through Sharp. |
| Avatar rendering (`runtime/src/channels/web/media/avatar-service.ts`) | Rasterise SVG, produce PNG, and flatten and composite the inset on a background. |
| Model and Delegate attachments (`runtime/src/extensions/file-attachments.ts`, `runtime/durable-engine/src/host-inbound-attachment-tools.ts`, `runtime/durable-engine/src/host-delegate-files.ts`) | Inspect image metadata; keep validation, format conversion and rasterisation, and Delegate's strict decode/animation limits. |
| Workspace `image_process` (`runtime/src/extensions/image-processing.ts`) | Keep metadata and frame extraction, crop/affine/compositing, SVG/text rasterisation, GIF/WebP animation, spritesheet frame extraction, TIFF and deep-zoom tiles. |
| `imgcat` (`runtime/scripts/imgcat.ts`) | Resize and extract raw pixels for terminal output. This CLI is outside the compiled Linux server archive. |
| Compiled server installer | `--verify-compiled-install` checks that the packaged native binding loads. |

The full package keeps Sharp/libvips. A successful encoder probe does not justify removing the native companion libraries, broadening the decoder's input set, or shipping a reduced-feature server. See [#1021](https://github.com/rcarmo/piclaw/issues/1021), [#2234](https://github.com/rcarmo/piclaw/issues/2234) and the separate Sharp WASM evaluation [#2272](https://github.com/rcarmo/piclaw/issues/2272).

## Release limits

Release automation does not build or publish this archive. Keep it experimental and off by default until the startup memory increase, minimum-platform recovery, stop-and-switch behaviour, redistribution and exact-tag qualification are resolved. Existing portable packages remain the supported outputs. See [epic #2228](https://github.com/rcarmo/piclaw/issues/2228) and [#2234](https://github.com/rcarmo/piclaw/issues/2234).

## Matched release profiles

The compiled Linux qualification workflow can compare the baseline portable, JIT bytecode and AOT artifacts built from one revision. It uses three rotated sets of fresh stores, a loopback synthetic provider, short idle windows with and without a connected Chromium Classic tab, 16 sequential durable turns, Code Mode cancellation/recovery and Editable Table install/removal. `VmHWM`, RSS and CPU are for the main server process, not its children. Startup is a new process and store on a normal hosted runner; the harness does not drop the OS file cache. The existing portable also contains standalone Bun, the Pi CLI and the pinned add-on seed; the compiled archives contain the server and its verified companion. The comparison starts all three with an empty optional add-on profile.

Use the run summary and `portable-profile-receipts` artifact to assess differences, and retain the measurement with the exact source SHA and archive digests. Workflow dispatch is reserved for authorised release qualification. This does not publish artifacts or change runtime defaults.
