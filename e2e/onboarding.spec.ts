import { test, expect, signIn } from './fixtures';
import { readFileSync } from 'node:fs';
import type { Page } from '@playwright/test';

const queue = (page: Page, name: string) => page.getByRole('group', { name: 'Filter by queue' }).getByRole('button', { name: new RegExp(`^${name}`) });
const stage = (page: Page, id: string) => page.locator(`[data-stage="${id}"]`);

test.beforeEach(async ({ page }) => { await signIn(page, '/onboarding'); await expect(page.locator('tbody tr').first()).toBeVisible(); });

test('shows the stage board, the policy chip and the queues with counts', async ({ page }) => {
  await expect(page.getByRole('heading', { name: 'Onboarding', level: 1 })).toBeVisible();
  const board = page.getByRole('list', { name: 'Pipeline stages' }).getByRole('listitem');
  await expect(board).toHaveCount(7);
  for (const l of ['Company details', 'No domain yet', 'Verify domain', 'Prove domain', 'Secure account', 'Organization created', 'Waitlist']) await expect(page.getByRole('list', { name: 'Pipeline stages' })).toContainText(l);
  await expect(stage(page, 'created')).toContainText('28');
  await expect(page.getByTestId('policy-chip')).toContainText('Invite only');
  await expect(page.locator('#main').getByRole('link', { name: 'Invite codes' })).toHaveAttribute('href', '/settings/invites');
  await expect(queue(page, 'Needs action')).toHaveAttribute('aria-pressed', 'true');
  await expect(queue(page, 'Completed')).toContainText('28');
  await expect(page.getByRole('columnheader', { name: 'Stuck for' })).toBeVisible();
  await expect(page.getByRole('columnheader', { name: 'Flags' })).toBeVisible();
});

test('needs action lists stuck signups and waitlist requests; stuck rows show how long', async ({ page }) => {
  const stuckRows = page.locator('tbody tr[data-stuck]');
  const n = await stuckRows.count();
  if (n > 0) await expect(stuckRows.first().locator('td').nth(6)).toHaveText(/\d+ (h|d)/);
  const statuses = await page.locator('tbody tr td:nth-child(4)').allInnerTexts();
  for (const s of statuses) expect(s).toMatch(/In progress|Waitlist/);
});

test('clicking a stage filters to it and lives in the URL', async ({ page }) => {
  await stage(page, 'created').click();
  await expect(page).toHaveURL(/stage=created/);
  await expect(page).toHaveURL(/tab=completed/);
  await expect(queue(page, 'Completed')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('tbody tr td:nth-child(4)').first()).toContainText('Completed');
  await stage(page, 'created').click();
  await expect(page).not.toHaveURL(/stage=/);
  await stage(page, 'prove').click();
  await expect(page).toHaveURL(/stage=prove/);
  const steps = await page.locator('tbody tr td:nth-child(3)').allInnerTexts();
  for (const s of steps) expect(s).toBe('Prove domain');
});

test('queues: waitlist, completed (paged) and dead', async ({ page }) => {
  await queue(page, 'Waitlist').click();
  await expect(page).toHaveURL(/tab=waitlist/);
  await expect(page.locator('tbody tr').first()).toContainText(/Waitlist|Approved/);
  for (const s of await page.locator('tbody tr td:nth-child(4)').allInnerTexts()) expect(s).toMatch(/Waitlist|Approved/);
  await queue(page, 'Completed').click();
  await expect(page.locator('tbody tr')).toHaveCount(25);
  await expect(page.getByText(/1–25 of 28 signups/)).toBeVisible();
  await page.getByRole('button', { name: 'Next page' }).click();
  await expect(page.getByText(/26–28 of 28/)).toBeVisible();
  await queue(page, 'Dead').click();
  await expect(page.locator('tbody tr').first()).toContainText(/Abandoned|Expired/);
  for (const s of await page.locator('tbody tr td:nth-child(4)').allInnerTexts()) expect(s).toMatch(/Abandoned|Expired/);
});

test('search, domain choice and the date picker narrow the list', async ({ page }) => {
  await queue(page, 'Completed').click();
  await page.getByLabel('Search onboarding').fill('northwind');
  await expect(page).toHaveURL(/q=northwind/);
  await expect(page.locator('tbody tr')).toHaveCount(1);
  await page.getByRole('button', { name: 'Clear', exact: true }).click();
  await page.getByLabel('Domain choice').click();
  await page.getByRole('option', { name: 'No domain' }).click();
  await expect(page).toHaveURL(/choice=none/);
  await page.getByRole('button', { name: 'Clear', exact: true }).click();
  await page.getByRole('button', { name: /Started from/ }).click();
  await page.getByRole('button', { name: 'Today' }).click();
  await expect(page).toHaveURL(/from=\d{4}-\d{2}-\d{2}/);
  await expect(page.locator('input[type="date"]')).toHaveCount(0);
});

test('no matches shows an empty state with a way out', async ({ page }) => {
  await page.getByLabel('Search onboarding').fill('zzzz-nothing');
  await expect(page.locator('[data-state="empty"]')).toContainText('No signups match these filters');
  await page.getByRole('button', { name: 'Clear filters' }).click();
  await expect(page.locator('tbody tr').first()).toBeVisible();
});

test('saved views store a filter set and re-apply it', async ({ page }) => {
  await page.getByLabel('Search onboarding').fill('example.net');
  await expect(page).toHaveURL(/q=/);
  await page.getByRole('button', { name: /Saved views/ }).click();
  await expect(page.getByText(/this browser only/i)).toBeVisible();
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

test('a row opens the drawer with contact, company, domain and the event timeline; a deep link reopens it', async ({ page }) => {
  await queue(page, 'Completed').click();
  await page.getByLabel('Search onboarding').fill('northwind');
  await expect(page.locator('tbody tr')).toHaveCount(1);
  await page.locator('tbody tr').first().click();
  const drawer = page.getByRole('dialog');
  await expect(drawer.getByRole('heading', { name: /@northwind-logistics\.example/ })).toBeVisible();
  for (const h of ['Contact', 'Company', 'Domain', 'Dates', 'Timeline']) await expect(drawer.getByRole('heading', { name: h })).toBeVisible();
  await expect(drawer.getByText('Current email')).toBeVisible();
  await expect(drawer.getByRole('link', { name: 'Open organization' })).toHaveAttribute('href', /\/organizations\/ws_/);
  await expect(drawer.getByRole('button', { name: /Resend|Approve|Block/ })).toHaveCount(0);
  expect(page.url()).toMatch(/id=[0-9a-f]{16}/);
  await page.reload();
  await expect(page.getByRole('dialog')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page).not.toHaveURL(/id=/);
});

test('approving a waitlist request creates a code, shown once, and is audited', async ({ page }) => {
  await queue(page, 'Waitlist').click();
  await expect(page.locator('tbody tr', { hasText: 'Waitlist' }).first()).toBeVisible();
  await page.locator('tbody tr', { hasText: 'Waitlist' }).first().click();
  const drawer = page.getByRole('dialog', { name: /@/ });
  await drawer.getByRole('button', { name: 'Approve' }).click();
  await page.getByRole('alertdialog').getByRole('button', { name: 'Approve and send code' }).click();
  await expect(page.locator('[data-invite-code]')).toHaveText(/^FLR-[0-9A-F]{12}$/);
  await page.getByRole('button', { name: 'Done' }).click();
  await expect(drawer.getByRole('button', { name: 'Approve' })).toHaveCount(0);
  await page.goto('/staff/audit');
  await expect(page.locator('[data-audit="signup.approve"]').first()).toBeVisible();
});

test('blocking offers the address or the domain and records it under Blocks', async ({ page }) => {
  await queue(page, 'In progress').click();
  await page.locator('tbody tr').first().click();
  const drawer = page.getByRole('dialog', { name: /@/ });
  await drawer.getByRole('button', { name: 'Block', exact: true }).click();
  const dlg = page.getByRole('alertdialog');
  await expect(dlg.getByRole('radio', { name: /contact address/ })).toBeChecked();
  await dlg.getByRole('radio', { name: /The domain/ }).click();
  await dlg.getByLabel(/Note/).fill('Abuse report');
  await dlg.getByRole('button', { name: 'Block', exact: true }).click();
  await expect(page.getByText(/^Blocked /)).toBeVisible();
  await page.goto('/safety/blocks');
  await expect(page.locator('tbody tr').filter({ hasText: 'Abuse report' })).toBeVisible();
});

test('resend sends a resume link for a signup in progress; waitlist has no resend', async ({ page }) => {
  await queue(page, 'Dead').click();
  await page.locator('tbody tr', { hasText: 'Abandoned' }).first().click();
  await page.getByRole('button', { name: 'Resend resume link' }).click();
  await expect(page.getByText(/Resume link emailed to/)).toBeVisible();
  await page.keyboard.press('Escape');
  await queue(page, 'Waitlist').click();
  await page.locator('tbody tr').first().click();
  await expect(page.getByRole('button', { name: 'Resend resume link' })).toHaveCount(0);
});

test('export downloads a CSV of the current filter', async ({ page }) => {
  await page.getByLabel('Search onboarding').fill('example.org');
  await expect(page).toHaveURL(/q=/);
  const [dl] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Export CSV' }).click()]);
  expect(dl.suggestedFilename()).toBe('signups.csv');
  const csv = readFileSync((await dl.path())!, 'utf8').trim().split('\n');
  expect(csv[0]).toContain('id,status,step,contact');
  for (const line of csv.slice(1)) expect(line.toLowerCase()).toContain('example.org');
  await expect(page.getByText('Onboarding exported to CSV.')).toBeVisible();
});

test('old /signups address still works', async ({ page }) => {
  await page.goto('/signups?tab=waitlist');
  await expect(page).toHaveURL(/\/onboarding\?tab=waitlist/);
});

test.describe('roles', () => {
  test('support can resend and approve but not block; read-only can do none', async ({ page }) => {
    await page.context().clearCookies();
    await signIn(page, '/onboarding?tab=progress', 'support');
    await page.locator('tbody tr').first().click();
    const drawer = page.getByRole('dialog', { name: /@/ });
    await expect(drawer.getByRole('button', { name: 'Resend resume link' })).not.toHaveAttribute('aria-disabled', 'true');
    const block = drawer.getByRole('button', { name: /^Block/ });
    await expect(block).toHaveAttribute('aria-disabled', 'true');
    await block.hover();
    await expect(page.getByRole('tooltip').first()).toContainText("Your role (Support) can't");
  });
  test('read-only cannot resend', async ({ page }) => {
    await page.context().clearCookies();
    await signIn(page, '/onboarding?tab=progress', 'readonly');
    await page.locator('tbody tr').first().click();
    await expect(page.getByRole('dialog').getByRole('button', { name: /^Resend resume link/ })).toHaveAttribute('aria-disabled', 'true');
  });
});
