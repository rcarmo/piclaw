import { afterEach, describe, expect, test } from "bun:test";
import { existsSync } from "node:fs";

import { setEnv } from "../helpers.js";
import {
  getCompactionRequestOverheadTokenConfig,
  getSystemPromptOverheadTokenConfig,
  getTokenEstimateSafetyMultiplierConfig,
  getToolsIntegrationConfig,
  resetCompactionRuntimeConfigForTests,
  setCompactionRuntimeConfigForTests,
} from "../../src/core/config.js";

afterEach(() => {
  resetCompactionRuntimeConfigForTests();
});

describe("context-window budget config parsing", () => {
  test("uses domain-backed compaction overhead settings", () => {
    expect(existsSync(new URL("../../src/utils/context-window-budget.ts", import.meta.url))).toBe(false);

    setCompactionRuntimeConfigForTests({
      systemPromptOverheadTokens: 6_000,
      compactionRequestOverheadTokens: 1_500,
      tokenEstimateSafetyMultiplier: 1.25,
    });

    expect(getSystemPromptOverheadTokenConfig()).toBe(6_000);
    expect(getCompactionRequestOverheadTokenConfig()).toBe(1_500);
    expect(getTokenEstimateSafetyMultiplierConfig()).toBe(1.25);
  });

  test("unknown-model context window keeps strict env fallback semantics", () => {
    const restore = setEnv({ PICLAW_UNKNOWN_MODEL_CONTEXT_WINDOW: "9999oops" });
    try {
      expect(getToolsIntegrationConfig().unknownModelContextWindow).toBe(64_000);
    } finally {
      restore();
    }
  });

  test("unknown-model zero preserves fallback semantics", () => {
    const restore = setEnv({ PICLAW_UNKNOWN_MODEL_CONTEXT_WINDOW: "0" });
    try {
      expect(getToolsIntegrationConfig().unknownModelContextWindow).toBe(64_000);
    } finally {
      restore();
    }
  });
});
