import { expect, type Page } from '@playwright/test';

/**
 * Tap or click a point on the dashboard surface that is not a control. On the
 * wall's first-tap behavior (#1003) a control acts instead of showing the Menu
 * tab, so the shared helper must avoid buttons, links and kept overlays.
 */
export async function tapWallBackground(page: Page, opts: { touch?: boolean } = {}): Promise<void> {
  const at = await page.evaluate(() => {
    const interactive = [
      'button',
      'a[href]',
      'input:not([type="hidden"])',
      'select',
      'textarea',
      '[role="button"]',
      '[role="link"]',
      '[role="checkbox"]',
      '[role="switch"]',
      '[role="radio"]',
      '[role="slider"]',
      '[role="menuitem"]',
      '[role="option"]',
      '[role="tab"]',
      '[role="combobox"]',
      '[role="spinbutton"]',
      '[contenteditable="true"]',
      '[data-auto-hide-keep]',
      '[data-takes-taps]',
    ].join(', ');
    const dock = '[data-dock], [data-dock-menu]';
    const pick = (selector: string) => {
      for (let y = 4; y < window.innerHeight - 4; y += 8) {
        for (let x = 4; x < window.innerWidth - 4; x += 8) {
          const el = document.elementFromPoint(x, y);
          if (el && !el.closest(selector) && !el.closest(dock)) return { x, y };
        }
      }
      return null;
    };
    // Prefer the bare dashboard surface outside widget cells: repeated taps
    // there cannot trigger a widget's double-tap-to-magnify.
    const outsideWidgets = `${interactive}, [data-widget], .widget-cell, .wall-widget-container`;
    return pick(outsideWidgets) ?? pick(interactive) ?? { x: window.innerWidth / 2, y: window.innerHeight / 2 };
  });
  if (opts.touch) await page.touchscreen.tap(at.x, at.y);
  else await page.mouse.click(at.x, at.y);
}

/**
 * Bring the dock up, as a person would (#1446). On the wall it rests out of
 * sight: a tap shows the Menu tab (and presses nothing), and the tab opens the
 * dock. A dock already on screen, as on every other page, is left as it is.
 */
export async function openDock(page: Page, opts: { touch?: boolean } = {}): Promise<void> {
  const dock = page.locator('nav[data-dock]');
  await dock.waitFor({ state: 'attached', timeout: 60_000 });
  if ((await dock.getAttribute('aria-hidden')) !== 'true') return;
  const tab = page.locator('[data-dock-menu]');
  if (!(await tab.isVisible())) {
    await tapWallBackground(page, opts);
    await expect(tab).toBeVisible();
  }
  if (opts.touch) await tab.tap();
  else await tab.click();
  await expect(dock).not.toHaveAttribute('aria-hidden', 'true');
}
