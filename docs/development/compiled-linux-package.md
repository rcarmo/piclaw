# Experimental compiled Linux server package

This opt-in package runs PiClaw Core on Linux glibc x86-64. It contains `bin/piclaw` and its verified `bin/piclaw-assets` directory, including native Sharp/libvips. It is not a replacement for the existing portable packages. The CPU and system-library floor must be qualified before publication. No arm64, macOS, Windows, musl or pre-x86-64-v2 support is claimed.

The archive contains the server only. Use the existing portable for the bundled modular `pi` CLI, or the ordinary PiClaw package for `pi` and `imgcat`. Workspace scripts that call `bun` still need a separately installed Bun. Optional system tools and independently installed add-ons retain their own prerequisites.

## Build and install

Build from a checkout with pinned Bun and frozen root dependencies. The Make target requires `EXPERIMENTAL_AOT=1`. For a checkout with current Classic assets, the direct equivalent is `bun run release:build-portable --experimental-aot`. Both put the archive and its `.sha256` file in `artifacts/experimental-aot/` by default, outside the release output directory. The builder verifies the published digest of the downloaded Bun baseline executable. Installation does not download anything.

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

## Release limits

Release automation does not build or publish this archive. Keep it experimental and off by default until the startup memory increase, minimum-platform recovery, stop-and-switch behaviour, redistribution and exact-tag qualification are resolved. Existing portable packages remain the supported outputs. See [epic #2228](https://github.com/rcarmo/piclaw/issues/2228) and [#2234](https://github.com/rcarmo/piclaw/issues/2234).
