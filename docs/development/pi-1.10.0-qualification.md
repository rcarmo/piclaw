# Earendil 1.10.0 qualification

PiClaw, Durable and the modular Pi CLI share one patched [Earendil 1.10.0](https://github.com/earendil-works/pi/releases/tag/v1.10.0) install, from tag commit `23b38e60d3506a7fefc2b31db65e680f4d7a8350`. The private session-erasure and Codex SSE patches apply unchanged. The two patched startup witness files have the same hashes as in 1.9.1.

## Existing stores

The Durable SQLite migration code and `pi.live` implementation are byte-identical to 1.9.1. The ledger stays at version 3 and the live document at version 4. The offline archive reader admits 1.10.0 after checking the matching schema and ledger; earlier exact versions remain supported. Take a matching quiescent checkpoint before upgrading an installation.

## Model and MCP behavior

GPT-6.3 Astra is available on OpenAI and Codex. Both reject `off`; OpenAI also omits `minimal`, while the Codex catalogue maps that label to wire effort `low`. The native gate checks the SDK and engine agree on the available levels. The release also updates llama.cpp template-derived thinking levels and fixes the model label seen by extensions after a model switch.

The modular Pi Codemode tool no longer declares pre-call tool reachability. An unscoped discovery call can return while an MCP namespace connects; a call to a tool in a pending namespace waits for registration. A synthetic transport holds tool discovery open to check that Codemode can still list the namespace and call its tool once ready. The host's existing MCP authorization is unchanged.

## Reproduce the checks

Use the isolated fixture roots and frozen install described in [Native validation](../native-validation.md). The registry receipt compares the tarball digest and registry-served attestation subject, tag and commit; it does not independently verify attestation signatures. Native provenance verifies the installed bytes against registry archives plus the checked-in patches. Synthetic CLI sign-in checks run in a loopback-only network namespace and make no live sign-in or inference requests.

```sh
bun qualification/native/src/provenance.ts --record
bun scripts/qualification/pi160/generate-current-contracts.ts --allow-network --release=1.10.0
bun run test:local -- bun --no-env-file scripts/qualification/pi160/finish-auth-160.ts --release=1.10.0
bun run test:local -- bun --no-env-file scripts/qualification/pi160/measure-cli-remaining.ts --release=1.10.0
bun run test:local -- bun --no-env-file scripts/qualification/pi160/measure-cli-remaining.ts --release=1.10.0 --shared-cli
make ci-full
```
