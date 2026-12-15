# A2UI Zod compatibility

`@a2ui/web_core@0.15.0` uses the Zod 3 schema API. The patch changes its JavaScript and declaration imports to `zod/v3`, the compatibility entry point bundled with Zod 4. The root override gives A2UI and MCP one installed Zod version; MCP continues to use the patched Zod 4 implementation. Remove the patch when the pinned A2UI package supports Zod 4 directly.

# Earendil SDK patches

The root lock applies the Codex SSE optimisation to `pi-ai`. The `pi-durable` patch provides session erasure, compact history reads and an optional worker hook for large committed entry pages. The SDK still selects the fork segments, ordering and cursor. Backends without the hook use the original read path. PiClaw, Durable and the modular Pi CLI share this install. Native qualification checks the patch SHA-256s and the resulting package bytes against registry provenance.
