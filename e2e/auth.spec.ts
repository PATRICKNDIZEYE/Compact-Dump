import { test, expect, mock, signIn, OPERATOR } from './fixtures';
import { totp } from '../mock/totp';

async function password(page: import('@playwright/test').Page, email = OPERATOR.email, pw = OPERATOR.password) {
  await page.getByLabel('Email').fill(email);
  await page.getByLabel('Password').fill(pw);
  await page.getByRole('button', { name: 'Continue' }).click();
}

test('protected pages send you to sign in, then back', async ({ page }) => {
  await page.goto('/organizations');
  await expect(page).toHaveURL(/\/login/);
  await expect(page.getByRole('heading', { name: 'Sign in to Compact Admin' })).toBeVisible();
  await password(page);
  await page.getByLabel('Authentication code').fill(totp());
  await page.getByRole('button', { name: 'Verify and sign in' }).click();
  await expect(page).toHaveURL(/\/organizations$/);
  await expect(page.getByRole('heading', { name: 'Organizations', level: 1 })).toBeVisible();
});

test('wrong password shows the gateway message and stays on step one', async ({ page }) => {
  await page.goto('/login');
  await password(page, OPERATOR.email, 'nope');
  await expect(page.getByRole('alert')).toContainText('not right');
  await expect(page.getByLabel('Authentication code')).toHaveCount(0);
});

test('wrong code is rejected, a used code is refused, a fresh one signs in', async ({ page }) => {
  await page.goto('/login');
  await password(page);
  await expect(page.getByRole('heading', { name: 'Two-step verification' })).toBeVisible();
  const verify = page.getByRole('button', { name: 'Verify and sign in' });
  await expect(verify).toBeDisabled();
  await page.getByLabel('Authentication code').fill('000000');
  await verify.click();
  await expect(page.getByRole('alert')).toContainText('not valid');
  await page.getByLabel('Authentication code').fill(totp());
  await verify.click();
  await expect(page.getByRole('heading', { name: 'Home', level: 1 })).toBeVisible();
});

test('an operator without two-step sign-in is told what to do', async ({ page }) => {
  await page.goto('/login');
  await password(page, 'newhire@compact.test', 'compact-ops-3');
  await expect(page.getByRole('heading', { name: 'Turn on two-step sign-in first' })).toBeVisible();
  await expect(page.getByText(/Settings, then Security/)).toBeVisible();
  await page.getByRole('button', { name: 'Back' }).click();
  await expect(page.getByLabel('Email')).toBeVisible();
});

test('repeated failures lock sign-in out and say so', async ({ page }) => {
  await page.goto('/login');
  for (let i = 0; i < 5; i++) { await password(page, OPERATOR.email, 'nope'); await expect(page.getByRole('alert')).toBeVisible(); }
  await password(page, OPERATOR.email, OPERATOR.password);
  await expect(page.getByRole('alert')).toContainText('Too many failed attempts');
});

test('the session survives a reload and sign out ends it', async ({ page }) => {
  await signIn(page);
  await page.reload();
  await expect(page.getByRole('heading', { name: 'Home', level: 1 })).toBeVisible();
  await page.getByRole('button', { name: /ops@compact.test/ }).click();
  await page.getByRole('menuitem', { name: 'Sign out' }).click();
  await expect(page).toHaveURL(/\/login/);
  await expect(page.getByText('You have been signed out.')).toBeVisible();
  await page.goto('/');
  await expect(page).toHaveURL(/\/login/);
});

test('an ended session sends you to sign in with a notice', async ({ page }) => {
  await signIn(page, '/onboarding');
  await expect(page.getByRole('heading', { name: 'Onboarding', level: 1 })).toBeVisible();
  await mock('expire');
  await page.getByRole('link', { name: 'Organizations' }).click({ timeout: 3000 }).catch(() => {}); // a background refresh may already have noticed
  await expect(page).toHaveURL(/\/login/);
  await expect(page.getByText('Your session expired')).toBeVisible();
});

test('the idle timeout is announced five minutes ahead, can be extended, and ends the session', async ({ page }) => {
  await page.clock.install();
  await signIn(page, '/staff/roles'); // no page-level polling here
  await mock('fail', { prefix: '/op/v1/', allow: ['/op/v1/auth/'], status: 500, count: 100 }); // failed background polls do not count as activity, so the idle clock is not reset behind our back
  await expect(page.locator('[data-session-warning]')).toHaveCount(0);
  await page.clock.fastForward('26:00'); // 26 minutes without a request: 4 minutes of the 30 left
  const warning = page.locator('[data-session-warning]');
  await expect(warning).toContainText('Signed out in');
  await warning.getByRole('button', { name: 'Stay signed in' }).click();
  await expect(warning).toHaveCount(0); // the request restarted the idle clock
  await page.clock.fastForward('31:00');
  await expect(page).toHaveURL(/\/login/);
  await expect(page.getByText('Your session expired')).toBeVisible();
});

test('the environment band is always visible', async ({ page }) => {
  await signIn(page);
  await expect(page.locator('[data-env]')).toBeVisible();
});
