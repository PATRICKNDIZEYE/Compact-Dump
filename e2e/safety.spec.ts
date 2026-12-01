import { test, expect, mock, signIn } from './fixtures';

test.describe('abuse reports', () => {
  test('lists reports with counts and filters by status', async ({ page }) => {
    await signIn(page, '/safety/abuse');
    await expect(page.getByRole('heading', { name: 'Abuse reports' })).toBeVisible();
    const tabs = page.getByRole('group', { name: 'Filter by status' });
    await expect(tabs.getByRole('button', { name: /^Open/ })).toContainText('3');
    await tabs.getByRole('button', { name: /^Resolved/ }).click();
    await expect(page.locator('tbody tr')).toHaveCount(4);
    await expect(page.locator('tbody')).toContainText('Organization suspended');
  });
  test('owner starts investigating and resolves with an outcome', async ({ page }) => {
    await signIn(page, '/safety/abuse?status=open');
    await page.locator('tbody tr').first().click();
    const drawer = page.getByRole('dialog');
    await drawer.getByRole('button', { name: 'Start investigating' }).click();
    await expect(drawer.getByText('Investigating').first()).toBeVisible();
    await drawer.getByRole('button', { name: 'Resolve', exact: true }).click();
    const dlg = page.getByRole('alertdialog');
    await expect(dlg.getByRole('button', { name: 'Resolve report' })).toBeDisabled();
    await dlg.getByRole('radio', { name: 'Customer warned' }).click();
    await dlg.getByLabel(/Note/).fill('Warned the owner');
    await dlg.getByRole('button', { name: 'Resolve report' }).click();
    await expect(page.getByText(/is now resolved/)).toBeVisible();
  });
  test('support sees disabled actions with an explanation', async ({ page }) => {
    await signIn(page, '/safety/abuse', 'support');
    await page.locator('tbody tr').first().click();
    const b = page.getByRole('dialog').getByRole('button', { name: /^Resolve/ });
    await expect(b).toHaveAttribute('aria-disabled', 'true');
    await b.hover(); await expect(page.getByRole('tooltip').first()).toContainText("Your role (Support) can't");
  });
  test('shows a calm unavailable state on a server without v2', async ({ page }) => {
    await signIn(page);
    await mock('fail', { prefix: '/op/v1/abuse-reports', status: 404, count: 50 });
    await page.goto('/safety/abuse');
    await expect(page.locator('[data-state="unavailable"]')).toContainText('Not available on this server yet');
  });
  test('sidebar badge shows open reports', async ({ page }) => {
    await signIn(page);
    await expect(page.locator('[data-badge="abuse"]')).toContainText('3');
  });
});

test.describe('sending limits', () => {
  test('shows defaults and custom limits', async ({ page }) => {
    await signIn(page, '/safety/limits');
    await expect(page.locator('[data-kpi="limit-unverified"]')).toContainText('20');
    await expect(page.locator('[data-kpi="limit-verified"]')).toContainText('2,000');
    await expect(page.locator('[data-kpi="limit-restricted"]')).toContainText('2');
    await page.getByRole('button', { name: 'Custom limits only' }).click();
    await expect(page.locator('tbody tr')).toHaveCount(2);
    await expect(page.locator('tbody')).toContainText('Restricted');
  });
  test('operations changes a limit with a reason; empty restores the default', async ({ page }) => {
    await signIn(page, '/safety/limits', 'operations');
    await page.getByLabel('Search organizations').fill('Northwind');
    await page.getByRole('button', { name: /Change the sending limit for Northwind/ }).click();
    const dlg = page.getByRole('dialog');
    await dlg.getByLabel('Daily limit').fill('abc'); await expect(dlg.getByText(/whole number/)).toBeVisible();
    await dlg.getByLabel('Daily limit').fill('50'); await dlg.getByLabel('Reason').fill('Volume spike');
    await dlg.getByRole('button', { name: 'Save limit' }).click();
    await expect(page.getByText(/is limited to 50 messages a day/)).toBeVisible();
    await expect(page.locator('tbody tr').first()).toContainText('Restricted');
    await page.getByRole('button', { name: /Change the sending limit for Northwind/ }).click();
    await page.getByRole('dialog').getByLabel('Daily limit').fill(''); await page.getByRole('dialog').getByLabel('Reason').fill('Cleared');
    await page.getByRole('dialog').getByRole('button', { name: 'Save limit' }).click();
    await expect(page.getByText(/back on the default limit/)).toBeVisible();
  });
  test('read-only role cannot change limits', async ({ page }) => {
    await signIn(page, '/safety/limits', 'readonly');
    await expect(page.getByRole('button', { name: /Change the sending limit for/ }).first()).toHaveAttribute('aria-disabled', 'true');
  });
  test('unavailable state', async ({ page }) => {
    await signIn(page);
    await mock('fail', { prefix: '/op/v1/sending-limits', status: 404, count: 50 });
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
    await expect(page.locator('tbody')).toContainText('Delayed delivery of outbound mail');
    await page.getByRole('tab', { name: /^Maintenance/ }).click();
    await expect(page.locator('tbody')).toContainText('Mail engine upgrade');
  });
  test('operations creates an incident, posts an update, resolves it', async ({ page }) => {
    await signIn(page, '/platform/incidents', 'operations');
    await page.getByRole('button', { name: 'Create incident' }).click();
    const dlg = page.getByRole('dialog');
    await expect(dlg.getByRole('button', { name: 'Create incident' })).toBeDisabled();
    await dlg.getByLabel('Title').fill('Sign-in is slow');
    await dlg.getByRole('radio', { name: /Advisory/ }).click();
    await dlg.getByLabel('Sign-in').check();
    await dlg.getByLabel('First update').fill('We are looking into it');
    await dlg.getByRole('button', { name: 'Create incident' }).click();
    await expect(page.getByText(/Incident INC-\d+ created/)).toBeVisible();
    await page.getByRole('button', { name: /Open incident INC-\d+: Sign-in is slow/ }).click();
    const drawer = page.getByRole('dialog');
    await drawer.getByLabel('Message').fill('Fix is rolling out'); await drawer.getByRole('button', { name: 'Post update' }).click();
    await expect(page.getByText('Update posted.')).toBeVisible();
    await drawer.getByLabel('Status').click(); await page.getByRole('option', { name: 'Resolved' }).click();
    await drawer.getByLabel('Message').fill('All clear'); await drawer.getByRole('button', { name: 'Post update' }).click();
    await expect(drawer.getByRole('list', { name: 'Timeline' })).toContainText('All clear');
    await expect(drawer.getByRole('form', { name: 'Post an update' })).toHaveCount(0);
  });
  test('schedules maintenance with the date picker', async ({ page }) => {
    await signIn(page, '/platform/incidents?tab=maintenance');
    await page.getByRole('button', { name: 'Schedule maintenance' }).click();
    const dlg = page.getByRole('dialog');
    await dlg.getByLabel('What is being done').fill('Gateway restart');
    await dlg.getByLabel('Gateway').check();
    await dlg.getByRole('button', { name: /^Start date/ }).click();
    await page.getByRole('button', { name: 'Next month' }).last().click();
    await page.getByRole('gridcell', { name: /^15 / }).last().click();
    await dlg.getByRole('button', { name: /^End date/ }).click();
    await page.getByRole('button', { name: 'Next month' }).last().click();
    await page.getByRole('gridcell', { name: /^15 / }).last().click();
    await expect(dlg.getByText('The end must be after the start.')).toHaveCount(0);
    await dlg.getByRole('button', { name: 'Schedule', exact: true }).click();
    await expect(page.getByText('Maintenance scheduled.')).toBeVisible();
    await expect(page.locator('tbody')).toContainText('Gateway restart');
  });
  test('support cannot create incidents or schedule maintenance', async ({ page }) => {
    await signIn(page, '/platform/incidents', 'support');
    await expect(page.getByRole('button', { name: 'Create incident' })).toHaveAttribute('aria-disabled', 'true');
    await expect(page.getByRole('button', { name: 'Schedule maintenance' })).toHaveAttribute('aria-disabled', 'true');
  });
  test('the incident scenario shows an active mail engine incident', async ({ page }) => {
    await mock('scenario', { name: 'incident' });
    await signIn(page, '/platform/incidents');
    await expect(page.locator('tbody')).toContainText('Mail engine is unreachable');
    await expect(page.locator('tbody')).toContainText('Investigating');
  });
  test('unavailable state', async ({ page }) => {
    await signIn(page);
    await mock('fail', { prefix: '/op/v1/incidents', status: 404, count: 50 });
    await page.goto('/platform/incidents');
    await expect(page.locator('[data-state="unavailable"]')).toBeVisible();
  });
});
