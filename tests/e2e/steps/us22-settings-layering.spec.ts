import { Page } from '@playwright/test';
import { test, expect } from '../support/world';
import { sel } from '../support/selectors';

// US-22: Settings Workbench Layering
//
// In the current Classic native workbench, Settings is deliberately a regular
// editor tab, not the legacy floating settings dialog. The tab uses the same
// Settings content with variant="tab" and therefore has no close button,
// backdrop, or Escape-to-close handler. Actual transient overlays (for example
// About) still use the fixed .settings-dialog-backdrop and must layer above the
// entire workbench, including the Settings tab.

async function openExplorer(page: Page) {
  const explorer = page.locator(sel.workspaceExplorer).first();
  if (await explorer.isVisible().catch(() => false)) return explorer;

  const explorerTab = page.getByRole('tab', { name: 'Explorer', exact: true }).first();
  if (await explorerTab.isVisible().catch(() => false)) {
    await explorerTab.click();
  } else {
    await page.locator(sel.hamburgerMenu).click();
    const menuExplorer = page.getByRole('menuitemcheckbox', { name: /^Explorer\b/ }).first();
    await expect(menuExplorer).toBeVisible();
    await menuExplorer.click();
  }

  await expect(explorer).toBeVisible({ timeout: 5000 });
  return explorer;
}

async function openSettingsTab(page: Page) {
  await page.locator('.workbench-activity-settings').click();

  const settingsTab = page.locator(sel.editorTab, { hasText: 'Settings' }).first();
  const settings = page.locator('.settings-dialog.settings-tab').first();
  await expect(settingsTab).toBeVisible({ timeout: 5000 });
  await expect(settingsTab).toHaveClass(/active/);
  await expect(settings).toBeVisible({ timeout: 5000 });
  return { settingsTab, settings };
}

async function closeSettingsTab(page: Page) {
  const tab = page.locator(sel.editorTab, { hasText: 'Settings' }).first();
  await expect(tab).toBeVisible();
  await tab.locator('.tab-close').click();
  await expect(page.locator(sel.editorTab, { hasText: 'Settings' })).toHaveCount(0);
}

async function openAboutOverlay(page: Page) {
  await page.locator(sel.hamburgerMenu).click();
  const aboutItem = page.getByRole('menuitem', { name: 'About…', exact: true }).first();
  await expect(aboutItem).toBeVisible();
  await aboutItem.click();

  const backdrop = page.locator('.settings-dialog-backdrop').first();
  const dialog = page.locator('.settings-dialog.about-dialog').first();
  await expect(backdrop).toBeVisible();
  await expect(dialog).toBeVisible();
  return { backdrop, dialog };
}

test.describe('US-22: Settings Workbench Layering', () => {
  test('settings opens as a native work-area tab beside the explorer', async ({ authedPage: page }) => {
    await page.waitForSelector(sel.timeline);
    const explorer = await openExplorer(page);
    const { settings } = await openSettingsTab(page);

    await expect(explorer).toBeVisible();
    await expect(settings.locator('.settings-nav')).toBeVisible();
    await expect(page.locator('.settings-dialog-backdrop')).toHaveCount(0);
    await expect(page.locator('.workbench-activity-settings')).toBeVisible();
  });

  test('settings tab occupies the editor pane rather than covering the workspace', async ({ authedPage: page }) => {
    await page.waitForSelector(sel.timeline);
    await openExplorer(page);
    const { settings } = await openSettingsTab(page);

    const placement = await page.evaluate(() => {
      const dialog = document.querySelector('.settings-dialog.settings-tab');
      const pane = document.querySelector('.editor-pane-host');
      if (!(dialog instanceof HTMLElement) || !(pane instanceof HTMLElement)) return null;
      const dialogRect = dialog.getBoundingClientRect();
      const paneRect = pane.getBoundingClientRect();
      return {
        insideHost: Boolean(dialog.closest('.editor-pane-host')),
        width: dialogRect.width,
        paneWidth: paneRect.width,
        height: dialogRect.height,
        paneHeight: paneRect.height,
      };
    });

    expect(placement).toBeTruthy();
    expect(placement!.insideHost).toBe(true);
    expect(placement!.width).toBeGreaterThanOrEqual(placement!.paneWidth - 2);
    expect(placement!.height).toBeGreaterThanOrEqual(placement!.paneHeight - 2);
    await expect(settings).toBeVisible();
  });

  test('settings tab remains the top work-area surface without obscuring the explorer', async ({ authedPage: page }) => {
    await page.waitForSelector(sel.timeline);
    const explorer = await openExplorer(page);
    const { settings } = await openSettingsTab(page);

    const state = await page.evaluate(() => {
      const dialog = document.querySelector('.settings-dialog.settings-tab');
      const explorer = document.querySelector('.workspace-sidebar, .workspace-explorer');
      if (!(dialog instanceof HTMLElement) || !(explorer instanceof HTMLElement)) return null;
      const rect = dialog.getBoundingClientRect();
      const top = document.elementFromPoint(rect.x + rect.width / 2, rect.y + rect.height / 2);
      return {
        settingsOnTop: Boolean(top && (top === dialog || dialog.contains(top))),
        explorerVisible: getComputedStyle(explorer).visibility !== 'hidden' && explorer.getBoundingClientRect().width > 0,
      };
    });

    expect(state).toEqual({ settingsOnTop: true, explorerVisible: true });
    await expect(explorer.getByRole('treeitem', { name: 'AGENTS.md', exact: true })).toBeVisible();
    await expect(settings).toBeVisible();
  });

  test('Escape leaves the native settings tab open and its tab close control closes it', async ({ authedPage: page }) => {
    await page.waitForSelector(sel.timeline);
    await openSettingsTab(page);

    await page.keyboard.press('Escape');
    await expect(page.locator('.settings-dialog.settings-tab')).toBeVisible();
    await expect(page.locator('.settings-dialog-backdrop')).toHaveCount(0);

    await closeSettingsTab(page);
    await expect(page.locator('.settings-dialog.settings-tab')).toHaveCount(0);
  });

  test('closing settings restores workspace and editor interaction', async ({ authedPage: page }) => {
    await page.waitForSelector(sel.timeline);
    const explorer = await openExplorer(page);
    const file = explorer.getByRole('treeitem', { name: 'AGENTS.md', exact: true });
    await openSettingsTab(page);
    await closeSettingsTab(page);

    await expect(explorer).toBeVisible();
    await expect(file).toBeVisible();
    await file.click();
    await expect(page.locator(sel.editorTab, { hasText: 'AGENTS.md' }).first()).toBeVisible();
  });

  test('a real modal overlay covers the settings tab and workspace', async ({ authedPage: page }) => {
    await page.waitForSelector(sel.timeline);
    await openExplorer(page);
    await openSettingsTab(page);
    const { backdrop, dialog } = await openAboutOverlay(page);

    const viewport = page.viewportSize();
    const backdropBox = await backdrop.boundingBox();
    expect(backdropBox).toBeTruthy();
    expect(backdropBox!.x).toBeLessThanOrEqual(1);
    expect(backdropBox!.y).toBeLessThanOrEqual(1);
    expect(backdropBox!.width).toBeGreaterThanOrEqual(viewport!.width - 2);
    expect(backdropBox!.height).toBeGreaterThanOrEqual(viewport!.height - 2);

    const layering = await dialog.evaluate((element) => {
      const rect = element.getBoundingClientRect();
      const top = document.elementFromPoint(rect.x + rect.width / 2, rect.y + rect.height / 2);
      return {
        position: getComputedStyle(element.parentElement!).position,
        background: getComputedStyle(element.parentElement!).backgroundColor,
        onTop: top === element || element.contains(top),
      };
    });
    expect(layering.position).toBe('fixed');
    expect(layering.onTop).toBe(true);
    expect(layering.background).toContain('rgba');
    const alpha = Number(layering.background.match(/[,/]\s*([\d.]+)\s*\)$/)?.[1]);
    expect(alpha).toBeGreaterThan(0.2);
    expect(alpha).toBeLessThan(0.9);

    await page.keyboard.press('Escape');
    await expect(dialog).toHaveCount(0);
    await expect(page.locator('.settings-dialog.settings-tab')).toBeVisible();
  });

  test('settings tab and overlay stay inside the viewport', async ({ authedPage: page }) => {
    await page.waitForSelector(sel.timeline);
    await openExplorer(page);
    const { settings } = await openSettingsTab(page);
    const viewport = page.viewportSize()!;
    const bounds = async (target: typeof settings) => {
      const box = await target.boundingBox();
      if (!box) return null;
      return {
        left: box.x >= 0,
        top: box.y >= 0,
        right: box.x + box.width <= viewport.width + 1,
        bottom: box.y + box.height <= viewport.height + 1,
      };
    };
    const contained = { left: true, top: true, right: true, bottom: true };

    // Visibility alone doesn't wait for the workbench to finish redistributing
    // its width, or for the modal's opening animation to settle.
    await expect.poll(() => bounds(settings), { message: 'Settings tab fits the viewport' }).toEqual(contained);
    const { dialog } = await openAboutOverlay(page);
    await expect.poll(() => bounds(dialog), { message: 'About overlay fits the viewport' }).toEqual(contained);
  });
});
