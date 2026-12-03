# Handover: Compact brand mark and marketing site

You are taking over two workstreams for **Compact** (compact.so): **(1) the brand mark** and **(2) the marketing landing site**. Read this whole brief before doing anything. The founder is demanding, design-literate and has rejected generic work many times. Your job is to deliver work that would hold up next to Stripe, Linear, Vercel, Notion, Figma, Arc, Raycast, Ramp, Mercury and Anthropic.

---

## 1. The company

- **Product:** a business email and workspace platform: mail, calendar, contacts, files, an admin console, custom domains, single sign-on, and an AI support assistant. It competes with Google Workspace, Microsoft 365 and Zoho Mail.
- **Category we claim:** *The independent workspace.*
- **Headline:** **"Own your company's communication."**
- **Sub-line:** email, calendar, contacts and files on your own domain. Built on open standards, run independently of Google and Microsoft, and designed so you could leave tomorrow. That's why companies stay.
- **Ambition:** the founder said, verbatim, "we are coming for the whole of Silicon Valley" and "this direction can not make us raise a billion" (about an earlier, too-modest direction). The work must read as a category-defining, fundable company, never as a "calm little email app".
- **Global product:** no country, city or region imagery or wording anywhere.

## 2. Name and domain

- **Name:** **Compact**, at **compact.so**. A compact is an agreement between parties, so it carries trust, ownership and efficiency ("nothing wasted").
- **⚠️ Register compact.so first.** As of 3 Dec 2026 the `.so` registry returned "No Object Found", meaning it was unregistered. The founder must register it before anything ships.
- **Risks to design around:**
  - compact.com is privately held and not for sale, so some mail will be mistyped to @compact.com.
  - "Compact" is a common word, so the trademark register is crowded and the bare word is weak to protect.
  - `.so` is Somalia's country-code domain.
  - Mitigation: a distinctive, registrable symbol; consistent use of "Compact" with a descriptor ("Compact Workspace", "Compact Mail"); never use "compact" as an adjective in our own copy.
- **Rejected names, for context:** "Fllare" (people heard "flare" and typed flare.com) and "Dernby". Don't reopen naming.

## 3. The founder's taste: hard rules

- **Strategy-first.** A mark is approved only when it comes with a clear idea, real **construction** (grid, angles, optical corrections, stroke and counter ratios) and ideally a **hidden meaning**, in the way of the FedEx arrow. He rejected earlier rounds as "random SVG BS", "no effort", "vibe coded" and "a school project".
- **Research-grounded.** Every design decision traces to real references (cite URLs, capture screenshots). Study the best design in the world and design-leading startups, many of them YC, **not** corporate email websites.
- **Flat by default.** No drop shadows, glows or gradients unless the founder explicitly opts in. He did share halftone-dot background references (see §6); solid halftone dots are acceptable because they are flat.
- **Serious, premium, global.** Not cartoonish, not crypto or gaming, not "security/cyber".
- **Nothing fake.** No fake customer logos, testimonials, user counts, ratings, press quotes, team photos, funding claims, certifications or careers pages. Anything not built yet must be labelled **"Coming"**. Competitor facts only from their own public pages, cited with a link and the date read.
- **Content is a must.** Every section and page needs substantial, specific, well-written content grounded in what the product actually does.
- **Show options he can choose between,** with a recommendation and honest trade-offs.

## 4. Brand mark: history and current state

- **Rejected: "Keyhold".** A C shape whose cut-out formed a key. The founder: **"the key icon sucks, we are not a security or cyber company."** Avoid keys, locks, shields, padlocks and anything that reads as a security product.
- **Still on the table, not yet approved:**
  - **"Full stop", `compact.`.** The blue square is the piece cut out of the c's wall, moved to the baseline as a full stop: c + . = o. It reads as "agreed, done". Strongest at 16 px. Weakness: name-plus-period is a known move in tech.
  - **"Co., nested".** The o sits inside the c ("Co." = company). It risks reading as © or a target icon.
- **Ten earlier concepts with full research** are in the repo-adjacent folder `Fllare_Design/compact_brand/`: `RESEARCH.md`, `README.md`, `board_01…08.png`, `BOARD.html`, `concepts/`, `shortlist/`, `applications/`, `tools/`. These are Python generator scripts using fontTools and skia-pathops on OFL fonts; `FONTS.md` holds the licences. Reuse the tooling and research; don't repeat it.
- **Colour:** Signature Blue **#0007CB** (contracts are signed in blue ink), with **#8C91FF** on dark backgrounds, where #0007CB on near-black fails contrast. Paper **#FAF9F6**, panels **#F1EEE9**, ink **#111111**, hairlines **#DEDBD6**. You may propose a stronger brand colour, but argue it.
- **Current product state:** the product and site use a **temporary wordmark-only "compact"** (Hanken Grotesk 800, plain c's) and a plain "c" app icon. The final mark is swapped in from **single sources** (see §7).

### Your brand-mark task
1. **Re-read the research and the founder's rejections.** Write a one-sentence brand idea and 4–6 design principles. The territories should be about **communication and work**, not security:
   - conversation: two parties meeting, reply, thread
   - delivery: something arriving or being sent
   - density and fit: things fitting together, nothing wasted
   - agreement ("compact" = pact)
   - bold typography with one signature detail
2. **Explore at least 10 new concepts,** each a symbol plus a wordmark built from **real font outlines** with custom letterforms, each with a story, hidden meaning and construction notes, scored on idea, ownability, 16 px legibility, category fit and motion. Include "compact." (Full stop) as a baseline to beat.
3. **Develop the top 3 fully:**
   - construction grids
   - horizontal and stacked lockups, clear space and minimum sizes
   - 16/24/32 px tests, plus favicon and app icons (iOS, macOS, Android masks)
   - light, dark, accent and one-colour versions
   - a flat motion idea (an SVG/CSS preview)
4. **Applications:** compact.so hero, the product's top-left lockup, sign-in page, browser tab, email signature "Sent with Compact", business card, **investor deck cover**, X/LinkedIn avatar, billboard.
5. **Present it** as a board (HTML plus PNG pages): research → strategy → concepts → 3 developed → applications → recommendation. Deliver outlined SVGs (no live fonts) and reproducible scripts.
6. **Before locking the mark:**
   - a 5-second recognition test ("what letter, what does it suggest?")
   - a note that professional trademark clearance (USPTO, EUIPO, WIPO; classes 9, 38, 42) is required

## 5. Marketing site: current state

- **Code:** the monorepo is `github.com/DEVSPARK-GLOBAL/flarre`; the repo name is still old.
  - Branch `release/compact` (PR #11) contains everything. The site lives in **`apps/site`**: Astro, Tailwind v4, design tokens shared with the product.
  - The earlier site branch is `feat/landing`.
- **Brand config:** `apps/site/src/brand.ts` is the **single source** for name, domain, logo SVGs, wordmark, app URL and emails. Favicons, OG images and the manifest regenerate from it on build. Renaming or swapping the mark is a one-place change.
- **What exists:**
  - **109 pages**, with mega-menu navigation:
    - **Product:** Mail, Calendar, Contacts, Files, Admin console, Assistant.
    - **Solutions:** by stage (Startups, Growing teams, Enterprise) and by need (multi-domain, privacy-sensitive, switching from Google or Microsoft).
    - **Security:** overview, trust, identity and SSO, data ownership, disclosure, "What we don't claim".
    - **Resources:** Help center with 72 articles, setup guides, open standards, a changelog built from git history, brand assets.
    - **Company:** manifesto, contact, legal.
  - Home narrative: hero with the real product, then the problem with the incumbents (cited facts), why now, the platform architecture, product depth, trust, moving in, enterprise, Available now vs Coming, FAQ, and a closing CTA.
  - Background variants:
    - **A (flat):** a field of letterbox slots. This is tied to the old mark, so replace it with a motif from the new mark.
    - **B ("halftone", `?bg=halftone`):** inspired by the founder's reference (see §6).
  - Lighthouse 99–100. axe-clean in light and dark on desktop and phone. A link checker covers every page.
- **Research already done:** `Fllare_Design/landing/RESEARCH.md` (nav patterns of 12 sites, 27 design-led startups, galleries), `DIRECTION.md`, and screenshots in `Fllare_Design/landing/research/` and `screens_v2/`.
- **Founder feedback history:**
  1. Too calm and modest: "can not make us raise a billion". Fixed with bold category positioning.
  2. The navbar was "so basic that this feels like not something real… stop being lazy… make it content-full and real". Fixed with mega-menus and 109 real pages.
  3. "Study from the best UI designs ever, not existing email corporate BS — we are a startup, we have to do better… check YC startups… content is a must."

### Your site task
1. **Raise the visual bar to the best startup sites** (Linear, Vercel, Raycast, Arc, Cursor, Perplexity, Resend, Supabase, Clerk, PostHog, Framer, Mercury, Ramp, Anthropic, Attio, Granola, Warp; Godly, Awwwards, Land-book). Audit the current site honestly against them, page by page, and list what looks template-like.
2. **Integrate the new brand mark** (from §4) as the site's signature system: hero composition, background motif, section dividers, motion, OG images and favicons, all through `brand.ts`.
3. **Push craft:** editorial typography, a memorable signature visual system, purposeful motion (respect `prefers-reduced-motion`), and real product imagery throughout. Every feature claim must be backed by a real UI capture.
4. **Keep and deepen the content.** Keep the facts truthful (see §3). The assistant is now merged into the product, so ask the founder whether to move it from "Coming" to "Available now".
5. **Keep the quality bar:** Lighthouse ≥ 95 in all categories, WCAG 2.2 AA, every internal link valid, light and dark, desktop and phone.
6. **Deliver** screenshots of every changed page (1440 and 390, light and dark) and a short change log of what you improved and why.

## 6. Background references from the founder

- **X post:** https://x.com/kail_designs/status/2127817433650200975. It shows 20 "halftone backgrounds of famous places": saturated sky fields made of small cream dots that grow toward the bottom, with a landmark at one edge. We adapted it without landmarks (no locations); use the brand symbol instead.

## 7. Where things live

- **Single brand sources:**
  - **Product web app:** `apps/web/src/brand/brand.ts` plus `apps/web/public/brand/`
  - **Site:** `apps/site/src/brand.ts`
  - **Admin console** (separate repo `DEVSPARK-GLOBAL/fllare-admin-Mails`, branch `feat/rebrand-compact`): `src/components/Logo.tsx`
- **Design tokens:** `apps/web/src/index.css`. The site imports the same palette, and a test checks they match.
- **Motion hook:** `BRAND.motion` in the product's brand config is where the final mark's animation plugs in.
- **Internal identifiers unchanged on purpose:** `FLLARE_*` env vars, cookie and storage keys, the `_fllare-verify` DNS record. The plan is in `docs/REBRAND.md`. Don't rename them as part of this work.

## 8. Ways of working

- **Commits:**
  - Focused, one logical change each, with clear messages.
  - **No "Co-Authored-By" or "Generated with" lines** of any kind.
  - Never commit secrets: `dev/.env`, `dev/secrets/`, `dev/demo_accounts.json` and `dev/*.db` are ignored.
- **PRs:** open them against the relevant branch with a summary, what changed, how it was tested, and risks.
- **Present before rolling out:** reference board, then hero or key screens, then the full rollout. The founder approves at each gate.
- **Be honest:** say what you could not verify or access, and never present unbuilt features as shipped.

## 9. Your first reply

Reply with:
1. Your read of the situation in five bullets.
2. Your brand-idea sentence and the territories you'll explore.
3. Your plan with milestones (research → concepts → shortlist → site integration), with what the founder will see at each gate.
4. Any questions only the founder can answer. Ask them up front, with concrete options.
