import { afterAll, beforeAll, expect, test } from 'bun:test';
import { join } from 'node:path';
import { chromium, webkit, type Browser, type Page } from 'playwright';

// Classic workbench: activity bar and side bar (Sessions or Explorer) | chat | editor and viewer tabs.
const enabled = process.env.PICLAW_RUN_OPTIONAL_BROWSER_TESTS === '1';
const browserTest = enabled ? test : test.skip;
let server: ReturnType<typeof Bun.serve>;
const browsers: Record<string, Browser> = {};

beforeAll(async () => {
  if (!enabled) return;
  const build = await Bun.build({ entrypoints: [join(import.meta.dir, 'fixtures/workbench-layout.ts')], target: 'browser', format: 'esm' });
  if (!build.success) throw Error(build.logs.join('\n'));
  const js = await build.outputs[0].text();
  server = Bun.serve({ hostname: '127.0.0.1', port: 0, fetch(req) {
    const url = new URL(req.url);
    if (url.pathname === '/agent/subscription-allowances') return Response.json({ accounts: [] });
    if (url.pathname === '/fixture.js') return new Response(js, { headers: { 'content-type': 'text/javascript' } });
    if (url.pathname.startsWith('/static/')) return new Response(Bun.file(join(import.meta.dir, '../../web', url.pathname)));
    if (url.pathname === '/') return new Response('<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1"><link rel="stylesheet" href="/static/classic/dist/app.bundle.css"><style>html,body,#app{height:100%;margin:0}</style><div id="app"></div><script type="module" src="/fixture.js"></script>', { headers: { 'content-type': 'text/html' } });
    return Response.json({});
  } });
  browsers.chromium = await chromium.launch({ headless: true });
  browsers.webkit = await webkit.launch({ headless: true });
}, 30000);
afterAll(async () => { for (const browser of Object.values(browsers)) await browser.close(); server?.stop(true); });

async function open(engine: string, width: number, height: number, query = '') {
  const page = await browsers[engine].newPage({ viewport: { width, height }, hasTouch: width < 640 });
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.route('**/*', (route) => new URL(route.request().url()).origin === server.url.origin ? route.continue() : route.abort());
  await page.goto(`${server.url}${query}`);
  await page.waitForSelector('.compose-box');
  await page.waitForTimeout(350);
  return { page, errors };
}
const rect = (page: Page, selector: string) => page.evaluate((s) => {
  const el = document.querySelector(s) as HTMLElement | null;
  if (!el) return null;
  const r = el.getBoundingClientRect();
  return { x: r.x, right: r.right, width: r.width, visible: getComputedStyle(el).display !== 'none' && r.width > 0 };
}, selector);
const settle = (page: Page) => page.waitForTimeout(320);
const noOverflow = async (page: Page) => expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);

const explorerButton = '.workbench-activity-button[aria-label="Explorer"]';
const sessionsButton = '.workbench-activity-button[aria-label="Sessions"]';
const state = (page: Page) => page.evaluate(() => ({
  workspaceOpen: (window as any).workbench.workspaceOpen(),
  view: document.querySelector('.workbench-sidebar')?.getAttribute('data-view'),
  shown: document.querySelector('.app-shell')?.getAttribute('data-workbench-sidebar'),
}));

for (const engine of ['chromium', 'webkit']) {
  for (const width of [320, 390, 1440]) {
    browserTest(`${engine} ${width}px: session search has an inline clear button with pointer and keyboard support`, async () => {
      const { page, errors } = await open(engine, width, width < 640 ? 844 : 900);
      try {
        if (width < 640) {
          await page.locator('[data-testid="hamburger"]').tap();
          await page.getByRole('menuitemcheckbox', { name: /Sessions/ }).tap();
          await settle(page);
        }
        const search = page.getByRole('searchbox', { name: 'Search sessions', exact: true });
        const clear = page.getByRole('button', { name: 'Clear session search', exact: true });
        const handles = page.locator('.sessions-sidebar-list .sessions-sidebar-handle:visible');
        const allHandles = await handles.allTextContents();
        expect(allHandles.length).toBeGreaterThan(1);
        expect(await clear.count()).toBe(0);
        await search.fill('prox');
        expect(await handles.allTextContents()).toEqual(['@proxmox']);
        expect(await clear.count()).toBe(1);
        // The control floats inside the input, with text space reserved for it.
        const field = (await search.boundingBox())!, button = (await clear.boundingBox())!;
        expect(button.x).toBeGreaterThanOrEqual(field.x);
        expect(button.x + button.width).toBeLessThanOrEqual(field.x + field.width);
        expect(button.y).toBeGreaterThanOrEqual(field.y);
        expect(button.y + button.height).toBeLessThanOrEqual(field.y + field.height);
        expect(Math.abs(button.y + button.height / 2 - field.y - field.height / 2)).toBeLessThanOrEqual(1);
        expect(button.width).toBeGreaterThanOrEqual(24);
        expect(await search.evaluate(el => parseFloat(getComputedStyle(el).paddingRight))).toBeGreaterThanOrEqual(button.width + 4);
        // getComputedStyle does not expose this browser-internal pseudo-element.
        expect(await page.evaluate(() => Array.from(document.styleSheets).some(sheet => Array.from(sheet.cssRules).some(rule =>
          rule instanceof CSSStyleRule && rule.selectorText.includes('.sessions-sidebar-search input::-webkit-search-cancel-button') && rule.style.display === 'none',
        )))).toBe(true);
        // No mouse hover is needed to discover or tap the button.
        await search.evaluate(el => el.blur());
        expect(await clear.isVisible()).toBe(true);
        await search.focus();
        if (width < 640) await clear.tap(); else await clear.click();
        expect(await search.inputValue()).toBe('');
        expect(await search.evaluate(el => document.activeElement === el)).toBe(true);
        expect(await clear.count()).toBe(0);
        expect(await handles.allTextContents()).toEqual(allHandles);
        // It is keyboard reachable, including when the filter has no results.
        await search.fill('no-such-session');
        expect(await page.locator('.sessions-sidebar-empty').innerText()).toContain('No sessions match');
        await search.press('Tab');
        expect(await clear.evaluate(el => document.activeElement === el)).toBe(true);
        await page.keyboard.press('Enter');
        expect(await search.inputValue()).toBe('');
        expect(await search.evaluate(el => document.activeElement === el)).toBe(true);
        expect(await handles.allTextContents()).toEqual(allHandles);
        await search.fill('lunch'); await search.press('Tab'); await page.keyboard.press('Space');
        expect(await search.inputValue()).toBe('');
        expect(await clear.count()).toBe(0);
        expect(await page.evaluate(() => (window as any).workbench.current())).toBe('web:default');
        expect(await page.evaluate(() => (window as any).workbench.probes.actions)).toEqual([]);
        await noOverflow(page);
        expect(errors).toEqual([]);
      } finally { await page.close(); }
    }, 30000);
  }

  for (const [width, height] of [[1440, 900], [1280, 800]]) {
    browserTest(`${engine} ${width}px: activity bar, side bar, chat and editor in that order`, async () => {
      const { page, errors } = await open(engine, width, height, '?editor=1');
      try {
        await settle(page);
        const bar = (await rect(page, '.workbench-activity-bar'))!, host = (await rect(page, '.workbench-view-host'))!;
        const chat = (await rect(page, '.container'))!, editor = (await rect(page, '.editor-pane-container'))!;
        expect(bar.x).toBe(0);
        expect(bar.width).toBe(48);
        expect(host.x).toBeGreaterThanOrEqual(bar.right - 1);
        expect(host.right).toBeLessThanOrEqual(chat.x + 1);
        expect(chat.right).toBeLessThanOrEqual(editor.x + 1);
        expect(editor.right).toBeGreaterThanOrEqual(width - 1);
        expect(chat.width).toBeGreaterThanOrEqual(320);
        expect(await state(page)).toEqual({ workspaceOpen: false, view: 'sessions', shown: 'shown' });
        // The side bar divider resizes from the keyboard.
        await page.locator('.workbench-splitter').focus();
        await page.keyboard.press('ArrowRight'); await settle(page);
        expect((await rect(page, '.workbench-view-host'))!.width).toBeCloseTo(host.width + 16, 0);
        await noOverflow(page);
        expect(errors).toEqual([]);
      } finally { await page.close(); }
    }, 30000);
  }

  browserTest(`${engine}: the activity bar switches views and collapses the side bar`, async () => {
    const { page, errors } = await open(engine, 1440, 900);
    try {
      await settle(page);
      await page.locator(explorerButton).click(); await settle(page);
      expect(await state(page)).toEqual({ workspaceOpen: true, view: 'explorer', shown: 'shown' });
      expect((await rect(page, '.workbench-view-explorer .workspace-sidebar'))!.visible).toBe(true);
      expect((await rect(page, '.workbench-view-sessions'))!.visible).toBe(false);
      await page.locator(sessionsButton).click(); await settle(page);
      expect(await state(page)).toEqual({ workspaceOpen: false, view: 'sessions', shown: 'shown' });
      // Clicking the active view collapses the side bar; the activity bar stays.
      await page.locator(sessionsButton).click(); await settle(page);
      expect(await state(page)).toEqual({ workspaceOpen: false, view: 'sessions', shown: 'hidden' });
      expect((await rect(page, '.workbench-view-host'))!.width).toBe(0);
      expect((await rect(page, '.workbench-activity-bar'))!.width).toBe(48);
      expect(await page.locator(sessionsButton).getAttribute('aria-selected')).toBe('false');
      await page.locator(explorerButton).click(); await settle(page);
      expect(await state(page)).toEqual({ workspaceOpen: true, view: 'explorer', shown: 'shown' });
      await page.locator('.workbench-activity-settings').click();
      expect(await page.evaluate(() => (window as any).workbench.probes.settings)).toBe(1);
      // Plan is a launcher: it opens the Plan tab and leaves the side bar view alone.
      await page.locator('.workbench-activity-plan').click(); await settle(page);
      expect(await page.evaluate(() => (window as any).workbench.probes.plans)).toBe(1);
      expect(await state(page)).toEqual({ workspaceOpen: true, view: 'explorer', shown: 'shown' });
      expect(errors).toEqual([]);
    } finally { await page.close(); }
  }, 30000);

  browserTest(`${engine}: keyboard shortcuts show and hide the Explorer and Sessions views`, async () => {
    const { page, errors } = await open(engine, 1440, 900);
    try {
      const mod = engine === 'webkit' ? 'Meta' : 'Control';
      await page.locator('.compose-box textarea').focus();
      await page.keyboard.press(`${mod}+Shift+E`); await settle(page);
      expect(await state(page)).toEqual({ workspaceOpen: true, view: 'explorer', shown: 'shown' });
      await page.keyboard.press(`${mod}+Shift+E`); await settle(page);
      expect(await state(page)).toEqual({ workspaceOpen: false, view: 'explorer', shown: 'hidden' });
      await page.keyboard.press(`${mod}+Shift+B`); await settle(page);
      expect(await state(page)).toEqual({ workspaceOpen: false, view: 'sessions', shown: 'shown' });
      await page.keyboard.press(`${mod}+Shift+B`); await settle(page);
      expect(await state(page)).toEqual({ workspaceOpen: false, view: 'sessions', shown: 'hidden' });
      expect(errors).toEqual([]);
    } finally { await page.close(); }
  }, 30000);

  browserTest(`${engine}: meters toggle from the activity bar, fill the side bar foot, or sit in the status bar`, async () => {
    const { page, errors } = await open(engine, 1440, 900);
    // Live readings so the meter rows (and their plots) render.
    await page.route('**/agent/system-metrics*', (route) => route.fulfill({ json: { cpu_percent: 12, ram_percent: 40, cpu_series: [5, 20, 12, 30, 12], ram_series: [38, 39, 40, 40, 40] } }));
    try {
      await page.waitForSelector('.workbench-sidebar-footer .system-meters-hud', { state: 'attached', timeout: 5000 });
      expect(await page.locator('.system-meters-hud').count()).toBe(1);
      // The plots stretch to the side bar's width.
      const host = (await rect(page, '.workbench-view-host'))!;
      await page.waitForSelector('.workbench-sidebar-footer .system-meters-spark', { timeout: 5000 });
      expect((await rect(page, '.workbench-sidebar-footer .system-meters-spark'))!.width).toBeGreaterThan(host.width / 2);
      // Off and on from the activity bar.
      const meters = page.locator('.workbench-activity-meters');
      await page.locator('.workbench-activity-allowances').click();
      expect(await meters.getAttribute('aria-pressed')).toBe('true');
      await meters.click(); await settle(page);
      expect(await meters.getAttribute('aria-pressed')).toBe('false');
      expect(await page.locator('.system-meters-hud').count()).toBe(0);
      expect((await rect(page, '.workbench-sidebar-footer'))).toBeNull();
      await meters.click(); await settle(page);
      await page.waitForSelector('.workbench-sidebar-footer .system-meters-hud', { state: 'attached', timeout: 5000 });
      // Side bar collapsed: the meters move to the status bar, beside the model.
      await page.locator(sessionsButton).click(); await settle(page);
      await page.waitForSelector('.workbench-statusbar .system-meters-hud', { state: 'attached', timeout: 5000 });
      expect(await page.locator('.system-meters-hud').count()).toBe(1);
      const bar = (await rect(page, '.workbench-statusbar'))!, shell = await page.evaluate(() => document.querySelector('.app-shell')!.getBoundingClientRect().bottom);
      expect(bar.width).toBe(1440);
      expect(shell).toBeLessThanOrEqual(900 - 23);
      // Phones stack the meters below the model/context, all below the compose box.
      await page.setViewportSize({ width: 390, height: 844 }); await settle(page);
      expect((await rect(page, '.workbench-statusbar'))!.visible).toBe(true);
      expect((await rect(page, '.workbench-statusbar .system-meters-hud'))?.visible ?? false).toBe(true);
      const compose = (await page.locator('.compose-box').boundingBox())!, status = (await page.locator('.workbench-statusbar').boundingBox())!;
      expect(compose.y + compose.height).toBeLessThanOrEqual(status.y + 1);
      expect(errors).toEqual([]);
    } finally { await page.close(); }
  }, 30000);

  browserTest(`${engine}: the status bar holds the model and context instead of the compose box`, async () => {
    const { page, errors } = await open(engine, 1440, 900);
    try {
      await page.waitForSelector('.workbench-statusbar .compose-model-hint', { timeout: 5000 });
      expect(await page.locator('.compose-box .compose-meta-row').count()).toBe(0);
      expect(await page.locator('.workbench-statusbar .compose-context-pie').count()).toBe(1);
      expect((await page.locator('.workbench-statusbar .compose-model-hint').textContent())?.trim()).toContain('provider/model');
      // The status bar starts at the left edge, under the activity bar, and is not covered by the side bar.
      const hint = (await page.locator('.workbench-statusbar .compose-context-pie').boundingBox())!;
      expect(await page.evaluate(({ x, y }) => Boolean(document.elementFromPoint(x, y)?.closest('.workbench-statusbar')), { x: hint.x + 2, y: hint.y + hint.height / 2 })).toBe(true);
      expect(errors).toEqual([]);
    } finally { await page.close(); }
  }, 30000);

  for (const width of [390, 1440]) browserTest(`${engine} ${width}px: menu dismissal restores focus only for keyboard actions in the menu`, async () => {
    const { page, errors } = await open(engine, width, 844);
    try {
      page.setDefaultTimeout(5000);
      const trigger = page.getByTestId('hamburger');
      const menu = page.locator('.timeline-menu-dropdown');
      const item = menu.getByRole('menuitemcheckbox', { name: 'Show hidden files' });
      const composer = page.locator('.compose-box textarea').filter({ visible: true }).first();
      const openFromKeyboard = async () => {
        await trigger.press('Enter');
        await menu.waitFor();
        await item.focus();
      };
      const expectRestored = async () => {
        await menu.waitFor({ state: 'hidden' });
        expect(await trigger.evaluate(el => document.activeElement === el)).toBe(true);
        expect(await trigger.getAttribute('aria-expanded')).toBe('false');
      };
      await openFromKeyboard();
      await page.keyboard.press('Escape');
      await expectRestored();
      await openFromKeyboard();
      await page.keyboard.press('Space');
      await expectRestored();
      expect(await page.evaluate(() => localStorage.getItem('workspaceShowHidden'))).toBe('true');
      await openFromKeyboard();
      await composer.click();
      await menu.waitFor({ state: 'hidden' });
      expect(await composer.evaluate(el => document.activeElement === el)).toBe(true);
      await openFromKeyboard();
      await trigger.evaluate((el: HTMLButtonElement) => { el.disabled = true; });
      await page.keyboard.press('Escape');
      await menu.waitFor({ state: 'hidden' });
      expect(await trigger.evaluate(el => document.activeElement === el)).toBe(false);
      await trigger.evaluate((el: HTMLButtonElement) => { el.disabled = false; });
      await openFromKeyboard();
      await page.evaluate(() => (window as any).workbench.setMenuMounted(false));
      await trigger.waitFor({ state: 'detached' });
      await menu.waitFor({ state: 'detached' });
      await composer.focus();
      await page.evaluate(() => document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' })));
      expect(await composer.evaluate(el => document.activeElement === el)).toBe(true);
      expect(errors).toEqual([]);
    } finally { await page.close(); }
  }, 30000);

  browserTest(`${engine}: the global menu sits in the activity bar and can hide it, leaving only the menu`, async () => {
    const { page, errors } = await open(engine, 1440, 900);
    try {
      await settle(page);
      const button = (await page.locator('[data-testid="hamburger"]').boundingBox())!;
      expect(button.x).toBe(0);
      expect(button.width).toBe(48);
      await page.locator('[data-testid="hamburger"]').click();
      const checked = () => page.$$eval('.timeline-menu-dropdown [role="menuitemcheckbox"]', (items) => items.map((item) => `${item.getAttribute('aria-checked') === 'true' ? '✓' : '·'} ${item.querySelector('.timeline-menu-check-label')?.textContent}`));
      expect(await checked()).toEqual(['✓ Sessions', '· Explorer', '✓ System meters', '✓ Activity bar', '· Show hidden files']);
      expect(await page.locator('.timeline-menu-dropdown').getByText('New file').count()).toBe(0);
      const menu = (await page.locator('.timeline-menu-dropdown').boundingBox())!;
      expect(menu.x).toBeGreaterThanOrEqual(48);
      // Views from the menu.
      await page.getByRole('menuitemcheckbox', { name: /Explorer/ }).click(); await settle(page);
      expect(await state(page)).toEqual({ workspaceOpen: true, view: 'explorer', shown: 'shown' });
      await page.locator('[data-testid="hamburger"]').click();
      await page.getByRole('menuitem', { name: /Plan/ }).click();
      expect(await page.evaluate(() => (window as any).workbench.probes.plans)).toBe(1);
      // Hide the activity bar: no side bar or activity bar, only the menu.
      await page.locator('[data-testid="hamburger"]').click();
      await page.getByRole('menuitemcheckbox', { name: /Activity bar/ }).click(); await settle(page);
      expect((await rect(page, '.workbench-sidebar'))!.visible).toBe(false);
      expect((await rect(page, '.workbench-activity-bar'))!.visible).toBe(false);
      expect(await page.evaluate(() => (document.querySelector('.app-shell') as HTMLElement).style.getPropertyValue('--workbench-reserved'))).toBe('0px');
      // Nothing but the chat at the left edge, apart from the floating menu button.
      expect(await page.evaluate(() => Boolean(document.elementFromPoint(4, 450)?.closest('.container, .app-shell')) && !document.elementFromPoint(4, 450)?.closest('.workbench-sidebar'))).toBe(true);
      expect((await rect(page, '[data-testid="hamburger"]'))!.visible).toBe(true);
      expect(await page.evaluate(() => localStorage.getItem('workbench.activityBarHidden'))).toBe('true');
      // A view opens as a drawer over the chat; the backdrop closes it.
      await page.locator('[data-testid="hamburger"]').click();
      await page.getByRole('menuitemcheckbox', { name: /Sessions/ }).click(); await settle(page);
      const drawer = (await rect(page, '.workbench-sidebar'))!;
      expect(drawer.visible).toBe(true);
      expect(drawer.x).toBe(0);
      expect(await page.evaluate(() => getComputedStyle(document.querySelector('.workbench-sidebar')!).position)).toBe('fixed');
      await page.locator('.workbench-drawer-backdrop').click({ position: { x: 1300, y: 300 } }); await settle(page);
      expect((await rect(page, '.workbench-sidebar'))!.visible).toBe(false);
      // Bring it back.
      await page.locator('[data-testid="hamburger"]').click();
      await page.getByRole('menuitemcheckbox', { name: /Activity bar/ }).click(); await settle(page);
      expect((await rect(page, '.workbench-activity-bar'))!.width).toBe(48);
      expect((await page.locator('[data-testid="hamburger"]').boundingBox())!.x).toBe(0);
      await noOverflow(page);
      expect(errors).toEqual([]);
    } finally { await page.close(); }
  }, 30000);

  browserTest(`${engine}: a running tool shows its status line under the agent's avatar in the timeline`, async () => {
    const { page, errors } = await open(engine, 1440, 900, '?running=1');
    try {
      const live = page.locator('.turn-activity-live');
      await live.waitFor();
      expect(await live.locator('.turn-activity-live-avatar img').count()).toBe(1);
      expect((await live.locator('.post-author').textContent())?.trim()).toBe('PiClaw');
      const status = live.locator('.post-body .turn-activity-live-status .agent-status');
      await status.waitFor();
      expect(await status.innerText()).toContain('make test');
      await live.locator('.agent-status-git-row').waitFor();
      expect((await live.locator('.agent-status-git-label').innerText()).replace(/\s+/g, ' ')).toContain('main');
      // Nothing floats above the compose box any more.
      expect(await page.locator('.container > .agent-status-panel-core, .chat-surface-compose ~ .agent-status-panel-core').count()).toBe(0);
      expect(await page.locator('.agent-status-panel-core').count()).toBe(1);
      const avatar = (await live.locator('.turn-activity-live-avatar').boundingBox())!, line = (await status.boundingBox())!;
      expect(line.x).toBeGreaterThan(avatar.x + avatar.width - 1);
      expect(errors).toEqual([]);
    } finally { await page.close(); }
  }, 30000);

  browserTest(`${engine}: the Sessions view has header actions, a row menu and an archived section`, async () => {
    const { page, errors } = await open(engine, 1440, 900);
    page.on('dialog', (dialog) => dialog.type() === 'prompt' ? dialog.accept('ops-room') : dialog.accept());
    try {
      await settle(page);
      const actions = () => page.evaluate(() => (window as any).workbench.probes.actions);
      await page.locator('.sessions-sidebar-tool[aria-label="New session"]').click();
      await page.locator('.sessions-sidebar-tool[aria-label="Fork the current session"]').click();
      await page.waitForFunction(() => (window as any).workbench.probes.actions.length === 2);
      expect(await actions()).toEqual(['create:ops-room', 'fork']);
      const lunch = page.locator('.sessions-sidebar-item', { has: page.locator('.sessions-sidebar-handle', { hasText: '@lunch' }) }).first();
      // Row actions float over the row: the row keeps its full width.
      const lunchRow = (await lunch.boundingBox())!, lunchOpen = (await lunch.locator('.sessions-sidebar-open').boundingBox())!;
      expect(lunchOpen.width).toBeGreaterThanOrEqual(lunchRow.width - 1);
      expect(await page.locator('.sessions-sidebar-pin').count()).toBe(0);
      await lunch.click({ button: 'right' });
      expect(await page.locator('.sessions-row-menu .workspace-menu-item').allTextContents()).toEqual(['Pin', 'Open in new tab', 'Open in new window', 'Archive']);
      await page.locator('.sessions-row-menu .workspace-menu-item', { hasText: 'Pin' }).click();
      await page.waitForSelector('.sessions-row-menu', { state: 'detached' });
      expect(await lunch.locator('.sessions-sidebar-pinned').count()).toBe(1);
      await lunch.click({ button: 'right' });
      expect((await page.locator('.sessions-row-menu .workspace-menu-item').first().textContent())?.trim()).toBe('Unpin');
      await page.locator('.sessions-row-menu .workspace-menu-item', { hasText: 'Archive' }).click();
      await page.waitForSelector('.sessions-row-menu', { state: 'detached' });
      const current = page.locator('.sessions-sidebar-item.current');
      await current.locator('.sessions-sidebar-more').click();
      expect(await page.locator('.sessions-row-menu .workspace-menu-item').allTextContents()).toEqual(['Pin', 'Open in new tab', 'Open in new window', 'Rename…', 'Fork', 'Archive']);
      await page.keyboard.press('Escape');
      await page.waitForSelector('.sessions-row-menu', { state: 'detached' });
      expect((await page.locator('.sessions-sidebar-section-archived summary').textContent())?.trim()).toBe('Archived (1)');
      await page.locator('.sessions-sidebar-section-archived summary').click();
      await page.locator('.sessions-sidebar-tool[aria-label="Restore @attic"]').click();
      await page.locator('.sessions-sidebar-tool[aria-label="Delete @attic permanently"]').click();
      await page.waitForFunction(() => (window as any).workbench.probes.actions.length === 5);
      expect(await actions()).toEqual(['create:ops-room', 'fork', 'archive:web:lunch', 'restore:web:attic', 'purge:web:attic']);
      expect(errors).toEqual([]);
    } finally { await page.close(); }
  }, 30000);

  browserTest(`${engine}: archive and confirmed deletion update the shared session list before reconciliation`, async () => {
    const { page, errors } = await open(engine, 1440, 900, '?session-mutations');
    page.on('dialog', dialog => dialog.accept());
    const archived = { chat_jid: 'web:lunch', root_chat_jid: 'web:lunch', agent_name: 'lunch', archived_at: '2026-11-27T18:00:00Z' };
    await page.route('**/agent/branch-prune', route => route.fulfill({ json: { status: 'ok', branch: archived } }));
    let rejectPurge = true;
    await page.route('**/agent/branch-purge', route => route.fulfill(rejectPurge
      ? { status: 400, json: { error: 'Fixture purge rejected' } } : { json: { status: 'ok', branch: archived } }));
    try {
      const existing = page.locator('.sessions-sidebar-item:not(.archived)', { hasText: '@lunch' });
      await existing.getByRole('button', { name: 'Actions for @lunch' }).click();
      await page.getByRole('menuitem', { name: 'Archive', exact: true }).click();
      await existing.waitFor({ state: 'detached' });
      const archivedSection = page.locator('.sessions-sidebar-section-archived');
      expect((await archivedSection.locator('summary').textContent())?.trim()).toBe('Archived (2)');
      await archivedSection.locator('summary').click();
      const archive = archivedSection.locator('.sessions-sidebar-item', { hasText: '@lunch' });
      await archive.waitFor();
      expect(await page.evaluate(() => (window as any).workbench.current())).toBe('web:default');
      await page.getByTestId('session-switcher').click();
      const picker = page.locator('.compose-session-popup');
      await picker.locator('.compose-session-search').fill('lunch');
      expect(await picker.locator('.compose-model-popup-item-row.archived', { hasText: '@lunch' }).count()).toBe(1);
      await page.keyboard.press('Escape');
      const purge = archive.getByRole('button', { name: 'Delete @lunch permanently' });
      await purge.click();
      await page.waitForFunction(() => (window as any).workbench.probes.actions.includes('Could not delete branch'));
      expect(await archive.count()).toBe(1);
      rejectPurge = false;
      await purge.click();
      await archive.waitFor({ state: 'detached' });
      expect((await archivedSection.locator('summary').textContent())?.trim()).toBe('Archived (1)');
      await page.getByTestId('session-switcher').click();
      await picker.locator('.compose-session-search').fill('lunch');
      expect(await picker.locator('.compose-model-popup-item-row', { hasText: '@lunch' }).count()).toBe(0);
      expect(await page.evaluate(() => (window as any).workbench.probes.refreshes)).toBe(2);
      expect(errors).toEqual([]);
    } finally { await page.close(); }
  }, 30000);

  browserTest(`${engine}: Settings requests open the Settings tab and ask for editor room`, async () => {
    const { page, errors } = await open(engine, 1440, 900);
    try {
      await page.evaluate(() => (window as any).requestOpenSettingsDialog({ section: 'keyboard' }));
      await page.waitForFunction(() => (window as any).workbench.probes.widthRequests.length === 1);
      expect(await page.evaluate(() => (window as any).workbench.probes.editors)).toEqual(['piclaw://settings']);
      expect(await page.evaluate(() => (window as any).__piclawSettingsRequestedSection)).toBe('keyboard');
      expect(await page.evaluate(() => (window as any).workbench.probes.widthRequests)).toEqual([720]);
      expect(errors).toEqual([]);
    } finally { await page.close(); }
  }, 30000);

  browserTest(`${engine} docked right slot keeps every flow pane inside the shell`, async () => {
    const { page, errors } = await open(engine, 1440, 900, '?editor=1');
    try {
      await page.evaluate(() => document.documentElement.style.setProperty('--piclaw-shell-inset-right', '400px'));
      await settle(page); await settle(page);
      const shell = (await rect(page, '.app-shell'))!;
      const editor = (await rect(page, '.editor-pane-container'))!;
      const chat = (await rect(page, '.container'))!;
      expect(shell.right).toBe(1040);
      expect(editor.right).toBeLessThanOrEqual(shell.right + 1);
      expect(chat.width).toBeGreaterThanOrEqual(319);
      await noOverflow(page);
      expect(errors).toEqual([]);
    } finally { await page.close(); }
  }, 30000);

  browserTest(`${engine} 1024px: the side bar narrows, then hides, to keep the chat minimum`, async () => {
    const { page, errors } = await open(engine, 1024, 768, '?editor=1');
    try {
      await settle(page);
      expect((await rect(page, '.container'))!.width).toBeGreaterThanOrEqual(319);
      await page.locator('.editor-splitter').focus();
      for (let i = 0; i < 4; i += 1) await page.keyboard.press('Shift+ArrowLeft');
      await settle(page); await settle(page);
      expect((await rect(page, '.container'))!.width).toBeGreaterThanOrEqual(319);
      expect((await rect(page, '.workbench-activity-bar'))!.width).toBe(48);
      await noOverflow(page);
      expect(errors).toEqual([]);
    } finally { await page.close(); }
  }, 30000);

  for (const [width, height] of [[768, 1024], [390, 844]]) {
    browserTest(`${engine} ${width}px: the side bar is a drawer from the left`, async () => {
      const { page, errors } = await open(engine, width, height);
      try {
        await settle(page);
        expect((await rect(page, '.workbench-sidebar'))!.visible).toBe(false);
        expect((await rect(page, '.container'))!.width).toBeGreaterThanOrEqual(width - 80);
        await page.evaluate(() => window.dispatchEvent(new CustomEvent('piclaw:workspace-tree-toggle')));
        await settle(page);
        const drawer = (await rect(page, '.workbench-sidebar'))!;
        expect(drawer.visible).toBe(true);
        expect(drawer.x).toBe(0);
        expect(drawer.width).toBeLessThanOrEqual(width - 48);
        expect(await state(page)).toEqual({ workspaceOpen: true, view: 'explorer', shown: 'shown' });
        await page.locator(sessionsButton).click(); await settle(page);
        expect(await state(page)).toEqual({ workspaceOpen: false, view: 'sessions', shown: 'shown' });
        await page.locator('.workbench-drawer-backdrop').click({ position: { x: width - 10, y: 200 } }); await settle(page);
        expect(await state(page)).toEqual({ workspaceOpen: false, view: 'sessions', shown: 'hidden' });
        await noOverflow(page);
        expect(errors).toEqual([]);
      } finally { await page.close(); }
    }, 30000);
  }

  browserTest(`${engine} 390px: the editor is a full-screen sheet with Chat and Editor controls`, async () => {
    const { page, errors } = await open(engine, 390, 844, '?editor=1');
    try {
      const editor = (await rect(page, '.editor-pane-container'))!;
      expect(editor.x).toBe(0);
      expect(editor.width).toBe(390);
      const back = (await page.locator('.editor-pane-back').boundingBox())!, tab = (await page.locator('.tab-item').boundingBox())!;
      expect(tab.x).toBeGreaterThanOrEqual(back.x + back.width - 1);
      await page.locator('.editor-pane-back').click(); await settle(page);
      expect((await rect(page, '.editor-pane-container'))!.visible).toBe(false);
      expect((await rect(page, '.container'))!.width).toBe(390);
      await page.locator('.editor-pane-restore').click(); await settle(page);
      expect((await rect(page, '.editor-pane-container'))!.visible).toBe(true);
      expect(await page.locator('.tab-item').count()).toBe(1);
      await noOverflow(page);
      expect(errors).toEqual([]);
    } finally { await page.close(); }
  }, 30000);

  browserTest(`${engine} 1440px: session rows show activity, live previews, replies and context`, async () => {
    const { page, errors } = await open(engine, 1440, 900);
    try {
      await page.waitForFunction(() => (window as any).workbench.probes.statusCalls.length > 0);
      await page.waitForSelector('.sessions-sidebar-preview.live');
      // The Active section and the activity-bar badge carry the count; the list header has no extra pill.
      expect(await page.locator('.sessions-sidebar-header').getByText(/\d+ active/).count()).toBe(0);
      // Running sessions come straight after the current one.
      expect(await page.locator('.sessions-sidebar-section-heading').allTextContents()).toEqual(['Current', 'Active', 'Other sessions', 'Archived (1)']);
      expect((await page.locator('.sessions-sidebar-section-active .sessions-sidebar-handle').allTextContents())).toEqual(['@proxmox']);
      expect(await page.locator('.sessions-sidebar-section-other .sessions-sidebar-handle').allTextContents())
        .toEqual(['@release-notes', '@tree-eval', '@steering-latency', '@lunch']);
      expect((await page.locator('.workbench-activity-badge').textContent())?.trim()).toBe('1');
      const proxmox = page.locator('.sessions-sidebar-item', { has: page.locator('.sessions-sidebar-handle', { hasText: '@proxmox' }) });
      expect(await proxmox.locator('.sessions-sidebar-activity').count()).toBe(1);
      expect((await proxmox.locator('.sessions-sidebar-age').textContent())?.trim()).toBe('Running tool');
      expect((await proxmox.locator('.sessions-sidebar-preview.live').textContent())?.replace(/\s+/g, ' ').trim()).toBe('Tool bash: make test');
      // Only other active sessions are polled; the current chat shows its own status.
      expect(new Set(await page.evaluate(() => (window as any).workbench.probes.statusCalls))).toEqual(new Set(['web:proxmox']));
      const current = page.locator('.sessions-sidebar-item.current');
      expect((await current.locator('.sessions-sidebar-age').textContent())?.trim()).toBe('3m');
      expect((await current.locator('.sessions-sidebar-preview').textContent())?.trim()).toBe('Summary for default The default session finished its last task.');
      expect(await current.locator('.sessions-sidebar-context-ring').getAttribute('aria-valuenow')).toBe('42');
      // The activity label already says the session is active; no separate badge.
      expect((await proxmox.locator('.sessions-sidebar-meta').allTextContents()).join(' ')).not.toContain('active');
      const lunch = page.locator('.sessions-sidebar-open', { has: page.locator('.sessions-sidebar-handle', { hasText: '@lunch' }) });
      const line = (await lunch.locator('.sessions-sidebar-preview').boundingBox())!, row = (await lunch.boundingBox())!;
      expect(line.x + line.width).toBeLessThanOrEqual(row.x + row.width + 1);
      // Ctrl/Cmd-click opens a new tab and leaves the current chat alone.
      await lunch.click({ modifiers: [engine === 'webkit' ? 'Meta' : 'Control'] });
      const opened = await page.evaluate(() => (window as any).workbench.probes.opened);
      expect(opened).toHaveLength(1);
      expect(new URL(opened[0]).searchParams.get('chat_jid')).toBe('web:lunch');
      expect(new URL(opened[0]).searchParams.get('chat_only')).toBeNull();
      expect(await page.evaluate(() => (window as any).workbench.current())).toBe('web:default');
      await lunch.click();
      expect(await page.evaluate(() => (window as any).workbench.current())).toBe('web:lunch');
      // The window regaining focus refreshes the list.
      await page.evaluate(() => window.dispatchEvent(new Event('focus')));
      expect(await page.evaluate(() => (window as any).workbench.probes.refreshes)).toBeGreaterThan(0);
      await noOverflow(page);
      expect(errors).toEqual([]);
    } finally { await page.close(); }
  }, 30000);


  browserTest(`${engine}: session rows follow phase-only changes without waiting for draft or output`, async () => {
    const { page, errors } = await open(engine, 1440, 900, '?phase=1');
    const row = (name: string) => page.locator('.sessions-sidebar-item', { has: page.getByText(name, { exact: true }) });
    const current = row('@default'), peer = row('@proxmox'), slow = row('@release-notes');
    const setStatus = (status: object) => page.evaluate(status => (window as any).workbench.setStatus(status), status);
    const setPeer = (status: object) => page.evaluate(status => (window as any).workbench.setPeerStatus(status), status);
    try {
      await peer.locator('.sessions-sidebar-age').getByText('Thinking', { exact: true }).waitFor();
      // A deliberately stalled peer poll does not hold up the other row.
      expect(await slow.locator('.sessions-sidebar-age').textContent()).toBe('Working');
      await setStatus({ type: 'thinking', phase: 'thinking', chat_jid: 'web:default' });
      await current.locator('.sessions-sidebar-age').getByText('Thinking', { exact: true }).waitFor();
      expect(await current.locator('.sessions-sidebar-preview').count()).toBe(0);
      expect(await current.locator('.sessions-sidebar-activity').count()).toBe(1);
      await setStatus({ type: 'tool_call', chat_jid: 'web:default', title: 'Searching project files', status: 'running' });
      await current.locator('.sessions-sidebar-preview').getByText('Searching project files', { exact: false }).waitFor();
      expect(await peer.getByText('Searching project files', { exact: false }).count()).toBe(0);
      await setStatus({ type: 'tool_status', chat_jid: 'web:default', last_activity: true, phase: 'drafting', status: 'done' });
      await current.locator('.sessions-sidebar-age').getByText('Writing', { exact: true }).waitFor();
      expect(await current.locator('.sessions-sidebar-preview').count()).toBe(0);
      await setPeer({ status: 'active', chat_jid: 'web:proxmox', data: { type: 'intent', phase: 'retry' } });
      await page.evaluate(() => (window as any).workbench.releaseSlowPeer());
      await peer.locator('.sessions-sidebar-age').getByText('Retrying', { exact: true }).waitFor();
      expect(await slow.locator('.sessions-sidebar-age').textContent()).toBe('Working');
      await setStatus({ type: 'thinking', phase: 'thinking', chat_jid: 'web:attic' });
      await current.getByText(/The default session finished/).waitFor();
      await setPeer({ status: 'idle', chat_jid: 'web:proxmox' });
      await peer.getByText('Previous proxmox reply').waitFor();
      expect(await peer.locator('.sessions-sidebar-activity').count()).toBe(0);
      expect(await row('@lunch').getByText(/The lunch session finished/).count()).toBe(1);
      await noOverflow(page);
      expect(errors).toEqual([]);
    } finally { await page.close(); }
  }, 30000);

  browserTest(`${engine} 1194px touch: session row menus sit clear of the age and context ring`, async () => {
    const context = await browsers[engine].newContext({ viewport: { width: 1194, height: 834 }, hasTouch: true, isMobile: true });
    const page = await context.newPage();
    try {
      await page.route('**/*', (route) => new URL(route.request().url()).origin === server.url.origin ? route.continue() : route.abort());
      await page.goto(`${server.url}`);
      await page.waitForSelector('.sessions-sidebar-context-ring');
      await page.waitForSelector('.sessions-sidebar-preview.live');
      // Touch screens keep the row menu button visible, so it needs its own room.
      expect(await page.evaluate(() => matchMedia('(hover: none)').matches)).toBe(true);
      const clashes = await page.evaluate(() => [...document.querySelectorAll('.sessions-sidebar-item')].flatMap((row) => {
        const button = row.querySelector('.sessions-sidebar-more');
        if (!button) return [];
        const more = button.getBoundingClientRect();
        return [...row.querySelectorAll('.sessions-sidebar-age, .sessions-sidebar-context-ring')].filter((el) => {
          const r = el.getBoundingClientRect();
          return r.width > 0 && r.right > more.left && r.left < more.right && r.bottom > more.top && r.top < more.bottom;
        }).map((el) => `${row.querySelector('.sessions-sidebar-handle')?.textContent} ${el.className}`);
      }));
      expect(clashes).toEqual([]);
      expect(await page.locator('.sessions-sidebar-item .sessions-sidebar-context-ring').count()).toBeGreaterThan(0);
    } finally { await context.close(); }
  }, 30000);

  browserTest(`${engine} 1440px: the home-indicator inset adds only what the status bar needs`, async () => {
    const { page, errors } = await open(engine, 1440, 900);
    try {
      await page.waitForSelector('.workbench-sidebar-footer .system-meters-hud', { state: 'attached', timeout: 5000 });
      // Stand in for an iPad home-screen app, where env(safe-area-inset-bottom) is 20px.
      await page.evaluate(() => document.documentElement.style.setProperty('--workbench-safe-area-bottom', '20px'));
      await settle(page);
      const m = await page.evaluate(() => {
        const bar = document.querySelector('.workbench-statusbar')!, foot = document.querySelector('.workbench-sidebar-footer')!;
        return {
          barHeight: Math.round(bar.getBoundingClientRect().height),
          barPadding: getComputedStyle(bar).paddingBottom,
          footPadding: getComputedStyle(foot).paddingBottom,
          shellGap: Math.round(bar.getBoundingClientRect().top - document.querySelector('.app-shell')!.getBoundingClientRect().bottom),
        };
      });
      // 24px row + 1px border + 8px: the row clears the indicator without a 20px blank band.
      expect(m).toEqual({ barHeight: 33, barPadding: '8px', footPadding: '6px', shellGap: -1 });
      expect(errors).toEqual([]);
    } finally { await page.close(); }
  }, 30000);


  for (const [width, height] of [[1440, 900], [390, 844]]) {
    browserTest(`${engine} ${width}px: side bar meters have no outline box and cannot be compacted`, async () => {
      const { page, errors } = await open(engine, width, height);
      await page.route('**/agent/system-metrics*', (route) => route.fulfill({ json: { cpu_percent: 12, ram_percent: 40, cpu_series: [5, 20, 12, 30, 12], ram_series: [38, 39, 40, 40, 40] } }));
      try {
        if (width < 640) { await page.evaluate(() => window.dispatchEvent(new CustomEvent('piclaw:workspace-tree-toggle'))); await settle(page); await page.locator(sessionsButton).click(); await settle(page); }
        const foot = page.locator('.workbench-sidebar-footer');
        await foot.locator('.system-meters-row.cpu').waitFor({ timeout: 5000 });
        // Full rows with plots, never the one-line summary, even on a phone.
        expect(await foot.locator('.system-meters-compact-summary').count()).toBe(0);
        expect(await foot.locator('.system-meters-row').count()).toBe(2);
        const card = await foot.locator('.system-meters-card').evaluate((el) => { const cs = getComputedStyle(el); return { border: cs.borderTopWidth, background: cs.backgroundColor, shadow: cs.boxShadow }; });
        expect(card).toEqual({ border: '0px', background: 'rgba(0, 0, 0, 0)', shadow: 'none' });
        // Clicking a reading neither collapses nor hides the meters.
        expect(await foot.locator('button.system-meters-row').count()).toBe(0);
        await foot.locator('.system-meters-row.cpu').click(); await settle(page);
        expect(await foot.locator('.system-meters-row').count()).toBe(2);
        expect(await page.evaluate(() => localStorage.getItem('piclaw_system_meters_collapsed'))).not.toBe('true');
        expect(errors).toEqual([]);
      } finally { await page.close(); }
    }, 30000);
  }

  for (const [width, height] of [[1440, 900], [820, 1100], [390, 844]]) {
    browserTest(`${engine} ${width}px: context sits next to the model stats in the status bar`, async () => {
      const { page, errors } = await open(engine, width, height, '?usage');
      try {
        await page.waitForSelector('.workbench-statusbar .compose-context-pie', { timeout: 5000 });
        const box = async (s: string) => (await page.locator(s).first().boundingBox())!;
        const hint = await box('.workbench-statusbar .compose-model-hint');
        const stats = await box('.workbench-statusbar .compose-model-usage-hint');
        const pie = await box('.workbench-statusbar .compose-context-pie');
        const gap = pie.x - Math.max(hint.x + hint.width, stats.x + stats.width);
        expect(gap).toBeGreaterThanOrEqual(-1);
        expect(gap).toBeLessThanOrEqual(9);
        if (width < 640) {
          expect(pie.x + pie.width).toBeLessThanOrEqual(width);
          expect(errors).toEqual([]);
          return;
        }
        await page.locator('.workbench-statusbar .compose-model-hint').click();
        await page.waitForSelector('.compose-model-catalogue');
        const popup = await box('.compose-model-catalogue'), bar = await box('.workbench-statusbar');
        // The picker opens just above its trigger in the status bar, not over the compose box.
        expect(Math.round(bar.y - (popup.y + popup.height))).toBeGreaterThanOrEqual(2);
        expect(Math.round(bar.y - (popup.y + popup.height))).toBeLessThanOrEqual(10);
        expect(Math.abs(popup.x - Math.max(12, hint.x))).toBeLessThanOrEqual(1);
        expect(popup.x + popup.width).toBeLessThanOrEqual(width);
        expect(popup.y).toBeGreaterThanOrEqual(0);
        expect(errors).toEqual([]);
      } finally { await page.close(); }
    }, 30000);
  }


  browserTest(`${engine} 1194px: with the iPad keyboard up the status bar sits at the bottom of the visible area`, async () => {
    const { page, errors } = await open(engine, 1194, 834);
    try {
      await page.waitForSelector('.workbench-statusbar');
      // What the iOS browser keyboard fix writes while a text field is focused
      // and the shortcut bar takes the bottom 92px.
      await page.evaluate(() => { document.documentElement.style.setProperty('--app-height', '742px'); document.documentElement.setAttribute('data-ios-keyboard-viewport', '1');
        // The fixture page pins body to 100%; the app itself sizes body by --app-height (base.css).
        document.body.style.height = 'var(--app-height)'; });
      await settle(page);
      const m = await page.evaluate(() => {
        const bar = document.querySelector('.workbench-statusbar')!.getBoundingClientRect();
        const shell = document.querySelector('.app-shell')!.getBoundingClientRect();
        return { barBottom: Math.round(bar.bottom), shellToBar: Math.round(bar.top - shell.bottom),
          band: getComputedStyle(document.documentElement).backgroundColor === getComputedStyle(document.querySelector('.workbench-statusbar')!).backgroundColor };
      });
      // The status bar ends where the visible area ends, and the band behind the shortcut bar matches it.
      expect(m).toEqual({ barBottom: 742, shellToBar: -1, band: true });
      expect(errors).toEqual([]);
    } finally { await page.close(); }
  }, 30000);

}

for (const engine of ['chromium', 'webkit']) {
  browserTest(`${engine}: allowance icon follows the active model, refreshes the tooltip and toggles only its panel`, async () => {
    const { page, errors } = await open(engine, 1440, 900, '?allowances=1');
    await page.route('**/agent/system-metrics*', route => route.fulfill({ json: { cpu_percent: 12, ram_percent: 40 } }));
    const checkedAt = new Date().toISOString();
    const reset = (remainingSeconds: number) => new Date(Date.now() + remainingSeconds * 1000).toISOString();
    let used = 64;
    await page.route('**/agent/subscription-allowances?*', async route => {
      const params = new URL(route.request().url()).searchParams;
      if (params.get('refresh') === '1') used = 77;
      await route.fulfill({ json: { accounts: [
        { provider: 'openai-codex', usage: { checkedAt, plan: 'Plus', windows: [
          { limitName: 'Codex', meteredFeature: null, usedPercent: used, durationSeconds: 18000, resetsAt: reset(8000) },
          { limitName: 'Code review', meteredFeature: 'code_review', usedPercent: 0, durationSeconds: 604800, resetsAt: null },
        ] } },
        { provider: 'anthropic', usage: { checkedAt, plan: null, windows: [
          { limitName: 'Claude', meteredFeature: null, usedPercent: 40, durationSeconds: 604800, resetsAt: reset(350000) },
          { limitName: 'Opus', meteredFeature: 'opus', usedPercent: 96, durationSeconds: 604800, resetsAt: reset(350000) },
        ] } },
      ].filter(account => !params.has('provider') || account.provider === params.get('provider')) } });
    });
    try {
      const toggle = page.locator('.workbench-activity-allowances');
      const meters = page.getByRole('button', { name: 'System meters', exact: true });
      const panel = page.getByRole('region', { name: 'Allowances', exact: true });
      const refresh = page.getByRole('button', { name: 'Refresh allowances', exact: true });
      const metersPressed = await meters.getAttribute('aria-pressed');
      await refresh.click();
      await page.waitForFunction(() => document.querySelector('.workbench-activity-allowances')?.getAttribute('title')?.includes('77% used'));
      expect(await toggle.innerText()).toBe('5h');
      expect(await toggle.getAttribute('title')).toMatch(/77% used; .* elapsed\nResets in .*\n.* of pace · Est. runs out in/);
      expect(await panel.isVisible()).toBe(true);
      expect(await panel.getByText('Across sessions and tools', { exact: true }).count()).toBe(0);
      const summaries = panel.locator('.allowance-account > summary');
      const codex = summaries.filter({ hasText: 'ChatGPT / Codex' });
      const claude = summaries.filter({ hasText: 'Anthropic' });
      const isOpen = (summary: typeof codex) => summary.evaluate(el => (el.parentElement as HTMLDetailsElement).open);
      expect(await summaries.first().innerText()).toContain('ChatGPT / Codex');
      expect(await isOpen(codex)).toBe(true);
      expect(await isOpen(claude)).toBe(false);
      await panel.getByText('Unused limits (1)', { exact: true }).click();
      expect(await panel.getByText('Code review · 7d', { exact: true }).isVisible()).toBe(true);
      await page.evaluate(() => (window as any).workbench.setAllowanceModel('anthropic/claude-opus-fixture'));
      expect(await toggle.getAttribute('title')).toContain('Opus · 7d: 96% used');
      expect(await summaries.first().innerText()).toContain('Anthropic');
      expect(await isOpen(claude)).toBe(true);
      expect(await isOpen(codex)).toBe(false);
      await claude.press('Enter');
      expect(await isOpen(claude)).toBe(false);
      const refreshed = page.waitForResponse(response => response.url().includes('/agent/subscription-allowances?refresh=1'));
      await refresh.click();
      await refreshed;
      await panel.locator('.allowances-stack[aria-busy="false"]').waitFor();
      expect(await isOpen(claude)).toBe(false);
      // A different session on the same provider still opens the relevant account.
      await page.locator('.sessions-sidebar-list .sessions-sidebar-handle').getByText('@proxmox', { exact: true }).click();
      await page.waitForFunction(() => (window as any).workbench.current() === 'web:proxmox');
      expect(await isOpen(claude)).toBe(true);
      await toggle.press('Enter');
      expect(await panel.count()).toBe(0);
      expect(await meters.getAttribute('aria-pressed')).toBe(metersPressed);
      expect(await page.getByRole('searchbox', { name: 'Search sessions' }).isVisible()).toBe(true);
      expect(await toggle.getAttribute('title')).toContain('96% used');
      await page.evaluate(() => (window as any).workbench.setAllowanceModel('unsupported/model'));
      expect(await toggle.getAttribute('title')).toContain('No allowance gauge for the active session');
      expect(await toggle.locator('svg circle').count()).toBe(1);
      await toggle.press('Space');
      expect(await panel.isVisible()).toBe(true);
      await summaries.first().waitFor();
      expect(await summaries.first().innerText()).toContain('ChatGPT / Codex');
      expect(await panel.locator('.allowance-account[open]').count()).toBe(0);
      const footer = page.locator('.workbench-sidebar-footer');
      const meterHud = footer.locator('.system-meters-hud-sidebar');
      expect(await footer.locator('.allowances-panel').count()).toBe(1);
      await meterHud.waitFor({ state: 'visible' });
      const measureStack = () => Promise.all([panel.boundingBox(), meterHud.boundingBox()]);
      const [quotaBox, meterBox] = await measureStack();
      expect(quotaBox!.y + quotaBox!.height).toBeLessThanOrEqual(meterBox!.y);
      expect(quotaBox!.width).toBeCloseTo(meterBox!.width, 0);
      await meters.click();
      expect(await panel.isVisible()).toBe(true);
      expect(await meterHud.count()).toBe(0);
      await page.locator(explorerButton).click();
      expect(await panel.isVisible()).toBe(true);
      await toggle.click();
      expect(await footer.count()).toBe(0);
      await toggle.click();
      expect(await panel.isVisible()).toBe(true);
      expect((await state(page)).view).toBe('explorer');
      await noOverflow(page);
      expect(errors).toEqual([]);
    } finally { await page.close(); }
  }, 30000);

  browserTest(`${engine}: allowance pace label, bar and rings share a contrasting theme colour`, async () => {
    const { page, errors } = await open(engine, 1440, 900, '?allowances=1');
    const resetsAt = new Date(Date.now() + 9000_000).toISOString();
    await page.route('**/agent/subscription-allowances?*', route => route.fulfill({ json: { accounts: [{
      provider: 'openai-codex', usage: { checkedAt: new Date().toISOString(), windows: [
        { limitName: 'Codex', meteredFeature: null, usedPercent: 70, durationSeconds: 18000, resetsAt },
        { limitName: 'Other', meteredFeature: 'other', usedPercent: 25, durationSeconds: 18000, resetsAt },
      ] },
    }] } }));
    try {
      const panel = page.getByRole('region', { name: 'Allowances', exact: true });
      await page.getByRole('button', { name: 'Refresh allowances', exact: true }).click();
      await panel.locator('.allowance-window .allowance-ahead').waitFor();
      const colours = [];
      for (const [mode, tint] of [['light', null], ['dark', null], ['dark', '#f0b429']] as const) {
        const result = await page.evaluate(([mode, tint]) => {
          (window as any).workbench.setAllowanceTheme(mode, tint);
          const findStyle = (selector: string, pseudo?: string) => getComputedStyle(document.querySelector(selector)!, pseudo);
          const ahead = findStyle('.allowances-legend .allowance-ahead').color;
          const behind = findStyle('.allowances-legend .allowance-behind').color;
          const normal = findStyle('.workbench-activity-allowances').color;
          const bars = Array.from(document.querySelectorAll('.allowance-bar'), el => getComputedStyle(el).backgroundImage);
          const rings = Array.from(document.querySelectorAll('.allowance-indicators .allowance-ring'), el => getComputedStyle(el, '::before').backgroundImage);
          return { ahead, behind, normal, bars, rings, active: findStyle('.allowance-icon-ring', '::before').backgroundImage,
            aheadLabel: findStyle('.allowance-window .allowance-ahead').color, behindLabel: findStyle('.allowance-window .allowance-behind').color };
        }, [mode, tint] as const);
        expect(result.ahead).not.toBe(result.normal);
        expect(result.ahead).not.toBe(result.behind);
        expect(result.aheadLabel).toBe(result.ahead);
        expect(result.behindLabel).toBe(result.behind);
        for (const pair of [result.bars, result.rings]) {
          expect(pair[0]).toContain(result.ahead);
          expect(pair[1]).toContain(result.behind);
          expect(pair[0]).not.toContain(result.behind);
          expect(pair[1]).not.toContain(result.ahead);
        }
        expect(result.active).toContain(result.ahead);
        colours.push(result.ahead);
      }
      expect(new Set(colours).size).toBe(3);
      expect(errors).toEqual([]);
    } finally { await page.close(); }
  }, 30000);

  browserTest(`${engine}: allowances remain accessible and independently toggleable in the 390px drawer`, async () => {
    const { page, errors } = await open(engine, 390, 844, '?allowances=1');
    await page.route('**/agent/system-metrics*', route => route.fulfill({ json: { cpu_percent: 12, ram_percent: 40 } }));
    try {
      await page.locator('[data-testid="hamburger"]').tap();
      await page.getByRole('menuitemcheckbox', { name: /Sessions/ }).tap();
      const toggle = page.locator('.workbench-activity-allowances');
      const panel = page.getByRole('region', { name: 'Allowances', exact: true });
      expect(await panel.isVisible()).toBe(true);
      await panel.getByText('No supported accounts connected.', { exact: true }).waitFor({ state: 'visible' });
      const meterHud = page.locator('.workbench-sidebar-footer .system-meters-hud-sidebar');
      await meterHud.waitFor({ state: 'visible' });
      const panelBox = (await panel.boundingBox())!, meterBox = (await meterHud.boundingBox())!;
      expect(panelBox.y + panelBox.height).toBeLessThanOrEqual(meterBox.y);
      expect(meterBox.y + meterBox.height).toBeLessThanOrEqual(844);
      await toggle.tap();
      expect(await panel.count()).toBe(0);
      await toggle.tap();
      expect(await panel.isVisible()).toBe(true);
      await noOverflow(page);
      expect(errors).toEqual([]);
    } finally { await page.close(); }
  }, 30000);
}
