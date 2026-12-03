import { test, expect, mock, signIn } from './fixtures';

test.describe('abuse reports', () => {
  test('lists cases with counts and filters by status', async ({ page }) => {
    await signIn(page, '/safety/abuse');
    await expect(page.getByRole('heading', { name: 'Abuse reports' })).toBeVisible();
    const tabs = page.getByRole('group', { name: 'Filter by status' });
    await expect(tabs.getByRole('button', { name: /^Open/ })).toContainText('1');
    await expect(page.getByText(/Abuse mailbox abuse@compact.example/)).toBeVisible();
    await tabs.getByRole('button', { name: /^Resolved/ }).click();
    await expect(page.locator('tbody tr')).toHaveCount(1);
    await expect(page.locator('tbody')).toContainText('Possible compromised mailbox');
  });
  test('owner starts investigating, adds a note and resolves with what was done', async ({ page }) => {
    await signIn(page, '/safety/abuse?status=open');
    await page.locator('tbody tr').first().click();
    const drawer = page.getByRole('dialog');
    await drawer.getByRole('button', { name: 'Start investigating' }).click();
    await expect(page.getByText('Case updated.')).toBeVisible();
    await drawer.getByLabel('New note').fill('Checked the headers');
    await drawer.getByRole('button', { name: 'Add note' }).click();
    await expect(drawer).toContainText('Checked the headers');
    await drawer.getByRole('button', { name: 'Resolve', exact: true }).click();
    const dlg = page.getByRole('alertdialog');
    await expect(dlg.getByRole('button', { name: 'Resolve case' })).toBeDisabled();
    await dlg.getByLabel(/What was done/).fill('Warned the owner');
    await dlg.getByRole('button', { name: 'Resolve case' }).click();
    await expect(drawer).toContainText('Warned the owner');
  });
  test('owner opens a case by hand', async ({ page }) => {
    await signIn(page, '/safety/abuse');
    await page.getByRole('button', { name: 'Open a case' }).click();
    const dlg = page.getByRole('dialog');
    await dlg.getByLabel('Subject').fill('Suspicious signup pattern');
    await dlg.getByRole('button', { name: 'Open case' }).click();
    await expect(page.getByText('Case opened.')).toBeVisible();
    await expect(page.locator('tbody')).toContainText('Suspicious signup pattern');
  });
  test('support can add notes but not change the case', async ({ page }) => {
    await signIn(page, '/safety/abuse', 'support');
    await page.locator('tbody tr').first().click();
    const b = page.getByRole('dialog').getByRole('button', { name: /^Resolve/ });
    await expect(b).toHaveAttribute('aria-disabled', 'true');
    await b.hover(); await expect(page.getByRole('tooltip').first()).toContainText("Your role (Support) can't");
    await page.getByRole('dialog').getByLabel('New note').fill('Support note');
    await page.getByRole('dialog').getByRole('button', { name: 'Add note' }).click();
    await expect(page.getByRole('dialog')).toContainText('Support note');
  });
  test('shows a calm unavailable state on a server without it', async ({ page }) => {
    await signIn(page);
    await mock('fail', { prefix: '/op/v1/abuse', status: 404, count: 50 });
    await page.goto('/safety/abuse');
    await expect(page.locator('[data-state="unavailable"]')).toContainText('Not available on this server yet');
  });
  test('sidebar badge shows open cases', async ({ page }) => {
    await signIn(page);
    await expect(page.locator('[data-badge="abuse"]')).toContainText('1');
  });
});

test.describe('sending limits', () => {
  test('shows the tier defaults and overrides', async ({ page }) => {
    await signIn(page, '/safety/limits');
    await expect(page.locator('[data-kpi="tier-unverified"]')).toContainText('50');
    await expect(page.locator('[data-kpi="tier-established"]')).toContainText('2,000');
    await page.getByRole('button', { name: /^Overrides only/ }).click();
    await expect(page.locator('tbody tr')).toHaveCount(1);
    await expect(page.locator('tbody')).toContainText('Spam complaints above threshold');
  });
  test('operations changes a limit with a reason and removes the override', async ({ page }) => {
    await signIn(page, '/safety/limits', 'operations');
    await page.getByLabel('Search organizations').fill('Northwind');
    await page.getByRole('button', { name: /Change the sending limit for Northwind/ }).click();
    const dlg = page.getByRole('dialog');
    await dlg.getByLabel('Per day').fill('abc'); await expect(dlg.getByText(/whole numbers/)).toBeVisible();
    await dlg.getByLabel('Per day').fill('50'); await dlg.getByLabel('Reason').fill('Volume spike');
    await dlg.getByRole('button', { name: 'Save limit' }).click();
    await expect(page.getByText('Sending limit saved.')).toBeVisible();
    await expect(page.locator('tbody tr').first()).toContainText('Override');
    await page.getByRole('button', { name: /Change the sending limit for Northwind/ }).click();
    await page.getByRole('dialog').getByLabel('Reason').fill('Cleared');
    await page.getByRole('dialog').getByRole('button', { name: 'Remove override' }).click();
    await expect(page.getByText('Back on the tier default.')).toBeVisible();
  });
  test('owner changes the defaults', async ({ page }) => {
    await signIn(page, '/safety/limits');
    await page.getByRole('button', { name: 'Change defaults' }).click();
    const dlg = page.getByRole('dialog');
    await dlg.locator('#d-new-d').fill('600'); await dlg.getByLabel('Reason').fill('Growth');
    await dlg.getByRole('button', { name: 'Save defaults' }).click();
    await expect(page.getByText('Default limits saved.')).toBeVisible();
    await expect(page.locator('[data-kpi="tier-new"]')).toContainText('600');
  });
  test('read-only role cannot change limits', async ({ page }) => {
    await signIn(page, '/safety/limits', 'readonly');
    await expect(page.getByRole('button', { name: /Change the sending limit for/ }).first()).toHaveAttribute('aria-disabled', 'true');
    await expect(page.getByRole('button', { name: 'Change defaults' })).toHaveAttribute('aria-disabled', 'true');
  });
  test('unavailable state', async ({ page }) => {
    await signIn(page);
    await mock('fail', { prefix: '/op/v1/limits', status: 404, count: 50 });
    await page.goto('/safety/limits');
    await expect(page.locator('[data-state="unavailable"]')).toBeVisible();
  });
});

test.describe('incidents and maintenance', () => {
  test('quiet by default: no active incidents, history and maintenance have entries', async ({ page }) => {
    await signIn(page, '/platform/incidents');
    await expect(page.getByText('No active incidents').first()).toBeVisible();
    await page.getByRole('tab', { name: /^History/ }).click();
    await expect(page.locator('tbody tr')).toHaveCount(1);
    await expect(page.locator('tbody')).toContainText('Delayed delivery to one large provider');
    await page.getByRole('tab', { name: /^Maintenance/ }).click();
    await expect(page.locator('tbody')).toContainText('Mail engine upgrade');
  });
  test('operations creates an incident, posts an update, resolves it', async ({ page }) => {
    await signIn(page, '/platform/incidents', 'operations');
    await page.getByRole('button', { name: 'Create incident or maintenance' }).click();
    const dlg = page.getByRole('dialog');
    await expect(dlg.getByRole('button', { name: 'Create', exact: true })).toBeDisabled();
    await dlg.getByLabel('Title').fill('Sign-in is slow');
    await dlg.getByLabel('Sign-up').check();
    await dlg.getByLabel('First update').fill('We are looking into it');
    await dlg.getByRole('button', { name: 'Create', exact: true }).click();
    await expect(page.getByText(/Incident #\d+ created/)).toBeVisible();
    await page.getByRole('button', { name: 'Open Sign-in is slow' }).click();
    const drawer = page.getByRole('dialog');
    await drawer.getByLabel('Message').fill('Fix is rolling out'); await drawer.getByRole('button', { name: 'Post update' }).click();
    await expect(page.getByText('Update posted.')).toBeVisible();
    await drawer.getByRole('combobox', { name: 'Status' }).click(); await page.getByRole('option', { name: 'Resolved' }).click();
    await drawer.getByLabel('Message').fill('All clear'); await drawer.getByRole('button', { name: 'Post update' }).click();
    await expect(drawer.getByRole('list', { name: 'Timeline' })).toContainText('All clear');
    await expect(drawer.getByRole('form', { name: 'Post an update' })).toHaveCount(0);
  });
  test('schedules maintenance with the date picker', async ({ page }) => {
    await signIn(page, '/platform/incidents?tab=maintenance');
    await page.getByRole('button', { name: 'Create incident or maintenance' }).click();
    const dlg = page.getByRole('dialog');
    await dlg.getByRole('radio', { name: 'Planned maintenance' }).click();
    await dlg.getByLabel('Title').fill('Gateway restart');
    await dlg.getByLabel('Web app').check();
    await dlg.getByRole('button', { name: /^Start date/ }).click();
    await page.getByRole('button', { name: 'Next month' }).last().click();
    await page.getByRole('button', { name: /^15 / }).last().click();
    await dlg.getByRole('button', { name: /^End date/ }).click();
    await page.getByRole('button', { name: 'Next month' }).last().click();
    await page.getByRole('button', { name: /^15 / }).last().click();
    await dlg.getByLabel('What customers should expect').fill('Brief interruption');
    await expect(dlg.getByText('The end must be after the start.')).toHaveCount(0);
    await dlg.getByRole('button', { name: 'Create', exact: true }).click();
    await expect(page.getByText(/Maintenance #\d+ created/)).toBeVisible();
    await expect(page.locator('tbody')).toContainText('Gateway restart');
  });
  test('support cannot create incidents', async ({ page }) => {
    await signIn(page, '/platform/incidents', 'support');
    await expect(page.getByRole('button', { name: 'Create incident or maintenance' })).toHaveAttribute('aria-disabled', 'true');
  });
  test('the incident scenario shows an active mail engine incident', async ({ page }) => {
    await mock('scenario', { name: 'incident' });
    await signIn(page, '/platform/incidents');
    await expect(page.locator('tbody')).toContainText('Mail engine is not responding');
    await expect(page.locator('tbody')).toContainText('Investigating');
  });
  test('unavailable state', async ({ page }) => {
    await signIn(page);
    await mock('fail', { prefix: '/op/v1/incidents', status: 404, count: 50 });
    await page.goto('/platform/incidents');
    await expect(page.locator('[data-state="unavailable"]')).toBeVisible();
  });
});
