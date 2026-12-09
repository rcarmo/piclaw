# Earendil 1.9.0 qualification

Piclaw pins the root and private Durable graphs to [Earendil 1.9.0](https://github.com/earendil-works/pi/releases/tag/v1.9.0), tag commit `1a6ac0bd5f435e21e35f1f9314ac24765664820d`. The private session-erasure and Codex SSE patches still apply. The root SDK stays unpatched on disk; the provenance check compares the root Codex loader's in-memory transformation with the private patch.

## Existing stores

The Durable SQLite migration ledger stays at version 3. The SDK's `pi.live` document moves to version 4. When it reads an older retry without a start time, it uses the due time as the start time. Qualification seeds a historical version 3 document, checks the migration and verifies that the result survives a current-version write and reopen. Keep a matching pre-upgrade checkpoint before rollout; an older SDK may refuse documents written at version 4.

## SDK behaviour

Code mode can look up tool signatures with `api()`. The upstream default no longer inlines tool declarations in the prompt. The standalone CLI also supports Google AI Ultra sign-in where the SDK supplies its application-specific client configuration. Registry and authentication inventory checks do not establish live provider access.

## Reproduce the checks

Use the separate frozen graphs and fixtures in [Native validation](../native-validation.md). The root registrar compares registry archive bytes and the registry-served attestation's subject, tag and commit. It does not independently verify attestation signatures. The private recorder compares installed files with fresh registry archives plus the checked-in patches. The CLI measurements use synthetic credentials in an isolated network namespace.

```sh
bun scripts/qualification/pi160/generate-current-contracts.ts --allow-network --release=1.9.0
bun run test:local -- bun --no-env-file scripts/qualification/pi160/finish-auth-160.ts --release=1.9.0
bun run test:local -- bun --no-env-file scripts/qualification/pi160/measure-cli-remaining.ts --release=1.9.0
bun qualification/native/src/provenance.ts --record
make ci-full
```
