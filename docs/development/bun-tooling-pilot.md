# PR-base Bun tooling pilot

The hosted pilot uses the explicit pull request base SHA and limits changed-file lint and formatting to the three login entry-point/source files. Run it from a checkout with the pinned Bun, frozen dependencies and the base commit available:

```sh
bun run test:local -- bun runtime/scripts/bun-pr-tooling-pilot.ts <40-character-base-sha>
```

The disposable fixture must pass: a floating promise and formatting delta must fail; a clean in-scope change must pass; imported-file and tsconfig changes must invalidate incremental diagnostics. Build information is scoped to the Bun version and discarded after the run. The job summary records the selected paths, advisory Bun and Oxlint results on the same files, configured rule-name overlap, compiler diagnostic-code comparisons, and three cold/warm `bun check` and non-incremental `tsc` timings. Compiler diagnostics and effective rules may differ. Expand the scope only after the selected paths and rules have been reviewed; the required Oxlint and `tsc` checks remain in place.
