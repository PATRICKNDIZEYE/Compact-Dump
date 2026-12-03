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
      await expect(page.getByRole('heading', { name: 'Sign in to Compact Admin' })).toBeVisible();
      await axe(page, 'login');
      await page.getByLabel('Email').fill('ops@compact.test'); await page.getByLabel('Password').fill('compact-ops-1');
      await page.getByRole('button', { name: 'Continue' }).click();
      await expect(page.getByLabel('Authentication code')).toBeVisible();
      await axe(page, 'login 2-step');
      await page.getByLabel('Authentication code').fill('000000'); await page.getByRole('button', { name: 'Verify and sign in' }).click();
      await expect(page.getByRole('alert')).toBeVisible();
      await axe(page, 'login error');
    });

    test('every page in the sidebar', async ({ page }) => {
      test.setTimeout(150_000);
      await signIn(page);
      const pages = ['/', '/organizations', '/people', '/domains', '/onboarding', '/support/requests', '/support/conversations', '/mail/queue', '/mail/deliverability', '/mail/suppressions', '/safety/abuse', '/safety/blocks', '/safety/limits',
        '/platform/health', '/platform/incidents', '/platform/jobs', '/platform/engine', '/platform/backups', '/staff', '/staff/roles', '/staff/audit', '/settings/signup', '/settings/invites'];
      for (const path of pages) {
        await page.goto(path);
        await expect(page.locator('main h1').first()).toBeVisible();
        await expect(page.locator('[data-state="loading"], [role="status"][aria-label="Loading"]')).toHaveCount(0); await settle(page);
        await axe(page, path);
      }
    });

    test('navigation with a section collapsed, and the command palette', async ({ page }) => {
      await signIn(page);
      await page.getByRole('navigation', { name: 'Main' }).getByRole('button', { name: 'Mail operations' }).click(); await settle(page);
      await axe(page, 'sidebar with a collapsed section');
      await page.keyboard.press('Control+K'); await page.getByRole('combobox').fill('atlas'); await expect(page.getByRole('option').first()).toBeVisible(); await settle(page);
      await axe(page, 'command palette');
    });
  });
}
