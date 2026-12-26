import type { Page } from '@playwright/test';
import { test, expect } from './helpers/test';
import { getFirstParent, loginViaAPI } from './helpers/auth';
import { openPanel } from './helpers/canvasEditor';
import { openDock } from './helpers/dock';
import { waitForQuiet } from './helpers/network';

/**
 * A browser that blocks cookies accepts a PIN and then asks for it again. The
 * sign-in page and both PIN prompts have to say why (#1641).
 */
const prompts: Array<{ name: string; open: (page: Page) => Promise<void> }> = [
  {
    name: 'the sign-in page',
    open: async (page) => {
      await page.goto('/login');
    },
  },
  {
    name: 'the quick PIN prompt',
    open: async (page) => {
      await page.goto('/');
      await waitForQuiet(page);
      await page.getByRole('button', { name: 'Sign in' }).click();
    },
  },
  {
    name: 'the Settings PIN prompt',
    open: async (page) => {
      await page.goto('/settings');
    },
  },
];

async function setCookiesBlocked(page: Page, disabled: boolean) {
  const session = await page.context().newCDPSession(page);
  await session.send('Emulation.setDocumentCookieDisabled', { disabled });
}

async function openScreenNaming(page: Page, blocked: boolean) {
  await loginViaAPI(page, (await getFirstParent(page)).name);
  await page.goto('/');
  await waitForQuiet(page);
  await openDock(page);
  await page.locator('[data-dock-more]').click();
  await page.locator('[data-dock-more-panel] [data-screen-job="edit"]').click();
  await openPanel(page, 'screen');

  // The editor needs a parent session before we block cookies (#749).
  await setCookiesBlocked(page, blocked);
  await page.getByRole('button', { name: 'Name this screen' }).click();
  const form = page.locator('[data-name-device-form]');
  await expect(form).toBeVisible();
  return form;
}

test.describe('Blocked cookies', () => {
  for (const prompt of prompts) {
    test(`${prompt.name} says so when cookies are blocked`, async ({ page }) => {
      await setCookiesBlocked(page, true);
      await prompt.open(page);

      const modal = page.getByTestId('pin-modal');
      await expect(modal.getByTestId('cookies-blocked')).toContainText(
        "This browser is blocking cookies, so Prism can't keep you signed in.",
      );
    });

    test(`${prompt.name} says nothing when cookies are allowed`, async ({ page }) => {
      await prompt.open(page);

      const modal = page.getByTestId('pin-modal');
      await expect(modal).toBeVisible();
      await expect(modal.getByTestId('cookies-blocked')).toHaveCount(0);
    });
  }

  test('Name this screen explains why the browser cannot remember its name when cookies are blocked', async ({ page }) => {
    const form = await openScreenNaming(page, true);
    const notice = form.getByTestId('cookies-blocked');
    await expect(notice).toBeVisible();
    await expect(notice).toHaveText("This browser is blocking cookies, so it can't remember its name.");
  });

  test('Name this screen says nothing when cookies are allowed', async ({ page }) => {
    const form = await openScreenNaming(page, false);
    await expect(form.getByTestId('cookies-blocked')).toHaveCount(0);
  });
});
