import { test, expect, signIn } from './fixtures';
import { readFileSync } from 'node:fs';

test.beforeEach(async ({ page }) => { await signIn(page, '/signups'); await expect(page.locator('tbody tr').first()).toBeVisible(); });

const statusChip = (page: import('@playwright/test').Page, name: string) => page.getByRole('group', { name: 'Filter by status' }).getByRole('button', { name: new RegExp(`^${name}`) });

test('lists signups with status counts and paginates', async ({ page }) => {
  await expect(page.locator('tbody tr')).toHaveCount(25);
  await expect(page.getByText(/1–25 of 84 signups/)).toBeVisible();
  await expect(statusChip(page, 'Completed')).toContainText('28');
  await page.getByRole('button', { name: 'Next page' }).click();
  await expect(page.getByText(/26–50 of 84/)).toBeVisible();
  await expect(page).toHaveURL(/page=2/);
});

test('status chips, search and the domain-choice filter narrow the list and live in the URL', async ({ page }) => {
  await statusChip(page, 'Waitlist').click();
  await expect(page).toHaveURL(/status=waitlist/);
  await expect(statusChip(page, 'Waitlist')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('tbody tr td:nth-child(4)').first()).toHaveText(/Waitlist/);
  await expect(page.locator('tbody tr td:nth-child(4):not(:has-text("Waitlist"))')).toHaveCount(0);
  await page.getByRole('button', { name: 'Clear', exact: true }).click();
  await page.getByLabel('Search signups').fill('northwind');
  await expect(page).toHaveURL(/q=northwind/);
  await expect(page.locator('tbody tr')).toHaveCount(1);
  await page.getByRole('button', { name: 'Clear', exact: true }).click();
  await page.getByLabel('Domain choice').click();
  await page.getByRole('option', { name: 'No domain' }).click();
  await expect(page).toHaveURL(/choice=none/);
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

test('a row opens the detail drawer with contact, company, domain and the event timeline', async ({ page }) => {
  await page.getByLabel('Search signups').fill('northwind');
  await expect(page.locator('tbody tr')).toHaveCount(1);
  await page.locator('tbody tr').first().click();
  const drawer = page.getByRole('dialog');
  await expect(drawer.getByRole('heading', { name: /@northwind-logistics\.example/ })).toBeVisible();
  for (const h of ['Contact', 'Company', 'Domain', 'Dates', 'Timeline']) await expect(drawer.getByRole('heading', { name: h })).toBeVisible();
  await expect(drawer.getByText('Current provider')).toBeVisible();
  await expect(drawer.getByText('Planned mailboxes')).toBeVisible();
  await expect(drawer.getByRole('list', { name: 'Timeline' }).getByRole('listitem').first()).toBeVisible();
  await expect(drawer.getByRole('link', { name: 'Open workspace' })).toBeVisible();
  await expect(drawer.getByRole('button', { name: /Resend|Approve|Block/ })).toHaveCount(0); // a completed signup has no actions that make sense
  await page.keyboard.press('Escape');
  await expect(drawer).toHaveCount(0);
  await expect(page).not.toHaveURL(/id=/);
});

test('a deep link opens the drawer directly', async ({ page }) => {
  await page.locator('tbody tr').first().click();
  expect(page.url()).toMatch(/id=[0-9a-f]{16}/);
  await page.reload();
  await expect(page.getByRole('dialog')).toBeVisible();
});

test('approving a waitlist request creates a code, shown once, and is audited', async ({ page }) => {
  await statusChip(page, 'Waitlist').click();
  await expect(page.locator('tbody tr').first()).toContainText('Waitlist');
  await page.locator('tbody tr').first().click();
  const drawer = page.getByRole('dialog', { name: /@/ });
  await drawer.getByRole('button', { name: 'Approve' }).click();
  await page.getByRole('alertdialog').getByRole('button', { name: 'Approve and send code' }).click();
  await expect(page.locator('[data-invite-code]')).toHaveText(/^FLR-[0-9A-F]{12}$/);
  await expect(page.getByRole('dialog', { name: 'Approved' })).toContainText('Emailed to');
  await page.getByRole('button', { name: 'Done' }).click();
  await expect(drawer.getByText('Approved').first()).toBeVisible();
  await expect(drawer.getByRole('button', { name: 'Approve' })).toHaveCount(0);
  await page.goto('/settings/audit');
  await expect(page.locator('[data-audit="signup.approve"]').first()).toBeVisible();
});

test('blocking offers the address or the domain and records it on the blocklist', async ({ page }) => {
  await statusChip(page, 'In progress').click();
  await expect(page.locator('tbody tr').first()).toContainText('In progress');
  await page.locator('tbody tr').first().click();
  const drawer = page.getByRole('dialog', { name: /@/ });
  await drawer.getByRole('button', { name: 'Block', exact: true }).click();
  const dlg = page.getByRole('alertdialog');
  await expect(dlg.getByRole('radio', { name: /contact address/ })).toBeChecked();
  await dlg.getByRole('radio', { name: /The domain/ }).click();
  await dlg.getByLabel(/Note/).fill('Abuse report');
  await dlg.getByRole('button', { name: 'Block', exact: true }).click();
  await expect(page.getByText(/^Blocked /)).toBeVisible();
  await page.goto('/settings/blocklist');
  await expect(page.locator('tbody tr').filter({ hasText: 'Abuse report' })).toBeVisible();
});

test('resend sends a fresh resume link for a signup in progress and is refused for waitlist', async ({ page }) => {
  await statusChip(page, 'Abandoned').click();
  await expect(page.locator('tbody tr').first()).toContainText('Abandoned');
  await page.locator('tbody tr').first().click();
  await page.getByRole('button', { name: 'Resend resume link' }).click();
  await expect(page.getByText(/Resume link emailed to/)).toBeVisible();
  await page.keyboard.press('Escape');
  await statusChip(page, 'Waitlist').click();
  await page.locator('tbody tr').first().click();
  await expect(page.getByRole('button', { name: 'Resend resume link' })).toHaveCount(0);
});

test('export downloads a CSV of the current filter', async ({ page }) => {
  await page.getByLabel('Search signups').fill('example.org');
  await expect(page).toHaveURL(/q=/);
  await expect(page.getByText(/of \d+ signups/)).toBeVisible();
  const [dl] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Export CSV' }).click()]);
  expect(dl.suggestedFilename()).toBe('signups.csv');
  const csv = readFileSync((await dl.path())!, 'utf8').trim().split('\n');
  expect(csv[0]).toContain('id,status,step,contact');
  expect(csv.length).toBeGreaterThan(1);
  for (const line of csv.slice(1)) expect(line.toLowerCase()).toContain('example.org');
  await expect(page.getByText('Signups exported to CSV.')).toBeVisible();
});
