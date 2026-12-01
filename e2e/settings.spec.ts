import { test, expect, mock, signIn } from './fixtures';

test('signup mode: review, confirm, and it shows as current', async ({ page }) => {
  await signIn(page, '/settings');
  await expect(page).toHaveURL(/settings\/signup/);
  await expect(page.getByRole('radio', { name: /Approval required/ })).toBeChecked();
  const review = page.getByRole('button', { name: 'Review change' });
  await expect(review).toBeDisabled();
  await page.getByRole('radio', { name: /Invite only/ }).click();
  await review.click();
  await page.getByRole('alertdialog').getByRole('button', { name: 'Change signup mode' }).click();
  await expect(page.getByText('Signup mode is now invite only.')).toBeVisible();
  await expect(page.getByText('Currently invite only.')).toBeVisible();
  await page.goto('/settings/audit');
  await expect(page.locator('[data-audit="settings.signup_mode"]').first()).toContainText('invite_only');
});

test('invite codes: create shows the code once, revoke ends it', async ({ page }) => {
  await signIn(page, '/settings/invites');
  await expect(page.locator('tbody tr')).toHaveCount(4);
  await page.getByRole('button', { name: 'Create code' }).click();
  await page.getByLabel('Note').fill('Playwright batch');
  await page.getByRole('dialog').getByRole('button', { name: 'Create code' }).click();
  await expect(page.locator('[data-invite-code]')).toHaveText(/^FLR-[0-9A-F]{12}$/);
  await page.getByRole('button', { name: 'Done' }).click();
  const row = page.locator('tbody tr', { hasText: 'Playwright batch' });
  await expect(row).toContainText('Active');
  await row.getByRole('button', { name: /Revoke/ }).click();
  await page.getByRole('alertdialog').getByRole('button', { name: 'Revoke code' }).click();
  await expect(row).toContainText('Revoked');
});

test('blocklist: validates input, adds and removes entries', async ({ page }) => {
  await signIn(page, '/settings/blocklist');
  await expect(page.locator('tbody tr')).toHaveCount(3);
  await page.getByLabel('Domain', { exact: true }).fill('not a domain');
  await page.getByRole('button', { name: 'Block', exact: true }).click();
  await expect(page.locator('#b-err')).toContainText('Enter a domain');
  await page.getByLabel('Domain', { exact: true }).fill('spam-farm.example');
  await page.getByLabel('Reason').fill('Seen in abuse report');
  await page.getByRole('button', { name: 'Block', exact: true }).click();
  await expect(page.locator('tbody tr', { hasText: 'spam-farm.example' })).toBeVisible();
  await page.getByLabel('Domain', { exact: true }).fill('disposable-mail.example');
  await page.getByRole('button', { name: 'Block', exact: true }).click();
  await expect(page.locator('#b-err')).toContainText('Already on the blocklist');
  await page.getByRole('button', { name: 'Remove spam-farm.example from the blocklist' }).click();
  await page.getByRole('alertdialog').getByRole('button', { name: 'Remove from blocklist' }).click();
  await expect(page.locator('tbody tr', { hasText: 'spam-farm.example' })).toHaveCount(0);
});

test('operators are listed read-only', async ({ page }) => {
  await signIn(page, '/settings/operators');
  await expect(page.locator('tbody tr')).toHaveCount(3);
  await expect(page.getByText('Read-only.')).toBeVisible();
  await expect(page.getByRole('button', { name: /add|remove|delete/i })).toHaveCount(0);
});

test('audit log: filters, paginates and exports CSV', async ({ page }) => {
  await signIn(page, '/settings/audit');
  await expect(page.locator('tbody tr')).toHaveCount(25);
  await page.getByLabel('Action', { exact: true }).click();
  await page.getByRole('option', { name: 'workspace.suspend' }).click();
  await expect(page).toHaveURL(/action=workspace.suspend/);
  await expect(page.locator('tbody tr td:nth-child(3)').first()).toHaveText('workspace.suspend');
  await expect(page.locator('tbody tr td:nth-child(3):not(:text-is("workspace.suspend"))')).toHaveCount(0);
  await page.getByRole('button', { name: 'Clear', exact: true }).click();
  await page.getByLabel('Search audit log').fill('zzzz-nothing');
  await expect(page.locator('[data-state="empty"]')).toBeVisible();
  await page.getByRole('button', { name: 'Clear', exact: true }).click();
  await page.getByRole('button', { name: 'Next page' }).click();
  await expect(page.getByText(/26–50 of/)).toBeVisible();
  const [dl] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Export CSV' }).click()]);
  expect(dl.suggestedFilename()).toBe('fllare-audit-log.csv');
});

test('a failed save shows the error and keeps the form', async ({ page }) => {
  await signIn(page, '/settings/signup');
  await page.getByRole('radio', { name: /Closed/ }).click();
  await page.getByRole('button', { name: 'Review change' }).click();
  await mock('fail', { prefix: '/settings/signup', status: 500, count: 1 });
  const dlg = page.getByRole('alertdialog');
  await dlg.getByRole('button', { name: 'Change signup mode' }).click();
  await expect(dlg.getByRole('alert')).toContainText('Injected failure');
  await dlg.getByRole('button', { name: 'Change signup mode' }).click();
  await expect(page.getByText('Signup mode is now closed.')).toBeVisible();
});
