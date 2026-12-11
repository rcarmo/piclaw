# Earendil 1.9.1 qualification

PiClaw pins its root runtime and private Durable engine to [Earendil 1.9.1](https://github.com/earendil-works/pi/releases/tag/v1.9.1), tag commit `85d8aa1104042064da11f68c1f77cbd931dbb769`. The private erasure and Codex SSE patches apply unchanged. The stock and transformed Codex provider hashes are unchanged; the root loader still transforms the provider in memory without patching the installed root package.

The notes below record the original 1.9.1 upgrade. The app, Durable engine and Pi CLI now [share one patched install](../native-validation.md); the root no longer uses an in-memory provider transform. The original qualification receipts remain historical evidence. To check the modular launcher against synthetic sign-in, run `measure-cli-remaining.ts --release=1.9.1 --shared-cli` through the local test launcher.

## Existing stores

The SDK SQLite ledger remains at version 3 and the `pi.live` document at version 4. Keep a matching, quiescent checkpoint before upgrading. The offline archive reader retains the previous exact SDK versions and admits 1.9.1 after checking the source schema and ledger.

## Upstream changes

The release adds Radius memberships, changes the hosted Radius default model to `deepseek-v4.1-flash` and retires the `balanced` virtual model. It also names the active model in the SDK prompt, fixes token and cost totals in exported sessions, and bounds the wait when a stdio MCP wrapper leaves its output open. The qualification uses local fixtures and does not check live accounts.

## Reproduce the checks

Use the separate frozen graphs and fixtures in [Native validation](../native-validation.md). The root registrar compares the published tarball and registry-served attestation subject, tag and commit; it does not independently verify attestation signatures. The private recorder verifies the installed package files against published bytes plus the checked-in patches. CLI authentication tests use synthetic credentials in an isolated network namespace.

```sh
bun scripts/qualification/pi160/generate-current-contracts.ts --allow-network --release=1.9.1
bun run test:local -- bun --no-env-file scripts/qualification/pi160/finish-auth-160.ts --release=1.9.1
bun run test:local -- bun --no-env-file scripts/qualification/pi160/measure-cli-remaining.ts --release=1.9.1
bun qualification/native/src/provenance.ts --record
make ci-full
```
