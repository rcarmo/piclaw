import { test, expect } from '../support/world';
import { sel } from '../support/selectors';

// US-12: System meters HUD

test.describe('US-12: System Meters HUD', () => {
  test('system meters show CPU and the dedicated toggle hides and restores them', async ({ authedPage: page }) => {
    // Classic now treats meters as a default-on workbench feature. The sole
    // persisted preference is whether the HUD is hidden ("collapsed").
    await page.evaluate(() => {
      localStorage.removeItem('piclaw_system_meters_enabled');
      localStorage.setItem('piclaw_system_meters_collapsed', 'false');
    });
    await page.reload();
    await page.waitForLoadState('domcontentloaded');

    const hud = page.locator(sel.systemMetersHud);
    const card = page.locator(sel.systemMetersCard);
    await expect(hud).toBeVisible({ timeout: 5000 });

    // Desktop renders individual metric rows; compact mobile renders a summary
    // line inside the meters button.
    const hasCpuRow = await page.locator(sel.systemMetersCpuRow).isVisible({ timeout: 1000 }).catch(() => false);
    if (!hasCpuRow) await expect(card).toContainText(/CPU/i, { timeout: 5000 });

    const placement = await hud.evaluate((element) => ({
      inSidebarFooter: Boolean(element.closest('.workbench-sidebar-footer')),
      inStatusbar: Boolean(element.closest('.workbench-statusbar')),
    }));
    expect(placement.inSidebarFooter || placement.inStatusbar).toBe(true);
    const box = await card.boundingBox();
    const viewport = page.viewportSize();
    expect(box).toBeTruthy();
    expect(viewport).toBeTruthy();
    expect(box!.x).toBeGreaterThanOrEqual(0);
    expect(box!.x + box!.width).toBeLessThanOrEqual(viewport!.width + 1);
    expect(box!.y).toBeGreaterThanOrEqual(0);
    expect(box!.y + box!.height).toBeLessThanOrEqual(viewport!.height + 1);

    const activityToggle = page.getByRole('button', { name: 'System meters', exact: true });
    if (await activityToggle.isVisible().catch(() => false)) {
      await expect(activityToggle).toHaveAttribute('aria-pressed', 'true');
      await activityToggle.click();
      await expect(hud).toHaveCount(0);
      await expect(activityToggle).toHaveAttribute('aria-pressed', 'false');
      await activityToggle.click();
    } else {
      await page.locator(sel.hamburgerMenu).click();
      let menuToggle = page.getByRole('menuitemcheckbox', { name: 'System meters' });
      await expect(menuToggle).toHaveAttribute('aria-checked', 'true');
      await menuToggle.click();
      await expect(hud).toHaveCount(0);

      await page.locator(sel.hamburgerMenu).click();
      menuToggle = page.getByRole('menuitemcheckbox', { name: 'System meters' });
      await expect(menuToggle).toHaveAttribute('aria-checked', 'false');
      await menuToggle.click();
    }

    await expect(hud).toBeVisible({ timeout: 5000 });
    const rowVisibleAgain = await page.locator(sel.systemMetersCpuRow).isVisible({ timeout: 1000 }).catch(() => false);
    if (!rowVisibleAgain) await expect(card).toContainText(/CPU/i, { timeout: 5000 });
  });
});
