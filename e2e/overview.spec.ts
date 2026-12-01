import { test, expect, mock, signIn } from './fixtures';

test('overview shows KPIs, funnel, alerts and trends', async ({ page }) => {
  await signIn(page);
  await expect(page.locator('[data-kpi]')).toHaveCount(6);
  await expect(page.locator('[data-kpi="active_ws"]')).toContainText('Active workspaces');
  await expect(page.getByRole('list', { name: 'Signup funnel' }).getByRole('listitem')).toHaveCount(6);
  await expect(page.getByRole('heading', { name: 'Needs attention' })).toBeVisible();
  await expect(page.getByText('Outbound queue is deferring mail')).toBeVisible();
  await expect(page.getByRole('img', { name: /Signups per day/ })).toBeVisible();
  // hovering a trend shows a tooltip with the day and value
  const chart = page.getByRole('img', { name: /Signups per day/ });
  const box = (await chart.boundingBox())!;
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await expect(page.getByRole('status').filter({ hasText: /20\d\d/ }).first()).toBeVisible();
});

test('an alert links to the page it is about', async ({ page }) => {
  await signIn(page);
  await page.getByRole('link', { name: /signups waiting for review/ }).click();
  await expect(page).toHaveURL(/\/signups\?status=pending_review/);
  await expect(page.locator('tbody tr').first()).toBeVisible();
  for (const pill of await page.locator('tbody tr').locator('text=Pending review').all()) await expect(pill).toBeVisible();
});

test('an API failure shows an error state and Try again recovers', async ({ page }) => {
  await mock('fail', { prefix: '/overview', status: 500, count: 2 }); // the first load and its one automatic retry
  await signIn(page);
  await expect(page.locator('[data-state="error"]')).toBeVisible();
  await page.getByRole('button', { name: 'Try again' }).click();
  await expect(page.locator('[data-kpi]')).toHaveCount(6);
});
