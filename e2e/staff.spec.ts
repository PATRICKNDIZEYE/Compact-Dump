import { test, expect, signIn, switchTo } from './fixtures';

test('staff: lists everyone with role and two-step, no env names', async ({ page }) => {
  await signIn(page, '/staff');
  await expect(page.getByRole('heading', { name: 'Staff', level: 1 })).toBeVisible();
  await expect(page.locator('tbody tr[data-staff]')).toHaveCount(6);
  await expect(page.locator('[data-staff="ops@compact.test"]')).toContainText('Owner');
  await expect(page.locator('[data-staff="support@compact.test"]')).toContainText('Support');
  await expect(page.locator('[data-staff="auditor@compact.test"]')).toContainText('Read-only');
  await expect(page.locator('[data-staff="newhire@compact.test"]')).toContainText('Off');
  await expect(page.locator('body')).not.toContainText('FLLARE_OPERATORS');
  await expect(page.getByRole('button', { name: 'Add staff member' })).toBeVisible();
});

test('staff: requests awaiting approval can be approved only by a second Owner', async ({ page }) => {
  await signIn(page, '/staff');
  const seeded = page.locator('[data-approval="apr_seed01"]');
  await expect(seeded).toContainText('Transfer ownership');
  await expect(seeded).toContainText('Brightwater Legal');
  await seeded.getByRole('button', { name: 'Approve' }).click();
  const dlg = page.getByRole('alertdialog');
  await expect(dlg).toContainText('cofounder@compact.test asked for this');
  await dlg.getByRole('button', { name: 'Approve and transfer' }).click();
  await expect(page.getByText('Approved. The change has been made.')).toBeVisible();
  await expect(page.locator('[data-approval="apr_seed01"]')).toContainText('Approved and done');
});

test('staff: a Support member sees the requests but cannot decide them', async ({ page }) => {
  await signIn(page, '/staff', 'support');
  const seeded = page.locator('[data-approval="apr_seed01"]');
  await expect(seeded).toContainText('Only an Owner other than the requester can decide this.');
  await expect(seeded.getByRole('button', { name: /^Approve/ })).toHaveCount(0);
});

test('audit log: human labels with raw code below, filters, load older, requests on demand, export', async ({ page }) => {
  await signIn(page, '/staff/audit');
  await expect(page.getByRole('heading', { name: 'Audit log', level: 1 })).toBeVisible();
  await expect(page.getByText('Every staff sign-in and action', { exact: false })).toBeVisible();
  await expect(page.locator('body')).not.toContainText(/cannot be edited/i);
  await expect(page.locator('tbody tr')).toHaveCount(50);
  const first = page.locator('[data-audit="auth.login"]').first();
  await expect(first).toContainText('Signed in');
  await expect(first).toContainText('auth.login');
  await page.getByRole('button', { name: 'Load older' }).click();
  await expect.poll(() => page.locator('tbody tr').count()).toBeGreaterThan(50);
  await page.getByLabel('Action', { exact: true }).click();
  await page.getByRole('option', { name: 'Organization' }).click();
  await expect(page).toHaveURL(/action=workspace/);
  for (const code of await page.locator('tbody tr[data-audit]').evaluateAll((els) => els.map((e) => e.getAttribute('data-audit')!))) expect(code).toMatch(/^workspaces?\./);
  await page.getByRole('button', { name: 'Clear', exact: true }).click();
  await expect(page.locator('[data-audit="request"]')).toHaveCount(0);
  await page.getByLabel('Include requests').click();
  await expect(page.locator('[data-audit="request"]').first()).toBeVisible();
  await page.getByRole('button', { name: 'Clear', exact: true }).click();
  await page.getByLabel('Search audit log').fill('zzzz-nothing');
  await expect(page.locator('[data-state="empty"]')).toContainText('No events match these filters');
  await page.getByRole('button', { name: 'Clear', exact: true }).click();
  const [dl] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Export CSV' }).click()]);
  expect(dl.suggestedFilename()).toBe('audit.csv');
});

test('audit log: preset views, date picker and the detail sheet', async ({ page }) => {
  await signIn(page, '/staff/audit');
  await page.getByRole('button', { name: 'Suspensions' }).click();
  await expect(page).toHaveURL(/action=workspace\.suspend/);
  const rows = page.locator('tbody tr[data-audit]');
  await expect(rows.first()).toContainText('Suspended organization');
  for (const code of await rows.evaluateAll((els) => els.map((e) => e.getAttribute('data-audit')))) expect(code).toBe('workspace.suspend');
  await page.getByRole('button', { name: 'Suspensions' }).click();
  await page.getByRole('button', { name: /^From/ }).click();
  await page.getByRole('button', { name: 'Today' }).click();
  await expect(page).toHaveURL(/from=/);
  await expect(page.locator('input[type="date"]')).toHaveCount(0);
  await page.getByRole('search').getByRole('button', { name: 'Clear', exact: true }).click();
  await page.locator('tbody tr[data-audit]').first().click();
  const sheet = page.getByRole('dialog');
  await expect(sheet.getByText('IP address')).toBeVisible();
  await expect(sheet.getByText(/^#\d+$/)).toBeVisible();
});

test('audit log: a denied attempt is recorded and shown as denied', async ({ page }) => {
  await signIn(page, '/settings/signup', 'support');
  // The UI blocks the action, so call the gateway directly the way a script would.
  const status = await page.evaluate(async () => (await fetch('/operator-api/op/v1/settings/signup-mode', { method: 'PUT', headers: { 'content-type': 'application/json', 'x-fllare-op': '1' }, body: JSON.stringify({ mode: 'closed' }) })).status);
  expect(status).toBe(403);
  await switchTo(page, 'owner', '/staff/audit');
  const denied = page.locator('[data-audit="access.denied"]').first();
  await expect(denied).toContainText('Access denied');
  await expect(denied).toContainText('Denied');
});

test('audit log: Support sees only its own actions', async ({ page }) => {
  await signIn(page, '/staff/audit', 'support');
  await expect(page.getByTestId('own-only')).toContainText('Your role sees your own actions only.');
  await expect(page.getByLabel('Staff member')).toHaveCount(0);
  await expect(page.locator('tbody tr').first()).toBeVisible();
  const staff = await page.locator('tbody tr td:nth-child(2)').allInnerTexts();
  expect(staff.length).toBeGreaterThan(0);
  for (const s of staff) expect(s).toBe('support@compact.test');
});

test('audit log: read-only sees everything', async ({ page }) => {
  await signIn(page, '/staff/audit', 'readonly');
  await expect(page.getByTestId('own-only')).toHaveCount(0);
  await expect(page.locator('tbody tr')).toHaveCount(50);
});

test('staff: an Owner adds, changes and removes a staff member; Support cannot', async ({ page }) => {
  await signIn(page, '/staff');
  await page.getByRole('button', { name: 'Add staff member' }).click();
  const dlg = page.getByRole('alertdialog');
  await dlg.getByLabel('Compact mailbox').fill('new.person@compact.test');
  await dlg.getByRole('button', { name: 'Add staff member' }).click();
  const row = page.locator('[data-staff="new.person@compact.test"]');
  await expect(row).toContainText('Support');
  await row.getByRole('button', { name: /Actions for/ }).click();
  await page.getByRole('menuitem', { name: 'Change role…' }).click();
  await page.getByRole('alertdialog').getByRole('combobox').click(); await page.getByRole('option', { name: 'Operations' }).click();
  await page.getByRole('alertdialog').getByRole('button', { name: 'Change role' }).click();
  await expect(row).toContainText('Operations');
  await row.getByRole('button', { name: /Actions for/ }).click();
  await page.getByRole('menuitem', { name: 'Remove…' }).click();
  await page.getByRole('alertdialog').getByLabel(/Type/).fill('new.person@compact.test');
  await page.getByRole('alertdialog').getByRole('button', { name: 'Remove staff member' }).click();
  await expect(row).toHaveCount(0);
  await switchTo(page, 'support', '/staff');
  await expect(page.getByRole('button', { name: 'Add staff member' })).toHaveAttribute('aria-disabled', 'true');
});
