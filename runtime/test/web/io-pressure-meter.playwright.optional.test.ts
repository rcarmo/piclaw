import { afterAll, beforeAll, expect, test } from 'bun:test';
import { join } from 'node:path';
import { chromium, webkit, type Browser, type Page } from 'playwright';
import { parseLinuxIoPressure, SystemMetricsSampler, type readWorkspaceStorage } from '../../src/channels/web/agent/system-metrics.js';

const browserTest = process.env.PICLAW_RUN_OPTIONAL_BROWSER_TESTS === '1' ? test : test.skip;
const browsers: Record<string, Browser> = {};
let server: ReturnType<typeof Bun.serve>;
let pressureText: string | null;
let sampler: SystemMetricsSampler;
let storage: ReturnType<typeof readWorkspaceStorage>;
const psi = (some: number, full: number) => `some avg10=${some} avg60=0.00 avg300=0.00 total=123\nfull avg10=${full} avg60=0.00 avg300=0.00 total=45\n`;

beforeAll(async () => {
  if (process.env.PICLAW_RUN_OPTIONAL_BROWSER_TESTS !== '1') return;
  const built = await Bun.build({ entrypoints: [join(import.meta.dir, 'fixtures/io-pressure-workbench.ts')], target: 'browser', format: 'esm' });
  if (!built.success) throw Error(String(built.logs));
  const script = await built.outputs[0].text();
  server = Bun.serve({ hostname: '127.0.0.1', port: 0, fetch(req) {
    const url = new URL(req.url);
    if (url.pathname === '/fixture.js') return new Response(script, { headers: { 'content-type': 'text/javascript' } });
    if (url.pathname.startsWith('/static/')) return new Response(Bun.file(join(import.meta.dir, '../../web', url.pathname)));
    if (url.pathname === '/agent/system-metrics') return Response.json(sampler.readSnapshot(null, [], false));
    if (url.pathname === '/agent/subscription-allowances') return Response.json({ accounts: [] });
    if (url.pathname === '/') return new Response('<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1"><link rel="stylesheet" href="/static/classic/dist/app.bundle.css"><style>html,body,#app{height:100%;margin:0}</style><div id="app"></div><script type="module" src="/fixture.js"></script>', { headers: { 'content-type': 'text/html' } });
    return Response.json({});
  } });
  browsers.chromium = await chromium.launch();
  browsers.webkit = await webkit.launch();
}, 30000);
afterAll(async () => { for (const browser of Object.values(browsers)) await browser.close(); server?.stop(true); });

async function open(engine: string, width: number, theme = 'light', zero = false) {
  storage = null;
  sampler = new SystemMetricsSampler(30, 2000, () => null,
    () => pressureText === null ? null : parseLinuxIoPressure(pressureText), () => storage);
  for (const [some, full] of zero ? [[0, 0]] : [[10, 2], [40, 12], [25, 8]]) {
    pressureText = psi(some, full);
    sampler.readSnapshot(null, [], false);
  }
  const page = await browsers[engine].newPage({ viewport: { width, height: 900 }, hasTouch: width < 1024 });
  const errors: string[] = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.route('**/*', route => new URL(route.request().url()).origin === server.url.origin ? route.continue() : route.abort());
  await page.goto(server.url + '?usage&running=1');
  await page.waitForSelector('.io-pressure');
  await setTheme(page, theme);
  return { page, errors };
}

async function setTheme(page: Page, theme: string) {
  await page.evaluate(theme => (window as any).setThemeModePreference(theme), theme);
  await page.waitForFunction(theme => document.documentElement.dataset.theme === theme, theme);
  // Wait for the footer ResizeObserver rather than assuming it ran within a fixed delay.
  await page.waitForFunction(() => {
    const shell = document.querySelector('.app-shell')?.getBoundingClientRect();
    const bar = document.querySelector('.workbench-statusbar')?.getBoundingClientRect();
    return shell && bar && Math.abs(shell.bottom - bar.top) <= 1;
  });
}

async function expectChart(page: Page, value = '25%') {
  const row = page.locator('.io-pressure:visible');
  expect(await row.count()).toBe(1);
  expect(await row.locator('.system-meters-value').innerText()).toBe(value);
  expect(await row.getAttribute('title')).toContain('Linux PSI, 10s average');
  expect(await row.locator('.io-pressure-some').getAttribute('d')).toContain(' L ');
  expect(await row.locator('.io-pressure-full').getAttribute('d')).not.toContain('NaN');
  const geometry = await row.evaluate(element => {
    const r = element.getBoundingClientRect();
    const full = getComputedStyle(element.querySelector('.io-pressure-full')!);
    const some = getComputedStyle(element.querySelector('.io-pressure-some')!);
    return { left: r.left, right: r.right, bottom: r.bottom, width: r.width, height: r.height,
      stroke: some.stroke, fullStroke: full.stroke, dash: full.strokeDasharray,
      chart: getComputedStyle(element).getPropertyValue('--meter-color').trim(), overflow: document.documentElement.scrollWidth - innerWidth };
  });
  expect(geometry.left).toBeGreaterThanOrEqual(0);
  expect(geometry.right).toBeLessThanOrEqual(page.viewportSize()!.width + 1);
  expect(geometry.bottom).toBeLessThanOrEqual(900);
  expect(geometry.width).toBeGreaterThan(50); // compact footer row: label, 24px chart and value
  expect(geometry.height).toBeGreaterThan(9);
  expect(geometry.chart).toBeTruthy();
  expect(geometry.stroke).not.toBe('none');
  expect(geometry.fullStroke).not.toBe('none');
  expect(geometry.fullStroke).not.toBe(geometry.stroke);
  expect(geometry.dash).not.toBe('none');
  expect(geometry.overflow).toBeLessThanOrEqual(1);
}

for (const engine of ['chromium', 'webkit']) {
  for (const width of [320, 820, 1440]) browserTest(`${engine}: I/O PSI chart fits sidebar/footer at ${width}px in both themes`, async () => {
    const { page, errors } = await open(engine, width);
    try {
      await expectChart(page);
      if (width === 1440) {
        expect(await page.locator('.workbench-sidebar-footer .io-pressure').count()).toBe(1);
        await page.locator('.workbench-activity-button[aria-label="Sessions"]').click();
        await page.waitForSelector('.workbench-statusbar .io-pressure');
      }
      for (const theme of ['light', 'dark']) {
        await setTheme(page, theme);
        await expectChart(page);
        if (process.env.PICLAW_TEST_SCREENSHOT_DIR) await page.screenshot({ path: join(process.env.PICLAW_TEST_SCREENSHOT_DIR, `io-${engine}-${width}-${theme}.png`) });
      }
      expect(errors).toEqual([]);
    } finally { await page.close(); }
  });

  browserTest(`${engine}: zero remains visible; unavailable pressure disappears instead of becoming zero`, async () => {
    const { page, errors } = await open(engine, 390, 'dark', true);
    try {
      await expectChart(page, '0%');
      pressureText = 'some avg10=0.04 avg60=0.00 avg300=0.00 total=10\n';
      await page.waitForFunction(() => document.querySelector('.io-pressure .system-meters-value')?.textContent === '0.04%');
      expect(await page.locator('.io-pressure-some').count()).toBe(1);
      expect(await page.locator('.io-pressure-full').count()).toBe(0);
      pressureText = null;
      await page.waitForFunction(() => !document.querySelector('.io-pressure'));
      expect(await page.locator('.system-meters-compact-system').innerText()).toContain('CPU');
      expect(errors).toEqual([]);
    } finally { await page.close(); }
  });
}

for (const engine of ['chromium', 'webkit']) browserTest(`${engine}: workspace storage follows sidebar, footer and compact layout and distinguishes zero from missing`, async () => {
  const { page, errors } = await open(engine, 1440);
  try {
    storage = { availableBytes: 7.5 * 1024 ** 3, totalBytes: 80 * 1024 ** 3 };
    const sidebar = page.locator('.workbench-sidebar-footer .workspace-storage');
    await sidebar.waitFor();
    expect(await sidebar.locator('.system-meters-value').innerText()).toBe('7.5G');
    expect(await sidebar.getAttribute('title')).toContain('Workspace storage: 7.5G free of 80G');
    expect(await sidebar.locator('path').evaluate(path => getComputedStyle(path).stroke)).not.toBe('none');
    await page.locator('.workbench-activity-button[aria-label="Sessions"]').click();
    const footer = page.locator('.workbench-statusbar .workspace-storage');
    await footer.waitFor({ timeout: 5000 });
    expect(await footer.getAttribute('aria-label')).toContain('Workspace storage: 7.5G free of 80G');
    await page.setViewportSize({ width: 390, height: 900 });
    const compact = page.locator('.system-meters-compact-system');
    await compact.waitFor();
    expect(await compact.innerText()).toContain('Free 7.5G');
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(391);
    storage.availableBytes = 0;
    await page.waitForFunction(() => document.querySelector('.system-meters-compact-system')?.textContent?.includes('Free 0B'));
    storage = null;
    await page.waitForFunction(() => !document.querySelector('.system-meters-compact-system')?.textContent?.includes('Free'));
    expect(await compact.innerText()).toContain('CPU');
    expect(errors).toEqual([]);
  } finally { await page.close(); }
}, 20000);

for (const engine of ['chromium', 'webkit']) for (const width of [1440, 820]) {
  browserTest(`${engine} ${width}px: footer meters pack label, chart and value tightly`, async () => {
    const { page, errors } = await open(engine, width, 'dark');
    try {
      if (width === 1440) {
        await page.locator('.workbench-activity-button[aria-label="Sessions"]').click();
        await page.waitForSelector('.workbench-statusbar .io-pressure');
      }
      const layout = await page.evaluate(() => {
        const rows = [...document.querySelectorAll('.workbench-statusbar .system-meters-hud-statusbar :is(.system-meters-row, .io-pressure)')] as HTMLElement[];
        const textBox = (element: Element) => { const range = document.createRange(); range.selectNodeContents(element); return range.getBoundingClientRect(); };
        return rows.map(row => {
          const label = textBox(row.querySelector('.system-meters-label')!), spark = row.querySelector('.system-meters-spark')!.getBoundingClientRect(), value = textBox(row.querySelector('.system-meters-value')!);
          return { name: row.querySelector('.system-meters-label')!.textContent, labelGap: spark.left - label.right, valueGap: value.left - spark.right, spark: spark.width, left: row.getBoundingClientRect().left, right: value.right, top: Math.round(row.getBoundingClientRect().top) };
        });
      });
      expect(layout.length).toBeGreaterThanOrEqual(4);
      for (const row of layout) {
        expect(row.labelGap).toBeLessThanOrEqual(4.5);
        expect(row.valueGap).toBeLessThanOrEqual(4.5);
        expect(row.spark).toBeLessThanOrEqual(28);
      }
      // Neighbouring meters on the same line keep one small gap between them.
      for (let i = 1; i < layout.length; i++) if (layout[i].top === layout[i - 1].top) expect(layout[i].left - layout[i - 1].right).toBeLessThanOrEqual(10);
      expect(errors).toEqual([]);
    } finally { await page.close(); }
  });
}
