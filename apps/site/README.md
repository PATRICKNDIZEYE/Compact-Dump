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

## Renaming the product (one line)
All brand facts live in `src/brand.ts`: name, domain, site and app URLs, contact emails, legal entity, tagline, the outlined wordmark and symbol, the favicon cut, and the letterbox slot used by the hero animation.

1. Add the candidate to `BRANDS`: copy the `dernby` entry, then paste the outlined SVG paths from `Fllare_Design/brand_candidates/<name>/final/svg/`. Leave out `slot` if the mark has none; the motion then degrades to a still mark.
2. Change the one line `export const brand: Brand = BRANDS.dernby`.
3. Run `pnpm build`. The favicons, touch icons, manifest and every OG image are regenerated from `brand.ts`. Run `node scripts/capture.mjs` too, so the product screenshots carry the new mark.

The legal pages are rendered from the product's own documents (`apps/web/src/legal`). The product's working name in those texts and the `@fllare.com` addresses are swapped for the brand at build time (`rebrandText` in `src/site.ts`). Technical identifiers such as cookie names are left as the product sets them.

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
