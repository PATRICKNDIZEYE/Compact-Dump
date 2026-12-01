import { test, expect, mock, signIn } from './fixtures';

test.describe('Delivery & queue', () => {
  test('shows the queue, the dominant destination, the reasons and the organizations behind it', async ({ page }) => {
    await signIn(page, '/mail/queue');
    await expect(page.getByRole('heading', { name: 'Delivery & queue', level: 1 })).toBeVisible();
    await expect(page.locator('[data-kpi="queued"]')).toContainText('231');
    await expect(page.locator('[data-queue-summary]')).toContainText('bigmail.example');
    await expect(page.locator('[data-destination="bigmail.example"]')).toBeVisible();
    await expect(page.getByRole('table', { name: 'Deferral reasons' })).toContainText('Too many messages from your IP');
    await expect(page.getByRole('img', { name: /Messages queued, \d+ samples/ })).toBeVisible();
    await page.getByRole('table', { name: 'Queue by sending organization' }).getByRole('link').first().click();
    await expect(page).toHaveURL(/\/organizations\/ws_/);
  });
  test('lists queued messages (envelope only), filters by destination, and opens one', async ({ page }) => {
    await signIn(page, '/mail/queue');
    await page.locator('[data-destination="bigmail.example"]').getByRole('button').click();
    await expect(page).toHaveURL(/domain=bigmail.example/);
    const rows = page.locator('[data-message]');
    await expect(rows.first()).toContainText('bigmail.example');
    await rows.first().click();
    const dlg = page.getByRole('dialog');
    await expect(dlg).toContainText('never shown');
    await expect(dlg.getByRole('list').first()).toContainText('Attempt');
    await expect(dlg).not.toContainText(/Subject:/);
  });
  test('retry and cancel are for Owner and Operations; Support sees them disabled', async ({ page }) => {
    await signIn(page, '/mail/queue');
    await page.locator('[data-message]').first().click();
    await page.getByRole('dialog').getByRole('button', { name: /Retry now/ }).click();
    await expect(page.getByText('Retry scheduled for now.')).toBeVisible();
    await page.getByRole('dialog').getByRole('button', { name: 'Cancel message' }).click();
    const ad = page.getByRole('alertdialog');
    await expect(ad.getByRole('button', { name: 'Cancel message' })).toBeDisabled();
    await ad.getByLabel(/Reason/).fill('Junk');
    await ad.getByRole('button', { name: 'Cancel message' }).click();
    await expect(page.getByText('Message cancelled.')).toBeVisible();
    await page.context().clearCookies();
    await signIn(page, '/mail/queue', 'support');
    await page.locator('[data-message]').first().click();
    await expect(page.getByRole('dialog').getByRole('button', { name: /Retry now/ })).toHaveAttribute('aria-disabled', 'true');
  });
  test('says so calmly when the engine does not answer', async ({ page }) => {
    await mock('scenario', { name: 'incident' });
    await signIn(page, '/mail/queue');
    await expect(page.locator('[data-queue-unavailable]')).toContainText('cannot be read right now');
  });
  test('says calmly when the server does not have it yet', async ({ page }) => {
    await mock('fail', { prefix: '/op/v1/queue', status: 404, count: 5 });
    await signIn(page, '/mail/queue');
    await expect(page.locator('[data-state="unavailable"]').first()).toContainText('Not available on this server yet');
  });
  test('an API failure shows an error with Try again', async ({ page }) => {
    await mock('fail', { prefix: '/op/v1/queue', status: 500, count: 2 });
    await signIn(page, '/mail/queue');
    await expect(page.locator('[data-state="error"]').first()).toBeVisible();
    await page.getByRole('button', { name: 'Try again' }).first().click();
    await expect(page.locator('[data-kpi="queued"]')).toBeVisible();
  });
});

test.describe('Deliverability', () => {
  test('shows the reputation summary, bounce classes, organizations at risk, blocklists and recent events', async ({ page }) => {
    await signIn(page, '/mail/deliverability');
    await expect(page.getByRole('heading', { name: 'Deliverability', level: 1 })).toBeVisible();
    for (const id of ['complaints', 'bounces', 'blocklists', 'dmarc']) await expect(page.locator(`[data-tile="${id}"]`)).toBeVisible();
    await expect(page.locator('[data-tile="complaints"]')).toContainText('Warning at 0.1%, critical at 0.3%');
    const classes = page.getByRole('table', { name: 'Bounce classes' });
    for (const c of ['Invalid address', 'Technical', 'Content', 'Reputation', 'Mailbox unavailable', 'Unclassified']) await expect(classes).toContainText(c);
    const risk = page.getByRole('table', { name: 'Organizations at risk' });
    await expect(risk.locator('[data-risk]').first()).toBeVisible();
    await expect(risk.getByRole('link', { name: 'Sending limits' }).first()).toHaveAttribute('href', /\/safety\/limits/);
    await expect(page.getByRole('table', { name: 'Blocklist results' })).toContainText('203.0.113.10');
    await expect(page.getByRole('table', { name: 'Recent bounces' })).toBeVisible();
    await expect(page.getByRole('table', { name: 'Recent complaints' })).toContainText('Marked as spam');
    await risk.getByRole('link').first().click();
    await expect(page).toHaveURL(/\/organizations\/ws_/);
  });
  test('rates that cannot be calculated say why instead of showing zeros', async ({ page }) => {
    await mock('scenario', { name: 'no_events' });
    await signIn(page, '/mail/deliverability');
    await expect(page.locator('[data-deliverability-unavailable]')).toContainText('delivery events are not connected');
    await expect(page.locator('[data-tile="complaints"]')).toContainText('—');
    await expect(page.locator('[data-tile="complaints"]')).not.toContainText('0%');
  });
  test('Check now runs the blocklist check once, then says it was checked recently', async ({ page }) => {
    await signIn(page, '/mail/deliverability');
    await page.getByRole('button', { name: 'Check now' }).click();
    await expect(page.getByText('Blocklists checked.')).toBeVisible();
    await page.getByRole('button', { name: 'Check now' }).click();
    await expect(page.getByText(/Checked less than 15 minutes ago/)).toBeVisible();
    await page.context().clearCookies();
    await signIn(page, '/mail/deliverability', 'readonly');
    await expect(page.getByRole('button', { name: 'Check now' })).toHaveAttribute('aria-disabled', 'true');
  });
  test('unavailable on a server without it', async ({ page }) => {
    await mock('fail', { prefix: '/op/v1/deliverability', status: 404, count: 8 });
    await signIn(page, '/mail/deliverability');
    await expect(page.locator('[data-state="unavailable"]').first()).toBeVisible();
  });
});

test.describe('Suppressions', () => {
  test('filters by reason and searches', async ({ page }) => {
    await signIn(page, '/mail/suppressions');
    await expect(page.locator('[data-suppression]').first()).toBeVisible();
    await page.getByRole('group', { name: 'Filter by reason' }).getByRole('button', { name: /^Spam complaint/ }).click();
    await expect(page.locator('[data-suppression]')).toHaveCount(1);
    await expect(page.locator('[data-suppression]').first()).toContainText('Spam complaint');
    await page.getByRole('group', { name: 'Filter by reason' }).getByRole('button', { name: /^All/ }).click();
    await page.getByLabel('Search suppressions').fill('zzz-nothing');
    await expect(page.locator('[data-state="empty"]')).toContainText('No suppressions match');
    await page.getByRole('button', { name: 'Clear filters' }).click();
    await expect(page.locator('[data-suppression]').first()).toBeVisible();
  });
  test('Owner adds and removes a suppression, with errors shown in place', async ({ page }) => {
    await signIn(page, '/mail/suppressions');
    const add = async () => {
      await page.getByRole('button', { name: 'Suppress an address' }).click();
      const dlg = page.getByRole('dialog');
      await dlg.getByLabel('Organization').click(); await page.getByRole('option').first().click();
      await dlg.getByLabel('Email address').fill('stop.me@example.com'); await dlg.getByLabel('Reason').fill('Asked to stop');
      await dlg.getByRole('button', { name: 'Suppress address', exact: true }).click();
    };
    await add();
    await page.getByLabel('Search suppressions').fill('stop.me');
    const row = page.locator('[data-suppression="stop.me@example.com"]');
    await expect(row).toContainText('Added by staff'); await expect(row).toContainText('Asked to stop');
    await add();
    await expect(page.getByRole('dialog').getByRole('alert')).toContainText('Already suppressed');
    await page.keyboard.press('Escape');
    await row.getByRole('button', { name: /Remove suppression for stop.me/ }).click();
    const ad = page.getByRole('alertdialog');
    await expect(ad.getByRole('button', { name: 'Remove suppression' })).toBeDisabled();
    await ad.getByLabel(/Reason/).fill('Mistake'); await ad.getByRole('button', { name: 'Remove suppression' }).click();
    await expect(page.locator('[data-state="empty"]')).toBeVisible();
  });
  test('Support and Read-only see the controls disabled with a reason', async ({ page }) => {
    await signIn(page, '/mail/suppressions', 'support');
    const add = page.getByRole('button', { name: /Suppress an address/ });
    await expect(add).toHaveAttribute('aria-disabled', 'true');
    await add.hover(); await expect(page.getByRole('tooltip').first()).toContainText("Your role (Support) can't add and remove suppressions");
    await expect(page.getByRole('button', { name: /^Remove suppression/ }).first()).toHaveAttribute('aria-disabled', 'true');
  });
  test('unavailable on a server without it', async ({ page }) => {
    await mock('fail', { prefix: '/op/v1/suppressions', status: 404, count: 5 });
    await signIn(page, '/mail/suppressions');
    await expect(page.locator('[data-state="unavailable"]')).toBeVisible();
  });
});
