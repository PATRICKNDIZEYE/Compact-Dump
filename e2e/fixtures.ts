import { test as base, expect, type Page } from '@playwright/test';
import { totp } from '../mock/totp';

export const OPERATOR = { email: 'ops@fllare.test', password: 'fllare-ops-1' };
const MOCK = 'http://127.0.0.1:4180';

export async function mock(path: string, body: unknown = {}) {
  const r = await fetch(`${MOCK}/__mock/${path}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  if (!r.ok) throw new Error(`mock ${path} failed`);
}

export async function signIn(page: Page, to = '/') {
  await page.goto(to);
  await page.getByLabel('Email').fill(OPERATOR.email);
  await page.getByLabel('Password').fill(OPERATOR.password);
  await page.getByRole('button', { name: 'Continue' }).click();
  await page.getByLabel('Authentication code').fill(totp());
  await page.getByRole('button', { name: 'Verify and sign in' }).click();
  await expect(page.getByRole('navigation', { name: 'Main' })).toBeVisible();
}

/** Every test starts from fresh mock data, and fails on console errors (CSP violations included). */
export const test = base.extend<{ errors: string[] }>({
  errors: [async ({ page }, use) => {
    const errors: string[] = [];
    page.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) errors.push(m.text()); });
    page.on('pageerror', (e) => errors.push(e.message));
    await mock('reset');
    await use(errors);
    expect(errors, 'no console errors or CSP violations').toEqual([]);
  }, { auto: true }],
});
export { expect };
