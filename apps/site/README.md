# Marketing site (`apps/site`)

A static site built with Astro 7 and Tailwind v4. It ships zero framework JavaScript, plus a few small inline modules. Direction and research are in `Fllare_Design/landing/DIRECTION.md` and `RESEARCH.md`.

```
pnpm install
pnpm dev                     # http://localhost:4321
pnpm build                   # brand assets + OG images, type check, static build into dist/
pnpm preview                 # http://localhost:4322
pnpm test                    # tokens in step, every page × light/dark × desktop/phone: renders, links, console, axe WCAG 2.2 AA
node scripts/capture.mjs     # refresh product screenshots from the running app (dev stack on :4000)
node qa/shots.mjs <outDir>   # full-page screenshots of every page, 1440 and 390, light and dark
```

## The brand, in one place
The product is **Compact** (`mail.runcompact.com`, with `@runcompact.com` addresses). All brand facts live in `src/brand.ts`: name, domain, site and app URLs, contact emails, legal entity, tagline, the outlined wordmark and symbol, the favicon cut, and the Dispatch arrow used by the animations.

The mark is temporary (the wordmark "compact" in Hanken Grotesk 800 and a rounded square with its c). To swap in the final mark:

1. Paste the outlined SVG paths of the new wordmark, symbol and favicon cut into the `compact` entry. Add `slot` only if the mark has one; without it the hero shows the mark still.
2. Run `pnpm build`. The favicons, touch icons, manifest, brand downloads and every OG image are regenerated from `brand.ts`.
3. Replace the web app's files in `apps/web/public/brand/` (see `apps/web/src/brand/brand.ts`) and run `node scripts/capture.mjs`, so the product screenshots carry the new mark.

The legal pages are rendered from the product's own documents (`apps/web/src/legal`); `rebrandText` in `src/site.ts` keeps the name and contact domain in step with `brand.ts`. Technical identifiers such as cookie names and the `_fllare-verify` DNS record are shown exactly as the product uses them.

## Rules this site keeps
- Colours come from `apps/web/src/index.css`, copied verbatim into `src/styles/tokens.css` by `node scripts/tokens.mjs`. The test fails if the two drift apart.
- The design is flat: no shadows, glows or gradients.
- Nothing is faked:
  - every screenshot is the running product;
  - competitor statements live only in `src/content/incumbents.ts`, with the quote, URL and date;
  - anything not shipped is listed only under "Coming" (`src/content/roadmap.ts`).
- The site sets no cookies and stores nothing without consent. With Preferences allowed, it remembers the theme (`<key>.theme`).
- The Contact page composes an email in the visitor's mail app. There is no lead endpoint, so nothing is posted.

## Structure
- Navigation (mega-menus, phone menu and footer sitemap) comes from `src/nav.ts`.
- Product, solution and security pages are data in `src/content/pages/*.ts`, rendered by `src/components/page/ContentPage.astro`. Use `{{brand}}` for the name.
- Help articles are markdown in `src/content/help/` (frontmatter: id, title, summary, keywords, category, order, updated).
- The changelog is `src/content/changelog.ts`, written from the product's git history; each entry cites its commits.
- Competitor statements live only in `src/content/incumbents.ts`, and the roadmap only in `src/content/roadmap.ts`.

## Background variants
- The default is the flat slot field (`Backdrop.astro`).
- The founder's alternative is a halftone field in ink blue (`Halftone.astro`), on the home hero, manifesto and closing band. Add `?bg=halftone` to any URL to preview it.
