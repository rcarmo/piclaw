import { beforeAll, afterAll, expect, test } from 'bun:test';
import { join } from 'node:path';
import { chromium, webkit } from 'playwright';
const enabled = process.env.PICLAW_RUN_OPTIONAL_BROWSER_TESTS === '1';
const browserTest = enabled ? test : test.skip;
let server: ReturnType<typeof Bun.serve>;
beforeAll(async () => {
  if (!enabled) return;
  const build = await Bun.build({ entrypoints: [join(import.meta.dir, 'fixtures/quick-actions-keyboard-fixture.ts')], target: 'browser', format: 'esm' });
  if (!build.success) throw Error(build.logs.join('\n'));
  const js = await build.outputs[0].text();
  server = Bun.serve({ hostname: '127.0.0.1', port: 0, fetch(req) {
    const path = new URL(req.url).pathname;
    if (path === '/fixture.js') return new Response(js, { headers: { 'content-type': 'text/javascript' } });
    if (path === '/agent/settings/quick-actions') return Response.json({});
    if (path === '/agent/commands') return Response.json({ commands: [] });
    if (path === '/app.css') return new Response(Bun.file(join(import.meta.dir, '../../web/static/classic/dist/app.bundle.css')), { headers: { 'content-type': 'text/css' } });
    return new Response('<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1"><link rel="stylesheet" href="/app.css"><input aria-label="Before Quick Actions"><div id="root"></div><div class="timeline"><button id="post" type="button" tabindex="-1">Timeline content</button><input aria-label="After Quick Actions"></div><script type="module" src="/fixture.js"></script>', { headers: { 'content-type': 'text/html' } });
  } });
}, 30000);
afterAll(() => server?.stop(true));
for (const [name, engine] of Object.entries({ chromium, webkit })) {
  browserTest(`${name}: handled/repeated keys leave Quick actions closed; ordinary typing opens it`, async () => {
    const browser = await engine.launch();
    const page = await browser.newPage();
    try {
      await page.route('**/*', route => new URL(route.request().url()).origin === server.url.origin ? route.continue() : route.abort());
      await page.goto(server.url.toString());
      await page.waitForFunction(() => (window as any).keyboardFixtureReady);
      await page.waitForTimeout(50);
      const dispatch = async (flags: { consumed?: boolean; repeat?: boolean; isComposing?: boolean; ctrlKey?: boolean }) => {
        await page.evaluate(flags => {
          (window as any).consumeKey = !!flags.consumed;
          document.getElementById('post')!.dispatchEvent(new KeyboardEvent('keydown', { key: 'g', bubbles: true, cancelable: true, repeat: !!flags.repeat, isComposing: !!flags.isComposing, ctrlKey: !!flags.ctrlKey }));
        }, flags);
        // Allow Preact's render/effect cycle before testing the closed state.
        await page.evaluate(() => new Promise<void>(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))));
      };
      for (const flags of [{ consumed: true }, { repeat: true }, { isComposing: true }, { ctrlKey: true }]) {
        await dispatch(flags);
        expect(await page.locator('.timeline-quick-actions').count()).toBe(0);
      }
      await dispatch({});
      await page.locator('.timeline-quick-actions').waitFor();
      expect(await page.locator('.timeline-quick-actions input').inputValue()).toBe('g');
    } finally { await browser.close(); }
  }, 30000);

  browserTest(`${name}: Quick Actions ties its accessible selection to the visible keyboard highlight`, async () => {
    const browser = await engine.launch();
    const page = await browser.newPage({ viewport: { width: 900, height: 600 }, reducedMotion: 'reduce' });
    try {
      await page.goto(server.url.toString());
      await page.waitForFunction(() => (window as any).keyboardFixtureReady);
      const input = page.getByRole('combobox', { name: 'Quick Actions', exact: true });
      const listbox = page.getByRole('listbox', { name: 'Quick Actions', exact: true });
      const open = async () => {
        // Observe focus immediately after the render microtask, before a paint callback can move it.
        const focusedRole = await page.locator('#post').evaluate(async el => {
          el.focus();
          el.dispatchEvent(new KeyboardEvent('keydown', { key: 's', bubbles: true, cancelable: true }));
          await Promise.resolve();
          return document.activeElement?.getAttribute('role');
        });
        expect(focusedRole).toBe('combobox');
      };
      const selected = async (label: string) => {
        const option = listbox.getByRole('option', { name: new RegExp(`^@${label}\\b`), selected: true });
        await option.waitFor();
        const id = await option.getAttribute('id');
        expect(id).toBeTruthy();
        expect(await input.getAttribute('aria-activedescendant')).toBe(id);
        expect(await listbox.getByRole('option', { selected: true }).count()).toBe(1);
        expect(await option.evaluate(el => el.classList.contains('active') && el.tabIndex === -1)).toBe(true);
        expect(await input.evaluate(el => document.activeElement === el)).toBe(true);
        return option;
      };

      await open();
      await input.fill('fixture session');
      const firstId = await (await selected('session-1')).getAttribute('id');
      expect(await input.getAttribute('aria-autocomplete')).toBe('list');
      expect(await input.getAttribute('aria-expanded')).toBe('true');
      expect(await input.getAttribute('aria-controls')).toBe(await listbox.getAttribute('id'));
      expect(await listbox.getByRole('option').count()).toBe(14);
      await listbox.getByRole('option', { name: /^@session-2\b/ }).hover();
      await page.mouse.down();
      await input.hover();
      await page.mouse.up();
      await selected('session-1');
      expect(await page.evaluate(() => (window as any).selectedQuickAction)).toBeUndefined();
      await page.keyboard.press('ArrowDown');
      await selected('session-2');
      await page.keyboard.press('ArrowUp');
      await selected('session-1');
      await page.keyboard.press('ArrowUp');
      const last = await selected('session-14');
      await page.waitForFunction(id => {
        const option = document.getElementById(id!);
        const scroller = option?.closest('.timeline-quick-actions-list');
        return !!(scroller && option.getBoundingClientRect().bottom <= scroller.getBoundingClientRect().bottom + 1);
      }, await last.getAttribute('id'));
      await page.keyboard.press('ArrowDown');
      await selected('session-1');

      await input.fill('zzzz no quick action');
      await page.getByRole('status').filter({ hasText: 'No quick actions match.' }).waitFor();
      expect(await listbox.count()).toBe(0);
      expect(await input.getAttribute('aria-expanded')).toBe('false');
      expect(await input.getAttribute('aria-activedescendant')).toBeNull();
      await page.keyboard.press('Enter');
      expect(await page.evaluate(() => (window as any).selectedQuickAction)).toBeUndefined();
      await input.fill('fixture session');
      expect(await (await selected('session-1')).getAttribute('id')).toBe(firstId);
      await page.keyboard.press('ArrowDown');
      await selected('session-2');
      await page.keyboard.press('Enter');
      await input.waitFor({ state: 'detached' });
      expect(await page.evaluate(() => (window as any).selectedQuickAction)).toBe('web:session-2');

      await open();
      await input.fill('fixture session');
      await selected('session-1');
      for (const ime of [{ composing: true, code: 13 }, { composing: false, code: 229 }]) {
        const imeEnterAllowed = await input.evaluate((el, { composing, code }) => {
          const event = new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true, isComposing: composing });
          Object.defineProperty(event, 'keyCode', { value: code });
          return el.dispatchEvent(event);
        }, ime);
        expect(imeEnterAllowed).toBe(true);
        await selected('session-1');
        expect(await page.evaluate(() => (window as any).selectedQuickAction)).toBe('web:session-2');
      }

      const focusedOption = listbox.getByRole('option', { name: /^@session-3\b/ });
      await focusedOption.focus();
      await page.keyboard.press('Enter');
      await input.waitFor({ state: 'detached' });
      expect(await page.evaluate(() => (window as any).selectedQuickAction)).toBe('web:session-3');

      await open();
      await page.keyboard.press('Escape');
      await input.waitFor({ state: 'detached' });
      expect(await page.evaluate(() => document.activeElement?.id)).toBe('post');
      for (const [key, adjacent] of [['Tab', 'After'], ['Shift+Tab', 'Before']]) {
        await open();
        await page.keyboard.press(key);
        await input.waitFor({ state: 'detached' });
        expect(await page.evaluate(() => document.activeElement?.getAttribute('aria-label'))).toBe(`${adjacent} Quick Actions`);
      }
      expect(await page.evaluate(() => (window as any).selectedQuickAction)).toBe('web:session-3');

      await page.evaluate(() => document.addEventListener('click', event => {
        const link = event.target as HTMLAnchorElement;
        if (link.tagName !== 'A' || link.target !== '_blank') return;
        event.preventDefault();
        (window as any).poppedOutChat = new URL(link.href).searchParams.get('chat_jid');
      }, { once: true }));
      await open();
      await input.fill('fixture session');
      await selected('session-1');
      await page.keyboard.press('Alt+Enter');
      await input.waitFor({ state: 'detached' });
      expect(await page.evaluate(() => (window as any).poppedOutChat)).toBe('web:session-1');
      expect(await page.evaluate(() => document.activeElement?.id)).toBe('post');
    } finally { await browser.close(); }
  }, 30000);

  browserTest(`${name}: tapping a Quick Actions option still activates it on a phone viewport`, async () => {
    const browser = await engine.launch();
    const page = await browser.newPage({ viewport: { width: 390, height: 844 }, hasTouch: true });
    try {
      await page.goto(server.url.toString());
      await page.waitForFunction(() => (window as any).keyboardFixtureReady);
      await page.locator('#post').press('s');
      await page.getByRole('option', { name: /^@session-2\b/ }).tap();
      await page.getByRole('combobox', { name: 'Quick Actions' }).waitFor({ state: 'detached' });
      expect(await page.evaluate(() => (window as any).selectedQuickAction)).toBe('web:session-2');
    } finally { await browser.close(); }
  }, 30000);
}
