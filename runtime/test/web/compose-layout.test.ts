import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import path from "node:path";

import { shouldShowComposeAgentAffordance } from "../../web/src/ui/compose-layout.js";

const classic = (file: string) => readFileSync(path.join(import.meta.dir, "../../web", file), "utf8");

test("shows compose agent affordance when the footer is wide enough", () => {
  expect(shouldShowComposeAgentAffordance({
    footerWidth: 760,
    visibleAgentCount: 2,
    hasContextIndicator: true,
  })).toBe(true);
});

test("hides compose agent affordance when the footer is too narrow", () => {
  expect(shouldShowComposeAgentAffordance({
    footerWidth: 540,
    visibleAgentCount: 2,
    hasContextIndicator: true,
  })).toBe(false);
});

test("hides compose agent affordance when there are no visible agents", () => {
  expect(shouldShowComposeAgentAffordance({
    footerWidth: 900,
    visibleAgentCount: 0,
    hasContextIndicator: true,
  })).toBe(false);
});

test("the session switcher follows submission controls without reserving textarea space", () => {
  const compose = classic("src/components/compose-box.ts");
  const footer = compose.indexOf('class="compose-footer"');
  expect(footer).toBeGreaterThan(compose.indexOf('data-testid="compose-input"'));
  expect(compose.indexOf('data-testid="session-switcher"', footer)).toBeGreaterThan(compose.indexOf('data-testid="stop-button"', footer));
  for (const file of ["chat.css", "responsive.css"]) {
    expect(classic(`static/classic/css/${file}`)).not.toContain("compose-session-trigger-top");
  }
});
