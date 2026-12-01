import { test, expect, mock, signIn } from './fixtures';

test('overview shows KPIs, funnel, alerts and trends from the API', async ({ page }) => {
  await signIn(page);
  await expect(page.locator('[data-kpi]')).toHaveCount(6);
  await expect(page.locator('[data-kpi="workspaces"]')).toContainText('Active workspaces');
  await expect(page.locator('[data-kpi="workspaces"]')).toContainText('2 suspended');
  const funnel = page.getByRole('list', { name: 'Signup funnel' }).getByRole('listitem');
  await expect(funnel).toHaveCount(6);
  await expect(funnel.first()).toContainText('Started');
  await expect(funnel.last()).toContainText('Two or more people');
  await expect(page.getByRole('heading', { name: 'Needs attention' })).toBeVisible();
  await expect(page.getByText('Outbound queue is over 100 messages')).toBeVisible();
  const chart = page.getByRole('img', { name: /Signups per day/ });
  await expect(chart).toBeVisible();
  const box = (await chart.boundingBox())!;
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await expect(page.getByRole('status').filter({ hasText: /20\d\d/ }).first()).toBeVisible();
  await expect(page.getByText(/SMTP clients are not counted/)).toBeVisible();
});

test('an alert about a workspace opens that workspace', async ({ page }) => {
  await signIn(page);
  await page.getByRole('link', { name: /SPF used to pass and now fails/ }).click();
  await expect(page).toHaveURL(/\/workspaces\/ws_/);
  await expect(page.getByRole('list', { name: /Deliverability regressions/ })).toBeVisible();
});

test('an alert about the platform opens system health', async ({ page }) => {
  await signIn(page);
  await page.getByRole('link', { name: /Outbound queue is over 100/ }).click();
  await expect(page).toHaveURL(/\/health/);
});

test('an API failure shows an error state and Try again recovers', async ({ page }) => {
  await mock('fail', { prefix: '/op/v1/overview', status: 500, count: 2 }); // the first load and its one automatic retry
  await signIn(page);
  await expect(page.locator('[data-state="error"]')).toBeVisible();
  await page.getByRole('button', { name: 'Try again' }).click();
  await expect(page.locator('[data-kpi]')).toHaveCount(6);
});
