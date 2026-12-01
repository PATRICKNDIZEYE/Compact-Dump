import { test, expect, mock, signIn } from './fixtures';

test('status board shows every check, errors, jobs and the contract suite', async ({ page }) => {
  await signIn(page, '/health');
  await expect(page.locator('[data-check]')).toHaveCount(7);
  await expect(page.locator('[data-check="mail_engine"]')).toContainText('0.11.8');
  await expect(page.locator('[data-check="mail_engine"]')).toHaveAttribute('data-status', 'ok');
  await expect(page.locator('[data-check="queue"]')).toHaveAttribute('data-status', 'degraded');
  await expect(page.locator('[data-overall="degraded"]')).toContainText('degraded');
  await expect(page.getByRole('table', { name: 'Error groups' }).getByRole('row')).toHaveCount(6);
  await expect(page.locator('[data-job="soft-delete-purge"]')).toContainText('Failed');
  await expect(page.locator('[data-contract="pass"]')).toContainText('148 of 148');
});

test('an incident turns the board red, and Refresh picks it up', async ({ page }) => {
  await signIn(page, '/health');
  await expect(page.locator('[data-overall="degraded"]')).toBeVisible();
  await mock('scenario', { name: 'incident' });
  await page.getByRole('button', { name: 'Refresh' }).click();
  await expect(page.locator('[data-overall="down"]')).toContainText('A system is down');
  await expect(page.locator('[data-check="mail_engine"]')).toHaveAttribute('data-status', 'down');
  await page.getByRole('link', { name: 'Overview' }).click();
  await expect(page.getByText('Mail engine is unreachable')).toBeVisible();
});
