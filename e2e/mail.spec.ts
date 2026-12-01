import { test, expect, mock, signIn } from './fixtures';

test.describe('Delivery & queue', () => {
  test('shows the queue, the dominant destination and the organizations behind it', async ({ page }) => {
    await signIn(page, '/mail/queue');
    await expect(page.getByRole('heading', { name: 'Delivery & queue', level: 1 })).toBeVisible();
    await expect(page.locator('[data-kpi="queued"]')).toContainText('231');
    await expect(page.locator('[data-queue-summary]')).toContainText('gmail.com');
    await expect(page.locator('[data-destination="gmail.com"]')).toContainText('Most of the queue');
    await expect(page.locator('[data-destination="gmail.com"]')).toContainText('limiting how fast');
    await expect(page.getByRole('table', { name: 'Queued messages by organization' }).getByRole('link').first()).toBeVisible();
    await expect(page.getByText(/read-only for now/)).toBeVisible();
    await page.getByRole('table', { name: 'Queued messages by organization' }).getByRole('link').first().click();
    await expect(page).toHaveURL(/\/organizations\/ws_/);
  });
  test('says calmly when the server does not have it yet', async ({ page }) => {
    await mock('fail', { prefix: '/op/v1/mail/queue', status: 404, count: 5 });
    await signIn(page, '/mail/queue');
    await expect(page.locator('[data-state="unavailable"]')).toContainText('Not available on this server yet');
  });
  test('an API failure shows an error with Try again', async ({ page }) => {
    await mock('fail', { prefix: '/op/v1/mail/queue', status: 500, count: 2 });
    await signIn(page, '/mail/queue');
    await expect(page.locator('[data-state="error"]')).toBeVisible();
    await page.getByRole('button', { name: 'Try again' }).click();
    await expect(page.locator('[data-kpi="queued"]')).toBeVisible();
  });
});

test.describe('Deliverability', () => {
  test('shows the reputation summary, trend, bounce classes and organizations at risk', async ({ page }) => {
    await signIn(page, '/mail/deliverability');
    await expect(page.getByRole('heading', { name: 'Deliverability', level: 1 })).toBeVisible();
    for (const id of ['complaints', 'bounces', 'blocklists', 'auth']) await expect(page.locator(`[data-tile="${id}"]`)).toBeVisible();
    await expect(page.locator('[data-tile="complaints"]')).toContainText('Warning at 0.10%, critical at 0.30%');
    await expect(page.getByRole('img', { name: /Spam complaint rate, 30 days/ })).toBeVisible();
    await page.getByRole('button', { name: '14 days' }).click();
    await expect(page.getByRole('img', { name: /Spam complaint rate, 14 days/ })).toBeVisible();
    const classes = page.getByRole('table', { name: 'Bounce classes' });
    for (const c of ['Invalid address', 'Technical', 'Content', 'Reputation', 'Frequency or volume too high', 'Mailbox unavailable', 'Unclassified']) await expect(classes).toContainText(c);
    const risk = page.getByRole('table', { name: 'Organizations at risk' });
    await expect(risk).toContainText('SPF used to pass and now fails');
    await expect(risk.getByRole('link', { name: /Restrict sending for/ }).first()).toHaveAttribute('href', /\/safety\/limits/);
    await risk.getByRole('link', { name: /Open organization/ }).first().click();
    await expect(page).toHaveURL(/\/organizations\/ws_/);
  });
  test('unavailable on a server without it', async ({ page }) => {
    await mock('fail', { prefix: '/op/v1/deliverability', status: 404, count: 5 });
    await signIn(page, '/mail/deliverability');
    await expect(page.locator('[data-state="unavailable"]')).toBeVisible();
  });
});

test.describe('Suppressions', () => {
  test('filters by reason, searches, and pages', async ({ page }) => {
    await signIn(page, '/mail/suppressions');
    await expect(page.locator('tbody tr').first()).toBeVisible();
    await page.getByRole('group', { name: 'Filter by reason' }).getByRole('button', { name: /^Spam complaint/ }).click();
    await expect(page.locator('tbody tr').first()).toContainText('Spam complaint');
    await expect(page.locator('tbody tr').first()).toContainText('Never expires');
    await expect(page.locator('tbody tr').first()).toContainText('Locked');
    await page.getByRole('group', { name: 'Filter by reason' }).getByRole('button', { name: /^All/ }).click();
    await page.getByLabel('Search suppressions').fill('zzz-nothing');
    await expect(page.locator('[data-state="empty"]')).toContainText('No suppressions match');
    await page.getByRole('button', { name: 'Clear filters' }).click();
    await expect(page.locator('tbody tr').first()).toBeVisible();
    await page.getByRole('button', { name: 'Next page' }).click();
    await expect(page).toHaveURL(/page=2/);
  });
  test('Owner adds and removes a suppression, with errors shown in place', async ({ page }) => {
    await signIn(page, '/mail/suppressions');
    await page.getByRole('button', { name: 'Suppress an address' }).click();
    await page.getByLabel('Email address').fill('stop.me@example.com'); await page.getByLabel(/Why/).fill('Asked to stop');
    await page.getByRole('button', { name: 'Suppress address', exact: true }).click();
    await page.getByLabel('Search suppressions').fill('stop.me');
    const row = page.locator('tbody tr').filter({ hasText: 'stop.me@example.com' });
    await expect(row).toContainText('Added by staff'); await expect(row).toContainText('Until removed');
    await page.getByRole('button', { name: 'Suppress an address' }).click();
    await page.getByLabel('Email address').fill('stop.me@example.com');
    await page.getByRole('button', { name: 'Suppress address', exact: true }).click();
    await expect(page.getByRole('dialog').getByRole('alert')).toContainText('already suppressed');
    await page.keyboard.press('Escape');
    await row.getByRole('button', { name: /Remove stop.me/ }).click();
    await page.getByRole('alertdialog').getByRole('button', { name: 'Remove suppression' }).click();
    await expect(page.locator('[data-state="empty"]')).toBeVisible();
  });
  test('Support and Read-only see the controls disabled with a reason', async ({ page }) => {
    await signIn(page, '/mail/suppressions', 'support');
    const add = page.getByRole('button', { name: /Suppress an address/ });
    await expect(add).toHaveAttribute('aria-disabled', 'true');
    await add.hover(); await expect(page.getByRole('tooltip').first()).toContainText("Your role (Support) can't add and remove suppressions");
    await expect(page.locator('tbody tr').first()).toBeVisible();
    await expect(page.getByRole('button', { name: /^Remove / }).first()).toHaveAttribute('aria-disabled', 'true');
  });
  test('unavailable on a server without it', async ({ page }) => {
    await mock('fail', { prefix: '/op/v1/suppressions', status: 404, count: 5 });
    await signIn(page, '/mail/suppressions');
    await expect(page.locator('[data-state="unavailable"]')).toBeVisible();
  });
});
