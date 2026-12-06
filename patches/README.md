# A2UI Zod compatibility

`@a2ui/web_core@0.15.0` uses the Zod 3 schema API. The patch changes its JavaScript and declaration imports to `zod/v3`, the compatibility entry point bundled with Zod 4. The root override gives A2UI and MCP one installed Zod version; MCP continues to use the patched Zod 4 implementation. Remove the patch when the pinned A2UI package supports Zod 4 directly.
