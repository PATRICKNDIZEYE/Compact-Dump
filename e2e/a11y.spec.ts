import { AxeBuilder } from '@axe-core/playwright';
import type { Page } from '@playwright/test';
import { test, expect, signIn, mock } from './fixtures';

const TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'];

async function axe(page: Page, label: string) {
  await page.mouse.move(0, 0); await page.waitForTimeout(250); // no hover transition in flight when contrast is measured
  // Content behind an open modal is aria-hidden by Radix and inert; axe's aria-hidden-focus rule is a known false positive there.
  const r = await new AxeBuilder({ page }).withTags(TAGS).exclude('[aria-hidden="true"]').analyze();
  const msg = r.violations.map((v) => `${v.id} (${v.impact}): ${v.help}\n   ${v.nodes.slice(0, 3).map((n) => n.target.join(' ') + ' :: ' + (n.any[0]?.message ?? n.failureSummary ?? '')).join('\n   ')}`);
  expect(msg, `axe violations on ${label}`).toEqual([]);
}
const settle = (page: Page) => page.waitForTimeout(350); // let enter animations finish so contrast is measured on final colours

for (const theme of ['light', 'dark'] as const) {
  test.describe(`axe, ${theme} theme`, () => {
    test.beforeEach(async ({ page }) => {
      await mock('reset');
      await page.addInitScript((t) => localStorage.setItem('fllare-admin.theme', t), theme);
    });

    test('sign in, both steps', async ({ page }) => {
      await page.goto('/login');
      await expect(page.getByRole('heading', { name: 'Sign in to Fllare Admin' })).toBeVisible();
      await axe(page, 'login');
      await page.getByLabel('Email').fill('ops@fllare.test'); await page.getByLabel('Password').fill('fllare-ops-1');
      await page.getByRole('button', { name: 'Continue' }).click();
      await expect(page.getByLabel('Authentication code')).toBeVisible();
      await axe(page, 'login 2-step');
      await page.getByLabel('Authentication code').fill('000000'); await page.getByRole('button', { name: 'Verify and sign in' }).click();
      await expect(page.getByRole('alert')).toBeVisible();
      await axe(page, 'login error');
    });

    test('overview, health and workspaces', async ({ page }) => {
      await signIn(page);
      await expect(page.locator('[data-kpi]')).toHaveCount(6); await settle(page);
      await axe(page, 'overview');
      await page.goto('/health'); await expect(page.locator('[data-check]').first()).toBeVisible(); await settle(page);
      await axe(page, 'health');
      await mock('scenario', { name: 'incident' }); await page.getByRole('button', { name: 'Refresh' }).click();
      await expect(page.locator('[data-overall="down"]')).toBeVisible(); await settle(page);
      await axe(page, 'health incident');
      await page.goto('/workspaces'); await expect(page.locator('tbody tr').first()).toBeVisible();
      await axe(page, 'workspaces');
    });

    test('signups: list, drawer, dialogs', async ({ page }) => {
      await signIn(page, '/signups');
      await expect(page.locator('tbody tr').first()).toBeVisible();
      await axe(page, 'signups');
      await page.getByLabel('Domain choice').click(); await settle(page);
      await axe(page, 'signups domain-choice menu');
      await page.keyboard.press('Escape');
      await page.getByRole('button', { name: /Saved views/ }).click(); await settle(page);
      await axe(page, 'signups saved views');
      await page.keyboard.press('Escape');
      await page.getByRole('group', { name: 'Filter by status' }).getByRole('button', { name: /^In progress/ }).click();
      await expect(page.locator('tbody tr').first()).toContainText('In progress');
      await page.locator('tbody tr').first().click(); await expect(page.getByRole('dialog').getByRole('list', { name: 'Timeline' })).toBeVisible(); await settle(page);
      await axe(page, 'signup drawer');
      const block = page.getByRole('dialog').getByRole('button', { name: 'Block', exact: true });
      if (await block.count()) { await block.click(); await settle(page); await axe(page, 'block dialog'); }
    });

    test('workspace detail and its dialogs', async ({ page }) => {
      await signIn(page, '/workspaces');
      await page.locator('tbody tr').first().getByRole('link').click();
      await expect(page.getByRole('heading', { level: 1 })).toBeVisible(); await expect(page.getByRole('list', { name: 'Timeline' })).toBeVisible(); await settle(page);
      await axe(page, 'workspace detail');
      await page.getByRole('button', { name: 'More actions' }).click(); await settle(page);
      await axe(page, 'workspace more menu');
      await page.getByRole('menuitem', { name: 'Transfer ownership' }).click(); await settle(page);
      await axe(page, 'transfer dialog');
    });

    test('settings tabs, palette', async ({ page }) => {
      for (const tab of ['signup', 'invites', 'blocklist', 'operators', 'audit']) {
        if (tab === 'signup') await signIn(page, '/settings/signup'); else await page.goto(`/settings/${tab}`);
        await expect(page.getByRole('tab', { selected: true })).toBeVisible();
        await expect(page.locator('[data-state="loading"]')).toHaveCount(0); await settle(page);
        await axe(page, `settings ${tab}`);
      }
      await page.keyboard.press('Control+K'); await page.getByRole('combobox').fill('atlas'); await expect(page.getByRole('option').first()).toBeVisible(); await settle(page);
      await axe(page, 'command palette');
    });
  });
}
