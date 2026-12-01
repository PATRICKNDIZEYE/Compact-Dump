import { test, expect, mock, signIn } from './fixtures';

test('status board derives green, amber and red from the API facts', async ({ page }) => {
  await signIn(page, '/health');
  await expect(page.locator('[data-check]')).toHaveCount(7);
  await expect(page.locator('[data-check="engine"]')).toContainText('0.11.8');
  await expect(page.locator('[data-check="engine"]')).toHaveAttribute('data-status', 'ok');
  await expect(page.locator('[data-check="queue"]')).toHaveAttribute('data-status', 'degraded');
  await expect(page.locator('[data-check="backup"]')).toHaveAttribute('data-status', 'ok');
  await expect(page.locator('[data-overall="degraded"]')).toContainText('need attention');
  await expect(page.getByRole('table', { name: 'Error groups' }).getByRole('row')).toHaveCount(6);
  await expect(page.locator('[data-job="purge"]')).toContainText('Failing');
  await expect(page.locator('[data-job="purge"]')).toContainText('object store timeout');
  await expect(page.locator('[data-check="contract"]')).toContainText('Passed');
});

test('an error group can be dismissed, and the audit log shows it', async ({ page }) => {
  await signIn(page, '/health');
  const row = page.locator('[data-error="a1b2c3d4e5f60718"]');
  await expect(row).toBeVisible();
  await row.getByRole('button', { name: /Dismiss error group/ }).click();
  await page.getByRole('alertdialog').getByRole('button', { name: 'Dismiss', exact: true }).click();
  await expect(page.getByText('Error group dismissed.')).toBeVisible();
  await expect(row).toHaveCount(0);
  await page.goto('/settings/audit');
  await expect(page.locator('[data-audit="system.dismiss_error"]').first()).toBeVisible();
});

test('an incident turns the board red, and Refresh picks it up', async ({ page }) => {
  await signIn(page, '/health');
  await expect(page.locator('[data-overall="degraded"]')).toBeVisible();
  await mock('scenario', { name: 'incident' });
  await page.getByRole('button', { name: 'Refresh' }).click();
  await expect(page.locator('[data-overall="down"]')).toContainText('down or failing');
  await expect(page.locator('[data-check="engine"]')).toHaveAttribute('data-status', 'down');
  await page.getByRole('link', { name: 'Overview' }).click();
  await expect(page.getByText('Mail engine is unreachable')).toBeVisible();
});
