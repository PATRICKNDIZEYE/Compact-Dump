import { test, expect, mock, signIn } from './fixtures';

test('Service health shows four service cards and no deployment jargon', async ({ page }) => {
  await signIn(page, '/platform/health');
  await expect(page.locator('[data-check]')).toHaveCount(4);
  await expect(page.locator('[data-check="engine"]')).toHaveAttribute('data-status', 'ok');
  await expect(page.locator('[data-check="queue"]')).toHaveAttribute('data-status', 'degraded');
  await expect(page.locator('[data-check="errors"]')).toHaveAttribute('data-status', 'ok');
  await expect(page.locator('[data-check="errors"]')).toContainText('No server errors in the last hour');
  await expect(page.locator('[data-overall="degraded"]')).toContainText('need attention');
  await expect(page.locator('main')).not.toContainText(/sha256|stalwart|FLLARE_/i);
  await expect(page.getByRole('table', { name: 'Error groups' }).getByRole('row')).toHaveCount(6);
});

test('the rule behind a status is one click away', async ({ page }) => {
  await signIn(page, '/platform/health');
  await page.locator('[data-check="queue"]').getByText('How this is decided').click();
  await expect(page.locator('[data-check="queue"]')).toContainText('more than 100 messages');
});

test('Operations can dismiss an error group', async ({ page }) => {
  await signIn(page, '/platform/health', 'operations');
  const row = page.locator('[data-error="a1b2c3d4e5f60718"]');
  await row.getByRole('button', { name: /Dismiss error group/ }).click();
  await page.getByRole('alertdialog').getByRole('button', { name: 'Dismiss', exact: true }).click();
  await expect(page.getByText('Error group dismissed.')).toBeVisible();
  await expect(row).toHaveCount(0);
});

test('Support sees Dismiss disabled with the reason', async ({ page }) => {
  await signIn(page, '/platform/health', 'support');
  const btn = page.locator('[data-error="a1b2c3d4e5f60718"]').getByRole('button', { name: /Dismiss error group/ });
  await expect(btn).toHaveAttribute('aria-disabled', 'true');
  await btn.hover();
  await expect(page.getByRole('tooltip').first()).toContainText("Your role (Support) can't dismiss error groups");
});

test('an incident turns the board red and Refresh picks it up', async ({ page }) => {
  await signIn(page, '/platform/health');
  await expect(page.locator('[data-overall="degraded"]')).toBeVisible();
  await mock('scenario', { name: 'incident' });
  await page.getByRole('button', { name: 'Refresh' }).click();
  await expect(page.locator('[data-overall="down"]')).toContainText('down or failing');
  await expect(page.locator('[data-check="engine"]')).toHaveAttribute('data-status', 'down');
});

test('a failing health endpoint is a clear state, not a spinner', async ({ page }) => {
  await mock('fail', { prefix: '/op/v1/system', status: 500, count: 10 });
  await signIn(page, '/platform/health');
  await expect(page.getByText('Health check unavailable')).toBeVisible();
});

test('Background jobs lists human labels, schedules and the failing job', async ({ page }) => {
  await signIn(page, '/platform/jobs');
  await expect(page.locator('[data-job]')).toHaveCount(12);
  await expect(page.locator('[data-job="domain_checks"]')).toContainText('Every 1 min');
  await expect(page.locator('[data-job="domain_checks"]')).toContainText('Healthy');
  await expect(page.locator('[data-job="purge"]')).toContainText('Failing');
  await expect(page.locator('[data-job="purge"]')).toContainText('object store timeout');
  await expect(page.locator('main')).not.toContainText('mail_scheduler');
});

test('Engine & versions keeps image names and digests behind Details', async ({ page }) => {
  await signIn(page, '/platform/engine');
  await expect(page.getByRole('heading', { name: 'Mail engine' })).toBeVisible();
  await expect(page.getByText('Matches approved build')).toBeVisible();
  expect(await page.locator('main').innerText()).not.toMatch(/stalwartlabs|sha256/);
  await page.getByText('Details', { exact: true }).first().click();
  await expect(page.locator('main')).toContainText('stalwartlabs/stalwart');
  await expect(page.getByRole('heading', { name: 'Engine contract suite' })).toBeVisible();
  await page.getByText('Show configuration').click();
  await expect(page.locator('main')).toContainText('Idle timeout');
});

test('Backups shows the latest backup and restore test, file name behind Details', async ({ page }) => {
  await signIn(page, '/platform/backups');
  await expect(page.getByRole('heading', { name: 'Latest backup' })).toBeVisible();
  await expect(page.locator('main')).toContainText('Encrypted');
  await expect(page.locator('main')).toContainText('Passed');
  await expect(page.getByText('.tar.zst').first()).toBeHidden();
  await page.getByText('Details', { exact: true }).first().click();
  await expect(page.getByText('.tar.zst').first()).toBeVisible();
});
