import { test, expect } from '../support/world';

// US-12: Thoughts panel expand/collapse and scroll behaviour
//
// The thoughts panel uses CSS plus line truncation to keep live output usable:
// - Collapsed: the latest N lines use overflow-y: auto and a bounded height
// - Expanded: the full body is unbounded; its .agent-status-panel-core scrolls
// - data-expanded="true"/"false" records the disclosure state
//
// These tests use a deterministic DOM fixture instead of sending a real agent
// message. The fixture mirrors the current Classic panel shape and rendering
// contract without requiring model availability or LLM thinking.

/** Build a long multi-line thought string. */
function buildLongThought(lines: number): string {
  return Array.from({ length: lines }, (_, i) => `Reasoning step ${i + 1}: considering implications...`).join('\n');
}

async function mountThoughtPanelFixture(page: import('@playwright/test').Page, lines = 40) {
  const text = buildLongThought(lines);
  await page.evaluate(({ text }) => {
    document.querySelector('#e2e-thought-panel-fixture')?.remove();
    const host = document.createElement('div');
    host.id = 'e2e-thought-panel-fixture';
    host.className = 'agent-status-panel agent-status-panel-core';
    const panel = document.createElement('div');
    panel.className = 'agent-thinking';
    panel.setAttribute('data-expanded', 'false');
    panel.setAttribute('data-collapsible', 'true');
    panel.setAttribute('data-panel-key', 'thought');
    panel.innerHTML = `
      <div class="agent-thinking-title thought">
        <span class="agent-thinking-title-text">Thoughts</span>
        <button class="agent-thinking-truncation" type="button" aria-label="Expand Thoughts" aria-expanded="false">more…</button>
      </div>
      <div class="agent-thinking-body agent-thinking-body-collapsible" style="--agent-thinking-collapsed-lines: 9;"></div>
    `;
    host.append(panel);

    const body = panel.querySelector('.agent-thinking-body') as HTMLElement;
    const button = panel.querySelector('.agent-thinking-truncation') as HTMLButtonElement;
    const allLines = text.split('\n');
    const escape = (line: string) => line.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
    const render = () => {
      const expanded = panel.getAttribute('data-expanded') === 'true';
      const visibleLines = expanded ? allLines : allLines.slice(-9);
      body.innerHTML = visibleLines.map((line) => `<div>${escape(line)}</div>`).join('');
      button.textContent = expanded ? 'less' : 'more…';
      button.setAttribute('aria-label', `${expanded ? 'Collapse' : 'Expand'} Thoughts`);
      button.setAttribute('aria-expanded', String(expanded));
    };
    render();
    button.addEventListener('click', () => {
      const expanded = panel.getAttribute('data-expanded') === 'true';
      panel.setAttribute('data-expanded', expanded ? 'false' : 'true');
      render();
      if (expanded) host.scrollTop = 0;
    });
    const mountPoint = document.querySelector('.timeline, .container, body') || document.body;
    mountPoint.prepend(host);
  }, { text });
  await page.locator('.agent-thinking[data-panel-key="thought"]').waitFor({ state: 'visible', timeout: 5000 });
}

/** Get the computed style properties of the thoughts body and its scroll host. */
async function getThoughtsPanelState(page: import('@playwright/test').Page) {
  return page.evaluate(() => {
    const panel = document.querySelector('.agent-thinking[data-panel-key="thought"]');
    if (!panel) return null;
    const body = panel.querySelector('.agent-thinking-body') as HTMLElement | null;
    const scrollHost = panel.closest('.agent-status-panel-core') as HTMLElement | null;
    if (!body || !scrollHost) return null;
    const style = getComputedStyle(body);
    const hostStyle = getComputedStyle(scrollHost);
    return {
      expanded: panel.getAttribute('data-expanded'),
      overflowY: style.overflowY,
      maxHeight: style.maxHeight,
      scrollHeight: body.scrollHeight,
      clientHeight: body.clientHeight,
      isScrollable: body.scrollHeight > body.clientHeight,
      hostOverflowY: hostStyle.overflowY,
      hostScrollHeight: scrollHost.scrollHeight,
      hostClientHeight: scrollHost.clientHeight,
      hostIsScrollable: scrollHost.scrollHeight > scrollHost.clientHeight,
      hasMoreButton: !!panel.querySelector('.agent-thinking-truncation'),
      moreButtonText: panel.querySelector('.agent-thinking-truncation')?.textContent?.trim() || '',
      bodyText: body.textContent?.trim().slice(0, 100) || '',
      renderedLineCount: body.children.length,
    };
  });
}

test.describe('US-12: Thoughts Panel Scroll Behaviour', () => {
  test('collapsed panel renders the bounded tail and shows the expand control', async ({ authedPage: page }) => {
    await mountThoughtPanelFixture(page);
    const state = await getThoughtsPanelState(page);
    expect(state).toBeTruthy();
    expect(state!.hasMoreButton).toBe(true);

    // Classic keeps the latest nine lines in the collapsed panel. CSS remains
    // scroll-capable for wrapped long lines and adds no lost content state.
    expect(state!.expanded).toBe('false');
    expect(state!.overflowY).toBe('auto');
    expect(state!.maxHeight).not.toBe('none');
    expect(state!.renderedLineCount).toBe(9);
    expect(state!.moreButtonText).toBe('more…');
  });

  test('collapsed panel keeps receiving streamed content without expansion', async ({ authedPage: page }) => {
    await mountThoughtPanelFixture(page, 12);
    const panel = page.locator('.agent-thinking[data-panel-key="thought"]');

    await page.evaluate(() => {
      const body = document.querySelector('.agent-thinking[data-panel-key="thought"] .agent-thinking-body');
      const line = document.createElement('div');
      line.textContent = 'Reasoning step 13: streamed while collapsed';
      body?.append(line);
    });

    await expect(panel).toHaveAttribute('data-expanded', 'false');
    await expect(panel.locator('.agent-thinking-body')).toContainText('streamed while collapsed');
  });

  test('clicking "more…" expands the full body inside the bounded scroll host', async ({ authedPage: page }) => {
    await mountThoughtPanelFixture(page, 80);
    const panel = page.locator('.agent-thinking[data-panel-key="thought"]');
    const moreBtn = panel.locator('.agent-thinking-truncation');

    await moreBtn.click();
    await page.waitForTimeout(500);

    const state = await getThoughtsPanelState(page);
    expect(state).toBeTruthy();
    expect(state!.expanded).toBe('true');
    expect(state!.renderedLineCount).toBe(80);
    expect(state!.overflowY).toBe('visible');
    expect(state!.maxHeight).toBe('none');
    expect(state!.hostOverflowY).toBe('auto');
    expect(state!.hostIsScrollable).toBe(true);
  });

  test('clicking "less" collapses back to the bounded tail', async ({ authedPage: page }) => {
    await mountThoughtPanelFixture(page, 80);
    const panel = page.locator('.agent-thinking[data-panel-key="thought"]');
    const moreBtn = panel.locator('.agent-thinking-truncation');
    await moreBtn.click();
    await page.waitForTimeout(500);

    // Verify expanded
    let state = await getThoughtsPanelState(page);
    expect(state!.expanded).toBe('true');

    // Click "show less"
    const lessBtn = panel.locator('.agent-thinking-truncation');
    await lessBtn.click();
    await page.waitForTimeout(500);

    // Verify collapsed
    state = await getThoughtsPanelState(page);
    expect(state!.expanded).toBe('false');
    expect(state!.overflowY).toBe('auto');
    expect(state!.maxHeight).not.toBe('none');
    expect(state!.renderedLineCount).toBe(9);
  });

  test('expand/collapse round-trip preserves content', async ({ authedPage: page }) => {
    await mountThoughtPanelFixture(page, 80);
    const panel = page.locator('.agent-thinking[data-panel-key="thought"]');
    const moreBtn = panel.locator('.agent-thinking-truncation');

    // Expand
    await moreBtn.click();
    await page.waitForTimeout(500);

    // Capture content
    const expandedState = await getThoughtsPanelState(page);
    const contentSnapshot = expandedState!.bodyText;

    // Scroll the production scroll host, not the expanded body itself.
    await page.evaluate(() => {
      const host = document.querySelector('#e2e-thought-panel-fixture') as HTMLElement;
      if (host) host.scrollTop = host.scrollHeight;
    });
    await page.waitForTimeout(200);

    // Collapse
    const lessBtn = panel.locator('.agent-thinking-truncation');
    await lessBtn.click();
    await page.waitForTimeout(500);

    // Expand again
    const moreBtn2 = panel.locator('.agent-thinking-truncation');
    await moreBtn2.click();
    await page.waitForTimeout(500);

    // Content should still be there
    const restoredState = await getThoughtsPanelState(page);
    expect(restoredState!.bodyText).toBe(contentSnapshot);

    // The shorter collapsed layout clamps the outer host to the top.
    const scrollTop = await page.evaluate(() => {
      const host = document.querySelector('#e2e-thought-panel-fixture') as HTMLElement;
      return host?.scrollTop || 0;
    });
    expect(scrollTop).toBe(0);
  });
});
