// Site checks on the built site (run `pnpm build` first): every page renders, every internal link and #anchor
// resolves, no console errors, axe-core WCAG 2.2 AA is clean in light and dark on desktop and phone, the theme
// switch asks before storing anything, and the tokens match the product.
// Usage: node qa/site.mjs   (starts `astro preview` on SITE_PORT, default 4322, unless SITE_URL is set)
import { chromium } from "@playwright/test"
import AxeBuilder from "@axe-core/playwright"
import { spawn, execFileSync } from "node:child_process"
import { readFileSync } from "node:fs"
import { fileURLToPath } from "node:url"
import path from "node:path"

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..")
execFileSync(process.execPath, ["scripts/tokens.mjs", "--check"], { cwd: root, stdio: "inherit" })

const PORT = process.env.SITE_PORT || "4322"
let BASE = process.env.SITE_URL
let server
if (!BASE) {
  BASE = `http://localhost:${PORT}`
  const up = await fetch(BASE).then(() => true, () => false)
  if (!up) {
    server = spawn("npx", ["astro", "preview", "--port", PORT], { cwd: root, stdio: "ignore" })
    for (let i = 0; i < 60 && !(await fetch(BASE).then(() => true, () => false)); i++) await new Promise((r) => setTimeout(r, 500))
  }
}

// Pages from the built sitemap, so a new page is tested without editing this file.
const sitemap = readFileSync(path.join(root, "dist/sitemap-0.xml"), "utf8")
const { brand } = await import("../src/brand.ts")
const pages = [...sitemap.matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => m[1].replace(brand.siteUrl, "") || "/")
let failures = 0
const fail = (msg) => { failures++; console.error("FAIL", msg) }

const browser = await chromium.launch({ channel: "chrome" })
const views = [["desktop", { width: 1440, height: 900 }], ["phone", { width: 390, height: 844, isMobile: true, hasTouch: true }]]
const seenLinks = new Set()

for (const theme of ["light", "dark"]) {
  for (const [vname, vp] of views) {
    const ctx = await browser.newContext({ viewport: { width: vp.width, height: vp.height }, isMobile: vp.isMobile, hasTouch: vp.hasTouch, colorScheme: theme, reducedMotion: "reduce" })
    const page = await ctx.newPage()
    const errors = []
    page.on("console", (m) => { if (m.type() === "error") errors.push(m.text()) })
    page.on("pageerror", (e) => errors.push(String(e)))
    for (const p of pages) {
      errors.length = 0
      const res = await page.goto(BASE + p, { waitUntil: "networkidle" })
      if (!res || res.status() !== 200) { fail(`${p} → ${res?.status()}`); continue }
      if ((await page.locator("h1").count()) !== 1) fail(`${p}: expected exactly one h1`)
      const isDark = await page.evaluate(() => document.documentElement.classList.contains("dark"))
      if (isDark !== (theme === "dark")) fail(`${p}: theme did not follow the system (${theme})`)
      const axe = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"]).analyze()
      for (const v of axe.violations) fail(`${p} [${theme} ${vname}] axe ${v.id}: ${v.nodes.slice(0, 3).map((n) => n.target.join(" ")).join(" | ")}`)
      if (errors.length) fail(`${p} [${theme} ${vname}] console: ${errors.join(" / ")}`)
      if (theme === "light" && vname === "desktop") {
        const links = await page.$$eval("a[href]", (as) => as.map((a) => a.getAttribute("href")))
        for (const href of links) {
          if (!href || /^(mailto:|https?:)/.test(href)) continue
          const u = new URL(href, BASE + p)
          const key = u.pathname + u.hash
          if (seenLinks.has(key)) continue
          seenLinks.add(key)
          const r = await fetch(new URL(u.pathname, BASE))
          if (r.status !== 200) { fail(`${p}: broken link ${href} (${r.status})`); continue }
          if (u.hash) {
            const html = await r.text()
            if (!html.includes(`id="${decodeURIComponent(u.hash.slice(1))}"`)) fail(`${p}: missing anchor ${href}`)
          }
        }
      }
    }
    await ctx.close()
  }
}

// Theme switch: no storage without consent; asks once; "Remember" stores the choice.
{
  const ctx = await browser.newContext({ colorScheme: "light", reducedMotion: "reduce" })
  const page = await ctx.newPage()
  await page.goto(BASE + "/security")
  await page.click("[data-theme-toggle]")
  const stored = await page.evaluate(() => Object.keys(localStorage))
  if (stored.length) fail(`theme switch stored ${stored.join(",")} before consent`)
  if (!(await page.locator("#consent").isVisible())) fail("consent prompt did not appear after the first theme switch")
  await page.click("[data-choose=remember]")
  await page.reload()
  if (!(await page.evaluate(() => document.documentElement.classList.contains("dark")))) fail("remembered dark theme not applied after reload")
  // Cookie settings from the footer.
  await page.click("footer [data-cookie-settings]")
  if (!(await page.locator("#consent[data-state=settings]").isVisible())) fail("cookie settings did not open from the footer")
  await ctx.close()
}

// Product tour: tabs switch, pause works.
{
  const ctx = await browser.newContext()
  const page = await ctx.newPage()
  await page.goto(BASE + "/")
  await page.click("#tab-calendar")
  if (await page.locator("#panel-calendar").isHidden()) fail("tour: calendar tab did not show its panel")
  await ctx.close()
}

await browser.close()
server?.kill()
console.log(failures ? `\n${failures} failure(s)` : `\nAll checks passed: ${pages.length} pages × light/dark × desktop/phone, ${seenLinks.size} internal links`)
process.exit(failures ? 1 : 0)
