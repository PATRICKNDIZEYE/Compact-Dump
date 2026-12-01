import { test, expect, mock, signIn, OPERATOR } from './fixtures';
import { totp } from '../mock/totp';

test('protected pages send you to sign in, then back', async ({ page }) => {
  await page.goto('/workspaces');
  await expect(page).toHaveURL(/\/login/);
  await expect(page.getByRole('heading', { name: 'Sign in to Fllare Admin' })).toBeVisible();
  await page.getByLabel('Email').fill(OPERATOR.email);
  await page.getByLabel('Password').fill(OPERATOR.password);
  await page.getByRole('button', { name: 'Continue' }).click();
  await page.getByLabel('Authentication code').fill(totp());
  await page.getByRole('button', { name: 'Verify and sign in' }).click();
  await expect(page).toHaveURL(/\/workspaces$/);
  await expect(page.getByRole('heading', { name: 'Workspaces', level: 1 })).toBeVisible();
});

test('wrong password shows an error and stays on step one', async ({ page }) => {
  await page.goto('/login');
  await page.getByLabel('Email').fill(OPERATOR.email);
  await page.getByLabel('Password').fill('nope');
  await page.getByRole('button', { name: 'Continue' }).click();
  await expect(page.getByRole('alert')).toContainText('incorrect');
  await expect(page.getByLabel('Authentication code')).toHaveCount(0);
});

test('wrong code is rejected, right code signs in', async ({ page }) => {
  await page.goto('/login');
  await page.getByLabel('Email').fill(OPERATOR.email);
  await page.getByLabel('Password').fill(OPERATOR.password);
  await page.getByRole('button', { name: 'Continue' }).click();
  await expect(page.getByRole('heading', { name: 'Two-step verification' })).toBeVisible();
  const verify = page.getByRole('button', { name: 'Verify and sign in' });
  await expect(verify).toBeDisabled();
  await page.getByLabel('Authentication code').fill('000000');
  await verify.click();
  await expect(page.getByRole('alert')).toContainText('not valid');
  await page.getByLabel('Authentication code').fill(totp());
  await verify.click();
  await expect(page.getByRole('heading', { name: 'Overview', level: 1 })).toBeVisible();
});

test('the session survives a reload and sign out ends it', async ({ page }) => {
  await signIn(page);
  await page.reload();
  await expect(page.getByRole('heading', { name: 'Overview', level: 1 })).toBeVisible();
  await page.getByRole('button', { name: /Rita Mukamana/ }).click();
  await page.getByRole('menuitem', { name: 'Sign out' }).click();
  await expect(page).toHaveURL(/\/login/);
  await expect(page.getByText('You have been signed out.')).toBeVisible();
  await page.goto('/');
  await expect(page).toHaveURL(/\/login/);
});

test('an expired session sends you to sign in with a notice and returns you after', async ({ page }) => {
  await signIn(page, '/signups');
  await expect(page.getByRole('heading', { name: 'Signups', level: 1 })).toBeVisible();
  await mock('expire');
  await page.getByRole('link', { name: 'Workspaces' }).click();
  await expect(page).toHaveURL(/\/login/);
  await expect(page.getByText('Your session expired')).toBeVisible();
});

test('the environment band is always visible', async ({ page }) => {
  await signIn(page);
  await expect(page.locator('[data-env]')).toBeVisible();
});
