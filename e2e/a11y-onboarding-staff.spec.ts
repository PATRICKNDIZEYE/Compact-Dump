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
const ready = async (page: Page) => { await expect(page.locator('[data-state="loading"]')).toHaveCount(0); await settle(page); };

for (const theme of ['light', 'dark'] as const) {
  test.describe(`axe onboarding, settings, safety, staff, ${theme} theme`, () => {
    test.beforeEach(async ({ page }) => { await mock('reset'); await page.addInitScript((t) => localStorage.setItem('fllare-admin.theme', t), theme); });

    test('onboarding: list, date picker, drawer, block dialog', async ({ page }) => {
      await signIn(page, '/onboarding');
      await expect(page.locator('tbody tr').first()).toBeVisible(); await ready(page);
      await axe(page, 'onboarding');
      await page.getByRole('button', { name: /Started from/ }).click(); await settle(page);
      await axe(page, 'onboarding date picker');
      await page.keyboard.press('Escape');
      await page.getByRole('group', { name: 'Filter by queue' }).getByRole('button', { name: /^In progress/ }).click();
      await page.locator('tbody tr').first().click(); await expect(page.getByRole('dialog').getByRole('list', { name: 'Timeline' })).toBeVisible(); await settle(page);
      await axe(page, 'signup drawer');
      await page.getByRole('dialog').getByRole('button', { name: 'Block', exact: true }).click(); await settle(page);
      await axe(page, 'block dialog');
    });

    test('settings pages', async ({ page }) => {
      await signIn(page, '/settings/signup'); await ready(page);
      await axe(page, 'signup policy');
      await page.getByRole('radio', { name: /Closed/ }).click();
      await page.getByRole('button', { name: 'Review change' }).click(); await settle(page);
      await axe(page, 'signup policy confirm');
      await page.keyboard.press('Escape');
      await page.goto('/settings/invites'); await expect(page.locator('tbody tr').first()).toBeVisible(); await settle(page);
      await axe(page, 'invite codes');
      await page.getByRole('button', { name: 'Create code' }).click(); await settle(page);
      await axe(page, 'create invite dialog');
    });

    test('blocks and suspensions', async ({ page }) => {
      await signIn(page, '/safety/blocks'); await expect(page.locator('tbody tr').first()).toBeVisible(); await settle(page);
      await axe(page, 'blocks');
      await page.goto('/safety/blocks?tab=suspended'); await expect(page.locator('tbody tr[data-row]').first()).toBeVisible(); await settle(page);
      await axe(page, 'suspended organizations');
    });

    test('staff and audit log', async ({ page }) => {
      await signIn(page, '/staff'); await expect(page.locator('tbody tr').first()).toBeVisible(); await ready(page);
      await axe(page, 'staff');
      await page.goto('/staff/audit'); await expect(page.locator('tbody tr').first()).toBeVisible(); await settle(page);
      await axe(page, 'audit log');
      await page.getByRole('button', { name: /^From/ }).click(); await settle(page);
      await axe(page, 'audit date picker');
      await page.keyboard.press('Escape');
      await page.locator('tbody tr').first().click(); await expect(page.getByRole('dialog')).toBeVisible(); await settle(page);
      await axe(page, 'audit detail sheet');
    });
  });
}
