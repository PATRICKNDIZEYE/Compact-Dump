import { test, expect, signIn } from './fixtures';
import { readFileSync } from 'node:fs';

test.beforeEach(async ({ page }) => { await signIn(page, '/signups'); await expect(page.locator('tbody tr').first()).toBeVisible(); });

test('lists signups, paginates and sorts', async ({ page }) => {
  await expect(page.locator('tbody tr')).toHaveCount(25);
  await expect(page.getByText(/1–25 of 84 signups/)).toBeVisible();
  await page.getByRole('button', { name: 'Next page' }).click();
  await expect(page.getByText(/26–50 of 84/)).toBeVisible();
  await page.getByRole('button', { name: 'Email', exact: true }).click();
  await expect(page.getByRole('columnheader', { name: /Email/ })).toHaveAttribute('aria-sort', 'descending');
  await expect(page).toHaveURL(/sort=email%3Adesc/);
});

test('search, status and step filters narrow the list and live in the URL', async ({ page }) => {
  await page.getByLabel('Search signups').fill('northwind');
  await expect(page).toHaveURL(/q=northwind/);
  await expect(page.locator('tbody tr')).toHaveCount(1);
  await page.getByRole('button', { name: 'Clear', exact: true }).click();
  await page.getByRole('search').getByRole('button', { name: /^Status/ }).click();
  await page.getByRole('menuitemcheckbox', { name: 'Abandoned' }).click();
  await page.keyboard.press('Escape');
  await expect(page).toHaveURL(/status=abandoned/);
  const pills = page.locator('tbody tr td:nth-child(4)');
  await expect(pills.first()).toHaveText(/Abandoned/);
  for (const t of await pills.allTextContents()) expect(t).toMatch(/Abandoned/);
});

test('no matches shows an empty state with a way out', async ({ page }) => {
  await page.getByLabel('Search signups').fill('zzzz-nothing');
  await expect(page.locator('[data-state="empty"]')).toContainText('No signups match these filters');
  await page.getByRole('button', { name: 'Clear filters' }).click();
  await expect(page.locator('tbody tr').first()).toBeVisible();
});

test('saved views store a filter set and re-apply it', async ({ page }) => {
  await page.getByLabel('Search signups').fill('example.net');
  await expect(page).toHaveURL(/q=/);
  await page.getByRole('button', { name: /Saved views/ }).click();
  await page.getByLabel('Saved view name').fill('Net domains');
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Net domains', exact: true })).toBeVisible();
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: 'Clear', exact: true }).click();
  await expect(page).not.toHaveURL(/q=/);
  await page.getByRole('button', { name: /Saved views/ }).click();
  await page.getByRole('button', { name: 'Net domains', exact: true }).click();
  await expect(page).toHaveURL(/q=example\.net/);
  await page.getByRole('button', { name: /Saved views/ }).click();
  await page.getByRole('button', { name: 'Delete saved view Net domains' }).click();
  await expect(page.getByText('No saved views yet')).toBeVisible();
});

test('a row opens the detail drawer with every answer and the step timeline', async ({ page }) => {
  await page.getByLabel('Search signups').fill('northwind');
  await expect(page.locator('tbody tr')).toHaveCount(1);
  await page.locator('tbody tr').first().click();
  const drawer = page.getByRole('dialog');
  await expect(drawer.getByRole('heading', { name: /@northwind-logistics\.example/ })).toBeVisible();
  await expect(drawer.getByText('Company name')).toBeVisible();
  await expect(drawer.getByText('Migrating from')).toBeVisible();
  await expect(drawer.getByRole('list', { name: 'Timeline' }).getByRole('listitem').first()).toBeVisible();
  await expect(drawer.getByRole('link', { name: 'Open workspace' })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(drawer).toHaveCount(0);
  await expect(page).not.toHaveURL(/id=/);
});

test('a deep link opens the drawer directly', async ({ page }) => {
  await page.locator('tbody tr').first().click();
  const url = page.url(); expect(url).toMatch(/id=sgn_/);
  await page.reload();
  await expect(page.getByRole('dialog')).toBeVisible();
});

test('resend verification, approve, issue invite code and block all work and are audited', async ({ page }) => {
  // approve a pending signup
  await page.getByRole('search').getByRole('button', { name: /^Status/ }).click();
  await page.getByRole('menuitemcheckbox', { name: 'Pending review' }).click();
  await page.keyboard.press('Escape');
  await expect(page.locator('tbody tr').first()).toContainText('Pending review');
  await page.locator('tbody tr').first().click();
  const drawer = page.getByRole('dialog', { name: /@/ });
  await drawer.getByRole('button', { name: 'Approve' }).click();
  await page.getByRole('alertdialog').getByRole('button', { name: 'Approve signup' }).click();
  await expect(page.getByText(/Approved .*@/)).toBeVisible();
  await expect(drawer.getByText('Signup approved').first()).toBeVisible();
  // issue an invite code; shown once
  await drawer.getByRole('button', { name: 'Issue invite code' }).click();
  await expect(page.locator('[data-invite-code]')).toHaveText(/^FLR-[0-9A-F]{12}$/);
  await page.getByRole('button', { name: 'Done' }).click();
  // block needs a reason
  await drawer.getByRole('button', { name: 'Block', exact: true }).click();
  const confirm = page.getByRole('alertdialog').getByRole('button', { name: 'Block signup' });
  await expect(confirm).toBeDisabled();
  await page.getByLabel('Reason').fill('Fraud review');
  await confirm.click();
  await expect(page.getByText(/Blocked .*@/)).toBeVisible();
  await expect(drawer.getByText('Signup blocked').first()).toBeVisible();
  await expect(drawer.getByRole('button', { name: 'Block', exact: true })).toHaveCount(0);
  // all three are in the audit log
  await page.goto('/settings/audit');
  await expect(page.locator('[data-audit="signup.block"]').first()).toBeVisible();
  await expect(page.locator('[data-audit="signup.approve"]').first()).toBeVisible();
  await expect(page.locator('[data-audit="invite.create"]').first()).toBeVisible();
});

test('resend verification works for unverified signups', async ({ page }) => {
  await page.getByRole('search').getByRole('button', { name: /^Status/ }).click();
  await page.getByRole('menuitemcheckbox', { name: 'Abandoned' }).click();
  await page.keyboard.press('Escape');
  const row = page.locator('tbody tr', { hasText: 'Email not verified' }).first();
  await row.click();
  await page.getByRole('button', { name: 'Resend verification' }).click();
  await expect(page.getByText(/Verification email sent to/)).toBeVisible();
});

test('export downloads a CSV of the current filter', async ({ page }) => {
  await page.getByLabel('Search signups').fill('example.org');
  await expect(page).toHaveURL(/q=/);
  await expect(page.getByText(/of \d+ signups/)).toBeVisible();
  const [dl] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Export CSV' }).click()]);
  expect(dl.suggestedFilename()).toBe('fllare-signups.csv');
  const csv = readFileSync((await dl.path())!, 'utf8').trim().split('\n');
  expect(csv[0]).toContain('email,company,domain');
  expect(csv.length).toBeGreaterThan(1);
  for (const line of csv.slice(1)) expect(line.toLowerCase()).toContain('example.org');
  await expect(page.getByText(/Exported \d+ signups/)).toBeVisible();
});
