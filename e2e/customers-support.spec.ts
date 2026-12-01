import { test, expect, mock, signIn } from './fixtures';

test('people: search, filters, link to organization', async ({ page }) => {
  await signIn(page, '/people');
  await expect(page.getByRole('heading', { name: 'People', level: 1 })).toBeVisible();
  await expect(page.locator('tbody tr').first()).toBeVisible();
  await expect(page.getByText(/of \d+ people/)).toBeVisible();
  await page.getByLabel('Two-step sign-in').click(); await page.getByRole('option', { name: 'Two-step off' }).click();
  await expect(page).toHaveURL(/twoFactor=off/);
  await expect(page.locator('tbody tr td:nth-child(5)').first()).toHaveText('Off');
  await page.getByLabel('Status').click(); await page.getByRole('option', { name: 'Suspended', exact: true }).click();
  await expect(page).toHaveURL(/status=suspended/);
  await page.getByRole('button', { name: 'Clear' }).click();
  await page.getByLabel('Search people').fill('zzz-no-such-person');
  await expect(page.getByText('No people match these filters')).toBeVisible();
  await page.getByRole('button', { name: 'Clear filters' }).click();
  await page.locator('tbody tr').first().getByRole('link').click();
  await expect(page).toHaveURL(/\/organizations\/ws_/);
});

test('people: not available on a server without it', async ({ page }) => {
  await mock('fail', { prefix: '/op/v1/people', status: 404, count: 5 });
  await signIn(page, '/people');
  await expect(page.locator('[data-state="unavailable"]')).toContainText('Not available on this server yet');
});

test('domains: needs-a-look and status filters, rows link to the domains tab', async ({ page }) => {
  await signIn(page, '/domains');
  await expect(page.locator('tbody tr').first()).toBeVisible();
  await page.getByRole('group', { name: 'Filter by problem' }).getByRole('button', { name: 'Needs a look' }).click();
  await expect(page).toHaveURL(/problems=1/);
  await expect(page.locator('tbody tr').first()).toContainText(/Records failing|used to pass|Claim lapsing soon/);
  await page.getByRole('group', { name: 'Filter by problem' }).getByRole('button', { name: 'All domains' }).click();
  await page.getByLabel('Domain status').click(); await page.getByRole('option', { name: 'Awaiting proof' }).click();
  await expect(page).toHaveURL(/status=pending/);
  await page.locator('tbody tr').first().locator('a').first().click();
  await expect(page).toHaveURL(/\/organizations\/ws_[^/]+\/domains/);
});

test('domains: unavailable', async ({ page }) => {
  await mock('fail', { prefix: '/op/v1/domains', status: 404, count: 5 });
  await signIn(page, '/domains');
  await expect(page.locator('[data-state="unavailable"]')).toBeVisible();
});

test('support: requests and conversations are honest shells for the future assistant', async ({ page }) => {
  await signIn(page, '/support/requests');
  await expect(page.getByRole('heading', { name: 'Requests', level: 1 })).toBeVisible();
  await expect(page.locator('[data-state="unavailable"]')).toContainText('Support requests are not available yet');
  await expect(page.locator('[data-state="unavailable"]')).toContainText('support assistant');
  await expect(page.locator('table')).toHaveCount(0);
  await expect(page.getByRole('navigation', { name: 'Main' }).locator('[data-badge="requests"]')).toHaveCount(0);
  await page.goto('/support/conversations');
  await expect(page.locator('[data-state="unavailable"]')).toContainText('Assistant conversations are not available yet');
});

test('roles: cards, matrix from the server, own role highlighted, four-eyes rules, works for read-only staff', async ({ page }) => {
  await signIn(page, '/staff/roles', 'readonly');
  await expect(page.locator('[data-role-card]')).toHaveCount(4);
  await expect(page.locator('[data-role-card="read_only"]')).toContainText('Your role');
  const row = page.locator('[data-perm="settings.manage"]');
  await expect(row.getByText('Owner can', { exact: true })).toBeAttached();
  await expect(row.getByText('Support cannot', { exact: true })).toBeAttached();
  await expect(page.locator('[data-perm="organizations.delete"]')).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Two people needed' })).toBeVisible();
  await expect(page.getByText(/denied attempts are recorded in the audit log/)).toBeVisible();
});

test('roles: unavailable', async ({ page }) => {
  await mock('fail', { prefix: '/op/v1/staff/roles', status: 404, count: 5 });
  await signIn(page, '/staff/roles');
  await expect(page.locator('[data-state="unavailable"]')).toBeVisible();
});
