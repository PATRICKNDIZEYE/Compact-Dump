// Screenshots at 1440x900 @2x, light and dark, of every page, from the built app + mock API (signed in as the Owner).
// Usage: pnpm build && (pnpm preview &) && (pnpm mock &) && node scripts/shots.mjs [outDir]
import { chromium } from '@playwright/test';
import { mkdirSync } from 'node:fs';
import { totp } from '../mock/totp.ts';

const OUT = process.argv[2] || '../Fllare_Design/admin_v2_compact';
const BASE = process.env.ADMIN_URL || 'http://127.0.0.1:5181';
const MOCK = process.env.MOCK_URL || 'http://127.0.0.1:4180';
mkdirSync(OUT, { recursive: true });
const reset = () => fetch(`${MOCK}/__mock/reset`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' });

const PAGES = [
  ['01_home', '/'], ['02_organizations', '/organizations'], ['03_people', '/people'], ['04_domains', '/domains'], ['05_onboarding', '/onboarding'],
  ['06_support_requests', '/support/requests'], ['07_support_conversations', '/support/conversations'],
  ['08_delivery_queue', '/mail/queue'], ['09_deliverability', '/mail/deliverability'], ['10_suppressions', '/mail/suppressions'],
  ['11_abuse_reports', '/safety/abuse'], ['12_blocks_suspensions', '/safety/blocks'], ['13_sending_limits', '/safety/limits'],
  ['14_service_health', '/platform/health'], ['15_incidents', '/platform/incidents'], ['16_background_jobs', '/platform/jobs'], ['17_engine_versions', '/platform/engine'], ['18_backups', '/platform/backups'],
  ['19_staff', '/staff'], ['20_roles', '/staff/roles'], ['21_audit_log', '/staff/audit'], ['22_signup_policy', '/settings/signup'], ['23_invite_codes', '/settings/invites'],
];

const browser = await chromium.launch();
for (const theme of ['light', 'dark']) {
  await reset(); // fresh data, and a TOTP code may only be used once per 30-second step
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 2, colorScheme: theme });
  await ctx.addInitScript((t) => localStorage.setItem('fllare-admin.theme', t), theme);
  const page = await ctx.newPage();
  const shot = async (name) => { await page.waitForTimeout(700); await page.screenshot({ path: `${OUT}/${name}_${theme}.png` }); console.log(name, theme); };
  const ready = async () => { await page.locator('main h1').first().waitFor(); await page.waitForFunction(() => !document.querySelector('[data-state="loading"],[role="status"][aria-label="Loading"]'), null, { timeout: 8000 }).catch(() => {}); };

  await page.goto(`${BASE}/login`); await page.getByLabel('Email').fill('ops@compact.test'); await page.getByLabel('Password').fill('compact-ops-1');
  await shot('00_signin');
  await page.getByRole('button', { name: 'Continue' }).click(); await page.getByLabel('Authentication code').fill(totp()); await page.getByRole('button', { name: 'Verify and sign in' }).click();
  await page.getByRole('navigation', { name: 'Main' }).waitFor();
  for (const [name, path] of PAGES) { await page.goto(`${BASE}${path}`); await ready(); await shot(name); }

  // Organization 360, its tabs and the approval dialog
  await page.goto(`${BASE}/organizations`); await ready();
  await page.getByRole('link', { name: 'Northwind Logistics' }).first().click(); await page.getByRole('tab', { name: 'Overview' }).waitFor(); await ready(); await shot('24_organization_overview');
  for (const [n, tab] of [['25_organization_people', 'People'], ['26_organization_domains', 'Domains'], ['27_organization_activity', 'Activity'], ['28_organization_notes', 'Notes'], ['29_organization_danger_zone', 'Danger zone']]) { await page.getByRole('tab', { name: tab }).click(); await ready(); await shot(n); }
  // Onboarding drawer
  await page.goto(`${BASE}/onboarding`); await ready(); await page.locator('tbody tr').first().click(); await page.getByRole('dialog').waitFor(); await shot('30_onboarding_drawer'); await page.keyboard.press('Escape');
  // Audit entry drawer
  await page.goto(`${BASE}/staff/audit`); await ready(); await page.locator('tbody tr').first().click(); await page.getByRole('dialog').waitFor().catch(() => {}); await shot('31_audit_entry'); await page.keyboard.press('Escape');
  // Command palette
  await page.goto(`${BASE}/`); await ready(); await page.keyboard.press('Control+K'); await page.getByRole('combobox').fill('lum'); await page.getByRole('option').first().waitFor(); await shot('32_command_palette');
  await ctx.close();

  // A Support-role session, to show role-aware controls
  await reset();
  const c2 = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 2, colorScheme: theme });
  await c2.addInitScript((t) => localStorage.setItem('fllare-admin.theme', t), theme);
  const p2 = await c2.newPage();
  await p2.goto(`${BASE}/login`); await p2.getByLabel('Email').fill('support@compact.test'); await p2.getByLabel('Password').fill('compact-ops-2');
  await p2.getByRole('button', { name: 'Continue' }).click(); await p2.getByLabel('Authentication code').fill(totp()); await p2.getByRole('button', { name: 'Verify and sign in' }).click();
  await p2.getByRole('navigation', { name: 'Main' }).waitFor();
  await p2.goto(`${BASE}/organizations`); await p2.locator('tbody tr').first().waitFor(); await p2.getByRole('link', { name: 'Northwind Logistics' }).first().click(); await p2.getByRole('tab', { name: 'Overview' }).waitFor(); await p2.waitForTimeout(900);
  await p2.getByRole('button', { name: /Suspend/ }).first().hover(); await p2.waitForTimeout(700); await p2.screenshot({ path: `${OUT}/33_support_role_gating_${theme}.png` }); console.log('33_support_role_gating', theme);
  await c2.close();
}
await browser.close();
