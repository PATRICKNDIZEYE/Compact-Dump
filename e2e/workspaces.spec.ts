import { test, expect, signIn } from './fixtures';

async function open(page: import('@playwright/test').Page, term: string) {
  await signIn(page, '/workspaces');
  await page.getByLabel('Search workspaces').fill(term);
  await expect(page.locator('tbody tr')).toHaveCount(1);
  await page.locator('tbody tr').first().getByRole('link').click();
}

test('lists, searches and filters workspaces', async ({ page }) => {
  await signIn(page, '/workspaces');
  await expect(page.locator('tbody tr')).toHaveCount(25);
  await page.getByLabel('Status', { exact: true }).click();
  await page.getByRole('option', { name: 'Suspended' }).click();
  await expect(page).toHaveURL(/status=suspended/);
  await expect(page.locator('tbody tr')).toHaveCount(2);
  await page.getByRole('button', { name: 'Clear', exact: true }).click();
  await page.getByLabel('Search workspaces').fill('nobody-here');
  await expect(page.locator('[data-state="empty"]')).toBeVisible();
});

test('detail shows profile, domains with DNS status, people, usage, timeline', async ({ page }) => {
  await open(page, 'Atlas Solar');
  await expect(page.getByRole('heading', { name: 'Atlas Solar Systems', level: 1 })).toBeVisible();
  await expect(page.locator('[data-domain="atlas-solar.example.net"]')).toBeVisible();
  await expect(page.getByRole('list', { name: /DNS checks for atlas-solar.example.net/ }).getByRole('listitem')).toHaveCount(4);
  await expect(page.getByRole('table', { name: /People in/ })).toBeVisible();
  await expect(page.getByRole('progressbar', { name: 'Storage used' })).toBeVisible();
  await expect(page.getByRole('list', { name: 'Timeline' })).toBeVisible();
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

test('suspend needs a reason and the typed workspace name, then restore', async ({ page }) => {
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
  await expect(page.getByText('Workspace suspended. Sessions have ended.')).toBeVisible();
  await expect(page.getByText(/Suspended: Spam complaints/)).toBeVisible();
  await page.getByRole('button', { name: 'Restore', exact: true }).click();
  await page.getByRole('alertdialog').getByRole('button', { name: 'Restore workspace' }).click();
  await expect(page.getByText('Workspace restored.').first()).toBeVisible();
  await expect(page.getByRole('button', { name: 'Suspend', exact: true })).toBeVisible();
  await expect(page.getByRole('list', { name: 'Timeline' })).toContainText('Workspace suspended');
});

test('a server error stays in the dialog and the dialog stays open', async ({ page }) => {
  await open(page, 'Atlas Solar');
  await page.getByRole('button', { name: 'More actions' }).click();
  await page.getByRole('menuitem', { name: 'Reset owner access' }).click();
  const { mock } = await import('./fixtures');
  await mock('fail', { prefix: '/workspaces', status: 500, count: 1 });
  await page.getByRole('alertdialog').getByRole('button', { name: 'Send recovery email' }).click();
  await expect(page.getByRole('alertdialog').getByRole('alert')).toContainText('Injected failure');
  await page.getByRole('alertdialog').getByRole('button', { name: 'Send recovery email' }).click();
  await expect(page.getByText('Recovery email sent to the owner.')).toBeVisible();
  await expect(page.getByRole('alertdialog')).toHaveCount(0);
});

test('extend a pending domain claim', async ({ page }) => {
  await open(page, 'Rivermill');
  const d = page.locator('[data-domain="rivermillcoffee.example.com"]');
  await expect(d).toContainText('Pending');
  await d.getByRole('button', { name: 'Extend claim' }).click();
  await page.getByLabel(/Extend by/).fill('0');
  await expect(page.getByRole('alertdialog').getByRole('button', { name: 'Extend claim' })).toBeDisabled();
  await page.getByLabel(/Extend by/).fill('10');
  await page.getByRole('alertdialog').getByRole('button', { name: 'Extend claim' }).click();
  await expect(page.getByText('Domain claim extended.')).toBeVisible();
  await expect(page.getByRole('list', { name: 'Timeline' })).toContainText('Domain claim extended');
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
  await expect(page.getByText('Ownership transferred.')).toBeVisible();
  await expect(page.getByRole('list', { name: 'Timeline' })).toContainText('Ownership transferred');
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
  await expect(page.getByText(/Data is purged on/)).toBeVisible();
  await page.getByRole('button', { name: 'Restore from deletion' }).click();
  await page.getByRole('alertdialog').getByRole('button', { name: 'Restore workspace' }).click();
  await expect(page.getByText('Workspace restored from deletion.').first()).toBeVisible();
  await expect(page.getByText(/Data is purged on/)).toHaveCount(0);
});

test('an unknown workspace shows a clear error', async ({ page }) => {
  await signIn(page, '/workspaces/ws_missing');
  await expect(page.locator('[data-state="error"]')).toContainText('Workspace not found');
});
