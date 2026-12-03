import { test as base, expect, type Page } from '@playwright/test';
import { totp } from '../mock/totp';

export const OPERATOR = { email: 'ops@compact.test', password: 'compact-ops-1' };
/** Mock staff, one per role. `owner2` is the second Owner who approves requests made by `owner`. */
export const STAFF = {
  owner: OPERATOR,
  support: { email: 'support@compact.test', password: 'compact-ops-2' },
  operations: { email: 'operations@compact.test', password: 'compact-ops-4' },
  readonly: { email: 'auditor@compact.test', password: 'compact-ops-5' },
  owner2: { email: 'cofounder@compact.test', password: 'compact-ops-6' },
} as const;
export type Who = keyof typeof STAFF;
const MOCK = `http://127.0.0.1:${4180 + Number(process.env.E2E_SLOT ?? 0) * 10}`;

export async function mock(path: string, body: unknown = {}) {
  const r = await fetch(`${MOCK}/__mock/${path}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  if (!r.ok) throw new Error(`mock ${path} failed`);
}

export async function signIn(page: Page, to = '/', who: Who = 'owner') {
  await page.goto(to);
  await page.getByLabel('Email').fill(STAFF[who].email);
  await page.getByLabel('Password').fill(STAFF[who].password);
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

/** Signs the current browser out and in as someone else (the mock accepts one code per person per 30 s). */
export async function switchTo(page: Page, who: Who, to = '/') {
  await page.context().clearCookies();
  await signIn(page, to, who);
}
