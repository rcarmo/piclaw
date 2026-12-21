# CI workflows and dependencies

This page maps the GitHub Actions CI and release flow defined in `.github/workflows/`.

```mermaid
flowchart TB
  %% Triggers
  P_MAIN["push: main"] --> CI
  PR_ANY["pull_request"] --> CI
  TAG_REL["push tag: * except *-ux, *-prerelease"] --> IG
  TAG_REL --> PUB
  TAG_UX["push tag: *-ux or *-prerelease"] --> E2E
  MANUAL["workflow_dispatch"] --> E2E
  WORKITEMS_EVT["push/pull_request on workitems/**"] --> WLOCK

  %% CI
  subgraph CI["CI (ci.yml)"]
    direction TB
    CI1["web-build: Checkout"] --> CI2["Setup Bun"] --> CI3["Install dependencies"] --> CI4["Run canonical fast CI contract (make ci-fast)"]
  end

  %% E2E
  subgraph E2E["E2E Tests (e2e.yml)"]
    direction TB
    E1["Checkout"] --> E2["Setup Bun"] --> E3["Install dependencies"] --> E4["Install E2E deps"] --> E5["Install Playwright browsers"] --> E6["Configure LLM provider"] --> E7["Start PiClaw instance"] --> E8["Validate test environment"] --> E9["Run E2E tests (matrix stage)"] --> E10["Generate PDF report"] --> E11["Upload test report"] --> E12["Upload test results"] --> E13["Stop server"]
    EStage["Matrix stages:\nsmoke-and-shell\ncompose-queue\nmessage-deletion\ncompose-visibility\ntheme-tint\nsessions-and-settings\nworkspace-editor\nterminal-panes\nscreenshots-and-resilience\ncompaction-model"] -.-> E9
  end

  %% Integration gate
  subgraph IG["Integration gate (integration-gate.yml)"]
    direction TB
    IG1["Checkout"] --> IG2["Setup Bun"] --> IG3["Install dependencies"] --> IG4["Install Playwright browsers"] --> IG5["Install Playwright system deps"] --> IG6["Run full integration suite (make ci-integration)"]
  end

  %% Publish
  subgraph PUB["Publish Docker images (publish.yml)"]
    direction TB

    PINT["integration: Exact-tag reusable integration gate"]
    PRES["resolve-runtime-versions: Checkout + read Bun, Restic, Piclaw and dip versions"]

    PAOT["build-aot-artifacts (matrix linux-x64/linux-x64-baseline/linux-arm64/macos-arm64/windows-x64): Checkout → Setup Bun → Build web → Build/install/verify AOT → Upload archive + checksum"]

    PAMD["build-amd64: Build AOT server + imgcat + pinned dip → GHCR push → AOT/image/CLI smoke"]

    PARM["build-arm64: Build AOT server + imgcat + pinned dip → GHCR push → AOT/image/CLI smoke"]

    PMERGE["merge: Create/push multi-arch manifest → Inspect merged image"]

    PPUBAS["publish-release-assets: Download five AOT archives → Build source archives → Create/upload release"]

    PPRUNE["prune-releases: Prune old releases/tags"]
    PCLEAN["cleanup-actions-history: Delete old Actions runs/artifacts"]
    PPRUNEDOCK["prune-docker-images: Delete untagged images"]

    PINT --> PAOT
    PRES --> PAOT
    PAOT --> PAMD
    PAOT --> PARM
    PAMD --> PMERGE
    PARM --> PMERGE
    PMERGE --> PPUBAS
    PAOT --> PPUBAS
    PPUBAS --> PPRUNE
    PPUBAS --> PCLEAN
    PMERGE --> PPRUNEDOCK
  end

  %% The publish workflow calls the integration gate for the immutable tag SHA.
  IG6 -. "reused by the exact-tag job" .-> PINT

  %% Workitems lock
  subgraph WLOCK["Workitems archive lock (workitems-lock.yml)"]
    direction TB
    W1["checkout@v6 (fetch-depth:2)"] --> W2["Reject new workitems/*.md outside _archive/_templates"]
  end
```

## Workflow files

- `.github/workflows/ci.yml`
- `.github/workflows/e2e.yml`
- `.github/workflows/integration-gate.yml`
- `.github/workflows/publish.yml`
- `.github/workflows/workitems-lock.yml`
