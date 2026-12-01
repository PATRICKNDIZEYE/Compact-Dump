import { test, expect, mock, signIn } from './fixtures';

async function open(page: import('@playwright/test').Page, term: string) {
  await signIn(page, '/workspaces');
  await page.getByLabel('Search workspaces').fill(term);
  await expect(page.locator('tbody tr')).toHaveCount(1);
  await page.locator('tbody tr').first().getByRole('link').click();
  await expect(page.getByRole('heading', { level: 1 })).toContainText(term.split(' ')[0]!);
}

test('lists, searches and filters workspaces', async ({ page }) => {
  await signIn(page, '/workspaces');
  await expect(page.locator('tbody tr')).toHaveCount(25);
  await expect(page.getByText(/1–25 of 29 workspaces/)).toBeVisible();
  await page.getByLabel('Status', { exact: true }).click();
  await page.getByRole('option', { name: 'Suspended' }).click();
  await expect(page).toHaveURL(/status=suspended/);
  await expect(page.locator('tbody tr')).toHaveCount(2);
  await page.getByLabel('Status', { exact: true }).click();
  await page.getByRole('option', { name: 'Awaiting domain proof' }).click();
  await expect(page.locator('tbody tr')).toHaveCount(2);
  await page.getByRole('button', { name: 'Clear', exact: true }).click();
  await page.getByLabel('Search workspaces').fill('nobody-here');
  await expect(page.locator('[data-state="empty"]')).toBeVisible();
});

test('detail shows profile, domains with DNS records, people, usage and the timeline', async ({ page }) => {
  await open(page, 'Atlas Solar');
  await expect(page.getByRole('heading', { name: 'Atlas Solar Systems', level: 1 })).toBeVisible();
  await expect(page.locator('[data-domain="atlas-solar.example.net"]')).toContainText('Proven');
  await expect(page.getByRole('list', { name: /DNS records for atlas-solar.example.net/ }).getByRole('listitem')).toHaveCount(3);
  await expect(page.getByText('1 optional record')).toBeVisible();
  await expect(page.getByRole('table', { name: /People in/ })).toBeVisible();
  await expect(page.getByRole('progressbar', { name: 'Storage used' })).toBeVisible();
  await expect(page.getByRole('list', { name: 'Timeline' })).toContainText('workspace.created');
  await expect(page.getByRole('link', { name: 'Open signup' })).toBeVisible();
});

test('deliverability regressions are called out on the domain', async ({ page }) => {
  await open(page, 'Aster Health');
  await expect(page.getByRole('list', { name: /Deliverability regressions for/ })).toContainText('SPF');
});

test('internal notes can be added', async ({ page }) => {
  await open(page, 'Atlas Solar');
  const add = page.getByRole('button', { name: 'Add note' });
  await expect(add).toBeDisabled();
  await page.getByLabel('New note').fill('Called the owner about DKIM.');
  await add.click();
  await expect(page.getByText('Called the owner about DKIM.')).toBeVisible();
  await expect(page.getByLabel('New note')).toHaveValue('');
});

test('suspend needs the typed workspace name, then restore', async ({ page }) => {
  await open(page, 'Atlas Solar');
  await page.getByRole('button', { name: 'Suspend' }).click();
  const dlg = page.getByRole('alertdialog');
  const go = dlg.getByRole('button', { name: 'Suspend workspace' });
  await expect(go).toBeDisabled();
  await dlg.getByLabel(/Reason/).fill('Spam complaints');
  await expect(go).toBeDisabled(); // still needs the name
  await dlg.getByLabel(/Type/).fill('Atlas Solar');
  await expect(go).toBeDisabled(); // partial name is not enough
  await dlg.getByLabel(/Type/).fill('Atlas Solar Systems');
  await go.click();
  await expect(page.getByText(/Workspace suspended\. \d+ sessions? ended\./)).toBeVisible();
  await expect(page.getByText(/Suspended\. People cannot sign in/)).toBeVisible();
  await page.getByRole('button', { name: 'Restore', exact: true }).click();
  await page.getByRole('alertdialog').getByRole('button', { name: 'Restore workspace' }).click();
  await expect(page.getByText('Workspace restored.').first()).toBeVisible();
  await expect(page.getByRole('button', { name: 'Suspend', exact: true })).toBeVisible();
  await expect(page.getByRole('list', { name: 'Timeline' })).toContainText('workspace.suspend');
});

test('the server workspace cannot be suspended or deleted, and the gateway error says so', async ({ page }) => {
  await open(page, 'Fllare Platform');
  await expect(page.getByText(/server.s own workspace/)).toBeVisible();
  await page.getByRole('button', { name: 'More actions' }).click();
  await expect(page.getByRole('menuitem', { name: 'Delete workspace' })).toHaveCount(0);
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: 'Suspend' }).click();
  const dlg = page.getByRole('alertdialog');
  await dlg.getByLabel(/Type/).fill('Fllare Platform');
  await dlg.getByRole('button', { name: 'Suspend workspace' }).click();
  await expect(dlg.getByRole('alert')).toContainText('cannot suspend the workspace you operate from');
  await expect(dlg).toBeVisible();
});

test('a server error stays in the dialog and the dialog stays open; retry succeeds', async ({ page }) => {
  await open(page, 'Atlas Solar');
  await page.getByRole('button', { name: 'More actions' }).click();
  await page.getByRole('menuitem', { name: 'Reset owner access' }).click();
  const dlg = page.getByRole('alertdialog');
  await dlg.getByLabel('Also turn off the owner').check();
  await dlg.getByLabel(/Type/).fill('Atlas Solar Systems');
  await mock('fail', { prefix: '/op/v1/workspaces', status: 500, count: 1 });
  await dlg.getByRole('button', { name: 'Send recovery link' }).click();
  await expect(dlg.getByRole('alert')).toContainText('Injected failure');
  await dlg.getByRole('button', { name: 'Send recovery link' }).click();
  await expect(page.getByText(/Recovery link emailed to/)).toBeVisible();
  await expect(page.getByRole('alertdialog')).toHaveCount(0);
  await expect(page.getByRole('list', { name: 'Timeline' })).toContainText('two-step reset');
});

test('extend an unproven domain claim', async ({ page }) => {
  await open(page, 'Rivermill');
  await expect(page.getByText(/Claim/).first()).toBeVisible();
  await page.getByRole('button', { name: 'Extend claim' }).click();
  const dlg = page.getByRole('alertdialog');
  await dlg.getByLabel(/Extend by/).fill('0');
  await expect(dlg.getByRole('button', { name: 'Extend claim' })).toBeDisabled();
  await dlg.getByLabel(/Extend by/).fill('61');
  await expect(dlg.getByRole('button', { name: 'Extend claim' })).toBeDisabled();
  await dlg.getByLabel(/Extend by/).fill('10');
  await dlg.getByRole('button', { name: 'Extend claim' }).click();
  await expect(page.getByText(/Domain claim extended to/)).toBeVisible();
  await expect(page.getByRole('list', { name: 'Timeline' })).toContainText('workspace.extend_claim');
});

test('a workspace whose claim lapsed is closed, and extending the claim reopens it', async ({ page }) => {
  await open(page, 'Quartz Agritech');
  await expect(page.getByText(/domain claim expired/i).first()).toBeVisible();
  await expect(page.getByRole('button', { name: 'Restore', exact: true })).toHaveCount(0);
  await page.getByRole('button', { name: 'Extend claim' }).click();
  await page.getByRole('alertdialog').getByRole('button', { name: 'Extend claim' }).click();
  await expect(page.getByText(/Domain claim extended to/)).toBeVisible();
  await expect(page.getByRole('button', { name: 'Suspend', exact: true })).toBeVisible();
});

test('transfer ownership', async ({ page }) => {
  await open(page, 'Atlas Solar');
  await page.getByRole('button', { name: 'More actions' }).click();
  await page.getByRole('menuitem', { name: 'Transfer ownership' }).click();
  const dlg = page.getByRole('alertdialog');
  await dlg.getByLabel('New owner').click();
  await page.getByRole('option').first().click();
  await dlg.getByLabel(/Type/).fill('Atlas Solar Systems');
  await dlg.getByRole('button', { name: 'Transfer ownership' }).click();
  await expect(page.getByText(/Ownership transferred to/)).toBeVisible();
  await expect(page.getByRole('list', { name: 'Timeline' })).toContainText('workspace.transfer_ownership');
});

test('soft delete needs the typed name and can be undone', async ({ page }) => {
  await open(page, 'Atlas Solar');
  await page.getByRole('button', { name: 'More actions' }).click();
  await page.getByRole('menuitem', { name: 'Delete workspace' }).click();
  const dlg = page.getByRole('alertdialog');
  const go = dlg.getByRole('button', { name: 'Delete workspace' });
  await expect(go).toBeDisabled();
  await dlg.getByLabel(/Type/).fill('Atlas Solar Systems');
  await go.click();
  await expect(page.getByText(/Workspace deleted/)).toBeVisible();
  await expect(page.getByText(/Everything is purged after/)).toBeVisible();
  await page.getByRole('button', { name: 'Restore from deletion' }).click();
  await page.getByRole('alertdialog').getByRole('button', { name: 'Restore workspace' }).click();
  await expect(page.getByText('Workspace restored from deletion.').first()).toBeVisible();
  await expect(page.getByText(/Everything is purged after/)).toHaveCount(0);
});

test('export downloads the workspaces CSV', async ({ page }) => {
  await signIn(page, '/workspaces');
  await expect(page.locator('tbody tr').first()).toBeVisible();
  const [dl] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Export CSV' }).click()]);
  expect(dl.suggestedFilename()).toBe('workspaces.csv');
});

test('an unknown workspace shows a clear error', async ({ page }) => {
  await signIn(page, '/workspaces/ws_missing');
  await expect(page.locator('[data-state="error"]')).toContainText('Workspace not found');
});
