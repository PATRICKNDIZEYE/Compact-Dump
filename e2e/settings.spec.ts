import { test, expect, mock, signIn } from './fixtures';

test('signup mode: review, confirm, and it shows as current', async ({ page }) => {
  await signIn(page, '/settings');
  await expect(page).toHaveURL(/settings\/signup/);
  await expect(page.getByRole('radio', { name: /Invite only/ })).toBeChecked();
  const review = page.getByRole('button', { name: 'Review change' });
  await expect(review).toBeDisabled();
  await page.getByRole('radio', { name: /^Open/ }).click();
  await review.click();
  await page.getByRole('alertdialog').getByRole('button', { name: 'Change signup mode' }).click();
  await expect(page.getByText('Signups are now open.')).toBeVisible();
  await expect(page.getByText('Currently open (set here).')).toBeVisible();
  await page.getByRole('radio', { name: /Follow the environment/ }).click();
  await review.click();
  await page.getByRole('alertdialog').getByRole('button', { name: 'Change signup mode' }).click();
  await expect(page.getByText('Currently open (from the environment).')).toBeVisible();
  await page.goto('/settings/audit');
  await expect(page.locator('[data-audit="settings.signup_mode"]').first()).toContainText('mode=');
});

test('invite codes: create shows the code once, revoke ends it', async ({ page }) => {
  await signIn(page, '/settings/invites');
  await expect(page.locator('tbody tr')).toHaveCount(4);
  await page.getByRole('button', { name: 'Create code' }).click();
  await page.getByLabel('Note').fill('Playwright batch');
  await page.getByLabel(/Email the code/).fill('guest@company.example');
  await page.getByRole('dialog').getByRole('button', { name: 'Create code' }).click();
  await expect(page.locator('[data-invite-code]')).toHaveText(/^FLR-[0-9A-F]{12}$/);
  await expect(page.getByRole('dialog')).toContainText('Emailed to guest@company.example');
  await page.getByRole('button', { name: 'Done' }).click();
  const row = page.locator('tbody tr', { hasText: 'Playwright batch' });
  await expect(row).toContainText('Active');
  await expect(row).toContainText('Sent to guest@company.example');
  await row.getByRole('button', { name: /Revoke/ }).click();
  await page.getByRole('alertdialog').getByRole('button', { name: 'Revoke code' }).click();
  await expect(row).toContainText('Revoked');
});

test('invite code form rejects a bad email with the gateway message', async ({ page }) => {
  await signIn(page, '/settings/invites');
  await page.getByRole('button', { name: 'Create code' }).click();
  await page.getByLabel(/Email the code/).fill('not-an-email@x');
  await page.getByRole('dialog').getByRole('button', { name: 'Create code' }).click();
  await expect(page.getByRole('dialog').getByRole('alert')).toContainText('not an email address');
});

test('blocklist: validates input, adds, removes, and shows the built-in providers', async ({ page }) => {
  await signIn(page, '/settings/blocklist');
  await expect(page.locator('tbody tr')).toHaveCount(4);
  await page.getByLabel('Domain', { exact: true }).fill('not a domain');
  await page.getByRole('button', { name: 'Add', exact: true }).click();
  await expect(page.locator('#b-err')).toContainText('Enter a domain');
  await page.getByLabel('Domain', { exact: true }).fill('spam-farm.example');
  await page.getByLabel('Note').fill('Seen in abuse report');
  await page.getByRole('button', { name: 'Add', exact: true }).click();
  await expect(page.locator('tbody tr', { hasText: 'spam-farm.example' })).toBeVisible();
  await page.getByLabel('Type', { exact: true }).click();
  await page.getByRole('option', { name: 'Email address' }).click();
  await page.getByLabel('Email address', { exact: true }).fill('not-an-email');
  await page.getByRole('button', { name: 'Add', exact: true }).click();
  await expect(page.locator('#b-err')).toContainText('full email address');
  await page.getByText(/Built-in consumer mail providers/).click();
  await expect(page.getByText('gmail.com')).toBeVisible();
  await page.getByRole('button', { name: 'Remove spam-farm.example from the blocklist' }).click();
  await page.getByRole('alertdialog').getByRole('button', { name: 'Remove entry' }).click();
  await expect(page.locator('tbody tr', { hasText: 'spam-farm.example' })).toHaveCount(0);
});

test('operators are read-only and the platform configuration is shown', async ({ page }) => {
  await signIn(page, '/settings/operators');
  await expect(page.locator('tbody tr')).toHaveCount(3);
  await expect(page.getByText(/Read-only\. Set in FLLARE_OPERATORS/)).toBeVisible();
  await expect(page.locator('tbody tr', { hasText: 'newhire@fllare.test' })).toContainText('Off: cannot sign in');
  await expect(page.getByRole('heading', { name: 'Platform' })).toBeVisible();
  await expect(page.getByText('Idle timeout')).toBeVisible();
  await expect(page.getByRole('button', { name: /add|remove|delete/i })).toHaveCount(0);
});

test('audit log: filters, loads older entries, includes requests on demand and exports CSV', async ({ page }) => {
  await signIn(page, '/settings/audit');
  await expect(page.locator('tbody tr')).toHaveCount(50);
  await page.getByRole('button', { name: 'Load older' }).click();
  await expect.poll(() => page.locator('tbody tr').count()).toBeGreaterThan(50);
  await page.getByLabel('Action', { exact: true }).click();
  await page.getByRole('option', { name: 'Workspaces' }).click();
  await expect(page).toHaveURL(/action=workspace/);
  await expect(page.locator('tbody tr td:nth-child(3)').first()).toHaveText(/^workspaces?\./);
  await expect(page.locator('tbody tr td:nth-child(3):not(:text-matches("^workspaces?\\\\."))')).toHaveCount(0);
  await page.getByRole('button', { name: 'Clear', exact: true }).click();
  await expect(page.locator('[data-audit="request"]')).toHaveCount(0);
  await page.getByLabel('Include requests').click();
  await expect(page.locator('[data-audit="request"]').first()).toBeVisible();
  await page.getByRole('button', { name: 'Clear', exact: true }).click();
  await page.getByLabel('Search audit log').fill('zzzz-nothing');
  await expect(page.locator('[data-state="empty"]')).toBeVisible();
  await page.getByRole('button', { name: 'Clear', exact: true }).click();
  const [dl] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Export CSV' }).click()]);
  expect(dl.suggestedFilename()).toBe('audit.csv');
});

test('a failed save shows the error and keeps the form', async ({ page }) => {
  await signIn(page, '/settings/signup');
  await page.getByRole('radio', { name: /Closed/ }).click();
  await page.getByRole('button', { name: 'Review change' }).click();
  await mock('fail', { prefix: '/op/v1/settings/signup-mode', status: 500, count: 1 });
  const dlg = page.getByRole('alertdialog');
  await dlg.getByRole('button', { name: 'Change signup mode' }).click();
  await expect(dlg.getByRole('alert')).toContainText('Injected failure');
  await dlg.getByRole('button', { name: 'Change signup mode' }).click();
  await expect(page.getByText('Signups are now closed.')).toBeVisible();
});
