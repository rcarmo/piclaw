# Published AOT packages

Piclaw 4.1 publishes machine-code AOT server archives for Linux x64 (AVX and baseline), Linux arm64, macOS arm64 and Windows x64. Each archive contains `bin/piclaw` (or `bin/piclaw.exe`) and its verified `piclaw-assets` companion directory.

The server archive is self-contained apart from its companion assets and ordinary OS requirements. It does not include `pi`, `imgcat`, `dip` or Bun. `imgcat` and `dip` ship in the GHCR container images. Workspace scripts that call `bun` need a separately installed Bun.

Verify the archive `.sha256` before extraction. On Unix, run `bash install.sh --install PREFIX`. On Windows, run `powershell -File install.ps1 --install PREFIX`. Installation verifies every file in `SHA256SUMS`, runs `--verify-compiled-install`, and atomically selects `current`.

Stop the old process before switching releases. Activate an earlier immutable release with the same installer and exact release name. Selecting a release does not restore database state; use a matching backup if the store must roll back too.

## Build

From each native CI runner, run:

```sh
bun run release:build-aot -- --target TARGET --output-dir artifacts/release
```

Supported targets are `linux-x64`, `linux-x64-baseline`, `linux-arm64`, `macos-arm64` and `windows-x64`.

The builder pins the Bun release from `BUN_VERSION`, verifies downloaded baseline binaries, rejects Sharp/libvips in the compiled graph, records the companion and release checksums, and creates a `.tar.gz` or `.zip` plus a sibling `.sha256`.

See [#2234](https://github.com/rcarmo/piclaw/issues/2234), [#2382](https://github.com/rcarmo/piclaw/issues/2382) and [#2394](https://github.com/rcarmo/piclaw/pull/2394).
