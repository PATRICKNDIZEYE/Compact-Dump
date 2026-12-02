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
const name = (p) => (p === "/" ? "home" : p.slice(1).replace(/\//g, "-"))

const browser = await chromium.launch({ channel: "chrome" })
for (const theme of ["light", "dark"]) {
  for (const [vname, vp] of [["desktop", { width: 1440, height: 900, scale: 1 }], ["phone", { width: 390, height: 844, scale: 2, mobile: true }]]) {
    const ctx = await browser.newContext({ viewport: { width: vp.width, height: vp.height }, deviceScaleFactor: vp.scale, isMobile: !!vp.mobile, hasTouch: !!vp.mobile, colorScheme: theme, reducedMotion: "reduce" })
    const page = await ctx.newPage()
    for (const p of pages) {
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
await browser.close()
console.log("written to", out)
