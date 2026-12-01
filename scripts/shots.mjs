// Screenshots at 1440x900 @2x, light and dark, from the built app + mock API.
// Usage: pnpm build && (pnpm preview &) && (pnpm mock &) && node scripts/shots.mjs [outDir]
import { chromium } from '@playwright/test';
import { mkdirSync } from 'node:fs';
import { totp } from '../mock/totp.ts';

const OUT = process.argv[2] || '../Fllare_Design/admin_app';
const BASE = process.env.ADMIN_URL || 'http://127.0.0.1:5181';
mkdirSync(OUT, { recursive: true });
const reset = () => fetch('http://127.0.0.1:4180/__mock/reset', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' });

const browser = await chromium.launch();
for (const theme of ['light', 'dark']) {
  await reset(); // fresh data, and a TOTP code may only be used once per 30-second step
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 2, colorScheme: theme });
  await ctx.addInitScript((t) => localStorage.setItem('fllare-admin.theme', t), theme);
  const page = await ctx.newPage();
  const shot = async (name) => { await page.waitForTimeout(500); await page.screenshot({ path: `${OUT}/${name}_${theme}.png` }); console.log(name, theme); };

  await page.goto(`${BASE}/login`); await page.getByLabel('Email').fill('ops@fllare.test'); await page.getByLabel('Password').fill('fllare-ops-1');
  await shot('01_signin');
  await page.getByRole('button', { name: 'Continue' }).click(); await page.getByLabel('Authentication code').fill('482913'); await shot('02_signin_2step');
  await page.getByLabel('Authentication code').fill(totp()); await page.getByRole('button', { name: 'Verify and sign in' }).click();
  await page.locator('[data-kpi]').first().waitFor();
  await shot('03_overview');
  await page.goto(`${BASE}/signups`); await page.locator('tbody tr').first().waitFor(); await shot('04_signups');
  await page.locator('tbody tr').nth(2).click(); await page.getByRole('list', { name: 'Timeline' }).waitFor(); await shot('05_signup_drawer');
  await page.keyboard.press('Escape');
  await page.goto(`${BASE}/workspaces`); await page.locator('tbody tr').first().waitFor(); await shot('06_workspaces');
  await page.getByLabel('Search workspaces').fill('Northwind'); await page.waitForTimeout(600);
  await page.locator('tbody tr').first().getByRole('link').click(); await page.getByRole('list', { name: 'Timeline' }).waitFor(); await shot('07_workspace_detail');
  await page.getByRole('button', { name: 'Suspend', exact: true }).click(); await page.getByRole('alertdialog').getByLabel(/Reason/).fill('Outbound spam complaints above threshold'); await page.getByRole('alertdialog').getByLabel(/Type/).fill('Northwind Logistics'); await shot('08_suspend_confirm');
  await page.keyboard.press('Escape');
  await page.goto(`${BASE}/health`); await page.locator('[data-check]').first().waitFor(); await shot('09_health');
  await page.goto(`${BASE}/settings/signup`); await page.getByRole('radio').first().waitFor(); await shot('10_settings_signup_mode');
  await page.goto(`${BASE}/settings/audit`); await page.locator('tbody tr').first().waitFor(); await shot('11_settings_audit');
  await page.keyboard.press('Control+K'); await page.getByRole('combobox').fill('lum'); await page.getByRole('option').first().waitFor(); await shot('12_command_palette');
  await ctx.close();
}
await browser.close();
