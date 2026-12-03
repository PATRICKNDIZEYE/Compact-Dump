// Full-page screenshots of every page in the sitemap: desktop 1440 and phone 390, light and dark.
// Usage: node qa/shots.mjs <outDir>   (the built site must be served; SITE_URL defaults to http://localhost:4322)
import { chromium } from "@playwright/test"
import { mkdirSync, readFileSync } from "node:fs"
import { fileURLToPath } from "node:url"
import path from "node:path"
import { brand } from "../src/brand.ts"

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..")
const out = process.argv[2] || "/tmp/site_shots"
mkdirSync(out, { recursive: true })
const BASE = process.env.SITE_URL || "http://localhost:4322"
const pages = [...readFileSync(path.join(root, "dist/sitemap-0.xml"), "utf8").matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => m[1].replace(brand.siteUrl, "") || "/")
// Help articles share one template: three representative ones unless SHOTS_ALL_HELP=1.
const sample = new Set(["/help/getting-started", "/help/domain-godaddy", "/help/move-from-microsoft"])
const shotPages = process.env.SHOTS_ALL_HELP ? pages : pages.filter((p) => !p.startsWith("/help/") || sample.has(p))
const name = (p) => (p === "/" ? "home" : p.slice(1).replace(/\//g, "-"))

const browser = await chromium.launch({ channel: "chrome" })
for (const theme of ["light", "dark"]) {
  for (const [vname, vp] of [["desktop", { width: 1440, height: 900, scale: 1 }], ["phone", { width: 390, height: 844, scale: 2, mobile: true }]]) {
    const ctx = await browser.newContext({ viewport: { width: vp.width, height: vp.height }, deviceScaleFactor: vp.scale, isMobile: !!vp.mobile, hasTouch: !!vp.mobile, colorScheme: theme, reducedMotion: "reduce" })
    const page = await ctx.newPage()
    for (const p of shotPages) {
      await page.goto(BASE + p, { waitUntil: "networkidle" })
      // Let lazy images load before the full-page capture.
      await page.evaluate(async () => { for (let y = 0; y < document.body.scrollHeight; y += 700) { window.scrollTo(0, y); await new Promise((r) => setTimeout(r, 80)) } window.scrollTo(0, 0) })
      await page.waitForLoadState("networkidle"); await page.waitForTimeout(400)
      await page.screenshot({ path: path.join(out, `${name(p)}_${vname}_${theme}.png`), fullPage: true })
    }
    await ctx.close()
    console.log("shots", theme, vname)
  }
}
// Open menus, the phone menu, and background variant B.
for (const theme of ["light", "dark"]) {
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, colorScheme: theme, reducedMotion: "reduce" })
  const page = await ctx.newPage()
  for (const [url, tag] of [["/product/mail", "paper"], ["/", "home"]]) {
    await page.goto(BASE + url, { waitUntil: "networkidle" })
    for (const id of await page.$$eval("[data-menu-trigger]", (bs) => bs.map((b) => b.dataset.menuTrigger))) {
      await page.click(`[data-menu-trigger=${id}]`); await page.waitForTimeout(350)
      await page.screenshot({ path: path.join(out, `menu-${id}_${tag}_desktop_${theme}.png`) })
      await page.keyboard.press("Escape")
    }
  }
  await ctx.close()
  const phone = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, colorScheme: theme, reducedMotion: "reduce" })
  const pp = await phone.newPage()
  await pp.goto(BASE + "/", { waitUntil: "networkidle" })
  await pp.click("[data-mobile-button]"); await pp.waitForTimeout(300)
  await pp.screenshot({ path: path.join(out, `menu-mobile_phone_${theme}.png`) })
  await pp.click("[data-acc-trigger] >> nth=0"); await pp.waitForTimeout(300)
  await pp.screenshot({ path: path.join(out, `menu-mobile-product_phone_${theme}.png`) })
  await phone.close()
}
for (const [vname, vp] of [["desktop", { width: 1440, height: 900, scale: 1 }], ["phone", { width: 390, height: 844, scale: 2, mobile: true }]]) {
  const ctx = await browser.newContext({ viewport: { width: vp.width, height: vp.height }, deviceScaleFactor: vp.scale, isMobile: !!vp.mobile, colorScheme: "light", reducedMotion: "reduce" })
  const page = await ctx.newPage()
  await page.goto(BASE + "/?bg=halftone", { waitUntil: "networkidle" })
  await page.evaluate(async () => { for (let y = 0; y < document.body.scrollHeight; y += 700) { window.scrollTo(0, y); await new Promise((r) => setTimeout(r, 80)) } window.scrollTo(0, 0) })
  await page.waitForTimeout(400)
  await page.screenshot({ path: path.join(out, `home-variant-halftone_${vname}_light.png`), fullPage: true })
  await page.screenshot({ path: path.join(out, `home-variant-halftone-hero_${vname}_light.png`) })
  await page.goto(BASE + "/", { waitUntil: "networkidle" })
  await page.screenshot({ path: path.join(out, `home-variant-flat-hero_${vname}_light.png`) })
  await ctx.close()
}
await browser.close()
console.log("written to", out)
