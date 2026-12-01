// Phone end-to-end (iPhone 13 and Pixel 7 emulation, real touch): read, swipe archive + undo, snooze sheet,
// full-screen reply, search, calendar day view create + delete, tab bar, no sideways scroll.
import { chromium } from '@playwright/test';
import { BASE, launch, phone, signIn, swipe } from './mobile_lib.mjs';
import { seeded } from './consent_seed.mjs';
const fail = (m) => { console.error('FAIL:', m); process.exit(1); };
const subjects = { iphone: `Phone e2e iphone ${Date.now()}`, pixel: `Phone e2e pixel ${Date.now()}` };
const browser = await launch();

// Amara sends Kwame a message from a desktop browser.
{
  const ctx = await seeded(browser, { viewport: { width: 1440, height: 900 } });
  const p = await ctx.newPage();
  await p.goto(BASE + '/#/mail');
  await p.fill('#email', 'amara@fllare.test'); await p.click('button[type=submit]'); await p.waitForSelector('#password');
  await p.fill('#password', 'fllare-dev-1'); await p.click('button[type=submit]'); await p.waitForSelector('.mail-item');
  for (const subject of Object.values(subjects)) {
    await p.keyboard.press('c');
    await p.fill('.sheet-row input >> nth=0', 'kwame@fllare.test'); await p.fill('.sheet-row input >> nth=1', subject);
    await p.locator('.sheet .ProseMirror, .sheet-body').first().click(); await p.keyboard.type('Sent for the phone test.');
    // The previous message's "Message sent" toast must be gone, or it would satisfy the wait below while this
    // message is still in its 10 second undo window (closing the page then dropped it, or delivered it mid-test).
    await p.waitForSelector('[data-sonner-toast]:has-text("Message sent")', { state: 'detached', timeout: 15000 }).catch(() => fail('previous toast did not clear'));
    await p.keyboard.press(process.platform === 'darwin' ? 'Meta+Enter' : 'Control+Enter');
    await p.waitForSelector('[data-sonner-toast]:has-text("Message sent")', { timeout: 30000 }).catch(() => fail('Amara could not send'));
    console.log('0. Amara sent:', subject);
  }
  await ctx.close();
}

for (const device of ['iphone', 'pixel']) {
  const { ctx, page } = await phone(browser, device);
  page.on('dialog', (d) => d.accept());
  await signIn(page, 'kwame@fllare.test', 'fllare-dev-1');
  const tag = `[${device}]`;
  const subject = subjects[device];
  // Phone chrome: bottom tab bar replaces the rail.
  if (await page.locator('nav[aria-label=Apps] button').count() !== 5) fail(`${tag} tab bar should have 5 tabs`);
  const bar = await page.locator('[data-tabbar]').boundingBox();
  if (bar.height < 56) fail(`${tag} tab bar is ${bar.height}px`);
  console.log(`${tag} 1. tab bar: 5 tabs, ${Math.round(bar.height)}px`);

  // Read.
  let row = page.locator('.mail-item', { hasText: subject });
  for (let i = 0; i < 12 && !(await row.count()); i++) { await page.waitForTimeout(1000); await page.reload(); await page.waitForSelector('.mail-item'); row = page.locator('.mail-item', { hasText: subject }); }
  if (!(await row.count())) fail(`${tag} message did not arrive`);
  if ((await row.first().getAttribute('data-unread')) !== 'true') fail(`${tag} new message not unread`);
  for (let i = 0; i < 4 && !(await page.locator('.mail-subject').count()); i++) { // the list may still be settling after load
    await page.waitForTimeout(700);
    await page.locator('.mail-item', { hasText: subject }).first().locator('button').first().tap().catch(() => undefined);
    await page.waitForSelector('.mail-subject', { timeout: 3000 }).catch(() => undefined);
  }
  await page.waitForSelector(`.mail-subject:has-text("${subject}")`, { timeout: 5000 }).catch(() => fail(`${tag} thread did not open`));
  if (await page.locator('[data-tabbar]').count()) fail(`${tag} tab bar should hide inside a thread`);
  if (!(await page.locator('[data-reply-bar]').isVisible())) fail(`${tag} no sticky reply bar`);
  console.log(`${tag} 2. thread opens full screen with a sticky reply bar`);

  if (device === 'iphone') {
    // Reply (full-screen sheet), no keyboard hints on touch.
    await page.locator('[data-reply-bar] button').first().tap();
    await page.waitForSelector('.reply-box');
    const rb = await page.locator('.reply-box').boundingBox();
    const vp = page.viewportSize();
    if (rb.width < vp.width - 1 || rb.height < vp.height - 1) fail(`reply is not full screen: ${rb.width}x${rb.height} in ${vp.width}x${vp.height}`);
    // Closing an untouched reply (only the signature and quote in it) must not ask "Discard this reply?".
    await page.waitForTimeout(1200);
    let asked = 0; const onDialog = () => { asked++; }; page.on('dialog', onDialog);
    await page.locator('.reply-box button[aria-label=Close]').tap();
    await page.waitForSelector('.reply-box', { state: 'detached', timeout: 5000 }).catch(() => fail(`${tag} an empty reply did not close`));
    page.off('dialog', onDialog);
    if (asked) fail(`${tag} closing an empty reply asked to discard it`);
    await page.locator('[data-reply-bar] button').first().tap();
    await page.waitForSelector('.reply-box');
    await page.locator('.reply-box .ProseMirror').tap(); await page.keyboard.type('Replying from a phone.');
    if (await page.locator('.reply-box .send-btn kbd').first().isVisible().catch(() => false)) fail('keyboard hints show on touch');
    await page.locator('.reply-box .send-btn').tap();
    await page.waitForSelector('[data-sonner-toast]:has-text("Sending in 10 seconds")', { timeout: 8000 }).catch(() => fail('reply was not queued'));
    console.log(`${tag} 3. full-screen reply sent (undo window shown)`);
    await page.waitForSelector('[data-sonner-toast]:has-text("Message sent")', { timeout: 30000 }).catch(() => fail('reply was not delivered'));
    console.log(`${tag}    reply delivered`);
  }
  // Back: the thread closes, the system Back gesture also closes it.
  await page.goBack(); await page.waitForSelector('[data-tabbar]');
  if (await page.locator('.mail-subject').count()) fail(`${tag} system Back did not close the thread`);
  console.log(`${tag} 4. system Back closes the thread`);

  // Swipe right: snooze sheet. Swipe left: archive with undo.
  row = page.locator('.mail-item', { hasText: subject }).first();
  await swipe(page, row, 190);
  await page.waitForSelector('[role=dialog]:has-text("Snooze until")', { timeout: 5000 }).catch(() => fail(`${tag} swipe right did not open snooze`));
  await page.keyboard.press('Escape');
  await page.waitForTimeout(400);
  row = page.locator('.mail-item', { hasText: subject }).first();
  await swipe(page, row, -190);
  await page.waitForSelector('[data-sonner-toast]:has-text("Archived")', { timeout: 5000 }).catch(() => fail(`${tag} swipe left did not archive`));
  if (await page.locator('.mail-item', { hasText: subject }).count()) fail(`${tag} archived row still listed`);
  await page.locator('[data-sonner-toast] button:has-text("Undo")').tap();
  await page.locator('.mail-item', { hasText: subject }).first().waitFor({ timeout: 8000 }).catch(() => fail(`${tag} undo did not bring the row back`));
  console.log(`${tag} 5. swipe right = snooze sheet; swipe left = archive; Undo restores`);
  await swipe(page, page.locator('.mail-item', { hasText: subject }).first(), -190);
  await page.waitForSelector('[data-sonner-toast]:has-text("Archived")');
  await page.waitForTimeout(500);
  await page.reload(); await page.waitForSelector('.mail-item');
  if (await page.locator('.mail-item', { hasText: subject }).count()) fail(`${tag} archive did not persist`);
  console.log(`${tag}    archive persisted after reload`);

  // Full-screen search.
  await page.locator('button[aria-label=Search]').tap();
  await page.waitForSelector('[role=search] input');
  const sb = await page.locator('[role=search]').boundingBox();
  const vp2 = page.viewportSize();
  if (sb.width < vp2.width - 1 || sb.height < vp2.height - 1) fail(`${tag} search is not full screen`);
  await page.keyboard.type('Quick question');
  await page.waitForSelector('[role=search] [cmdk-item]', { timeout: 8000 }).catch(() => fail(`${tag} no search results`));
  await page.locator('[role=search] button:has-text("Cancel")').tap();
  console.log(`${tag} 6. search is a full-screen page with results`);

  // Tab bar across the apps, no sideways scroll anywhere.
  for (const [name, ready] of [['Home', 'h1'], ['Calendar', '[data-cal=toolbar]'], ['Contacts', '[data-contacts-phone]'], ['Files', '[data-files-phone], [data-empty]'], ['Mail', '.mail-item']]) {
    await page.locator(`nav[aria-label=Apps] button[aria-label^="${name}"]`).tap();
    await page.waitForSelector(ready, { timeout: 15000 });
    const over = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
    if (over > 1) fail(`${tag} ${name} scrolls sideways by ${over}px`);
  }
  console.log(`${tag} 7. all five tabs open, no sideways scroll`);

  if (device === 'iphone') {
    // Calendar: create an event from the Day view and delete it.
    const title = `Phone event ${Date.now()}`;
    await page.locator('nav[aria-label=Apps] button[aria-label="Calendar"]').tap();
    await page.waitForSelector('[data-cal=views] [data-view=day]');
    // The all-day label in the hour gutter fits on one line at 390px.
    const lab = await page.evaluate(() => { const s = document.querySelector('[data-cal=all-day] span'); const r = s.getBoundingClientRect(); return { h: r.height, fits: s.scrollWidth <= s.parentElement.clientWidth, lh: parseFloat(getComputedStyle(s).lineHeight) }; });
    if (lab.h > lab.lh + 1 || !lab.fits) fail(`${tag} the all-day label wraps or overflows: ${JSON.stringify(lab)}`);
    // Remove leftovers of earlier runs (deletion commits after the undo window, so wait it out).
    for (let guard = 0; guard < 10; guard++) {
      const old = page.locator('[data-cal=event][aria-label^="Phone event"], [data-cal=event][aria-label^="dbg ev"]');
      if (!(await old.count())) break;
      await old.first().tap(); await page.waitForSelector('[data-cal-popover]');
      await page.locator('[data-cal-popover] [data-cal=delete]').tap(); await page.waitForTimeout(7500);
    }
    if ((await page.locator('[data-cal=day-head]').count()) !== 1) fail('phone calendar should open on one day');
    if (await page.locator('[data-cal=views] [data-view=week]').count()) fail('phone calendar must not offer a 7-column week');
    await page.locator('[data-cal=new]').tap();
    await page.waitForSelector('[data-cal=editor]');
    await page.fill('#ev-title', title);
    await page.locator('[data-cal=save]').tap();
    await page.waitForSelector(`[data-cal=event][aria-label^="${title}"]`, { timeout: 10000 }).catch(async () => {
      console.error('toasts:', await page.locator('[data-sonner-toast]').allInnerTexts(), 'editor open:', await page.locator('[data-cal=editor]').count());
      fail('new event is not in the day view');
    });
    await page.locator(`[data-cal=event][aria-label^="${title}"]`).first().tap();
    await page.waitForSelector('[data-cal-popover]');
    await page.locator('[data-cal-popover] [data-cal=delete]').tap();
    await page.waitForSelector(`[data-cal=event][aria-label^="${title}"]`, { state: 'detached', timeout: 8000 }).catch(() => fail('event was not deleted'));
    await page.waitForTimeout(7500); // let the delete commit past its undo window
    console.log(`${tag} 8. calendar day view: create event by touch, open, delete`);
  }
  await ctx.close();
}
await browser.close();
console.log('PASS');
