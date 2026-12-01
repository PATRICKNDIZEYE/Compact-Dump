// A 10,000-message inbox: the JMAP list calls are answered with synthetic messages (everything else is the real
// server), then the list is scrolled hard. Checks windowing (few DOM rows), paging (every page loaded once,
// in order, no duplicates) and smoothness (frame times while scrolling).
// Usage: node qa/perf_biglist.mjs [desktop|phone]
import { chromium, devices } from '@playwright/test';
import { seeded } from './consent_seed.mjs';
const BASE = process.env.FLLARE_URL || 'http://127.0.0.1:4000';
const mode = process.argv[2] || 'desktop';
const TOTAL = 10000;
const fail = (m) => { console.error('FAIL:', m); process.exit(1); };
const browser = await chromium.launch({ channel: 'chrome' });
const ctx = await seeded(browser, mode === 'phone' ? { ...devices['iPhone 13'] } : { viewport: { width: 1440, height: 900 } });
await ctx.addInitScript(() => localStorage.setItem('fllare.splits', JSON.stringify({ enabled: false, inactive: [], custom: [] })));
const page = await ctx.newPage();
const NOW = Date.now();
const pages = [];                      // positions requested for the synthetic inbox
const email = (i) => ({
  id: `syn${i}`, threadId: `syt${i}`, receivedAt: new Date(NOW - i * 60_000).toISOString(), subject: `Synthetic message ${i + 1}`,
  from: [{ name: `Sender ${i % 97}`, email: `s${i % 97}@example.test` }], to: [{ email: 'kwame@fllare.test' }], preview: `Preview text for synthetic message number ${i + 1}, long enough to need truncating on a narrow screen.`,
  keywords: i % 5 === 0 ? {} : { $seen: true }, mailboxIds: {}, hasAttachment: i % 7 === 0,
});
await page.route(/\/jmap(\/|$)/, async (route) => {
  const req = route.request();
  if (req.method() !== 'POST') return route.continue();
  let body; try { body = JSON.parse(req.postData() || '{}'); } catch { return route.continue(); }
  const calls = body.methodCalls ?? [];
  const q = calls[0];
  if (process.env.DEBUG_Q && q?.[0] === 'Email/query') console.log(JSON.stringify(q[1]).slice(0, 300), calls.map((c) => c[0]).join());
  if (q?.[0] === 'Email/query' && calls[1]?.[0] === 'Email/get' && calls[2]?.[0] === 'Thread/get' && (q[1].limit ?? 0) > 0 && q[1].collapseThreads && !JSON.stringify(q[1].filter ?? {}).includes('text')) {
    const pos = q[1].position ?? 0, lim = Math.min(q[1].limit, TOTAL - pos);
    pages.push(pos);
    const asc = q[1].sort?.[0]?.isAscending;
    const list = Array.from({ length: Math.max(lim, 0) }, (_, k) => email(asc ? TOTAL - 1 - (pos + k) : pos + k));
    return route.fulfill({ contentType: 'application/json', body: JSON.stringify({ sessionState: 'x', methodResponses: [
      ['Email/query', { accountId: q[1].accountId, ids: list.map((e) => e.id), position: pos, total: TOTAL, queryState: 's' }, q[2]],
      ['Email/get', { accountId: q[1].accountId, list, notFound: [], state: 's' }, calls[1][2]],
      ['Thread/get', { accountId: q[1].accountId, list: list.map((e) => ({ id: e.threadId, emailIds: [e.id] })), state: 's' }, calls[2][2]],
    ] }) });
  }
  return route.continue();
});
await page.goto(BASE + '/#/mail');
await page.fill('#email', 'kwame@fllare.test'); await page.click('button[type=submit]'); await page.waitForSelector('#password');
await page.fill('#password', 'fllare-dev-1'); await page.click('button[type=submit]');
await page.waitForSelector('.mail-item', { timeout: 20000 });
const cdp = await ctx.newCDPSession(page);
if (mode === 'phone') await cdp.send('Emulation.setCPUThrottlingRate', { rate: 4 });
await page.waitForTimeout(800);
const state = () => page.evaluate(() => {
  const el = document.querySelector('.mail-scroll');
  return { loaded: Number(el.dataset.loaded), total: Number(el.dataset.total), rows: document.querySelectorAll('.mail-item').length, top: el.scrollTop, h: el.scrollHeight };
});
const s0 = await state();
if (s0.total !== TOTAL) fail(`list did not use the synthetic inbox (total ${s0.total})`);
if (s0.loaded !== 50) fail(`first page ${s0.loaded}`);
// Scroll 6 seconds at ~7000 px/s, sampling frame times and the DOM row count.
const r = await page.evaluate(() => new Promise((resolve) => {
  const el = document.querySelector('.mail-scroll');
  const frames = []; let last = performance.now(), maxRows = 0; const t0 = last;
  const longTasks = []; try { new PerformanceObserver((l) => l.getEntries().forEach((e) => longTasks.push(e.duration))).observe({ entryTypes: ['longtask'] }); } catch {}
  const tick = (now) => {
    frames.push(now - last); last = now;
    el.scrollTop += 120;
    maxRows = Math.max(maxRows, document.querySelectorAll('.mail-item').length);
    if (now - t0 < 6000) requestAnimationFrame(tick); else resolve({ frames, maxRows, longTasks });
  };
  requestAnimationFrame(tick);
}));
const sorted = [...r.frames].sort((a, b) => a - b);
const pct = (p) => sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * p))];
const s1 = await state();
await page.waitForTimeout(500);
const s2 = await state();
const uniq = new Set(pages);
const inOrder = pages.every((p, i) => i === 0 || p >= pages[i - 1]);
console.log(`${mode}: scrolled to row ~${Math.round(s1.top / (mode === 'phone' ? 72 : 60))}; loaded ${s2.loaded} of ${s2.total} (pages requested ${pages.length}, unique ${uniq.size})`);
console.log(`  DOM rows: ${s0.rows} at start, max ${r.maxRows} while scrolling (a plain list would be ${s2.loaded})`);
console.log(`  frame time while scrolling: median ${pct(0.5).toFixed(1)} ms, p95 ${pct(0.95).toFixed(1)} ms, worst ${sorted[sorted.length - 1].toFixed(0)} ms; long tasks (>50 ms): ${r.longTasks.length}`);
if (r.maxRows > 90) fail(`too many DOM rows: ${r.maxRows}`);
if (uniq.size !== pages.length) fail('a page was requested twice');
if (!inOrder) fail('pages were requested out of order');
if (s2.loaded <= 50) fail('scrolling did not load more');
if (pct(0.95) > (mode === 'phone' ? 80 : 40)) fail(`p95 frame time ${pct(0.95).toFixed(1)} ms is not smooth`);
await browser.close(); console.log('PASS');
