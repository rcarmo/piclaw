# Actions execution measurements

`scripts/actions-efficiency-report.ts` collects GitHub Actions metadata through the authenticated `gh api` CLI. It never requests raw logs or artifact downloads, schedules tasks, dispatches workflows or changes GitHub state.

```sh
bun scripts/actions-efficiency-report.ts owner/repo \
  2026-10-07T00:00:00Z 2026-10-21T00:00:00Z /tmp/actions-window 100
```

Arguments are repository, inclusive run-creation window, output prefix and optional maximum run count (1–500, default 100). Outputs are a sanitised JSON metadata snapshot and a Markdown report. If the run limit is exceeded, `truncated` is true. Missing attempt/job/artifact API responses set `incomplete`; they do not count as zero-cost or successful coverage.

Every run attempt is queried. Job IDs deduplicate carried-forward jobs across attempts, and artifact IDs deduplicate artifact metadata. Runner job wall time sums valid start/end intervals for distinct jobs. In-progress, missing and reversed timestamps remain unknown. Step intervals are reported separately and are never added to job totals. Additional attempts describe workflow retry counts, not the number of rerun jobs. Artifact bytes describe returned metadata, including expired entries; deleted artifacts and historical transfer cannot be reconstructed.

The report counts successful named fast-CI, host/native CI, browser, install-smoke, integration and E2E steps. These counts describe the returned workflow records. They cannot certify complete capability coverage. No trusted-reuse publisher is active, so trusted reuse is explicitly unmeasured. Reports do not estimate billing, quota or cost savings from runner wall time.

For a two-week comparison, collect equivalent complete windows, retain the JSON snapshots and report command, and compare distinct execution totals alongside changed coverage and cancellation rates. Separate approved trusted reuse from hosted fallback once that mechanism exists. The initial bounded sample is not a two-week savings result. No repeated model task or recurring schedule is required.

## 19 November to 2 December 2026

The 14-day window returned 207 runs and 284 distinct job executions. Valid job intervals totalled 196,438 seconds (3,273.97 minutes); eight jobs had no valid interval. There were 16 cancelled jobs, no additional run attempts and 11,865,127 bytes of returned artifact metadata. The sample contained 143 successful `Run host and native CI contract` steps. A separate calculation confirmed the job count, valid job time, cancellations, additional attempts, artifact bytes and named host/native step count.

```sh
bun scripts/actions-efficiency-report.ts rcarmo/piclaw \
  2026-11-19T00:00:00Z 2026-12-02T23:59:59Z /workspace/tmp/actions-observed-14-days 300
```

The snapshot collected on 3 December was neither truncated nor incomplete. GitHub returned one run for 5–18 November and none for 24 September–7 October, around the setup-cache change. Run and artifact retention can change these results. There is no comparable baseline and no active trusted publisher, so the sample cannot measure savings or trusted-reuse/fallback rates. Job metadata does not report a composite setup step's browser cache hit. Actual billing was outside the sample.

## Verify the calculations

```sh
bun run test:local -- bun test ./runtime/test/scripts/actions-efficiency-report.test.ts
```
