import { test, expect, signIn } from './fixtures';

test('Ctrl/Cmd+K jumps to an organization or a signup', async ({ page }) => {
  await signIn(page);
  await page.keyboard.press('Control+K');
  const dlg = page.getByRole('dialog', { name: 'Command palette' });
  await expect(dlg).toBeVisible();
  await dlg.getByRole('combobox').fill('lumen');
  await dlg.getByRole('option', { name: /^Lumen Fintech/ }).click();
  await expect(page).toHaveURL(/\/organizations\/ws_/);
  await expect(page.getByRole('heading', { name: 'Lumen Fintech', level: 1 })).toBeVisible();
  await page.keyboard.press('Control+K');
  await dlg.getByRole('combobox').fill('lumenfin.example.com');
  await dlg.getByRole('option', { name: /@lumenfin\.example\.com/ }).first().click();
  await expect(page).toHaveURL(/\/onboarding\?id=[0-9a-f]{16}/);
  await expect(page.getByRole('dialog').getByRole('heading', { name: /@lumenfin\.example\.com/ })).toBeVisible();
});

test('the palette also navigates pages and works from the search button', async ({ page }) => {
  await signIn(page);
  await page.getByRole('button', { name: /Search organizations, signups or pages/ }).click();
  await page.getByRole('combobox').fill('service health');
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(/\/platform\/health/);
  await page.keyboard.press('Control+K');
  await page.getByRole('combobox').fill('qqqqqq');
  await expect(page.getByText(/No match for/)).toBeVisible();
});

test('theme can be switched and is remembered', async ({ page }) => {
  await signIn(page);
  await page.getByRole('button', { name: /ops@compact.test/ }).click();
  await page.getByRole('menuitemradio', { name: 'Dark' }).click();
  await expect(page.locator('html')).toHaveClass(/dark/);
  await page.reload();
  await expect(page.locator('html')).toHaveClass(/dark/);
});
