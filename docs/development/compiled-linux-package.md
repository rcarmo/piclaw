# Published AOT Linux server package

This package runs the PiClaw server as a machine-code AOT executable on Linux glibc x86-64. It contains `bin/piclaw` and its verified `bin/piclaw-assets` directory. Release builds use Bun's non-AVX baseline target. It is published beside, not instead of, the complete portable packages. The regular `linux-x64-baseline.run` remains the complete non-AVX package for legacy Intel-compatible hosts and includes `pi` and `imgcat`. No arm64, macOS, Windows or musl AOT target is published.

The archive contains the server only. Use the existing portable for the bundled modular `pi` CLI, or the ordinary PiClaw package for `pi` and `imgcat`. Workspace scripts that call `bun` still need a separately installed Bun. Optional system tools and independently installed add-ons retain their own prerequisites.

## Build and install

Build from a checkout with pinned Bun and frozen root dependencies. Both experimental targets require `EXPERIMENTAL_AOT=1` and write outside the release directory.

| Target | Compiler | Archive suffix |
| --- | --- | --- |
| `make portable-compiled-linux EXPERIMENTAL_AOT=1` | JIT with bundled bytecode | `-linux-x64-compiled.tar.gz` |
| `make portable-aot-linux EXPERIMENTAL_AOT=1` | Bun machine-code AOT | `-linux-x64-compiled-aot.tar.gz` |

With current Classic assets, run `bun run release:build-portable --experimental-jit-linux` or `--experimental-aot-linux` directly. The old `--experimental-aot` spelling still selects JIT bytecode. Both include verified companion assets and preserve the existing add-on loader. AOT allows runtime code loading for installed add-ons through that loader. The builder verifies the downloaded Bun executable; installing the artifact requires no download.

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

Use a trusted prefix owned by the installer account. The installer takes a lock, verifies the copied release and exercises its embedded image backends, and atomically switches `current`. It never overwrites different bytes under an existing release name. It does not write system shims, modify the workspace, or stop or start a service. Stop the old process cleanly before starting a new process on the same workspace. Keep a verified store backup and the old release until the upgrade is accepted.

To roll back, stop the running server and select an existing release directory by its exact name:

```sh
bash "$prefix/current/install.sh" --activate "$prefix" piclaw-PREVIOUS-linux-x64-compiled
```

This selects files only; it does not revert database changes. Use a matching store backup if a different release requires a database rollback. Keep the executable and its adjacent `piclaw-assets` together and read-only to the service account.

## Installed AOT qualification

The hosted Linux x64 job runs the installed archive in a disposable, loopback-only namespace without a source tree or system Bun. It forces a Code Mode timeout and executes a second QuickJS script. On the same store, it checks that the server rejects incompatible Editable Table 0.1.4, then loads and invokes 0.1.5, and stops offering the tool after removal. The synthetic provider checks whether the tool is advertised and consumes its real result; no credentials or external model are used. The job reports the archive, executable and companion manifest digests. This is coverage on Ubuntu 24.04, not qualification of the minimum CPU/glibc target or of all add-ons.

## Image backends

`Bun.Image` encodes supported still previews. Embedded `resvg-wasm` renders SVG and text with Inter and bundled Arabic and CJK fallback fonts. A separate ImageMagick WASM worker handles other admitted raster formats and image operations. The worker takes bytes, never host filenames, and limits dimensions, memory, frame count and processing time. Deep Zoom export is retired.

The installer checks a GIF decode, an AVIF round trip and embedded text rendering before switching `current`. The compiled build checks its dependency graph and archive for Sharp/libvips. The isolated preview check compares Bun outputs with an independent Pillow decoder. Licence texts, component sources and font provenance are under `piclaw-assets/notices`.

To rebuild with a modified codec, use the `image-recombination` job in `.github/workflows/compiled-linux.yml` from the exact published source checkout. It runs `scripts/qualification/compiled-core-image-recombine.sh` in the upstream Emscripten version. It rebuilds libheif from the exact published source with a version marker, links the replacement into ImageMagick WASM and rebuilds the AOT executable from application source. The installer regenerates no executable code: the new package carries the new executable, companion manifest and archive checksums. The test uses a new install prefix and runs the normal installed verifier without network access. The recipe is a technical check of recombination, not approval to publish.

See [#2382](https://github.com/rcarmo/piclaw/issues/2382) for the retirement and release qualification status. An installer or codec probe does not establish parity on its own.

## Release limits

The normal release workflow builds, smoke-tests, installs and verifies the true AOT archive after the exact-tag integration gate. It checks the non-AVX baseline target, companion identity, Sharp/libvips absence, installed add-on lifecycle and clean installation. The sibling `.tar.gz.sha256` is published with the archive, and source qualification records exact archive/executable digests.

The bytecode JIT archive remains an opt-in development target. AOT is server-only: use the ordinary portables for the modular `pi` and `imgcat` binaries, and keep the baseline portable available for the complete older-Intel workflow. Stop the old process before switching releases; retain the previous verified release and store backup for rollback. See [epic #2228](https://github.com/rcarmo/piclaw/issues/2228) and [#2234](https://github.com/rcarmo/piclaw/issues/2234).

## Matched release profiles

The compiled Linux qualification workflow can compare the baseline portable, JIT bytecode and AOT artifacts built from one revision. It uses three rotated sets of fresh stores, a loopback synthetic provider, short idle windows with and without a connected Chromium Classic tab, 16 sequential durable turns, Code Mode cancellation/recovery and Editable Table install/removal. `VmHWM`, RSS and CPU are for the main server process, not its children. Startup is a new process and store on a normal hosted runner; the harness does not drop the OS file cache. The existing portable also contains standalone Bun, the Pi CLI and the pinned add-on seed; the compiled archives contain the server and its verified companion. The comparison starts all three with an empty optional add-on profile.

Use the run summary and `portable-profile-receipts` artifact to assess differences, and retain the measurement with the exact source SHA and archive digests. Workflow dispatch is reserved for authorised release qualification. This does not publish artifacts or change runtime defaults.
