import { test, expect, mock, signIn } from './fixtures';

test('signup policy: review, confirm with before and after, and it shows as current', async ({ page }) => {
  await signIn(page, '/settings');
  await expect(page).toHaveURL(/settings\/signup/);
  await expect(page.getByRole('heading', { name: 'Signup policy', level: 1 })).toBeVisible();
  await expect(page.getByRole('radio', { name: /Invite only/ })).toBeChecked();
  await expect(page.getByRole('button', { name: 'Review change' })).toHaveCount(0);
  await expect(page.getByText('Choose a different option to change the policy.')).toBeVisible();
  await page.getByRole('radio', { name: /^Open/ }).click();
  await page.getByRole('button', { name: 'Review change' }).click();
  await expect(page.getByTestId('policy-change')).toHaveText('Current: Invite only → New: Open');
  await page.getByRole('alertdialog').getByRole('button', { name: 'Change signup policy' }).click();
  await expect(page.getByText('Signups are now open.')).toBeVisible();
  await expect(page.getByText('Currently open. Set here.')).toBeVisible();
  await page.getByRole('radio', { name: /Follow the platform default/ }).click();
  await page.getByRole('button', { name: 'Review change' }).click();
  await page.getByRole('alertdialog').getByRole('button', { name: 'Change signup policy' }).click();
  await expect(page.getByText('Currently open. This is the platform default.')).toBeVisible();
  await expect(page.locator('body')).not.toContainText(/FLLARE_|environment variable/);
  await page.goto('/staff/audit');
  await expect(page.locator('[data-audit="settings.signup_mode"]').first()).toContainText('Changed the signup policy');
});

test('a failed policy save shows the error and keeps the form', async ({ page }) => {
  await signIn(page, '/settings/signup');
  await page.getByRole('radio', { name: /Closed/ }).click();
  await page.getByRole('button', { name: 'Review change' }).click();
  await mock('fail', { prefix: '/op/v1/settings/signup-mode', status: 500, count: 1 });
  const dlg = page.getByRole('alertdialog');
  await dlg.getByRole('button', { name: 'Change signup policy' }).click();
  await expect(dlg.getByRole('alert')).toContainText('Injected failure');
  await dlg.getByRole('button', { name: 'Change signup policy' }).click();
  await expect(page.getByText('Signups are now closed.')).toBeVisible();
});

test('only an Owner can change the signup policy; others see it read-only with the reason', async ({ page }) => {
  await signIn(page, '/settings/signup', 'support');
  await expect(page.getByRole('radio', { name: /Invite only/ })).toBeChecked();
  await expect(page.getByRole('radio', { name: /^Open/ })).toBeDisabled();
  await expect(page.getByTestId('policy-readonly')).toContainText("Your role (Support) can't change the signup policy");
  await expect(page.getByRole('button', { name: 'Review change' })).toHaveCount(0);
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

test('invite codes: operations may create, support and read-only may not', async ({ page }) => {
  await signIn(page, '/settings/invites', 'operations');
  await expect(page.getByRole('button', { name: /^Create code/ })).not.toHaveAttribute('aria-disabled', 'true');
  await page.context().clearCookies();
  await signIn(page, '/settings/invites', 'support');
  await expect(page.getByRole('button', { name: /^Create code/ })).toHaveAttribute('aria-disabled', 'true');
  await page.context().clearCookies();
  await signIn(page, '/settings/invites', 'readonly');
  const create = page.getByRole('button', { name: /^Create code/ });
  await expect(create).toHaveAttribute('aria-disabled', 'true');
  await create.click({ force: true });
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await create.hover();
  await expect(page.getByRole('tooltip').first()).toContainText("Your role (Read-only) can't");
});

test('blocks: validates input, adds, removes, and keeps the built-in providers behind a disclosure', async ({ page }) => {
  await signIn(page, '/safety/blocks');
  await expect(page.getByRole('heading', { name: 'Blocks & suspensions', level: 1 })).toBeVisible();
  await expect(page.locator('tbody tr')).toHaveCount(4);
  await page.getByLabel('Domain', { exact: true }).fill('not a domain');
  await page.getByRole('button', { name: 'Add', exact: true }).click();
  await expect(page.locator('#b-err')).toContainText('Enter a domain');
  await page.getByLabel('Domain', { exact: true }).fill('spam-farm.example');
  await page.getByLabel('Note').fill('Seen in abuse report');
  await page.getByRole('button', { name: 'Add', exact: true }).click();
  await expect(page.locator('tbody tr', { hasText: 'spam-farm.example' })).toBeVisible();
  await expect(page.getByText('gmail.com')).toBeHidden();
  await page.getByText('Built-in consumer mail providers').click();
  await expect(page.getByText('gmail.com')).toBeVisible();
  await page.getByRole('button', { name: 'Remove spam-farm.example from the blocklist' }).click();
  await page.getByRole('alertdialog').getByRole('button', { name: 'Remove block' }).click();
  await expect(page.locator('tbody tr', { hasText: 'spam-farm.example' })).toHaveCount(0);
});

test('blocks: operations can add; support sees why it cannot', async ({ page }) => {
  await signIn(page, '/safety/blocks', 'operations');
  await page.getByLabel('Domain', { exact: true }).fill('ops-added.example');
  await page.getByRole('button', { name: 'Add', exact: true }).click();
  await expect(page.locator('tbody tr', { hasText: 'ops-added.example' })).toBeVisible();
  await page.context().clearCookies();
  await signIn(page, '/safety/blocks', 'support');
  await expect(page.getByTestId('blocks-readonly')).toContainText("Your role (Support) can't");
  await expect(page.getByRole('button', { name: 'Add', exact: true })).toHaveCount(0);
  await expect(page.getByRole('button', { name: /^Remove / }).first()).toHaveAttribute('aria-disabled', 'true');
});

test('suspended organizations show who suspended them and why', async ({ page }) => {
  await signIn(page, '/safety/blocks?tab=suspended');
  await expect(page.locator('tbody tr').first()).toBeVisible();
  const rows = page.locator('tbody tr[data-row]');
  await expect(rows).toHaveCount(3); // two suspended, one with an expired claim
  await expect(rows.filter({ hasText: 'Suspended' }).first()).toContainText('by ops@compact.test');
  await expect(page.getByRole('table', { name: 'Suspended and closed organizations' })).toContainText('Outbound spam complaints above threshold');
  await rows.first().getByRole('link', { name: 'Open' }).click();
  await expect(page).toHaveURL(/\/organizations\/ws_/);
});

test('old settings addresses redirect', async ({ page }) => {
  await signIn(page, '/settings/blocklist');
  await expect(page).toHaveURL(/\/safety\/blocks/);
  await page.goto('/settings/operators'); await expect(page).toHaveURL(/\/staff$/);
  await page.goto('/settings/audit'); await expect(page).toHaveURL(/\/staff\/audit/);
});
