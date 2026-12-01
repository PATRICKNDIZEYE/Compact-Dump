import { test, expect, mock, signIn } from './fixtures';

test('Home leads with Needs attention, then the platform strip and customer KPIs', async ({ page }) => {
  await signIn(page);
  const attention = page.getByRole('region', { name: 'Needs attention' });
  await expect(attention).toBeVisible();
  await expect(attention.getByText('Outbound queue is over 100 messages')).toBeVisible();
  const order = await page.locator('main section, main [data-kpi]').evaluateAll((els) => els.map((e) => e.getAttribute('aria-labelledby') ?? e.getAttribute('aria-label') ?? e.getAttribute('data-kpi')));
  expect(order[0]).toBe('attention-h');
  await expect(page.getByRole('region', { name: 'Platform' }).locator('[data-cell]')).toHaveCount(5);
  await expect(page.locator('[data-kpi]')).toHaveCount(4);
  await expect(page.locator('[data-kpi="organizations"]')).toContainText('Active organizations');
  await expect(page.locator('[data-kpi="organizations"]')).toContainText('2 suspended');
});

test('the onboarding pipeline is monotonic and adoption is separate', async ({ page }) => {
  await signIn(page);
  const funnel = page.getByRole('list', { name: 'Onboarding pipeline' }).getByRole('listitem');
  await expect(funnel).toHaveCount(5);
  await expect(funnel.first()).toContainText('100%');
  const counts = await funnel.evaluateAll((els) => els.map((e) => Number(e.querySelector('.font-medium')!.textContent!.replace(/,/g, ''))));
  for (let i = 1; i < counts.length; i++) expect(counts[i]!).toBeLessThanOrEqual(counts[i - 1]!);
  await expect(page.locator('[data-adoption]')).toContainText('Organizations with two or more people');
});

test('alerts open the page behind them', async ({ page }) => {
  await signIn(page);
  await page.getByRole('region', { name: 'Needs attention' }).locator('[data-attention^="alert-queue"]').getByRole('link').click();
  await expect(page).toHaveURL(/\/mail\/queue/);
  await page.goto('/');
  await page.getByRole('region', { name: 'Needs attention' }).locator('[data-attention^="alert-deliverability"]').getByRole('link').click();
  await expect(page).toHaveURL(/\/organizations\/ws_[a-f0-9]+\/domains/);
});

test('stuck onboarding is surfaced and links to Onboarding', async ({ page }) => {
  await signIn(page);
  const row = page.locator('[data-attention="onboarding"]');
  await expect(row).toBeVisible();
  await row.getByRole('link').click();
  await expect(page).toHaveURL(/\/onboarding/);
});

test('recent activity shows human labels and links to the audit log', async ({ page }) => {
  await signIn(page);
  const recent = page.getByRole('region', { name: 'Recent activity' });
  await expect(recent.locator('li')).toHaveCount(8);
  await expect(recent).not.toContainText('workspace.suspend');
  await expect(recent.getByRole('link', { name: 'View audit log' })).toHaveAttribute('href', '/staff/audit');
});

test('a second Owner sees the pending approval in Needs attention', async ({ page }) => {
  await signIn(page);
  await expect(page.locator('[data-attention="approvals"]')).toBeVisible();
});

test('an API failure shows an error state and Try again recovers', async ({ page }) => {
  await mock('fail', { prefix: '/op/v1/overview', status: 500, count: 2 });
  await signIn(page);
  await expect(page.locator('[data-state="error"]')).toBeVisible();
  await page.getByRole('button', { name: 'Try again' }).click();
  await expect(page.locator('[data-kpi]')).toHaveCount(4);
});

test('an engine outage is the top critical item', async ({ page }) => {
  await mock('scenario', { name: 'incident' });
  await signIn(page);
  const list = page.getByRole('region', { name: 'Needs attention' });
  await expect(list.locator('[data-attention]').first()).toContainText('Mail engine is not responding'); // the incident raised for the outage comes first
  const engine = list.locator('[data-attention]').filter({ hasText: 'Mail engine is unreachable' });
  await expect(engine).toHaveCount(1);
  await engine.getByRole('link').click();
  await expect(page).toHaveURL(/\/platform\/engine/);
});

test('when nothing needs attention the card says so', async ({ page }) => {
  await page.route('**/op/v1/overview', async (r) => { const res = await r.fetch(); const j = await res.json(); j.alerts = []; await r.fulfill({ response: res, json: j }); });
  await page.route('**/op/v1/signups?*', async (r) => { const res = await r.fetch(); const j = await res.json(); j.signups = []; j.total = 0; await r.fulfill({ response: res, json: j }); });
  await page.route('**/op/v1/approvals*', (r) => r.fulfill({ json: { approvals: [], ttlSeconds: 86400 } }));
  await page.route('**/op/v1/abuse*', (r) => r.fulfill({ json: { cases: [], counts: {}, intake: { mailbox: null, lastPolledAt: null } } }));
  await signIn(page);
  await expect(page.getByText('Nothing needs attention')).toBeVisible();
});
