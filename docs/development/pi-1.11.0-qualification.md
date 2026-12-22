# Earendil 1.11.0 qualification

PiClaw, Durable and the modular Pi CLI share one patched [Earendil 1.11.0](https://github.com/earendil-works/pi/releases/tag/v1.11.0) install, from tag commit `968e93846beaa5c881d32ed95dd8b7be072e323f`. The private session-erasure and Codex UTF-8 SSE patches apply unchanged. The Codex witness remains `8d81156cd89c3b2172d1a61cab2526736ec4a91a8717b00725f580b8412e1ff0`; the patched Durable harness witness is `7316e1fb9e7a345ddfdeda240d365e5c48f6adb71b647a61e3a6c56a887741a6`.

## Existing stores

The SQLite migration bytes remain unchanged, and the SDK ledger stays at version 3. The `pi.live` document remains at version 4, but run-end handling now records `RunEnd` summaries for `afterRun`/yielded execution and supports held checkpoints. Offline archive reclamation admits 1.11.0 after checking the matching schema and ledger; all earlier admitted exact versions remain supported. Take a matching quiescent checkpoint before upgrading an installation.

## Provider and OAuth behavior

The 1.11 catalogue updates Copilot to MAI Code 2/2 Flash and retains corrected OpenRouter context and OpenCode response-session affinity. Radius browser login now races its loopback callback with a manual redirect prompt. The qualification fixture accepts either path, checks the exact owned IPv4 listener and verifies no provider or child-process egress. The Codex and OpenAI manual PKCE flows retain their endpoint, cancellation and no-inference guarantees.

The package closure contains the SDK-owned `pi-schema` at 1.11.0 and a coherent override set for all nine Earendil packages. Native provenance verifies registry tarballs, full installed trees, both local patches and the immutable package receipts. The provider, package-admission, MCP type, CLI and browser/device receipts were remeasured for 1.11.0 rather than reusing 1.10.0 bytes.

## Reproduce the checks

Use the isolated fixture roots and frozen installs described in [Native validation](../native-validation.md). Registry receipts verify the tarball digest and the registry-served attestation subject, tag and commit; they do not independently verify attestation signatures.

```sh
bun qualification/native/src/provenance.ts --record
bun scripts/qualification/pi160/generate-current-contracts.ts --allow-network --release=1.11.0
bun run test:local -- bun --no-env-file scripts/qualification/pi160/finish-auth-160.ts --release=1.11.0
bun run test:local -- bun --no-env-file scripts/qualification/pi160/measure-cli-remaining.ts --release=1.11.0
bun run test:local -- bun --no-env-file scripts/qualification/pi160/measure-cli-remaining.ts --release=1.11.0 --shared-cli
make ci-full
```

## Release gate

This is a 1.11.0 candidate upgrade after Piclaw 4.1.0's release preparation. Keep the PR unmerged until the 4.1.0 release is published and this exact candidate has passing hosted Linux/macOS, full native and AOT checks. No live install or service restart is part of qualification.
