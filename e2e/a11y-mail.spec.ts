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
  test.describe(`axe mail operations, ${theme} theme`, () => {
    test.beforeEach(async ({ page }) => { await mock('reset'); await page.addInitScript((t) => localStorage.setItem('fllare-admin.theme', t), theme); });

    test('queue and deliverability', async ({ page }) => {
      await signIn(page, '/mail/queue');
      await expect(page.locator('[data-kpi="queued"]')).toBeVisible(); await page.waitForTimeout(350);
      await axe(page, 'queue');
      await page.locator('[data-message]').first().click(); await expect(page.getByRole('dialog')).toBeVisible(); await page.waitForTimeout(350); await axe(page, 'queued message drawer'); await page.keyboard.press('Escape');
      await page.goto('/mail/deliverability');
      await expect(page.locator('[data-tile="complaints"]')).toBeVisible(); await page.waitForTimeout(350);
      await axe(page, 'deliverability');
    });

    test('suppressions, add dialog, remove dialog', async ({ page }) => {
      await signIn(page, '/mail/suppressions');
      await expect(page.locator('[data-suppression]').first()).toBeVisible(); await page.waitForTimeout(350);
      await axe(page, 'suppressions');
      await page.getByRole('button', { name: 'Suppress an address' }).click(); await page.waitForTimeout(350);
      await axe(page, 'add suppression dialog');
      await page.keyboard.press('Escape');
      await page.getByRole('button', { name: /^Remove suppression/ }).first().click(); await page.waitForTimeout(350);
      await axe(page, 'remove suppression dialog');
    });

    test('unavailable state and read-only role', async ({ page }) => {
      await mock('fail', { prefix: '/op/v1/queue', status: 404, count: 5 });
      await signIn(page, '/mail/queue', 'readonly');
      await expect(page.locator('[data-state="unavailable"]').first()).toBeVisible(); await page.waitForTimeout(350);
      await axe(page, 'unavailable');
      await page.goto('/mail/suppressions'); await expect(page.locator('[data-suppression]').first()).toBeVisible(); await page.waitForTimeout(350);
      await axe(page, 'suppressions read-only');
    });
  });
}
