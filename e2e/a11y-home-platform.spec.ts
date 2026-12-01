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

for (const theme of ['light', 'dark'] as const) {
  test.describe(`axe home and platform, ${theme} theme`, () => {
    test.beforeEach(async ({ page }) => { await mock('reset'); await page.addInitScript((t) => localStorage.setItem('fllare-admin.theme', t), theme); });

    test('home', async ({ page }) => {
      await signIn(page);
      await expect(page.locator('[data-kpi]')).toHaveCount(4); await expect(page.getByRole('region', { name: 'Recent activity' }).locator('li').first()).toBeVisible(); await page.waitForTimeout(350);
      await axe(page, 'home');
    });
    test('service health, normal and incident', async ({ page }) => {
      await signIn(page, '/platform/health');
      await expect(page.locator('[data-check]').first()).toBeVisible(); await page.waitForTimeout(350);
      await axe(page, 'service health');
      await page.locator('[data-check="queue"]').getByText('How this is decided').click(); await axe(page, 'service health, rule open');
      await mock('scenario', { name: 'incident' }); await page.getByRole('button', { name: 'Refresh' }).click();
      await expect(page.locator('[data-overall="down"]')).toBeVisible(); await page.waitForTimeout(350);
      await axe(page, 'service health incident');
    });
    test('jobs, engine, backups', async ({ page }) => {
      await signIn(page, '/platform/jobs');
      await expect(page.locator('[data-job]').first()).toBeVisible(); await page.waitForTimeout(350); await axe(page, 'jobs');
      await page.goto('/platform/engine'); await expect(page.getByRole('heading', { name: 'Gateway', exact: true })).toBeVisible(); await page.getByText('Show configuration').click(); await page.waitForTimeout(350); await axe(page, 'engine');
      await page.goto('/platform/backups'); await expect(page.getByRole('heading', { name: 'Latest backup' })).toBeVisible(); await page.waitForTimeout(350); await axe(page, 'backups');
    });
  });
}
