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
  test.describe(`axe, trust and safety and incidents, ${theme} theme`, () => {
    test.beforeEach(async ({ page }) => { await mock('reset'); await page.addInitScript((t) => localStorage.setItem('fllare-admin.theme', t), theme); });

    test('abuse reports: list, drawer, resolve dialog', async ({ page }) => {
      await signIn(page, '/safety/abuse');
      await expect(page.locator('tbody tr').first()).toBeVisible(); await settle(page); await axe(page, 'abuse list');
      await page.locator('tbody tr').first().click(); await expect(page.getByRole('dialog')).toBeVisible(); await settle(page); await axe(page, 'abuse drawer');
      await page.getByRole('dialog').getByRole('button', { name: 'Resolve', exact: true }).click(); await settle(page); await axe(page, 'resolve dialog');
    });
    test('sending limits: page and edit dialog', async ({ page }) => {
      await signIn(page, '/safety/limits');
      await expect(page.locator('tbody tr').first()).toBeVisible(); await settle(page); await axe(page, 'limits');
      await page.getByRole('button', { name: /Change the sending limit for/ }).first().click(); await settle(page); await axe(page, 'limit dialog');
    });
    test('incidents: tabs, drawer, dialogs', async ({ page }) => {
      await mock('scenario', { name: 'incident' });
      await signIn(page, '/platform/incidents');
      await expect(page.locator('tbody tr').first()).toBeVisible(); await settle(page); await axe(page, 'incidents active');
      await page.locator('tbody tr').first().click(); await expect(page.getByRole('dialog')).toBeVisible(); await settle(page); await axe(page, 'incident drawer');
      await page.keyboard.press('Escape');
      await page.getByRole('tab', { name: /^Maintenance/ }).click(); await expect(page.locator('tbody tr').first()).toBeVisible(); await axe(page, 'maintenance');
      await page.getByRole('button', { name: 'Create incident' }).click(); await settle(page); await axe(page, 'create incident');
      await page.keyboard.press('Escape');
      await page.getByRole('button', { name: 'Schedule maintenance' }).click(); await settle(page); await axe(page, 'schedule maintenance');
    });
    test('unavailable state', async ({ page }) => {
      await signIn(page);
      await mock('fail', { prefix: '/op/v1/incidents', status: 404, count: 50 });
      await page.goto('/platform/incidents'); await expect(page.locator('[data-state="unavailable"]')).toBeVisible(); await settle(page); await axe(page, 'unavailable');
    });
  });
}
