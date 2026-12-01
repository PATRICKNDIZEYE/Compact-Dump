import { AxeBuilder } from '@axe-core/playwright';
import type { Page } from '@playwright/test';
import { test, expect, signIn, mock } from './fixtures';

const TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'];
async function axe(page: Page, label: string) {
  await page.mouse.move(0, 0); await page.waitForTimeout(250);
  const r = await new AxeBuilder({ page }).withTags(TAGS).exclude('[aria-hidden="true"]').analyze();
  expect(r.violations.map((v) => `${v.id} (${v.impact}): ${v.help}\n   ${v.nodes.slice(0, 3).map((n) => n.target.join(' ')).join('\n   ')}`), `axe violations on ${label}`).toEqual([]);
}
const settle = (page: Page) => page.waitForTimeout(350);

for (const theme of ['light', 'dark'] as const) {
  test.describe(`axe, customers and support, ${theme} theme`, () => {
    test.beforeEach(async ({ page }) => { await mock('reset'); await page.addInitScript((t) => localStorage.setItem('fllare-admin.theme', t), theme); });

    test('people and domains', async ({ page }) => {
      await signIn(page, '/people'); await expect(page.locator('tbody tr').first()).toBeVisible(); await settle(page); await axe(page, 'people');
      await page.goto('/domains'); await expect(page.locator('tbody tr').first()).toBeVisible(); await settle(page); await axe(page, 'domains');
    });
    test('requests, drawer and conversations', async ({ page }) => {
      await signIn(page, '/support/requests'); await expect(page.locator('tbody tr').first()).toBeVisible(); await settle(page); await axe(page, 'requests');
      await page.locator('tbody tr').first().click(); await expect(page.getByRole('dialog')).toBeVisible(); await settle(page); await axe(page, 'request drawer');
      await page.keyboard.press('Escape');
      await page.goto('/support/conversations'); await expect(page.locator('tbody tr').first()).toBeVisible(); await settle(page); await axe(page, 'conversations');
      await page.locator('tbody tr').first().click(); await expect(page.getByRole('list', { name: 'Transcript' })).toBeVisible(); await settle(page); await axe(page, 'conversation drawer');
    });
    test('roles and unavailable state', async ({ page }) => {
      await signIn(page, '/staff/roles'); await expect(page.locator('[data-role-card]').first()).toBeVisible(); await settle(page); await axe(page, 'roles');
      await mock('fail', { prefix: '/op/v1/domains', status: 404, count: 5 });
      await page.goto('/domains'); await expect(page.locator('[data-state="unavailable"]')).toBeVisible(); await settle(page); await axe(page, 'unavailable');
    });
  });
}
