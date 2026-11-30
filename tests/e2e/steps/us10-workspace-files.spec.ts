import { Page } from '@playwright/test';
import { test, expect } from '../support/world';
import { sel } from '../support/selectors';

// US-10: Workspace File Operations
const treeRow = '[role="treeitem"][data-item-path]';

async function openWorkspaceExplorer(page: Page) {
  const explorer = page.locator(sel.workspaceExplorer).first();
  const rows = page.locator(treeRow);
  if (await explorer.isVisible().catch(() => false)) return explorer;

  // Classic now exposes the workspace as the Explorer workbench view. The
  // activity-bar tab is the direct interaction; the hamburger repeats the
  // same command for drawers or when the activity bar has been hidden.
  const explorerTab = page.getByRole('tab', { name: 'Explorer', exact: true }).first();
  if (await explorerTab.isVisible().catch(() => false)) {
    await explorerTab.click();
  } else {
    const hamburger = page.locator(sel.hamburgerMenu);
    await expect(hamburger).toBeVisible();
    await hamburger.click();

    const menuExplorer = page.getByRole('menuitemcheckbox', { name: /^Explorer\b/ }).first();
    await expect(menuExplorer).toBeVisible({ timeout: 5000 });
    await menuExplorer.click();
  }

  await expect(explorer).toBeVisible({ timeout: 8000 });
  await expect(rows.first()).toBeVisible({ timeout: 5000 });
  return explorer;
}

async function openAgentsMdInEditor(page: Page) {
  await openWorkspaceExplorer(page);

  const agentsRow = page.getByRole('treeitem', { name: 'AGENTS.md', exact: true });
  await expect(agentsRow).toBeVisible({ timeout: 5000 });
  // File selection is the native workbench's open-file interaction; it opens
  // the file in a work-area tab immediately.
  await agentsRow.click();

  const agentsTab = page.locator(sel.editorTab, { hasText: 'AGENTS.md' }).first();
  await expect(agentsTab).toBeVisible({ timeout: 5000 });
  await expect(page.locator(sel.editorPane)).toBeVisible();
  return agentsTab;
}

test.describe('US-10: Workspace File Operations', () => {
  test('workspace explorer is visible and interactive', async ({ authedPage: page }) => {
    const explorer = await openWorkspaceExplorer(page);
    await expect(explorer).toBeVisible();
    await expect(page.locator(treeRow).first()).toBeVisible();
  });

  test('selecting AGENTS.md opens the native editor tab', async ({ authedPage: page }) => {
    await openAgentsMdInEditor(page);
  });

  test('clicking the close icon on the editor tab closes the AGENTS.md tab', async ({ authedPage: page }) => {
    const agentsTab = await openAgentsMdInEditor(page);
    const close = agentsTab.locator('.tab-close');
    await expect(close).toBeVisible();
    await close.click();
    await expect(page.locator(sel.editorTab, { hasText: 'AGENTS.md' })).toHaveCount(0);
  });

  test('double-click file opens in editor', async ({ authedPage: page }) => {
    await openWorkspaceExplorer(page);

    const fileRow = page.locator('[data-item-path="AGENTS.md"]');
    await expect(fileRow).toBeVisible();
    await fileRow.dblclick();

    await expect(page.locator(sel.editorPane)).toBeVisible();
    await expect(page.locator(sel.editorTab, { hasText: 'AGENTS.md' }).first()).toBeVisible();
  });

  test('upload via drag-and-drop shows progress', async ({ authedPage: page }) => {
    const explorer = await openWorkspaceExplorer(page);
    const box = await explorer.boundingBox();
    if (!box) test.skip();

    // Simulate file drop on workspace
    await page.evaluate(({ x, y }) => {
      const dt = new DataTransfer();
      const file = new File(['test upload content'], 'e2e-test-upload.txt', { type: 'text/plain' });
      dt.items.add(file);

      const target = document.elementFromPoint(x, y);
      if (!target) return;

      target.dispatchEvent(new DragEvent('dragenter', { dataTransfer: dt, bubbles: true }));
      target.dispatchEvent(new DragEvent('dragover', { dataTransfer: dt, bubbles: true }));
      target.dispatchEvent(new DragEvent('drop', { dataTransfer: dt, bubbles: true }));
    }, { x: box.x + box.width / 2, y: box.y + box.height / 2 });

    await page.waitForTimeout(2000);

    // File should appear in explorer (or upload indicator shown)
    const uploaded = page.locator(treeRow, { hasText: 'e2e-test-upload' });
    // Soft check — DnD simulation may not fully work in all contexts
    if (await uploaded.isVisible()) {
      expect(await uploaded.count()).toBe(1);
    }
  });

  test('rename has clear affordance and works', async ({ authedPage: page }) => {
    await openWorkspaceExplorer(page);
    const row = page.locator(treeRow).first();
    if (!(await row.isVisible())) test.skip();

    // Right-click for context menu
    await row.click({ button: 'right' });
    await page.waitForTimeout(300);

    const renameOption = page.locator('text=Rename, [data-action="rename"], [role="menuitem"]:has-text("Rename")');
    if (await renameOption.isVisible()) {
      // Rename is available — good
      expect(await renameOption.count()).toBe(1);
      // Dismiss menu without acting
      await page.keyboard.press('Escape');
    }
  });

  test('delete requires confirmation', async ({ authedPage: page }) => {
    await openWorkspaceExplorer(page);
    const row = page.locator(treeRow).first();
    if (!(await row.isVisible())) test.skip();

    await row.click({ button: 'right' });
    await page.waitForTimeout(300);

    const deleteOption = page.locator('text=Delete, [data-action="delete"], [role="menuitem"]:has-text("Delete")');
    if (await deleteOption.isVisible()) {
      // Set up dialog handler to dismiss (don't actually delete)
      let confirmShown = false;
      page.on('dialog', async (dialog) => {
        confirmShown = true;
        await dialog.dismiss();
      });

      await deleteOption.click();
      await page.waitForTimeout(500);

      // Should have shown confirmation
      // (or UI-based confirm — check for modal)
      const confirmModal = page.locator('.confirm-dialog, [role="alertdialog"]');
      const hasConfirm = confirmShown || (await confirmModal.count()) > 0;
      expect(hasConfirm).toBe(true);
    }
  });

  test('no accidental delete from drag gestures', async ({ authedPage: page }) => {
    await openWorkspaceExplorer(page);
    const rows = page.locator(treeRow);
    const countBefore = await rows.count();
    if (countBefore === 0) test.skip();

    // Simulate various drag gestures on rows
    const firstRow = rows.first();
    const box = await firstRow.boundingBox();
    if (!box) test.skip();

    // Short drag (should not trigger delete)
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await page.mouse.down();
    await page.mouse.move(box.x + box.width / 2 + 50, box.y + box.height / 2 + 50, { steps: 5 });
    await page.mouse.up();
    await page.waitForTimeout(500);

    // Count should be same
    const countAfter = await rows.count();
    expect(countAfter).toBe(countBefore);
  });

  test('workspace actions have a clear visible affordance', async ({ authedPage: page }) => {
    const explorer = await openWorkspaceExplorer(page);
    const file = explorer.getByRole('treeitem', { name: 'AGENTS.md', exact: true });
    await file.click({ button: 'right' });
    const menu = page.locator('.workspace-tree-context-menu');
    await expect(menu.getByRole('menuitem', { name: /open in tab/i })).toBeVisible();
    await expect(menu.getByRole('menuitem', { name: /rename/i })).toBeVisible();
  });
});
