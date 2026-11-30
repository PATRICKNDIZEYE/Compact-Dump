// Touch target audit: every visible button, link, input and checkbox on the phone screens must be at least 44x44 CSS px.
import { launch, phone, signIn } from './mobile_lib.mjs';
const b = await launch();
const { page } = await phone(b, process.argv[2] || 'iphone');
page.on('dialog', (d) => d.accept());
let bad = 0;
const SEL = 'button, a[href], input:not([type=hidden]), select, textarea, [role=button], [role=tab], [role=menuitem], [role=checkbox]';
async function audit(label) {
  await page.waitForTimeout(500);
  const small = await page.evaluate((sel) => {
    const out = [];
    for (const el of document.querySelectorAll(sel)) {
      const r = el.getBoundingClientRect(), cs = getComputedStyle(el);
      if (!r.width || !r.height || cs.visibility === 'hidden' || cs.display === 'none' || el.closest('[aria-hidden=true],[inert],.sr-only') || el.matches('.sr-only')) continue;
      if (r.bottom < 0 || r.top > innerHeight || r.right < 0 || r.left > innerWidth) continue;
      if (r.width < 43.5 || r.height < 43.5) {
        // a small control inside a 44px parent button counts as one target
        if (el.closest('label') && el.closest('label').getBoundingClientRect().height >= 43.5) continue;
        out.push(`${el.tagName.toLowerCase()}[${el.getAttribute('aria-label') || el.textContent?.trim().slice(0, 24) || el.id}] ${Math.round(r.width)}x${Math.round(r.height)}`);
      }
    }
    return out;
  }, SEL);
  console.log(`${label}: ${small.length ? small.length + ' under 44px' : 'ok'}`);
  for (const s of small.slice(0, 8)) console.log('   - ' + s);
  bad += small.length;
}
await page.goto((process.env.FLLARE_URL || 'http://127.0.0.1:4000') + '/#/mail');
await signIn(page, 'kwame@fllare.test', 'fllare-dev-1');
await page.waitForSelector('.mail-item'); await audit('mail list');
await page.locator('button[aria-label=Search]').tap(); await page.waitForSelector('[role=search] input'); await audit('search'); await page.locator('[role=search] button:has-text("Cancel")').tap();
await page.locator('button[aria-label="Open folders"]').tap(); await page.waitForSelector('[role=dialog]'); await audit('folder drawer'); await page.keyboard.press('Escape');
await page.locator('.mail-item button').first().tap(); await page.waitForSelector('.mail-subject'); await audit('thread');
await page.locator('[data-reply-bar] button').first().tap(); await page.waitForSelector('.reply-box'); await audit('reply');
await page.locator('.reply-box button[aria-label=Close]').first().tap(); await page.locator('button[aria-label="Back to list"]').first().tap();
await page.locator('button[aria-label=Compose]').tap(); await page.waitForSelector('form[role=dialog]'); await audit('compose'); await page.locator('form[role=dialog] button[aria-label=Close]').first().tap();
for (const a of ['home', 'calendar', 'contacts', 'files']) { await page.goto((process.env.FLLARE_URL || 'http://127.0.0.1:4000') + '/#/' + a); await page.waitForTimeout(1500); await audit(a); }
await b.close();
console.log(bad ? `FAIL: ${bad} targets under 44px` : 'PASS');
process.exit(bad ? 1 : 0);
