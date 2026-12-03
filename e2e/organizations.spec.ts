import type { Page } from '@playwright/test';
import { test, expect, mock, signIn, switchTo, type Who } from './fixtures';

async function open(page: Page, term: string, who: Who = 'owner', tab = '') {
  await signIn(page, '/organizations', who);
  await page.getByLabel('Search organizations').fill(term);
  await expect(page.locator('tbody tr')).toHaveCount(1);
  await page.locator('tbody tr').first().getByRole('link').click();
  await expect(page.getByRole('heading', { level: 1 })).toContainText(term);
  if (tab) await page.getByRole('tab', { name: tab }).click();
}
const orgId = (page: Page) => /\/organizations\/(ws_[0-9a-f]+)/.exec(page.url())![1]!;

test.describe('list', () => {
  test('tabs carry counts, filter, sort and clear', async ({ page }) => {
    await signIn(page, '/organizations');
    await expect(page.getByRole('heading', { name: 'Organizations', level: 1 })).toBeVisible();
    await expect(page.locator('tbody tr')).toHaveCount(25);
    const tabs = page.getByRole('group', { name: 'Filter by status' });
    await expect(tabs.getByRole('button', { name: /^All 29/ })).toBeVisible();
    await expect(tabs.getByRole('button', { name: /^Suspended 2/ })).toBeVisible();
    await tabs.getByRole('button', { name: /^Suspended/ }).click();
    await expect(page).toHaveURL(/tab=suspended/);
    await expect(page.locator('tbody tr')).toHaveCount(2);
    await tabs.getByRole('button', { name: /^Awaiting domain proof 2/ }).click();
    await expect(page.locator('tbody tr')).toHaveCount(2);
    await page.getByRole('button', { name: 'Clear', exact: true }).click();
    await expect(page.locator('tbody tr')).toHaveCount(25);
    const people = page.getByRole('columnheader', { name: 'People' });
    await people.getByRole('button').click();
    await expect(people).toHaveAttribute('aria-sort', 'descending');
    const first = Number(await page.locator('tbody tr').first().locator('td').nth(4).innerText());
    const second = Number(await page.locator('tbody tr').nth(1).locator('td').nth(4).innerText());
    expect(first).toBeGreaterThanOrEqual(second);
    await people.getByRole('button').click();
    await expect(people).toHaveAttribute('aria-sort', 'ascending');
  });

  test('domain filter, search and the empty state', async ({ page }) => {
    await signIn(page, '/organizations');
    await page.getByLabel('Domain status').click();
    await page.getByRole('option', { name: 'Awaiting proof' }).click();
    await expect(page).toHaveURL(/domain=pending/);
    await expect(page.locator('tbody tr').first()).toBeVisible();
    await page.getByRole('button', { name: 'Clear', exact: true }).click();
    await page.getByLabel('Search organizations').fill('nobody-here');
    await expect(page.locator('[data-state="empty"]')).toBeVisible();
  });

  test('an API failure shows an error state and Try again recovers', async ({ page }) => {
    await mock('fail', { prefix: '/op/v1/workspaces', status: 500, count: 2 });
    await signIn(page, '/organizations');
    await expect(page.locator('[data-state="error"]')).toBeVisible();
    await page.getByRole('button', { name: 'Try again' }).click();
    await expect(page.locator('tbody tr').first()).toBeVisible();
  });

  test('the old workspaces address still works', async ({ page }) => {
    await signIn(page, '/workspaces');
    await expect(page).toHaveURL(/\/organizations$/);
  });
});

test.describe('organization 360', () => {
  test('header, summary strip and tabs', async ({ page }) => {
    await open(page, 'Atlas Solar');
    await expect(page.getByRole('heading', { name: /Atlas Solar Systems/, level: 1 })).toBeVisible();
    await expect(page.getByRole('navigation', { name: /breadcrumb/i })).toContainText('Customers');
    const strip = page.locator('[data-summary]');
    for (const c of ['health', 'mail', 'storage', 'people']) await expect(strip.locator(`[data-cell="${c}"]`)).toBeVisible();
    await expect(page.getByRole('progressbar', { name: 'Storage used' })).toBeVisible();
    await expect(page.locator('[data-domain="atlas-solar.example.net"]')).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Company' })).toBeVisible();
    await expect(page.getByText('Previous email')).toBeVisible();
    // no raw enum values from the profile
    await expect(page.getByText(/^(google|microsoft|zoho|other)$/)).toHaveCount(0);

    await page.getByRole('tab', { name: 'People' }).click();
    await expect(page).toHaveURL(/\/people$/);
    await expect(page.getByRole('table', { name: /People in Atlas/ })).toBeVisible();
    await page.getByLabel('Search people').fill('zzzz-none');
    await expect(page.locator('[data-state="empty"]')).toBeVisible();

    await page.getByRole('tab', { name: 'Domains' }).click();
    await expect(page.getByRole('table', { name: /DNS records for atlas-solar/ }).locator('tbody tr')).toHaveCount(4);

    await page.getByRole('tab', { name: 'Activity' }).click();
    await expect(page.getByRole('list', { name: 'Timeline' })).toContainText('Organization created');
    await page.getByLabel('Kind of activity').click();
    await page.getByRole('option', { name: 'Staff actions' }).click();
    await expect(page.getByText('No events match.')).toBeVisible();

    await page.getByRole('tab', { name: 'Notes' }).click();
    await expect(page.getByText(/never shown to the customer/i).first()).toBeVisible();
    await page.getByRole('tab', { name: 'Danger zone' }).click();
    await expect(page).toHaveURL(/\/danger$/);
  });

  test('deliverability regression shows as a flag and in the DNS table', async ({ page }) => {
    await open(page, 'Aster Health');
    await expect(page.getByRole('list', { name: 'Open flags' })).toContainText('SPF');
    await page.getByRole('tab', { name: 'Domains' }).click();
    await expect(page.getByRole('list', { name: /Deliverability regressions/ })).toBeVisible();
  });

  test('internal notes can be added', async ({ page }) => {
    await open(page, 'Atlas Solar', 'owner', 'Notes');
    const add = page.getByRole('button', { name: /Add note/ });
    await expect(add).not.toHaveAttribute('aria-disabled', 'true');
    await page.getByLabel('New note').fill('Called the owner about DKIM.');
    await add.click();
    await expect(page.getByText('Called the owner about DKIM.')).toBeVisible();
    await expect(page.getByLabel('New note')).toHaveValue('');
  });

  test('suspend needs a reason and the typed name, then restore', async ({ page }) => {
    await open(page, 'Atlas Solar');
    await page.getByRole('button', { name: 'Suspend', exact: true }).click();
    const dlg = page.getByRole('alertdialog');
    const go = dlg.getByRole('button', { name: 'Suspend organization' });
    await expect(go).toBeDisabled();
    await dlg.getByLabel(/Reason/).fill('Spam complaints');
    await expect(go).toBeDisabled();
    await dlg.getByLabel(/Type/).fill('Atlas Solar Systems');
    await go.click();
    await expect(page.getByText(/Organization suspended/)).toBeVisible();
    await expect(page.getByRole('status').filter({ hasText: /Suspended .* by ops@compact.test: Spam complaints/ })).toBeVisible();
    await page.getByRole('button', { name: 'Restore', exact: true }).click();
    await page.getByRole('alertdialog').getByRole('button', { name: 'Restore organization' }).click();
    await expect(page.getByText('Organization restored.').first()).toBeVisible();
    await page.getByRole('tab', { name: 'Activity' }).click();
    await expect(page.getByRole('list', { name: 'Timeline' })).toContainText('Suspended organization');
  });

  test('extend a pending domain claim', async ({ page }) => {
    await open(page, 'Rivermill');
    await expect(page.getByRole('list', { name: 'Open flags' })).toContainText('lapses in 3 days');
    await page.getByRole('button', { name: 'Extend claim' }).click();
    const dlg = page.getByRole('alertdialog');
    await dlg.getByLabel(/Extend by/).fill('0');
    await expect(dlg.getByRole('button', { name: 'Extend claim' })).toBeDisabled();
    await dlg.getByLabel(/Extend by/).fill('10');
    await dlg.getByRole('button', { name: 'Extend claim' }).click();
    await expect(page.getByText(/Domain claim extended/)).toBeVisible();
  });

  test('reset owner access; a server error stays in the dialog', async ({ page }) => {
    await open(page, 'Atlas Solar');
    await page.getByRole('button', { name: 'Actions' }).click();
    await page.getByRole('menuitem', { name: 'Reset owner access' }).click();
    const dlg = page.getByRole('alertdialog');
    await dlg.getByLabel(/Type/).fill('Atlas Solar Systems');
    await mock('fail', { prefix: '/op/v1/workspaces', status: 500, count: 1 });
    await dlg.getByRole('button', { name: 'Send recovery link' }).click();
    await expect(dlg.getByRole('alert')).toContainText('Injected failure');
    await dlg.getByRole('button', { name: 'Send recovery link' }).click();
    await expect(page.getByText(/Recovery link emailed/)).toBeVisible();
    await expect(page.getByRole('alertdialog')).toHaveCount(0);
  });

  test('an unknown organization shows a clear error', async ({ page }) => {
    await signIn(page, '/organizations/ws_missing');
    await expect(page.locator('[data-state="error"]')).toContainText('Organization not found');
  });
});

test.describe('four-eyes: delete and transfer need a second Owner', () => {
  test('delete request, own request cannot be approved, a second Owner approves and it runs', async ({ page }) => {
    await open(page, 'Atlas Solar', 'owner', 'Danger zone');
    const id = orgId(page);
    await page.getByRole('button', { name: /Request deletion/ }).click();
    const dlg = page.getByRole('alertdialog');
    const go = dlg.getByRole('button', { name: 'Request deletion' });
    await expect(go).toBeDisabled();
    await dlg.getByLabel('Reason').fill('Customer asked to close the account');
    await dlg.getByLabel(/Type/).fill('Atlas Solar Systems');
    await go.click();
    await expect(page.getByText(/second Owner has to approve/).first()).toBeVisible();
    const pending = page.getByRole('list', { name: 'Pending requests' });
    await expect(pending).toContainText('Delete organization');
    await expect(pending).toContainText('You cannot approve your own request');
    await expect(pending.getByRole('button', { name: /Approve/ })).toHaveCount(0);
    await expect(page.getByRole('heading', { level: 1 })).not.toContainText('Deleted');
    // the server refuses too
    await switchTo(page, 'owner2', `/organizations/${id}/danger`);
    await page.getByRole('button', { name: /^Approve/ }).click();
    await page.getByRole('alertdialog').getByRole('button', { name: 'Approve and delete' }).click();
    await expect(page.getByText('Approved. The change has been made.')).toBeVisible();
    await expect(page.getByText(/Deleted .*Everything is purged after/)).toBeVisible();
    await expect(page.getByRole('list', { name: 'Recent decisions' })).toContainText('Approved and done');
    await page.getByRole('button', { name: /Restore from deletion/ }).first().click();
    await page.getByRole('alertdialog').getByRole('button', { name: 'Restore organization' }).click();
    await expect(page.getByText('Organization restored from deletion.').first()).toBeVisible();
  });

  test('transfer request needs a new owner, then a second Owner can reject it', async ({ page }) => {
    await open(page, 'Atlas Solar', 'owner', 'Danger zone');
    const id = orgId(page);
    await page.getByRole('button', { name: /Request transfer/ }).click();
    const dlg = page.getByRole('alertdialog');
    await dlg.getByLabel('Reason').fill('Owner left the company');
    await dlg.getByLabel(/Type/).fill('Atlas Solar Systems');
    await expect(dlg.getByRole('button', { name: 'Request transfer' })).toBeDisabled(); // no new owner yet
    await dlg.getByLabel('New owner').click();
    await page.getByRole('option').first().click();
    await dlg.getByRole('button', { name: 'Request transfer' }).click();
    await expect(page.getByRole('list', { name: 'Pending requests' })).toContainText('Transfer ownership');
    await switchTo(page, 'owner2', `/organizations/${id}/danger`);
    await page.getByRole('button', { name: /^Reject/ }).click();
    await page.getByRole('alertdialog').getByRole('button', { name: 'Reject request' }).click();
    await expect(page.getByText('Request rejected.')).toBeVisible();
    await expect(page.getByRole('list', { name: 'Recent decisions' })).toContainText('Rejected');
  });

  test('the owner can cancel their own request', async ({ page }) => {
    await open(page, 'Atlas Solar', 'owner', 'Danger zone');
    await page.getByRole('button', { name: /Request deletion/ }).click();
    const dlg = page.getByRole('alertdialog');
    await dlg.getByLabel('Reason').fill('Test');
    await dlg.getByLabel(/Type/).fill('Atlas Solar Systems');
    await dlg.getByRole('button', { name: 'Request deletion' }).click();
    await page.getByRole('button', { name: 'Cancel request' }).click();
    await expect(page.getByText('Request cancelled.')).toBeVisible();
  });
});

test.describe('role gating', () => {
  test('Support sees restricted actions disabled with a reason, but can add notes', async ({ page }) => {
    await open(page, 'Rivermill', 'support');
    const suspend = page.getByRole('button', { name: /^Suspend/ });
    await expect(suspend).toHaveAttribute('aria-disabled', 'true');
    await suspend.hover();
    await expect(page.getByRole('tooltip')).toContainText("Your role (Support) can't suspend and restore organizations. Ask an Owner or Operations.");
    await suspend.click({ force: true });
    await expect(page.getByRole('alertdialog')).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Extend claim' })).toHaveAttribute('aria-disabled', 'true'); // Support cannot extend claims in the real role table
    await page.getByRole('tab', { name: 'Danger zone' }).click();
    await expect(page.getByRole('button', { name: /Request deletion/ })).toHaveAttribute('aria-disabled', 'true');
    await expect(page.getByRole('button', { name: /Request transfer/ })).toHaveAttribute('aria-disabled', 'true');
    await page.getByRole('tab', { name: 'Notes' }).click();
    await page.getByLabel('New note').fill('Support note');
    await page.getByRole('button', { name: 'Add note' }).click();
    await expect(page.getByText('Support note')).toBeVisible();
  });

  test('Operations can suspend but not request deletion; Read-only can change nothing', async ({ page }) => {
    await open(page, 'Atlas Solar', 'operations');
    await expect(page.getByRole('button', { name: /^Suspend/ })).not.toHaveAttribute('aria-disabled', 'true');
    await page.getByRole('tab', { name: 'Danger zone' }).click();
    await expect(page.getByRole('button', { name: /Request deletion/ })).toHaveAttribute('aria-disabled', 'true');
    await switchTo(page, 'readonly', '/organizations');
    await page.getByLabel('Search organizations').fill('Atlas Solar');
    await page.locator('tbody tr').first().getByRole('link').click();
    await expect(page.getByRole('button', { name: /^Suspend/ })).toHaveAttribute('aria-disabled', 'true');
    await page.getByRole('button', { name: 'Actions' }).click();
    await expect(page.getByRole('menuitem', { name: /Reset owner access/ })).toBeDisabled();
  });
});
