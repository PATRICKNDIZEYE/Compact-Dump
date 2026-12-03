// Copies the product's design tokens (apps/web/src/index.css › :root and .dark) into src/styles/tokens.css,
// or with --check, fails when they differ. The site never invents a colour of its own.
import { readFileSync, writeFileSync } from "node:fs"
import { fileURLToPath } from "node:url"
const web = readFileSync(fileURLToPath(new URL("../../web/src/index.css", import.meta.url)), "utf8")
const target = fileURLToPath(new URL("../src/styles/tokens.css", import.meta.url))
const root = web.match(/:root \{[\s\S]*?\n\}/)?.[0]
const dark = web.match(/\.dark \{[\s\S]*?\n\}/)?.[0]
if (!root || !dark) throw new Error("tokens not found in apps/web/src/index.css")
const head = `/* Design tokens: a verbatim copy of the product's tokens (apps/web/src/index.css, :root and .dark).
 * Do not edit here. Change the product's file, then run \`pnpm tokens\` to copy them again;
 * \`pnpm test\` fails if the two drift apart. */
`
const next = `${head}${root}\n\n${dark}\n`
if (process.argv.includes("--check")) {
  if (readFileSync(target, "utf8") !== next) { console.error("tokens.css differs from apps/web/src/index.css: run pnpm tokens"); process.exit(1) }
  console.log("tokens: in step with the product")
} else { writeFileSync(target, next); console.log("tokens copied") }
