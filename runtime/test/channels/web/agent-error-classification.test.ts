/**
 * test/channels/web/agent-error-classification.test.ts
 *
 * Tests for provider error classification.
 */

import { describe, expect, test } from "bun:test";
import { classifyOpaqueAgentFailure } from "../../helpers/recovery-classification.js";
import { isOrphanFunctionCallOutputError } from "../../../src/utils/provider-payload-errors.js";

describe("provider error classification", () => {
  // We'll test the patterns directly since the classification functions
  // use regex matching on error text.

  const authPatterns = /authentication failed|credentials may have expired|no api key found|re-authenticate|unauthorized|\b401\b|\b403\b|invalid.*api.*key|api.*key.*invalid|token.*expired|oauth.*expired|refresh.*token/i;
  const quotaPatterns = /quota|usage.*limit|out of.*usage|billing|insufficient.*funds|exceeded.*limit|credit/i;
  const rateLimitPatterns = /\b429\b|rate[ -]?limit|too many requests|retry-after/i;
  const sessionCorruptionPatterns = /invalid_request_error|\b400\b.*(?:image|media_type|content|base64|tool_use_id|tool_result|tool_use)|media_type|image.*source|unexpected [`'\"]?tool_use_id[`'\"]?|tool_result.*corresponding.*tool_use/i;
  const modelConfigPatterns = /no model selected|select a model|use \/model|use \/login/i;
  const modelAvailabilityPatterns = /unsupported model|model(?:\s+is)?\s+not supported|model unavailable/i;

  test("detects Anthropic auth expiry", () => {
    expect(authPatterns.test('Authentication failed for "anthropic". Credentials may have expired or network is unavailable. Run \'/login anthropic\' to re-authenticate.')).toBe(true);
  });

  test("detects missing API key", () => {
    expect(authPatterns.test("No API key found for openai.")).toBe(true);
  });

  test("detects HTTP 401", () => {
    expect(authPatterns.test("Error: 401 Unauthorized")).toBe(true);
  });

  test("detects HTTP 403", () => {
    expect(authPatterns.test("Error: 403 Forbidden")).toBe(true);
  });

  test("detects OAuth token expiry", () => {
    expect(authPatterns.test("OAuth token expired for github-copilot")).toBe(true);
  });

  test("keeps OAuth refresh 5xx responses in the transient server/network category", () => {
    const errorText = "OAuth refresh token failed for github-copilot: 502 Bad Gateway";

    expect(classifyOpaqueAgentFailure(errorText)).toBe("network");
  });

  test("detects invalid API key", () => {
    expect(authPatterns.test("Invalid API key provided")).toBe(true);
  });

  test("detects quota/billing errors", () => {
    expect(quotaPatterns.test('Error: 400 {"type":"error","error":{"type":"invalid_request_error","message":"You\'re out of extra usage."}}')).toBe(true);
    expect(quotaPatterns.test("Billing limit exceeded")).toBe(true);
    expect(quotaPatterns.test("Insufficient funds in your account")).toBe(true);
    expect(quotaPatterns.test("Monthly usage limit reached")).toBe(true);
  });

  test("detects rate limits", () => {
    expect(rateLimitPatterns.test("429 Too Many Requests")).toBe(true);
    expect(rateLimitPatterns.test("Rate limit exceeded")).toBe(true);
    expect(rateLimitPatterns.test("Retry-After: 30")).toBe(true);
  });

  test("detects session corruption from image, orphaned tool-result and Responses output errors", () => {
    expect(sessionCorruptionPatterns.test('400 messages.2.content.1.image.source.base64.data: Image format image/png not supported')).toBe(true);
    expect(sessionCorruptionPatterns.test("invalid_request_error")).toBe(true);
    expect(sessionCorruptionPatterns.test('400 messages.2.content.0: unexpected `tool_use_id` found in `tool_result` blocks: toolu_test. Each `tool_result` block must have a corresponding `tool_use` block in the previous message.')).toBe(true);
    expect(isOrphanFunctionCallOutputError("No tool call found for function call output with call_id call_orphan.")).toBe(true);
    expect(isOrphanFunctionCallOutputError("invalid_request_body: unrelated malformed request")).toBe(false);
  });

  test("detects model config errors", () => {
    expect(modelConfigPatterns.test("No model selected. Use /model to select a model.")).toBe(true);
  });

  test("detects model availability errors", () => {
    expect(modelAvailabilityPatterns.test("400 Model not supported")).toBe(true);
    expect(modelAvailabilityPatterns.test("unsupported model: github-copilot/gpt-5.5")).toBe(true);
  });

  test("does not false-positive on normal errors", () => {
    const normalError = "Connection reset by peer";
    expect(authPatterns.test(normalError)).toBe(false);
    expect(quotaPatterns.test(normalError)).toBe(false);
    expect(rateLimitPatterns.test(normalError)).toBe(false);
    expect(sessionCorruptionPatterns.test(normalError)).toBe(false);
    expect(modelConfigPatterns.test(normalError)).toBe(false);
    expect(modelAvailabilityPatterns.test(normalError)).toBe(false);
  });
});
