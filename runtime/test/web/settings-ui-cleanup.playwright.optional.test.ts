import { afterAll, beforeAll, expect, test } from 'bun:test';
import { join } from 'node:path';
import { chromium, webkit, type Browser, type Page } from 'playwright';

// Synthetic settings fixture only: mocked fetch, and every non-fixture request is aborted.
const browserTest = process.env.PICLAW_RUN_OPTIONAL_BROWSER_TESTS === '1' ? test : test.skip;
const runtimeRoot = join(import.meta.dir, '../..');
const browsers: Record<string, Browser> = {};
let server: ReturnType<typeof Bun.serve>;

beforeAll(async () => {
  if (process.env.PICLAW_RUN_OPTIONAL_BROWSER_TESTS !== '1') return;
  const built = await Bun.build({ entrypoints: [join(runtimeRoot, 'web/src/dev/settings-widget-fixture.ts')], target: 'browser', format: 'esm', external: ['#editor-vendor/codemirror'] });
  if (!built.success) throw Error(String(built.logs));
  const script = await built.outputs[0].text();
  server = Bun.serve({ hostname: '127.0.0.1', port: 0, fetch(req) {
    const url = new URL(req.url);
    if (url.pathname === '/fixture.js') return new Response(script, { headers: { 'content-type': 'text/javascript' } });
    if (url.pathname.startsWith('/static/') && !url.pathname.includes('..')) return new Response(Bun.file(join(runtimeRoot, 'web', url.pathname)));
    if (url.pathname === '/') return new Response('<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><link rel="stylesheet" href="/static/classic/dist/app.bundle.css"><div id="settings-widget-fixture-root"></div><script type="module" src="/fixture.js"></script>', { headers: { 'content-type': 'text/html' } });
    return Response.json({ ok: true });
  } });
  browsers.chromium = await chromium.launch();
  browsers.webkit = await webkit.launch();
}, 180000);
afterAll(async () => { for (const browser of Object.values(browsers)) await browser.close(); server?.stop(true); });

export async function openSettings(engine: string, width: number, section: string, scheme: 'light' | 'dark' = 'light') {
  const height = width < 600 ? 844 : 860;
  const page = await browsers[engine].newPage({ viewport: { width, height }, colorScheme: scheme, hasTouch: width < 600, isMobile: width < 600 && engine === 'chromium' });
  const errors: string[] = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.route('**/*', route => new URL(route.request().url()).origin === server.url.origin ? route.continue() : route.abort());
  const dialogWidth = width < 600 ? width : 1040, dialogHeight = width < 600 ? height - 60 : 760;
  await page.goto(`${server.url.origin}/?section=${section}&width=${dialogWidth}&height=${dialogHeight}`);
  await page.locator('.settings-dialog').waitFor();
  await page.locator('.settings-loading-pane').waitFor({ state: 'detached' });
  await page.waitForTimeout(300);
  return { page, errors };
}

for (const engine of ['chromium', 'webkit']) {
  browserTest(`${engine}: Optimisation follows Models in Settings`, async () => {
    const { page, errors } = await openSettings(engine, 1280, 'models');
    try {
      const nav = page.locator('.settings-nav-item');
      const names = await nav.allTextContents();
      const modelIndex = names.findIndex(name => name.trim() === 'Models');
      expect(modelIndex).toBeGreaterThanOrEqual(0);
      expect(names[modelIndex + 1]?.trim()).toBe('Optimisation');
      await nav.nth(modelIndex + 1).click();
      await page.getByLabel('Optimisation mode', { exact: true }).waitFor();
      expect(await page.getByText('Agent overrides', { exact: true }).count()).toBe(0);
      expect(errors).toEqual([]);
    } finally { await page.close(); }
  }, 30000);

  browserTest(`${engine}: Models can update the provider catalogues like pi update --models`, async () => {
    const { page, errors } = await openSettings(engine, 1280, 'models');
    try {
      const requests: Array<{ method: string; body: string | null }> = [];
      let release!: () => void;
      const held = new Promise<void>(resolve => { release = resolve; });
      await page.route('**/agent/models/refresh', async route => {
        requests.push({ method: route.request().method(), body: route.request().postData() });
        await held;
        await route.fulfill({ json: { status: 'partial', skipped: [{ provider: 'github-copilot', message: 'Token expired' }], failed: [{ provider: 'openrouter', message: 'HTTP 503' }] } });
      });
      const update = page.getByRole('button', { name: 'Update catalogues', exact: true });
      await update.click();
      await page.getByRole('button', { name: 'Updating…', exact: true }).waitFor();
      expect(await page.getByRole('button', { name: 'Updating…', exact: true }).isDisabled()).toBe(true);
      release();
      const notice = page.locator('.model-catalogue-settings__notice.warning');
      await notice.waitFor();
      const text = await notice.innerText();
      expect(text).toContain('Model catalogues updated with problems.');
      expect(text).toContain('openrouter: HTTP 503');
      expect(text).toContain('github-copilot (log in again)');
      expect(requests).toEqual([{ method: 'POST', body: null }]);
      expect(await update.isEnabled()).toBe(true);
      // A clean update names every provider it covered and the model count change.
      await page.unroute('**/agent/models/refresh');
      await page.route('**/agent/models/refresh', route => route.fulfill({ json: { status: 'completed', skipped: [], failed: [],
        providers: ['anthropic', 'github-copilot', 'openai', 'openrouter'], models: { before: 312, after: 318 } } }));
      await update.click();
      await page.locator('.model-catalogue-settings__notice.success').waitFor();
      expect(await page.locator('.model-catalogue-settings__notice.success').innerText())
        .toBe('Model catalogues updated for anthropic, github-copilot, openai, openrouter (312 → 318 models).');
      expect(errors).toEqual([]);
    } finally { await page.close(); }
  });

  browserTest(`${engine}: Settings no longer offers a Recordings pane`, async () => {
    const { page, errors } = await openSettings(engine, 1280, 'general');
    try {
      expect(await page.locator('.settings-nav-item', { hasText: 'Recordings' }).count()).toBe(0);
      expect(await page.locator('.settings-recording-start-card, .settings-recording-preview').count()).toBe(0);
      expect(errors).toEqual([]);
    } finally { await page.close(); }
  });

  browserTest(`${engine}: Editor and Developer panes are listed and open by deep link or nav`, async () => {
    const { page, errors } = await openSettings(engine, 1280, 'developer');
    try {
      const nav = page.locator('.settings-nav-item');
      expect(await nav.filter({ hasText: 'Developer' }).count()).toBe(1);
      expect(await nav.filter({ hasText: 'Editor' }).count()).toBe(1);
      await page.locator('.settings-content h3', { hasText: /developer/i }).first().waitFor();
      expect(await page.locator('.settings-nav-item.active').innerText()).toContain('Developer');
      await nav.filter({ hasText: 'Editor' }).click();
      await page.locator('.settings-content h3', { hasText: /editor/i }).first().waitFor();
      expect(await page.locator('.settings-nav-item.active').innerText()).toContain('Editor');
      expect(errors).toEqual([]);
    } finally { await page.close(); }
  }, 30000);
}

type Box = { left: number; right: number; top: number; bottom: number; width: number; height: number; scrollWidth: number; clientWidth: number; text: string };
const boxes = (page: Page, selector: string) => page.locator(selector).evaluateAll(elements => elements
  .filter(element => (element as HTMLElement).offsetParent !== null)
  .map(element => { const r = element.getBoundingClientRect(), e = element as HTMLElement;
    return { left: r.left, right: r.right, top: r.top, bottom: r.bottom, width: r.width, height: r.height, scrollWidth: e.scrollWidth, clientWidth: e.clientWidth, text: (e.textContent || (e as HTMLInputElement).value || '').trim() }; })) as Promise<Box[]>;
const content = (page: Page) => page.locator('.settings-content').evaluate(element => { const r = element.getBoundingClientRect(); return { left: r.left, right: r.right }; });

for (const engine of ['chromium', 'webkit']) for (const width of [390, 1280]) {
  browserTest(`${engine} ${width}px: Tools headers own their columns without overlapping`, async () => {
    const { page, errors } = await openSettings(engine, width, 'tools');
    try {
      const header = await boxes(page, '.settings-toolset >> nth=0 >> .settings-tool-row-header > span');
      const row = await boxes(page, '.settings-toolset >> nth=0 >> .settings-tool-row:not(.settings-tool-row-header) >> nth=0 >> > *');
      expect(header.length).toBeGreaterThanOrEqual(4);
      for (let i = 1; i < header.length; i++) expect(header[i].left).toBeGreaterThanOrEqual(header[i - 1].right - 0.5);
      for (const cell of header) if (cell.text) expect(cell.scrollWidth).toBeLessThanOrEqual(cell.clientWidth + 1);
      // Column starts are shared by the header and the rows.
      for (let i = 0; i < Math.min(header.length, row.length); i++) {
        const [h, r] = [header[i], row[i]];
        expect(Math.abs(h.left - r.left) <= 1 || Math.abs(h.right - r.right) <= 1 || Math.abs((h.left + h.right) / 2 - (r.left + r.right) / 2) <= 1).toBe(true);
      }
      expect(errors).toEqual([]);
    } finally { await page.close(); }
  }, 30000);
}

for (const engine of ['chromium', 'webkit']) {
  browserTest(`${engine}: Models catalogue shows prices beside the detail panel without horizontal clipping`, async () => {
    const { page, errors } = await openSettings(engine, 1280, 'models');
    try {
      const list = (await boxes(page, '.model-catalogue-settings__list'))[0];
      expect(list.scrollWidth).toBeLessThanOrEqual(list.clientWidth + 1);
      for (const name of ['Input / 1M', 'Output / 1M']) {
        const header = (await boxes(page, `.model-catalogue-settings__columns > span:text-is("${name}")`))[0];
        expect(header).toBeTruthy();
        expect(header.right).toBeLessThanOrEqual(list.right + 1);
        expect(header.scrollWidth).toBeLessThanOrEqual(header.clientWidth + 1);
      }
      const row = (await boxes(page, '.model-catalogue-settings__row >> nth=0 >> .model-catalogue-settings__row-output-price'))[0];
      expect(row.right).toBeLessThanOrEqual(list.right + 1);
      expect(errors).toEqual([]);
    } finally { await page.close(); }
  }, 30000);

  browserTest(`${engine} 390px: Keychain headers, Environment add row and TOTP fields fit the phone layout`, async () => {
    for (const section of ['keychain', 'environment', 'authentication']) {
      const { page, errors } = await openSettings(engine, 390, section);
      try {
        const bounds = await content(page);
        if (section === 'keychain') {
          await page.locator('.settings-keychain-row').first().waitFor();
          for (const th of await boxes(page, '.settings-keychain-table th')) {
            expect(th.height).toBeLessThan(40);
            expect(th.scrollWidth).toBeLessThanOrEqual(th.clientWidth + 1);
          }
          expect((await boxes(page, '.settings-keychain-type-inline')).length).toBeGreaterThan(0);
        }
        if (section === 'environment') {
          const controls = await boxes(page, '.settings-env-add > *');
          expect(controls.length).toBe(3);
          for (const control of controls) { expect(control.left).toBeGreaterThanOrEqual(bounds.left - 1); expect(control.right).toBeLessThanOrEqual(bounds.right + 1); }
        }
        if (section === 'authentication') {
          const fields = await boxes(page, '.settings-totp-meta input');
          expect(fields.length).toBe(3);
          for (const field of fields) { expect(field.scrollWidth).toBeLessThanOrEqual(field.clientWidth + 1); expect(field.right).toBeLessThanOrEqual(bounds.right + 1); }
        }
        expect(errors).toEqual([]);
      } finally { await page.close(); }
    }
  }, 60000);
}

const ALL_SECTIONS = ['general', 'theme', 'sessions', 'recordings', 'compaction', 'keyboard', 'quick-actions', 'workspace', 'environment', 'keychain', 'providers', 'models', 'mcp', 'tools', 'authentication', 'scheduled-tasks', 'addons', 'editor', 'developer', 'fixture-a-portainer'];

for (const engine of ['chromium', 'webkit']) for (const width of [390, 1280]) {
  browserTest(`${engine} ${width}px: every Settings pane keeps text at 12px or larger and controls at a usable size`, async () => {
    const problems: string[] = [];
    for (const section of ALL_SECTIONS) {
      const { page, errors } = await openSettings(engine, width, section);
      try {
        const found = await page.evaluate(({ narrow }) => {
          const dialog = document.querySelector('.settings-dialog')!, out: string[] = [];
          const visible = (e: Element) => { const r = e.getBoundingClientRect(); return r.width > 0 && r.height > 0 && !e.closest('.sr-only'); };
          const walker = document.createTreeWalker(dialog, NodeFilter.SHOW_TEXT);
          while (walker.nextNode()) {
            const node = walker.currentNode, element = node.parentElement!;
            if (!node.textContent?.trim() || !visible(element)) continue;
            const size = parseFloat(getComputedStyle(element).fontSize);
            if (size < 12) out.push(`text ${size}px "${node.textContent.trim().slice(0, 24)}"`);
          }
          for (const element of dialog.querySelectorAll('button, select, summary, input:not([type=hidden]):not([type=range])')) {
            if (!visible(element)) continue;
            const r = element.getBoundingClientRect(), type = (element as HTMLInputElement).type;
            const min = type === 'checkbox' || type === 'radio' ? (narrow ? 18 : 12) : narrow ? 28 : 24;
            if (Math.round(r.height) < min) out.push(`${element.tagName.toLowerCase()}[${type || ''}].${element.className} ${Math.round(r.height)}px < ${min}`);
          }
          return out;
        }, { narrow: width < 600 });
        problems.push(...found.map(problem => `${section}: ${problem}`), ...errors.map(error => `${section}: pageerror ${error}`));
      } finally { await page.close(); }
    }
    expect(problems).toEqual([]);
  }, 180000);
}

for (const engine of ['chromium', 'webkit']) for (const width of [1280, 390]) {
  browserTest(`${engine} ${width}px: fields stay within the Sessions search height, buttons are smaller and checkboxes lead their text`, async () => {
    const problems: string[] = [];
    for (const section of ALL_SECTIONS) {
      const { page, errors } = await openSettings(engine, width, section);
      try {
        const found = await page.evaluate(() => {
          // Reference: the sidebar's "Search sessions" field, rendered with the app stylesheet.
          const probe = document.createElement('div');
          probe.className = 'sessions-sidebar-search';
          probe.innerHTML = '<input type="search" placeholder="Search sessions">';
          document.body.append(probe);
          const reference = probe.querySelector('input')!.getBoundingClientRect().height;
          probe.remove();
          const content = document.querySelector('.settings-content')!, out: string[] = [];
          const visible = (e: Element) => { const r = e.getBoundingClientRect(); return r.width > 0 && r.height > 0; };
          const name = (e: Element) => `${e.tagName.toLowerCase()}.${(e as HTMLElement).className || (e as HTMLInputElement).placeholder || ''}`.slice(0, 60);
          for (const field of content.querySelectorAll('input:not([type]), input[type="text"], input[type="search"], input[type="number"], input[type="password"], input[type="url"], input[type="email"], select')) {
            if (!visible(field)) continue;
            const height = field.getBoundingClientRect().height;
            if (height > reference + 0.5) out.push(`field ${name(field)} ${height.toFixed(1)}px > ${reference.toFixed(1)}px`);
          }
          // Number steppers and avatar pickers sit flush with their field.
          for (const control of content.querySelectorAll('.settings-number-step-btn, .settings-avatar-inline')) {
            if (!visible(control)) continue;
            const height = control.getBoundingClientRect().height;
            if (height > reference + 0.5) out.push(`field control ${name(control)} ${height.toFixed(1)}px > ${reference.toFixed(1)}px`);
          }
          // List/card rows that happen to be buttons are not action buttons.
          for (const button of content.querySelectorAll('button:not(.mcp-server-card):not(.settings-task-row):not([role="tab"]):not([role="switch"]):not(.settings-number-step-btn):not(.settings-avatar-inline)')) {
            if (!visible(button)) continue;
            const height = button.getBoundingClientRect().height, lineHeight = parseFloat(getComputedStyle(button).lineHeight) || 16;
            const range = document.createRange(); range.selectNodeContents(button);
            const lines = new Set([...range.getClientRects()].filter(r => r.width > 0).map(r => Math.round(r.top / lineHeight))).size;
            if (lines <= 1 && height > reference - 3) out.push(`button ${name(button)} "${(button.textContent || '').trim().slice(0, 20)}" ${height.toFixed(1)}px > ${(reference - 3).toFixed(1)}px`);
          }
          for (const box of content.querySelectorAll('input[type="checkbox"]')) {
            if (!visible(box)) continue;
            const label = (box as HTMLInputElement).labels?.[0];
            if (!label) continue;
            const text = [...label.childNodes].filter(node => node !== box && !node.contains?.(box) && (node.textContent || '').trim());
            if (!text.length) continue;
            const range = document.createRange(); range.setStartBefore(text[0]); range.setEndAfter(text[text.length - 1]);
            const textBox = range.getClientRects()[0], boxRect = box.getBoundingClientRect();
            if (boxRect.right > textBox.left + 1 || boxRect.bottom < textBox.top || boxRect.top > textBox.bottom) out.push(`checkbox after its text "${label.textContent!.trim().slice(0, 30)}"`);
          }
          return out;
        });
        problems.push(...found.map(problem => `${section}: ${problem}`), ...errors.map(error => `${section}: pageerror ${error}`));
      } finally { await page.close(); }
    }
    expect(problems).toEqual([]);
  }, 180000);
}

for (const engine of ['chromium', 'webkit']) {
  browserTest(`${engine}: phone header names the open pane; empty Environment reads naturally; Authentication uses section headings`, async () => {
    const phone = await openSettings(engine, 390, 'keychain');
    try {
      expect(await phone.page.locator('.settings-dialog-title').innerText()).toBe('Keychain');
      await phone.page.locator('.settings-nav-item').nth(1).click();
      await phone.page.waitForFunction(() => document.querySelector('.settings-dialog-title')?.textContent === 'Appearance');
      expect(phone.errors).toEqual([]);
    } finally { await phone.page.close(); }
    const desktop = await openSettings(engine, 1280, 'environment');
    try {
      expect(await desktop.page.locator('.settings-dialog-title').innerText()).toBe('Settings');
      await desktop.page.getByText('No environment variables to show.', { exact: true }).waitFor();
      expect(await desktop.page.getByText('match ""').count()).toBe(0);
      await desktop.page.locator('.settings-header-filter').fill('MISSING');
      await desktop.page.getByText('No environment variables match "MISSING".').waitFor();
      await desktop.page.locator('.settings-nav-item', { hasText: 'Authentication' }).click();
      await desktop.page.locator('.settings-content h3', { hasText: 'Authentication' }).waitFor();
      expect(await desktop.page.locator('.settings-content h2').count()).toBe(0);
      expect(desktop.errors).toEqual([]);
    } finally { await desktop.page.close(); }
  }, 60000);
}

for (const engine of ['chromium', 'webkit']) {
  browserTest(`${engine}: navigation groups core panes, names every item and marks the open pane`, async () => {
    for (const width of [390, 1280]) {
      const { page, errors } = await openSettings(engine, width, 'editor');
      try {
        const nav = await page.locator('.settings-nav').evaluate(element => [...element.children].map(child => child.classList.contains('settings-nav-separator')
          ? '|' : `${child.getAttribute('aria-label')}${child.getAttribute('aria-current') === 'page' ? '*' : ''}`));
        const separator = nav.indexOf('|');
        expect(separator).toBeGreaterThan(0);
        expect(nav.slice(0, separator)).toEqual(expect.arrayContaining(['Editor*', 'Developer']));
        expect(nav.slice(separator + 1)).not.toContain('Editor');
        expect(nav.filter(name => name !== '|').every(name => name && name !== 'null')).toBe(true);
        expect(nav.filter(name => name.endsWith('*'))).toEqual(['Editor*']);
        // Core panes keep core control styling rather than the add-on button contract.
        expect(await page.locator('.settings-content').getAttribute('class')).not.toContain('settings-addon-pane');
        expect(errors).toEqual([]);
      } finally { await page.close(); }
    }
  }, 60000);

  browserTest(`${engine} 390px: add-on card actions sit beside the title without covering text or the core ribbon`, async () => {
    const { page, errors } = await openSettings(engine, 390, 'addons');
    try {
      const cards = await page.locator('.settings-addon-card').evaluateAll(cards => cards.map(card => {
        const box = (selector: string) => { const e = card.querySelector(selector); if (!e) return null; const r = e.getBoundingClientRect(); return { left: r.left, right: r.right, top: r.top, bottom: r.bottom }; };
        return { actions: box('.settings-addon-actions'), body: box('.settings-addon-card-body'), ribbon: box('.settings-addon-core-bookmark'), card: card.getBoundingClientRect().toJSON() };
      }));
      expect(cards.length).toBeGreaterThan(1);
      const inactive = page.locator('.settings-addon-card', { hasText: 'observability' });
      expect(await inactive.getByText('The installed add-on is inactive', { exact: false }).isVisible()).toBe(true);
      expect(await inactive.getByRole('button', { name: 'Remove', exact: true }).isEnabled()).toBe(true);
      expect(await inactive.getByRole('button').allTextContents()).toEqual(['Remove']);
      expect(await page.locator('.settings-addon-card', { hasText: 'portainer' }).getByRole('button', { name: 'Install', exact: true }).isEnabled()).toBe(true);
      const overlaps = (a: any, b: any) => Boolean(a && b) && a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;
      for (const card of cards) {
        expect(overlaps(card.actions, card.body)).toBe(false);
        expect(overlaps(card.actions, card.ribbon)).toBe(false);
        expect(card.actions!.right).toBeLessThanOrEqual(card.card!.right + 1);
      }
      expect(errors).toEqual([]);
    } finally { await page.close(); }
  }, 30000);

  browserTest(`${engine}: avatar pickers are labelled keyboard buttons sharing a row with their name field`, async () => {
    for (const width of [390, 1280]) {
      const { page, errors } = await openSettings(engine, width, 'general');
      try {
        const avatars = page.locator('button.settings-avatar-inline');
        expect(await avatars.count()).toBe(2);
        expect(await avatars.first().getAttribute('aria-label')).toMatch(/: User$/);
        await avatars.first().focus();
        expect(await page.evaluate(() => document.activeElement?.classList.contains('settings-avatar-inline'))).toBe(true);
        const rows = await page.locator('.settings-identity-field').evaluateAll(fields => fields.map(field => {
          const [a, b] = [field.querySelector('button')!.getBoundingClientRect(), field.querySelector('input[type=text]')!.getBoundingClientRect()];
          return { sameRow: Math.abs((a.top + a.bottom) / 2 - (b.top + b.bottom) / 2) <= 2, heightDiff: Math.abs(a.height - b.height) };
        }));
        expect(rows.every(row => row.sameRow)).toBe(true);
        if (width < 600) expect(rows.every(row => row.heightDiff <= 2)).toBe(true);
        expect(errors).toEqual([]);
      } finally { await page.close(); }
    }
  }, 60000);

  browserTest(`${engine}: block errors share one alert style; empty Quick Actions lists read naturally`, async () => {
    const { page, errors } = await openSettings(engine, 1280, 'authentication');
    try {
      const alert = page.locator('.passkey-settings__notice--error');
      await alert.waitFor();
      const style = await alert.evaluate(element => { const s = getComputedStyle(element); return { left: s.borderLeftWidth, color: s.color, text: getComputedStyle(document.querySelector('.settings-dialog')!).color, fontSize: s.fontSize }; });
      expect(style.left).toBe('3px');
      expect(style.fontSize).toBe('13px');
      await page.locator('.settings-nav-item', { hasText: 'Quick Actions' }).click();
      await page.getByText('No slash commands are available.', { exact: true }).waitFor();
      // Pane actions form a left-aligned toolbar; the primary keeps its accent styling.
      const toolbar = await page.locator('.settings-actions > button').evaluateAll(buttons => buttons.map(button => {
        const r = button.getBoundingClientRect(); return { top: Math.round(r.top), background: getComputedStyle(button).backgroundColor };
      }));
      expect(toolbar).toHaveLength(2);
      expect(toolbar[0].top).toBe(toolbar[1].top);
      expect(toolbar[0].background).not.toBe(toolbar[1].background);
      expect(errors).toEqual([]);
    } finally { await page.close(); }
  }, 30000);
}

for (const engine of ['chromium', 'webkit']) {
  browserTest(`${engine}: form panes share the dense label/control/help grid and name every control`, async () => {
    const panes: Record<string, number> = { sessions: 2, workspace: 7, editor: 5, developer: 1, compaction: 9 };
    for (const width of [390, 1280]) for (const [section, rows] of Object.entries(panes)) {
      const { page, errors } = await openSettings(engine, width, section);
      try {
        const found = await page.evaluate(() => {
          const content = document.querySelector('.settings-content')!;
          const dense = [...content.querySelectorAll('.settings-dense-row')] as HTMLElement[];
          const plain = [...content.querySelectorAll('.settings-row:not(.settings-dense-row)')].filter(row => row.closest('.settings-section') && !row.closest('.workspace-indexing, .settings-identity-field'));
          const columns = new Set(dense.filter(row => !row.classList.contains('settings-dense-row-checkbox')).map(row => Math.round(row.children[1].getBoundingClientRect().left)));
          const unnamed = [...content.querySelectorAll('.settings-dense-row :is(input, select, textarea)')]
            .filter(control => !(control as HTMLInputElement).labels?.length && !control.getAttribute('aria-label'))
            .map(control => control.outerHTML.slice(0, 80));
          return { dense: dense.length, plain: plain.length, columns: columns.size, unnamed, overflow: content.scrollWidth - content.clientWidth };
        });
        expect(found.dense).toBeGreaterThanOrEqual(rows);
        expect(found.columns).toBeLessThanOrEqual(1); // every control starts in the same column (or stacks on phones); checkbox rows lead with the box
        expect(found.unnamed).toEqual([]);
        expect(found.overflow).toBeLessThanOrEqual(1);
        expect(errors).toEqual([]);
      } finally { await page.close(); }
    }
  }, 120000);
}

for (const engine of ['chromium', 'webkit']) {
  browserTest(`${engine} 390px: Keychain actions share a row and notes stack`, async () => {
    const { page, errors } = await openSettings(engine, 390, 'keychain');
    try {
      await page.locator('.settings-keychain-row').first().waitFor();
      const layout = await page.evaluate(() => {
        const group = document.querySelector('.settings-keychain-action-group')!;
        const tops = [...group.children].map(child => Math.round(child.getBoundingClientRect().top));
        const notes = [...document.querySelector('.settings-keychain-notes')!.children].map(child => child.getBoundingClientRect());
        const content = document.querySelector('.settings-content')!;
        return { tops, stacked: notes.every((box, i) => i === 0 || box.top >= notes[i - 1].bottom - 1), overflow: content.scrollWidth - content.clientWidth };
      });
      expect(new Set(layout.tops).size).toBe(1);
      expect(layout.stacked).toBe(true);
      expect(layout.overflow).toBeLessThanOrEqual(1);
      expect(errors).toEqual([]);
    } finally { await page.close(); }
  }, 30000);

  browserTest(`${engine}: badges, tags and placeholders stay meaningful`, async () => {
    const check = async (section: string, width: number, fn: (page: Page) => Promise<void>) => {
      const { page, errors } = await openSettings(engine, width, section);
      try { await fn(page); expect(errors).toEqual([]); } finally { await page.close(); }
    };
    await check('providers', 1280, async page => {
      // A configured provider shows its active auth type once, not again as a capability.
      expect(await page.locator('.settings-provider-card.configured .settings-provider-card-meta .settings-tag').count()).toBe(0);
      expect(await page.locator('.settings-provider-card:not(.configured) .settings-provider-card-meta .settings-tag').count()).toBeGreaterThan(0);
    });
    await check('addons', 1280, async page => {
      expect(await page.locator('.settings-addon-card .settings-tag-type').count()).toBe(0); // all fixture items are plain extensions
    });
    await check('general', 1280, async page => {
      expect(await page.locator('.about-version a', { hasText: 'Unknown' }).count()).toBe(0);
      expect(await page.locator('.about-version-unknown').count()).toBe(3);
    });
    await check('models', 390, async page => {
      const overlap = await page.locator('.model-catalogue-settings__row').first().evaluate(row => {
        const pin = row.querySelector('.model-catalogue-settings__pin')!.getBoundingClientRect();
        const main = row.querySelector('.model-catalogue-settings__row-main')!.getBoundingClientRect();
        return pin.right - main.left;
      });
      expect(overlap).toBeLessThanOrEqual(0);
    });
    await check('editor', 390, async page => {
      const badge = await page.locator('.settings-local-only-hint').evaluate(element => parseFloat(getComputedStyle(element, '::before').height) || 0);
      expect(badge).toBeLessThan(24);
    });
  }, 90000);
}

for (const engine of ['chromium', 'webkit']) {
  browserTest(`${engine}: primary buttons take their colours from the theme accent and its contrast text`, async () => {
    const panes: Array<[string, string]> = [['providers', '.settings-addon-btn-install'], ['addons', '.settings-addon-btn-install'], ['keyboard', '.settings-addon-btn-install'], ['quick-actions', '.settings-addon-btn-install'], ['mcp', '.settings-btn.primary']];
    const results: unknown[] = [];
    for (const scheme of ['light', 'dark'] as const) for (const [section, selector] of panes) {
      const { page, errors } = await openSettings(engine, 1280, section, scheme);
      try {
        // A light accent needs dark text: the theme supplies both.
        await page.addStyleTag({ content: '*, *::before, *::after { transition: none !important; }' });
        await page.evaluate(() => {
          document.documentElement.style.setProperty('--accent-color', 'rgb(245, 217, 10)');
          document.documentElement.style.setProperty('--accent-contrast-text', 'rgb(17, 17, 17)');
        });
        const button = page.locator(selector).first();
        await button.waitFor();
        const style = await button.evaluate(element => { const s = getComputedStyle(element); return { background: s.backgroundColor, color: s.color }; });
        results.push({ section, scheme, ...style, errors });
      } finally { await page.close(); }
    }
    expect(results).toEqual(results.map((result: any) => ({ section: result.section, scheme: result.scheme, background: 'rgb(245, 217, 10)', color: 'rgb(17, 17, 17)', errors: [] })));
  }, 120000);
}

for (const engine of ['chromium', 'webkit']) {
  browserTest(`${engine}: phones do not repeat the pane name under the header`, async () => {
    const repeated = ['providers', 'environment', 'keyboard', 'editor', 'developer', 'mcp', 'authentication'];
    for (const section of [...repeated, 'general']) {
      const { page, errors } = await openSettings(engine, 390, section);
      try {
        const title = (await page.locator('.settings-dialog-title').innerText()).trim();
        const first = page.locator('.settings-content h3').first();
        await first.waitFor({ state: 'attached' });
        const state = await first.evaluate((h) => ({ text: h.textContent!.trim(), height: h.getBoundingClientRect().height, repeat: h.classList.contains('settings-pane-title-repeat') }));
        if (repeated.includes(section)) {
          expect({ section, title, ...state }).toEqual({ section, title: state.text, text: title, height: 1, repeat: true });
          // Still part of the accessibility tree.
          expect(await page.getByRole('heading', { name: title, exact: true }).count()).toBeGreaterThan(0);
        } else {
          expect(state.repeat).toBe(false);
          expect(state.height).toBeGreaterThan(10);
        }
        expect(errors).toEqual([]);
      } finally { await page.close(); }
    }
    const desktop = await openSettings(engine, 1280, 'providers');
    try {
      expect(await desktop.page.locator('.settings-pane-title-repeat').count()).toBe(0);
    } finally { await desktop.page.close(); }
  }, 120000);
}

for (const engine of ['chromium', 'webkit']) {
  browserTest(`${engine}: Appearance lists theme modes and palettes from settings data`, async () => {
    for (const width of [390, 1280]) {
      const { page, errors } = await openSettings(engine, width, 'theme');
      try {
        const rows = await page.locator('.settings-theme-table tbody tr').evaluateAll(rows => rows.map(row => ({
          label: row.querySelector('strong')?.textContent,
          mode: row.querySelector('.settings-theme-mode-cell')?.textContent?.trim(),
          swatches: [...row.querySelectorAll('.settings-theme-palette > span')].map(span => getComputedStyle(span).backgroundColor),
          inside: (() => { const p = row.querySelector('.settings-theme-palette')!.getBoundingClientRect(), c = row.closest('.settings-content')!.getBoundingClientRect(); return p.left >= c.left && p.right <= c.right; })(),
        })));
        expect(rows.map(row => [row.label, row.mode])).toEqual([['Solarized', 'auto'], ['Tokyo Night', 'dark'], ['Paper', 'light']]);
        for (const row of rows) { expect(row.swatches).toHaveLength(8); expect(new Set(row.swatches).size).toBeGreaterThan(4); expect(row.inside).toBe(true); }
        const tint = await page.locator('.settings-tint-picker input[type="color"]').boundingBox();
        expect(Math.abs(tint!.width - tint!.height)).toBeLessThanOrEqual(1); // a square swatch, not a stretched bar
        expect(errors).toEqual([]);
      } finally { await page.close(); }
    }
  }, 60000);
}

for (const engine of ['chromium', 'webkit']) {
  browserTest(`${engine}: add-on kit headings, checkbox rows, badges and callouts follow the theme`, async () => {
    for (const width of [390, 1280]) {
      const { page, errors } = await openSettings(engine, width, 'fixture-a-portainer');
      try {
        await page.addStyleTag({ content: '*, *::before, *::after { transition: none !important; }' });
        await page.evaluate(() => {
          const root = document.documentElement.style;
          root.setProperty('--success-color', 'rgb(1, 120, 60)');
          root.setProperty('--warning-color', 'rgb(180, 100, 0)');
        });
        const style = await page.evaluate(() => {
          const read = (selector: string) => { const e = document.querySelector(selector)!; const s = getComputedStyle(e); return { color: s.color, size: parseFloat(s.fontSize), border: s.borderLeftColor, height: e.getBoundingClientRect().height }; };
          return { heading: read('.settings-addon-heading'), check: read('.settings-addon-check'), badge: read('.settings-addon-badge'), callout: read('.settings-addon-callout') };
        });
        expect(style.badge.color).toBe('rgb(1, 120, 60)');
        // The callout edge mixes the warning tone with transparency; compare its RGB channels.
        const rgb = (value: string) => { const srgb = /color\(srgb ([\d.]+) ([\d.]+) ([\d.]+)/.exec(value); return srgb ? srgb.slice(1, 4).map(n => Math.round(Number(n) * 255)) : (value.match(/\d+/g) ?? []).slice(0, 3).map(Number); };
        expect(rgb(style.callout.border)).toEqual([180, 100, 0]);
        for (const part of Object.values(style)) expect(part.size).toBeGreaterThanOrEqual(12);
        expect(style.heading.size).toBeGreaterThan(style.check.size);
        expect(errors).toEqual([]);
      } finally { await page.close(); }
    }
  }, 60000);
}

for (const engine of ['chromium', 'webkit']) {
  browserTest(`${engine}: add-on control and label sizes ignore a compact add-on root font`, async () => {
    const { page, errors } = await openSettings(engine, 1280, 'fixture-a-portainer');
    try {
      // Restic and Remote Peer set a 13px root; host-owned controls must still match core fields.
      const sizes = await page.evaluate(() => {
        const pane = document.querySelector('.settings-content.settings-addon-pane')!;
        const root = document.createElement('div');
        root.style.fontSize = '13px';
        root.innerHTML = '<label class="settings-addon-field"><span class="settings-addon-label">Probe</span><input class="settings-addon-control" type="text"><span class="settings-addon-help">Help</span></label>';
        pane.append(root);
        const size = (selector: string) => getComputedStyle(root.querySelector(selector)!).fontSize;
        return { control: size('.settings-addon-control'), label: size('.settings-addon-label'), help: size('.settings-addon-help'), pane: getComputedStyle(pane).fontSize };
      });
      // Classic fields are 0.88em of the Settings content, whatever the add-on root uses.
      const expected = parseFloat(sizes.pane) * 0.88;
      expect(Math.abs(parseFloat(sizes.control) - expected)).toBeLessThan(0.05);
      expect(Math.abs(parseFloat(sizes.label) - expected)).toBeLessThan(0.05);
      expect(parseFloat(sizes.help)).toBeGreaterThanOrEqual(12);
      expect(errors).toEqual([]);
    } finally { await page.close(); }
  }, 30000);
}

for (const engine of ['chromium', 'webkit']) {
  browserTest(`${engine}: add-on kit sections, help paragraphs and checkbox rows keep vertical rhythm`, async () => {
    const { page, errors } = await openSettings(engine, 390, 'fixture-a-portainer');
    try {
      const box = await page.evaluate(() => {
        const pane = document.querySelector('.settings-content.settings-addon-pane')!;
        const root = document.createElement('div');
        // Code Review lays its pane out as a flex column, where an auto margin pushes a row aside.
        root.style.cssText = 'display:flex;flex-direction:column';
        root.innerHTML = '<style></style><h4 class="settings-addon-heading">First</h4><p class="settings-addon-help">Help</p>'
          + '<label class="settings-addon-check"><input type="checkbox"> One</label><label class="settings-addon-check"><input type="checkbox"> Two</label>'
          + '<h4 class="settings-addon-heading">Second</h4><div class="settings-addon-actions"><button type="button">Refresh</button></div><p class="settings-addon-help">After</p>';
        pane.replaceChildren(root);
        const [first, second] = [...root.querySelectorAll('h4')];
        const help = root.querySelector('p')!;
        const [one, two] = [...root.querySelectorAll('label')].map(element => element.getBoundingClientRect());
        return {
          firstTop: parseFloat(getComputedStyle(first).marginTop),
          secondTop: parseFloat(getComputedStyle(second).marginTop),
          helpGap: one.top - help.getBoundingClientRect().bottom,
          stacked: two.top >= one.bottom,
          sectionGap: second.getBoundingClientRect().top - two.bottom,
          // The Add-ons catalogue card pushes its own actions right; pane action rows start at the left edge.
          actionsInset: root.querySelector('.settings-addon-actions button')!.getBoundingClientRect().left - root.getBoundingClientRect().left,
          actionsGap: root.querySelectorAll('p')[1].getBoundingClientRect().top - root.querySelector('.settings-addon-actions')!.getBoundingClientRect().bottom,
        };
      });
      expect(box.firstTop).toBe(0);
      expect(box.secondTop).toBeGreaterThanOrEqual(16);
      expect(box.helpGap).toBeGreaterThanOrEqual(8);
      expect(box.stacked).toBe(true);
      expect(box.sectionGap).toBeGreaterThanOrEqual(24);
      expect(box.actionsInset).toBeLessThanOrEqual(1);
      expect(box.actionsGap).toBeGreaterThanOrEqual(8);
      expect(errors).toEqual([]);
    } finally { await page.close(); }
  }, 30000);
}
