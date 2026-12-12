import { beforeAll, afterAll, expect, test } from "bun:test";
import { chromium, webkit, type Browser } from "playwright";
import { join } from "node:path";
const browserTest = process.env.PICLAW_RUN_OPTIONAL_BROWSER_TESTS === "1" ? test : test.skip;
const browsers = new Map<string, Browser>();
let server: ReturnType<typeof Bun.serve>;
beforeAll(async () => {
  if (process.env.PICLAW_RUN_OPTIONAL_BROWSER_TESTS !== "1") return;
  const built = await Bun.build({ entrypoints: [join(import.meta.dir, "fixtures/compose-idle-fixture.ts")], target: "browser" });
  if (!built.success) throw new Error(String(built.logs));
  const script = await built.outputs[0].text();
  server = Bun.serve({ hostname: "127.0.0.1", port: 0, fetch(req) {
    const url = new URL(req.url);
    if (url.pathname === '/fixture.js') return new Response(script, { headers: { 'content-type': 'text/javascript' } });
    if (url.pathname === '/classic.css') return new Response(Bun.file(join(import.meta.dir, '../../web/static/classic/dist/app.bundle.css')), { headers: { 'content-type': 'text/css' } });
    const css = url.searchParams.has('thinking') ? '<meta name="viewport" content="width=device-width,initial-scale=1"><link rel="stylesheet" href="/classic.css">' : '';
    return new Response(`<!doctype html>${css}<div id="app"></div><script type="module" src="/fixture.js"></script>`, { headers: { 'content-type': 'text/html' } });
  } });
  browsers.set("chromium", await chromium.launch({ headless: true }));
  browsers.set("webkit", await webkit.launch({ headless: true }));
}, 30000);
afterAll(async () => { for (const browser of browsers.values()) await browser.close(); server?.stop(true); });
for (const engineName of ["chromium", "webkit"]) {
const browser = () => browsers.get(engineName)!;
browserTest(`${engineName}: compose wraps across its full width with the session pill before the submission controls`, async () => {
  const page = await browser().newPage({ viewport: { width: 320, height: 750 } });
  try {
    await page.route("**/*", route => new URL(route.request().url()).origin === server.url.origin ? route.continue() : route.abort());
    await page.goto(`${server.url}?thinking`);
    const input = page.getByTestId('compose-input');
    const trigger = page.getByTestId('session-switcher');
    for (const width of [320, 390, 1280]) {
      await page.setViewportSize({ width, height: 840 });
      await input.fill('Short draft');
      await page.waitForFunction(height => document.querySelector('textarea')!.clientHeight === height, width >= 1024 ? 70 : 50, { timeout: 3000 });
      const draft = `A draft with words and an unbroken link https://example.invalid/${'x'.repeat(width)}`;
      await input.fill(draft);
      const geometry = await page.evaluate(async () => {
        await new Promise<void>(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));
        const textarea = document.querySelector<HTMLTextAreaElement>('[data-testid="compose-input"]')!;
        const label = document.querySelector<HTMLElement>('[data-testid="session-switcher"]')!;
        const send = document.querySelector<HTMLElement>('[data-testid="send-button"]')!;
        const input = textarea.getBoundingClientRect(), main = textarea.parentElement!.getBoundingClientRect();
        const footer = label.closest('.compose-footer')!.getBoundingClientRect();
        const pill = label.getBoundingClientRect(), button = send.getBoundingClientRect();
        return {
          fullWidth: Math.abs(input.width - main.width) < 1,
          horizontalOverflow: textarea.scrollWidth - textarea.clientWidth,
          grew: textarea.clientHeight > (innerWidth >= 1024 ? 70 : 50),
          paddingTop: parseFloat(getComputedStyle(textarea).paddingTop),
          belowInput: footer.top >= input.bottom - 1,
          beforeSend: pill.right <= button.left + 1,
          onSameRow: pill.top < button.bottom && pill.bottom > button.top,
          fits: pill.left >= footer.left - 1 && button.right <= footer.right + 3,
        };
      });
      expect(await trigger.isVisible()).toBe(true);
      expect(await input.inputValue()).toBe(draft);
      expect(geometry, `viewport ${width}px`).toEqual({ fullWidth: true, horizontalOverflow: 0, grew: true, paddingTop: 0, belowInput: true, beforeSend: true, onSameRow: true, fits: true });
    }
    await page.setViewportSize({ width: 390, height: 360 });
    await input.fill('Long draft '.repeat(400));
    expect(await input.evaluate(textarea => {
      const area = textarea as HTMLTextAreaElement;
      return area.scrollHeight > area.clientHeight && getComputedStyle(area).overflowY === 'auto';
    })).toBe(true);
  } finally { await page.close(); }
}, 15000);
browserTest(`${engineName}: phone model switches omit the off-only Thinking control and keep the session trigger tappable`, async () => {
  const context = await browser().newContext({ viewport: { width: 390, height: 844 }, hasTouch: true });
  const page = await context.newPage();
  try {
    await page.route('**/*', route => new URL(route.request().url()).origin === server.url.origin ? route.continue() : route.abort());
    await page.goto(`${server.url}?thinking`);
    const model = page.getByRole('button', { name: 'Open model picker' });
    const picker = page.locator('[data-compose-model-catalogue]');
    const thinking = page.getByLabel('Thinking level', { exact: true });
    const sessions = page.getByTestId('session-switcher');
    await model.tap();
    await picker.getByRole('option', { name: /^Plain B,/ }).tap();
    await page.waitForFunction(() => (window as any).thinkingSwitchPending());
    expect(await thinking.count()).toBe(0);
    await page.evaluate(() => (window as any).releaseThinkingSwitch());
    await picker.waitFor({ state: 'detached' });
    await page.waitForFunction(() => document.activeElement?.classList.contains('compose-model-hint-btn'));
    await sessions.tap();
    await page.getByTestId('session-popup').waitFor();
    await page.keyboard.press('Escape');
    await page.getByTestId('session-popup').waitFor({ state: 'detached' });
    await page.waitForFunction(() => document.activeElement?.closest('[data-testid="session-switcher"]') != null);
    await model.tap();
    expect(await thinking.count()).toBe(0);
    await picker.getByRole('option', { name: /^Reasoner,/ }).tap();
    await picker.waitFor({ state: 'detached' });
    await model.tap();
    expect(await thinking.isEnabled()).toBe(true);
    await thinking.selectOption('high');
    await page.waitForFunction(() => {
      const select = document.querySelector<HTMLSelectElement>('[aria-label="Thinking level"]');
      return select?.value === 'high' && !select.disabled && (window as any).confirmedThinking() === 'high';
    });
  } finally { await context.close(); }
}, 15000);
browserTest(`${engineName}: missing-model send preserves the draft and opens the accessible existing picker on touch`, async () => {
  const context = await browser().newContext({ viewport: { width: 820, height: 1180 }, hasTouch: true });
  const page = await context.newPage();
  try {
    await page.route("**/*", route => new URL(route.request().url()).origin === server.url.origin ? route.continue() : route.abort());
    await page.goto(`${server.url}?send=missing-model`);
    const textarea = page.locator("textarea");
    await textarea.fill("Keep this exact draft");
    await page.getByTestId("send-button").tap();
    await page.getByText("Select a model before sending a message.").waitFor();
    expect(await textarea.inputValue()).toBe("Keep this exact draft");
    await page.locator("[data-compose-model-catalogue]").waitFor();
    await page.keyboard.press("Escape");
    await page.locator("[data-compose-model-catalogue]").waitFor({ state: "detached" });
    await page.waitForFunction(() => document.querySelector(".compose-model-hint") === document.activeElement);
    expect(await page.locator(".compose-model-hint").evaluate(element => element === document.activeElement)).toBe(true);
    await page.keyboard.press("Enter");
    await page.locator("[data-compose-model-catalogue]").waitFor();
  } finally { await context.close(); }
}, 15000);
browserTest(`${engineName}: an unrelated submit failure preserves the draft without opening the model picker`, async () => {
  const page = await browser().newPage();
  try {
    await page.route("**/*", route => new URL(route.request().url()).origin === server.url.origin ? route.continue() : route.abort());
    await page.goto(`${server.url}?send=generic-error`);
    const textarea = page.locator("textarea");
    await textarea.fill("Keep this draft after an unrelated failure");
    await page.getByTestId("send-button").click();
    await page.getByText("Message admission could not be confirmed.").waitFor();
    expect(await textarea.inputValue()).toBe("Keep this draft after an unrelated failure");
    expect(await page.locator("[data-compose-model-catalogue]").count()).toBe(0);
  } finally { await page.close(); }
}, 15000);
browserTest(`${engineName}: late missing-model rejection cannot restore a draft or open the picker in a different chat`, async () => {
  const page = await browser().newPage();
  try {
    await page.route("**/*", route => new URL(route.request().url()).origin === server.url.origin ? route.continue() : route.abort());
    await page.goto(`${server.url}?send=missing-model-stale`);
    const textarea = page.locator("textarea");
    await textarea.fill("Only for the old chat");
    await page.getByTestId("send-button").click();
    await page.waitForFunction(() => (window as any).hasPendingFixtureSend());
    await page.locator("#change-chat").click();
    await page.evaluate(() => (window as any).rejectFixtureMissingModel());
    await page.waitForTimeout(100);
    expect(await textarea.inputValue()).toBe("");
    expect(await page.getByText("Select a model before sending a message.").count()).toBe(0);
    expect(await page.locator("[data-compose-model-catalogue]").count()).toBe(0);
  } finally { await page.close(); }
}, 15000);
for (const agents of ["provided", "omitted"]) browserTest(`${engineName}: compose idle effects settle with ${agents} agents`, async () => {
  const page = await browser().newPage();
  try {
    const errors: string[] = []; page.on("pageerror", e => errors.push(e.message));
    await page.route("**/*", route => new URL(route.request().url()).origin === server.url.origin ? route.continue() : route.abort());
    await page.addInitScript(() => {
      const raf = requestAnimationFrame.bind(window);
      (window as any).idleFrames = 0;
      window.requestAnimationFrame = callback => raf(time => { (window as any).idleFrames++; callback(time); });
    });
    await page.goto(`${server.url}?agents=${agents}`);
    const textarea = page.locator("textarea"); await textarea.waitFor();
    await page.waitForTimeout(350);
    const before = await page.evaluate(() => (window as any).idleFrames);
    await page.waitForTimeout(500);
    expect(await page.evaluate(() => (window as any).idleFrames) - before).toBeLessThanOrEqual(3);
    if (agents === "provided") {
      await textarea.fill("@re");
      const match = page.locator(".slash-item").filter({ hasText: "@research" });
      await match.waitFor();
      await match.click();
      expect(await textarea.inputValue()).toBe("@research ");
      await page.locator("#change-agents").click();
      await textarea.fill("@re");
      await page.locator(".slash-item").filter({ hasText: "@review" }).waitFor();
      expect(await page.locator(".slash-item").filter({ hasText: "@research" }).count()).toBe(0);
      expect(await page.locator(".slash-item").filter({ hasText: "@retired" }).count()).toBe(0);
    }
    await textarea.fill("ordinary text");
    await page.waitForTimeout(200);
    const settled = await page.evaluate(() => (window as any).idleFrames);
    await page.waitForTimeout(500);
    expect(await page.evaluate(() => (window as any).idleFrames) - settled).toBeLessThanOrEqual(3);
    await page.locator("#toggle-compose").click();
    await textarea.waitFor({ state: "detached" });
    await page.waitForTimeout(200);
    const unmounted = await page.evaluate(() => (window as any).idleFrames);
    await page.waitForTimeout(400);
    expect(await page.evaluate(() => (window as any).idleFrames) - unmounted).toBeLessThanOrEqual(3);
    await page.locator("#toggle-compose").click();
    await textarea.waitFor();
    await page.waitForTimeout(350);
    const remounted = await page.evaluate(() => (window as any).idleFrames);
    await page.waitForTimeout(400);
    expect(await page.evaluate(() => (window as any).idleFrames) - remounted).toBeLessThanOrEqual(3);
    expect(errors).toEqual([]);
  } finally { await page.close(); }
}, 15000);

}
