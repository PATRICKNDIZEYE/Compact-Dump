import { AxeBuilder } from '@axe-core/playwright';
import type { Page } from '@playwright/test';
import { test, expect, signIn, mock } from './fixtures';

const TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'];
async function axe(page: Page, label: string) {
  await page.mouse.move(0, 0); await page.waitForTimeout(250);
  const r = await new AxeBuilder({ page }).withTags(TAGS).exclude('[aria-hidden="true"]').analyze();
  const msg = r.violations.map((v) => `${v.id} (${v.impact}): ${v.help}\n   ${v.nodes.slice(0, 3).map((n) => n.target.join(' ') + ' :: ' + (n.any[0]?.message ?? n.failureSummary ?? '')).join('\n   ')}`);
  expect(msg, `axe violations on ${label}`).toEqual([]);
}
const settle = (page: Page) => page.waitForTimeout(350);

for (const theme of ['light', 'dark'] as const) {
  test.describe(`axe organizations, ${theme} theme`, () => {
    test.beforeEach(async ({ page }) => {
      await mock('reset');
      await page.addInitScript((t) => localStorage.setItem('fllare-admin.theme', t), theme);
    });

    test('list, sorted, with menus', async ({ page }) => {
      await signIn(page, '/organizations');
      await expect(page.locator('tbody tr').first()).toBeVisible(); await settle(page);
      await axe(page, 'organizations list');
      await page.getByLabel('Domain status').click(); await settle(page);
      await axe(page, 'organizations domain menu');
      await page.keyboard.press('Escape');
    });

    test('360 tabs, actions menu and dialogs', async ({ page }) => {
      await signIn(page, '/organizations');
      await page.getByLabel('Search organizations').fill('Aster Health');
      await expect(page.locator('tbody tr')).toHaveCount(1);
      await page.locator('tbody tr').first().getByRole('link').click();
      await expect(page.getByRole('heading', { level: 1 })).toBeVisible(); await settle(page);
      await axe(page, 'org overview');
      for (const tab of ['People', 'Domains', 'Activity', 'Notes', 'Danger zone']) {
        await page.getByRole('tab', { name: tab }).click();
        await expect(page.locator('[data-state="loading"]')).toHaveCount(0); await settle(page);
        await axe(page, `org ${tab}`);
      }
      await page.getByRole('button', { name: 'Actions' }).click(); await settle(page);
      await axe(page, 'org actions menu');
      await page.keyboard.press('Escape');
      await page.getByRole('button', { name: /Request deletion/ }).click(); await settle(page);
      await axe(page, 'delete request dialog');
    });

    test('Support view with disabled controls', async ({ page }) => {
      await signIn(page, '/organizations', 'support');
      await page.getByLabel('Search organizations').fill('Aster Health');
      await expect(page.locator('tbody tr')).toHaveCount(1);
      await page.locator('tbody tr').first().getByRole('link').click();
      await expect(page.getByRole('heading', { level: 1 })).toBeVisible(); await settle(page);
      await axe(page, 'org overview as support');
      await page.getByRole('tab', { name: 'Danger zone' }).click(); await settle(page);
      await axe(page, 'org danger as support');
    });
  });
}
