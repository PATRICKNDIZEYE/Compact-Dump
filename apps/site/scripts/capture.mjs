// Product imagery for the marketing site: real screenshots of the running product on the demo workspace.
//
// Nothing is mocked up: every pixel is the product's own UI and demo data. Two things are swapped in the DOM
// before each capture, so the pictures follow the brand in src/brand.ts while the name is undecided:
//   1. the product's mark and name are replaced with this brand's symbol and name;
//   2. the dev workspace's name and domain ("Fllare dev", fllare.test) become a neutral demo company on a
//      reserved .example domain, so no real company is implied as a customer.
//
// Usage (the dev stack must be running on :4000, demo accounts in fllare/dev/demo_accounts.json):
//   node scripts/capture.mjs            → src/assets/product/<shot>-<light|dark>.png
//   node scripts/capture.mjs mail cal   → only those shots
import { chromium } from '@playwright/test'
import { existsSync, mkdirSync, readFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { brand } from '../src/brand.ts'

const here = path.dirname(fileURLToPath(import.meta.url))
const BASE = process.env.APP_URL || 'http://127.0.0.1:4000'
const out = path.join(here, '../src/assets/product')
mkdirSync(out, { recursive: true })
const candidates = [process.env.DEMO_ACCOUNTS, path.join(here, '../../../dev/demo_accounts.json'), path.join(here, '../../../../fllare/dev/demo_accounts.json')].filter(Boolean)
const file = candidates.find((p) => existsSync(p))
if (!file) throw new Error('demo_accounts.json not found (set DEMO_ACCOUNTS)')
const accounts = JSON.parse(readFileSync(file, 'utf8'))
const pwOf = (u) => (typeof accounts[u] === 'string' ? accounts[u] : accounts[u]?.password) ?? 'fllare-dev-1'

const DEMO = { name: 'Meridian', domain: 'meridian.example' }
const symbolSvg = (fill) => `data:image/svg+xml;utf8,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="${brand.symbol.viewBox}"><g transform="scale(1 -1)">${brand.symbol.paths.map((d) => `<path d="${d}" fill="${fill}"/>`).join('')}</g></svg>`)}`

/** Runs in the page: keep the brand and demo names swapped while React re-renders. */
function rebrand({ name, demoName, demoDomain, symLight, symDark, siteDomain }) {
  const rules = [
    [/Fllare dev/g, demoName],
    [/mail\.fllare\.com/g, `mail.${siteDomain}`],
    [/fllare\.test/g, demoDomain],
    [/Fllare/g, name],
  ]
  const fix = (s) => rules.reduce((acc, [re, to]) => acc.replace(re, to), s)
  const walk = (root) => {
    const tw = document.createTreeWalker(root, NodeFilter.SHOW_TEXT)
    for (let n = tw.nextNode(); n; n = tw.nextNode()) { const v = fix(n.nodeValue); if (v !== n.nodeValue) n.nodeValue = v }
    root.querySelectorAll?.('input,textarea').forEach((el) => { const v = fix(el.value); if (v !== el.value) el.value = v; if (el.placeholder) el.placeholder = fix(el.placeholder) })
    root.querySelectorAll?.('img').forEach((img) => {
      const src = img.getAttribute('src') || ''
      if (/fllare_mark|fllare_wordmark|fllare_favicon/.test(src)) img.setAttribute('src', /dark/.test(src) ? symDark : symLight)
    })
  }
  const run = () => walk(document.body)
  new MutationObserver(run).observe(document, { childList: true, subtree: true, characterData: true })
  document.addEventListener('DOMContentLoaded', run)
}

const browser = await chromium.launch({ channel: 'chrome' })
const only = process.argv.slice(2)
const want = (k) => !only.length || only.includes(k)

async function session(user, theme, viewport, scale = 2, mobile = false) {
  const ctx = await browser.newContext({ viewport, deviceScaleFactor: scale, isMobile: mobile, hasTouch: mobile, reducedMotion: 'reduce' })
  await ctx.addInitScript((t) => {
    localStorage.setItem('fllare.theme', t)
    localStorage.setItem('fllare.consent', JSON.stringify({ v: 1, necessary: true, preferences: true, analytics: false, at: new Date().toISOString(), policy: 'x' }))
    localStorage.setItem('fllare.help.muted', '1')
  }, theme)
  await ctx.addInitScript(rebrand, { name: brand.name, demoName: DEMO.name, demoDomain: DEMO.domain, symLight: symbolSvg('#111111'), symDark: symbolSvg('#EDEBE6'), siteDomain: brand.domain })
  await ctx.route('**/api/v1/prefs', async (route) => {
    if (route.request().method() !== 'GET') return route.continue()
    const res = await route.fetch(); const j = await res.json().catch(() => ({}))
    if (j.appearance) j.appearance.theme = theme
    await route.fulfill({ response: res, json: j })
  })
  const page = await ctx.newPage()
  await page.goto(BASE + '/#/mail')
  await page.fill('#email', user); await page.click('button[type=submit]')
  await page.waitForSelector('#password'); await page.fill('#password', pwOf(user)); await page.click('button[type=submit]')
  await page.waitForSelector('.mail-item, [data-mobile-list], nav', { timeout: 30000 })
  await page.waitForTimeout(1500)
  return { ctx, page }
}

const settle = async (page, ms = 900) => { await page.mouse.move(1, 1); await page.waitForTimeout(ms) }
const shot = async (page, name, tag) => { await page.screenshot({ path: path.join(out, `${name}-${tag}.png`) }); console.log('captured', name, tag) }

for (const theme of ['t-light', 't-dark']) {
  const tag = theme === 't-light' ? 'light' : 'dark'
  const desk = { width: 1440, height: 900 }
  {
    const { ctx, page } = await session('elena@fllare.test', theme, desk)
    if (want('mail')) {
      const thread = page.locator('.mail-item', { hasText: 'Q1 budget' }).first()
      await (await thread.count() ? thread : page.locator('.mail-item').nth(2)).locator('button').first().click()
      await page.waitForSelector('.mail-subject'); await settle(page)
      await shot(page, 'mail', tag)
    }
    if (want('compose')) {
      await page.keyboard.press('Escape'); await page.waitForTimeout(300)
      await page.keyboard.press('c'); await page.waitForTimeout(900)
      await settle(page)
      await shot(page, 'compose', tag)
      await page.keyboard.press('Escape'); await page.waitForTimeout(300)
    }
    for (const [k, route, wait] of [['calendar', 'calendar', '[data-cal=grid] [data-cal=event]'], ['contacts', 'contacts', null], ['files', 'files', null]]) {
      if (!want(k)) continue
      await page.goto(BASE + '/#/' + route)
      if (wait) await page.waitForSelector(wait, { timeout: 15000 }).catch(() => {})
      if (k === 'calendar') await page.evaluate(() => {
        const ev = document.querySelector('[data-cal=grid] [data-cal=event]')
        let el = ev?.parentElement; while (el && !(el.scrollHeight > el.clientHeight + 4 && getComputedStyle(el).overflowY !== 'visible')) el = el.parentElement
        if (el && ev) el.scrollTop += ev.getBoundingClientRect().top - el.getBoundingClientRect().top - 80
      })
      await settle(page, 1500)
      await shot(page, k, tag)
    }
    await ctx.close()
  }
  if (want('admin')) {
    // The admin console's two-step policy panel, cropped above the people list (dev data there is test noise).
    const { ctx, page } = await session('amara@fllare.test', theme, desk)
    await page.goto(BASE + '/#/admin/security'); await settle(page, 1800)
    await page.screenshot({ path: path.join(out, `admin-security-${tag}.png`), clip: { x: 288, y: 48, width: 1152, height: 482 } })
    console.log('captured admin-security', tag)
    await ctx.close()
  }
  if (want('phone')) {
    const { ctx, page } = await session('elena@fllare.test', theme, { width: 390, height: 844 }, 3, true)
    await settle(page, 1200)
    await shot(page, 'phone-inbox', tag)
    const item = page.locator('.mail-item', { hasText: 'Q1 budget' }).first()
    if (await item.count()) { await item.locator('button').first().click(); await settle(page, 1200); await shot(page, 'phone-thread', tag) }
    await ctx.close()
  }
}
await browser.close()
