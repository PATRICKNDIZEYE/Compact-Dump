import { test, expect, signIn } from './fixtures';

const SECTIONS = ['Customers', 'Support', 'Mail operations', 'Trust & safety', 'Platform', 'Staff & access', 'Settings'];

test('the sidebar follows the approved IA, with no Revenue section until billing exists', async ({ page }) => {
  await signIn(page);
  const nav = page.getByRole('navigation', { name: 'Main' });
  for (const s of SECTIONS) await expect(nav.getByRole('button', { name: s, exact: true })).toBeVisible();
  await expect(nav.getByRole('button', { name: 'Revenue' })).toHaveCount(0);
  const links = await nav.getByRole('link').allInnerTexts();
  expect(links.map((t) => t.replace(/\s*Status:[\s\S]*$/, '').replace(/\s*\d+\s*needing action$/, '').trim())).toEqual([
    'Home', 'Organizations', 'People', 'Domains', 'Onboarding', 'Requests', 'Conversations', 'Delivery & queue', 'Deliverability', 'Suppressions',
    'Abuse reports', 'Blocks & suspensions', 'Sending limits', 'Service health', 'Incidents & maintenance', 'Background jobs', 'Engine & versions', 'Backups',
    'Staff', 'Roles & permissions', 'Audit log', 'Signup policy', 'Invite codes',
  ]);
  await expect(nav.getByRole('link', { name: 'Home' })).toHaveAttribute('aria-current', 'page');
});

test('the signed-in role is shown, and the active page and section follow the route', async ({ page }) => {
  await signIn(page, '/staff/audit');
  await expect(page.locator('[data-role="owner"]').first()).toHaveText('Owner');
  await expect(page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'Audit log' })).toHaveAttribute('aria-current', 'page');
  await expect(page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'Staff', exact: true })).not.toHaveAttribute('aria-current', 'page');
});

test('sections collapse and the choice survives a reload', async ({ page }) => {
  await signIn(page);
  const nav = page.getByRole('navigation', { name: 'Main' });
  const head = nav.getByRole('button', { name: 'Mail operations' });
  await expect(head).toHaveAttribute('aria-expanded', 'true');
  await head.click();
  await expect(head).toHaveAttribute('aria-expanded', 'false');
  await expect(nav.getByRole('link', { name: 'Suppressions' })).toHaveCount(0);
  await page.reload();
  await expect(nav.getByRole('button', { name: 'Mail operations' })).toHaveAttribute('aria-expanded', 'false');
  await page.goto('/mail/suppressions'); // the section you are in always opens
  await expect(nav.getByRole('link', { name: 'Suppressions' })).toBeVisible();
});

test('the keyboard moves through the navigation', async ({ page }) => {
  await signIn(page);
  const nav = page.getByRole('navigation', { name: 'Main' });
  await nav.getByRole('link', { name: 'Home' }).focus();
  await page.keyboard.press('ArrowDown'); await expect(nav.getByRole('button', { name: 'Customers' })).toBeFocused();
  await page.keyboard.press('ArrowDown'); await expect(nav.getByRole('link', { name: 'Organizations' })).toBeFocused();
  await page.keyboard.press('ArrowUp'); await page.keyboard.press('ArrowLeft'); // collapse Customers from its header
  await expect(nav.getByRole('button', { name: 'Customers' })).toHaveAttribute('aria-expanded', 'false');
  await page.keyboard.press('ArrowRight'); await expect(nav.getByRole('button', { name: 'Customers' })).toHaveAttribute('aria-expanded', 'true');
  await page.keyboard.press('End'); await expect(nav.getByRole('link', { name: 'Invite codes' })).toBeFocused();
  await page.keyboard.press('Home'); await expect(nav.getByRole('link', { name: 'Home' })).toBeFocused();
  await page.keyboard.press('ArrowDown'); await page.keyboard.press('ArrowDown'); await page.keyboard.press('Enter');
  await expect(page).toHaveURL(/\/organizations$/);
});

test('old bookmarks still land on the right page', async ({ page }) => {
  await signIn(page, '/settings/audit');
  await expect(page).toHaveURL(/\/staff\/audit$/);
  await page.goto('/signups?status=waitlist'); await expect(page).toHaveURL(/\/onboarding\?status=waitlist/);
  await page.goto('/health'); await expect(page).toHaveURL(/\/platform\/health$/);
  await page.goto('/workspaces'); await expect(page).toHaveURL(/\/organizations$/);
});

test('pages the server does not have show a calm unavailable state', async ({ page }) => {
  await signIn(page, '/revenue/plans');
  await expect(page.getByText('Page not found')).toBeVisible(); // Revenue stays hidden while billing is off
});
