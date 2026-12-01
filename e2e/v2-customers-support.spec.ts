import { test, expect, mock, signIn } from './fixtures';

test('people: search, filters, link to organization', async ({ page }) => {
  await signIn(page, '/people');
  await expect(page.getByRole('heading', { name: 'People', level: 1 })).toBeVisible();
  await expect(page.locator('tbody tr').first()).toBeVisible();
  await expect(page.getByText(/of \d+ people/)).toBeVisible();
  await page.getByLabel('Two-step sign-in').click(); await page.getByRole('option', { name: 'Two-step off' }).click();
  await expect(page).toHaveURL(/twoFactor=off/);
  await expect(page.locator('tbody tr').first()).toBeVisible();
  await expect(page.locator('tbody tr td:nth-child(5)').first()).toHaveText('Off');
  await page.getByLabel('Search people').fill('zzz-no-such-person');
  await expect(page.getByText('No people match these filters')).toBeVisible();
  await page.getByRole('button', { name: 'Clear filters' }).click();
  await page.locator('tbody tr').first().getByRole('link').click();
  await expect(page).toHaveURL(/\/organizations\/ws_/);
});

test('people: not available on a server without v2', async ({ page }) => {
  await mock('fail', { prefix: '/op/v1/people', status: 404, count: 5 });
  await signIn(page, '/people');
  await expect(page.locator('[data-state="unavailable"]')).toContainText('Not available on this server yet');
});

test('domains: chips filter and rows link to the domains tab', async ({ page }) => {
  await signIn(page, '/domains');
  await expect(page.locator('tbody tr').first()).toBeVisible();
  await page.getByRole('group', { name: 'Filter by problem' }).getByRole('button', { name: /^Records failing/ }).click();
  await expect(page).toHaveURL(/problem=records/);
  await expect(page.locator('tbody tr').first()).toContainText('failing');
  await page.getByRole('group', { name: 'Filter by problem' }).getByRole('button', { name: /^Claim expiring/ }).click();
  await expect(page.locator('tbody tr').first()).toContainText('Claim ends in');
  await page.locator('tbody tr').first().locator('a').first().click();
  await expect(page).toHaveURL(/\/organizations\/ws_[^/]+\/domains/);
});

test('domains: unavailable', async ({ page }) => {
  await mock('fail', { prefix: '/op/v1/domains', status: 404, count: 5 });
  await signIn(page, '/domains');
  await expect(page.locator('[data-state="unavailable"]')).toBeVisible();
});

test('requests: status tabs, drawer, sidebar badge', async ({ page }) => {
  await signIn(page, '/support/requests');
  await expect(page.locator('tbody tr').first()).toBeVisible();
  await expect(page.getByRole('navigation', { name: 'Main' }).locator('[data-badge="requests"]')).toBeVisible();
  await page.getByRole('group', { name: 'Filter by status' }).getByRole('button', { name: /^Open/ }).click();
  await expect(page.locator('tbody tr').first()).toContainText('Open');
  await page.locator('tbody tr').first().click();
  const dlg = page.getByRole('dialog');
  await expect(dlg.getByText('Requester')).toBeVisible();
  await expect(dlg.getByText(/will be added when requests are handled/)).toBeVisible();
  await page.keyboard.press('Escape');
  await page.getByLabel('Search requests').fill('zzz-nothing');
  await expect(page.getByText('No requests match these filters')).toBeVisible();
});

test('requests: unavailable', async ({ page }) => {
  await mock('fail', { prefix: '/op/v1/support/requests', status: 404, count: 5 });
  await signIn(page, '/support/requests');
  await expect(page.locator('[data-state="unavailable"]')).toBeVisible();
});

test('conversations: filter by who handled it and read a transcript', async ({ page }) => {
  await signIn(page, '/support/conversations');
  await expect(page.getByText(/in-house assistant/)).toBeVisible();
  await expect(page.locator('tbody tr').first()).toBeVisible();
  await page.getByLabel('Handled by').click(); await page.getByRole('option', { name: 'Handed to staff' }).click();
  await expect(page.locator('tbody tr').first()).toContainText('Handed to staff');
  await page.locator('tbody tr').first().click();
  await expect(page.getByRole('dialog').getByRole('list', { name: 'Transcript' })).toBeVisible();
  await expect(page.getByRole('dialog').getByText('Customer', { exact: true }).first()).toBeVisible();
});

test('roles: cards, matrix, own role highlighted, works for read-only staff', async ({ page }) => {
  await signIn(page, '/staff/roles', 'readonly');
  await expect(page.locator('[data-role-card]')).toHaveCount(4);
  await expect(page.locator('[data-role-card="readonly"]')).toContainText('Your role');
  const row = page.locator('[data-perm="settings.signup_policy"]');
  await expect(row.getByText('Owner can', { exact: true })).toBeAttached();
  await expect(row.getByText('Support cannot', { exact: true })).toBeAttached();
  await expect(page.getByText(/denied attempts are recorded in the audit log/)).toBeVisible();
});

test('roles: unavailable', async ({ page }) => {
  await mock('fail', { prefix: '/op/v1/roles', status: 404, count: 5 });
  await signIn(page, '/staff/roles');
  await expect(page.locator('[data-state="unavailable"]')).toBeVisible();
});
