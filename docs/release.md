# Release process

## Publishing

Pushing a version tag triggers `.github/workflows/publish.yml`. It first builds and smoke-tests the two native Docker images by digest. If either fails, the workflow skips integration and the five standalone AOT builds. A successful image pair unlocks `.github/workflows/integration-gate.yml` for the exact tag SHA, followed by the standalone AOT builds. The workflow does not push the versioned or `latest` image tags until all of these gates pass.

The workflow publishes these machine-code server archives, each with a `.sha256` checksum:

- `piclaw-<version>-linux-x64-aot.tar.gz`
- `piclaw-<version>-linux-x64-baseline-aot.tar.gz`
- `piclaw-<version>-linux-arm64-aot.tar.gz`
- `piclaw-<version>-macos-arm64-aot.tar.gz`
- `piclaw-<version>-windows-x64-aot.zip`

It also publishes the deterministic source archives:

- `piclaw-<version>-source.tar.gz`
- `piclaw-<version>-source.zip`
- `piclaw-<version>-source.SHA256SUMS`
- `piclaw-<version>-source.manifest.json`

The AOT archives contain the Piclaw server and verified companion assets. They do not contain Bun, the `pi` CLI, `imgcat` or `dip`. The multi-arch GHCR images contain Bun, the same server build class, AOT `imgcat` and a pinned [`rcarmo/dip`](https://github.com/rcarmo/dip) binary:

- `ghcr.io/rcarmo/piclaw:<tag>`
- `ghcr.io/rcarmo/piclaw:latest`

The amd64 image uses the Linux x64 baseline AOT server. The arm64 image uses the Linux arm64 AOT server. `imgcat` and `dip` are container-only deliverables. The source archives contain tracked repository files at the release tag and exclude dependencies, generated artifacts, `.git` and local runtime state.

### Core add-ons in release artifacts

The release snapshot in `release/core-addons/catalog.json` selects entries tagged `core`; `release/core-addons.lock.json` records their versions, public package URLs, SHA-256 checksums and the catalog checksum. The vendored `.tgz` files and `release/core-addons/bun.lock` fix the bytes and dependency graph for this candidate. Each AOT build prepares the offline seed and includes it under `skel/.piclaw/core-addons/defaults`; the source archive carries only the snapshot, lock and tarballs.

Before tagging a new release, refresh the catalog snapshot from the published `piclaw-addons` catalog, select **every** entry currently tagged `core`, fetch its published tarball, update its checksum and dependency lock, then rerun focused seed, AOT and container checks. A later catalog edit cannot alter a tagged artifact. First startup seeds the bundle only where no workspace add-on directory or persisted `messages.db` exists. After that, add-ons remain ordinary user-managed packages: removing or upgrading one survives later Piclaw upgrades.


- `piclaw-desktop-<version>-linux-x64.tar.gz`
- `piclaw-desktop-<version>-linux-arm64.tar.gz`
- `piclaw-desktop-<version>-macos-arm64.tar.gz`
- `piclaw-desktop-<version>-windows-x64.zip`

## Cutting a release

Follow the repository [AGENTS.md](../AGENTS.md#release-process) and workflow definitions. Release work uses a PR; do not commit directly to `main`. Merging source changes does not authorise installation or restart.

### Phase 1: validate the release candidate

1. Review the release delta, update version/release notes on a feature branch, and run `bun run typecheck`, `make build-piclaw` and `make ci-fast`.
2. Merge the release PR only after its exact-head checks pass and merge is approved.
3. Use **Docker image qualification** to build and smoke-test both architectures without pushing to GHCR. It runs on PRs that touch image packaging. For a merged candidate or a change outside those path filters, dispatch it against a branch at the exact candidate SHA: `gh workflow run docker-qualification.yml --ref <candidate-branch>`. Check the run's source SHA before using the result.
4. Push a `vX.Y.Z-ux` or `vX.Y.Z-prerelease` tag at the candidate commit. This runs E2E UX tests without publishing images. The image and UX checks can run in parallel.
5. Confirm both image smokes and every UX stage passed, and inspect the UX report. If code changes, validate the new candidate before releasing.

### Phase 2: publish the verified candidate

Create the final `vX.Y.Z` tag only after image qualification, UX validation and [release profiling](#release-profiling) for the same source commit. Monitor the publish workflow, verify the registry and release digests, then attach the UX report assets.

| Ref/event | CI | E2E UX | Publish |
|---|---|---|---|
| PR / push to `main` | Relevant path-filtered checks | Not automatic | No |
| `v*-ux` / `v*-prerelease` | No ordinary main CI trigger | Yes | No |
| Final `v*` tag | Integration gate called by publish | No automatic UX run | Only after both image smokes, integration and all five AOT targets pass |

The Makefile's `bump-*` targets create a final tag locally, and `make push` pushes the current branch with tags. They do not replace the UX prerequisite; do not use them as an unchecked shortcut. Do not move a published final tag to hide a failed release; use a separately verified corrective release.

### Release profiling

1. Compare the exact candidate artifact with the previous supported release. Use the same disposable host class, runtime settings, fixture store and synthetic workload. Keep production stores, credentials and services out of the run.
2. Repeat each variant. Record the source SHA and artifact digest, toolchain, hardware and workload, plus cold startup, first turn, steady-state latency and throughput, idle and loaded CPU, peak and steady RSS, and download and installed size. Include spread and label any platform or workload gaps.
3. Keep the results and an explicit regression decision with the release evidence. Investigate material regressions before the final tag; record the reason and approval for any exception. A change to the candidate invalidates its receipt.
4. After the release PR lands and receipts are saved, remove the clean, unused release worktree with `git worktree remove <path>` without force and check `git worktree list`. During weekly maintenance and before a large release build, use `make policy-config` to locate build caches and scratch. Remove only unused, regenerable output; retain rollback inputs and release evidence.

### Access-mode release constraint

Only single-user startup is supported. Family account and migration APIs have been removed. Preserve existing ownership and migration records; never rewrite store markers to force startup. Back up configuration, databases, sessions and key material together. See [Access modes](access-modes.md).

Build a local source archive when you need to verify the release source payload:

```bash
bun run release:build-source-archive
cat artifacts/release/piclaw-$(jq -r .version package.json)-source.SHA256SUMS
```

Build and inspect the AOT server for the current native target:

```bash
bun run release:build-aot --target linux-x64 --output-dir artifacts/release
sha256sum -c artifacts/release/piclaw-$(jq -r .version package.json)-linux-x64-aot.tar.gz.sha256
tar -xzf artifacts/release/piclaw-$(jq -r .version package.json)-linux-x64-aot.tar.gz -C /tmp
```

Use the archive's installer to stage and verify an exact release:

```bash
bash /tmp/piclaw-$(jq -r .version package.json)-linux-x64-aot/install.sh --install "$HOME/.local/opt/piclaw"
"$HOME/.local/opt/piclaw/current/bin/piclaw" --version
"$HOME/.local/opt/piclaw/current/bin/piclaw" --verify-compiled-install
```

`--target` also accepts `linux-x64-baseline`, `linux-arm64`, `macos-arm64` and `windows-x64`. Build each target on its native hosted runner. Do not copy an executable or companion directory separately; install the verified archive as a unit.

Package UX reports as one concatenated PDF plus a data-only ZIP before attaching release assets:

```bash
bun run release:package-ux-reports -- --input /tmp/piclaw-vX.Y.Z-ux-reports --version X.Y.Z
# Upload both:
# /workspace/tmp/piclaw-vX.Y.Z-ux-report.pdf
# /workspace/tmp/piclaw-vX.Y.Z-ux-report-data.zip
```

For manual release-image verification outside GitHub Actions, the repo-owned smoke contract is:

```bash
IMAGE_REF=ghcr.io/rcarmo/piclaw:vX.Y.Z \
PLATFORM=linux/amd64 \
EXPECTED_PICLAW_VERSION=$(jq -r .version package.json) \
EXPECTED_RESTIC_VERSION=$(tr -d '[:space:]' < RESTIC_VERSION) \
EXPECTED_DIP_VERSION=$(tr -d '[:space:]' < DIP_VERSION) \
EXPECTED_BUN_VERSION=$(tr -d '[:space:]' < BUN_VERSION) \
make publish-smoke
```

Ownership boundary:
- publish smoke is intentionally repo-owned (`make publish-smoke`)
- release/tag/workflow/package pruning is GitHub-native in `.github/workflows/publish.yml`
  because it depends directly on Actions context and GitHub APIs
- Actions workflow runs and Actions artifacts are pruned after release publishing using the oldest timestamp among the latest 5 GitHub releases as the retention cutoff
- A staggered weekly `Actions cleanup` workflow also enforces the seven-day artifact/run and cache retention window; use its `workflow_dispatch` trigger for exceptional maintenance

## Release naming

Each release gets a cult/classic movie name. Follow the repository release instructions and record the name in the release notes.

## Container runtime compatibility

PiClaw works with any OCI-compliant runtime.

- **Preferred image source:** `ghcr.io/rcarmo/piclaw`
- **Primary target:** Docker / Docker Desktop
- Also works with Apple Containers, Podman, nerdctl, and similar runtimes
