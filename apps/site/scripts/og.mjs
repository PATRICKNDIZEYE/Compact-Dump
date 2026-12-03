// Brand assets and Open Graph images, all generated from src/brand.ts and src/site.ts, so a rename regenerates
// every icon and share card. Runs before `astro build` (see package.json).
//   public/favicon.svg, favicon.ico (16+32), apple-touch-icon.png (180), icon-192.png, icon-512.png, site.webmanifest
//   public/og/<page>.png (1200×630)
import { mkdirSync, readFileSync, writeFileSync } from "node:fs"
const mkdir = (p) => mkdirSync(p, { recursive: true })
import { createRequire } from "node:module"
import path from "node:path"
import { fileURLToPath } from "node:url"
import satori from "satori"
import { Resvg } from "@resvg/resvg-js"
import { brand } from "../src/brand.ts"
import { pages } from "../src/site.ts"

const here = path.dirname(fileURLToPath(import.meta.url))
const pub = path.join(here, "../public")
const require = createRequire(import.meta.url)
mkdirSync(path.join(pub, "og"), { recursive: true })

const INK = "#111111", PAPER = "#FAF9F6", LINE = "#DEDBD6", MUTED = "#65605A", ACCENT = "#0007CB"

/* ---------- icons ---------- */
const faviconSvg = (tile, mark) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${brand.favicon.viewBox}"><g transform="scale(1 -1)"><path d="${brand.favicon.tile}" fill="${tile}"/><path d="${brand.favicon.symbol}" fill="${mark}"/></g></svg>`
const svgFav = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${brand.favicon.viewBox}"><style>.t{fill:${INK}}.m{fill:${PAPER}}@media (prefers-color-scheme:dark){.t{fill:${PAPER}}.m{fill:${INK}}}</style><g transform="scale(1 -1)"><path class="t" d="${brand.favicon.tile}"/><path class="m" d="${brand.favicon.symbol}"/></g></svg>`
writeFileSync(path.join(pub, "favicon.svg"), svgFav)
const png = (svg, size) => new Resvg(svg, { fitTo: { mode: "width", value: size } }).render().asPng()
const dark = faviconSvg(INK, PAPER)
// Full-bleed square for the touch icon (iOS rounds it itself): Signature Blue C field with Paper dispatch arrow.
const fullBleedArrow = "M341.7 315H551.7V205L1000 365V635L551.7 795V685H341.7C280.9 685 231.7 635.8 231.7 575V425C231.7 364.2 280.9 315 341.7 315Z"
const square = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 -1000 1000 1000"><rect x="0" y="-1000" width="1000" height="1000" fill="${ACCENT}"/><g transform="scale(1 -1)"><path d="${fullBleedArrow}" fill="${PAPER}"/></g></svg>`
writeFileSync(path.join(pub, "apple-touch-icon.png"), png(square, 180))
writeFileSync(path.join(pub, "icon-192.png"), png(square, 192))
writeFileSync(path.join(pub, "icon-512.png"), png(square, 512))
// favicon.ico with PNG frames (16 and 32), the format every browser reads.
const frames = [16, 32].map((s) => ({ s, data: png(dark, s) }))
const header = Buffer.alloc(6 + 16 * frames.length)
header.writeUInt16LE(0, 0); header.writeUInt16LE(1, 2); header.writeUInt16LE(frames.length, 4)
let offset = header.length
frames.forEach((f, i) => {
  const o = 6 + 16 * i
  header.writeUInt8(f.s, o); header.writeUInt8(f.s, o + 1); header.writeUInt8(0, o + 2); header.writeUInt8(0, o + 3)
  header.writeUInt16LE(1, o + 4); header.writeUInt16LE(32, o + 6); header.writeUInt32LE(f.data.length, o + 8); header.writeUInt32LE(offset, o + 12)
  offset += f.data.length
})
writeFileSync(path.join(pub, "favicon.ico"), Buffer.concat([header, ...frames.map((f) => f.data)]))
writeFileSync(path.join(pub, "site.webmanifest"), JSON.stringify({
  name: brand.name, short_name: brand.name, start_url: "/", display: "browser", background_color: PAPER, theme_color: PAPER,
  icons: [{ src: "/icon-192.png", sizes: "192x192", type: "image/png" }, { src: "/icon-512.png", sizes: "512x512", type: "image/png" }],
}, null, 2))

/* ---------- Open Graph ---------- */
const font = (pkg, file) => readFileSync(path.join(path.dirname(require.resolve(`${pkg}/package.json`)), "files", file))
const fonts = [
  { name: "Geist", data: font("@fontsource/geist", "geist-latin-400-normal.woff"), weight: 400, style: "normal" },
  { name: "Geist", data: font("@fontsource/geist", "geist-latin-500-normal.woff"), weight: 500, style: "normal" },
  { name: "Geist Mono", data: font("@fontsource/geist-mono", "geist-mono-latin-400-normal.woff"), weight: 400, style: "normal" },
]
const markUri = (m, fill, stroke) => `data:image/svg+xml;base64,${Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="${m.viewBox}"><g transform="scale(1 -1)">${m.paths.map((d) => `<path d="${d}" fill="${fill}"${stroke ? ` stroke="${stroke}" stroke-width="6"` : ""}/>`).join("")}</g></svg>`).toString("base64")}`
const lockupMark = brand.lockup ?? brand.wordmark
const [, , vbw, vbh] = lockupMark.viewBox.split(" ").map(Number)
const h = (type, style, ...children) => ({ type, props: { style, children: children.length <= 1 ? children[0] : children } })
const img = (src, style) => ({ type: "img", props: { src, style } })

const cards = {
  home: { eyebrow: "The independent workspace", title: "Own your company’s communication." },
  security: { eyebrow: "Security", title: "Trust is the product." },
  switch: { eyebrow: "Switch", title: "Move from Google Workspace or Microsoft 365." },
  contact: { eyebrow: "Early access", title: "Bring your company in early." },
  legal: { eyebrow: "Legal", title: "Policies, in plain language." },
}
for (const [key, meta] of Object.entries(pages)) {
  const c = cards[key] ?? { eyebrow: brand.name, title: meta.title }
  const wordH = 40
  const tree = h("div", { width: 1056, height: 502, display: "flex", flexDirection: "column", justifyContent: "space-between", background: PAPER, padding: "64px 72px", fontFamily: "Geist", color: INK, position: "relative" },
    h("div", { display: "flex", width: 1056, alignItems: "center", justifyContent: "space-between" },
      img(markUri(lockupMark, INK), { height: wordH, width: Math.round((wordH * vbw) / vbh) }),
      h("div", { display: "flex", fontFamily: "Geist Mono", fontSize: 20, letterSpacing: 1.5, color: MUTED }, brand.domain),
    ),
    h("div", { display: "flex", flexDirection: "column", gap: 28 },
      h("div", { display: "flex", alignItems: "center", gap: 16, fontFamily: "Geist Mono", fontSize: 20, letterSpacing: 2, textTransform: "uppercase", color: MUTED },
        h("div", { width: 28, height: 3, background: ACCENT }), c.eyebrow),
      h("div", { display: "flex", fontSize: 72, fontWeight: 500, lineHeight: 1.02, letterSpacing: -3.2, width: 860 }, c.title),
    ),
    h("div", { display: "flex", width: 1056, borderTop: `1px solid ${LINE}`, paddingTop: 22, fontSize: 22, color: MUTED }, brand.tagline),
    img(markUri(brand.symbol, "none", LINE), { position: "absolute", right: -40, top: 150, width: 400, height: 400 }),
  )
  const svg = await satori(tree, { width: 1200, height: 630, fonts })
  writeFileSync(path.join(pub, "og", `${meta.og}.png`), new Resvg(svg, { fitTo: { mode: "width", value: 1200 } }).render().asPng())
  console.log("og", meta.og)
}

/* ---------- Brand assets for /brand ---------- */
mkdir(path.join(pub, "brand"))
const markSvg = (m, fill) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${m.viewBox}"><g transform="scale(1 -1)">${m.paths.map((d) => `<path d="${d}" fill="${fill}"/>`).join("")}</g></svg>\n`
const assets = {
  [`${brand.key}-wordmark-ink.svg`]: markSvg(brand.wordmark, INK),
  [`${brand.key}-wordmark-paper.svg`]: markSvg(brand.wordmark, PAPER),
  [`${brand.key}-wordmark-blue.svg`]: markSvg(brand.wordmark, ACCENT),
  [`${brand.key}-symbol-ink.svg`]: markSvg(brand.symbol, INK),
  [`${brand.key}-symbol-paper.svg`]: markSvg(brand.symbol, PAPER),
  [`${brand.key}-icon.svg`]: square,
}
for (const [f, svg] of Object.entries(assets)) writeFileSync(path.join(pub, "brand", f), svg)
writeFileSync(path.join(pub, "brand", `${brand.key}-icon-1024.png`), png(square, 1024))
const [, , ww, wh] = brand.wordmark.viewBox.split(" ").map(Number)
const padded = (fill, bg) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${-ww * 0.1} ${-wh * 0.25} ${ww * 1.2} ${wh * 1.5}"><rect x="${-ww * 0.1}" y="${-wh * 0.25}" width="${ww * 1.2}" height="${wh * 1.5}" fill="${bg}"/><g transform="translate(${-Number(brand.wordmark.viewBox.split(" ")[0])} ${-Number(brand.wordmark.viewBox.split(" ")[1])})"><g transform="scale(1 -1)">${brand.wordmark.paths.map((d) => `<path d="${d}" fill="${fill}"/>`).join("")}</g></g></svg>`
writeFileSync(path.join(pub, "brand", `${brand.key}-wordmark-ink-2000.png`), png(padded(INK, PAPER), 2000))
writeFileSync(path.join(pub, "brand", `${brand.key}-wordmark-paper-2000.png`), png(padded(PAPER, INK), 2000))
console.log("brand assets", Object.keys(assets).length + 3)
