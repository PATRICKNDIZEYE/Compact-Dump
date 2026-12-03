# Compact Marketing Site — Honest Page-by-Page Visual Audit & Redesign Blueprint

**Date:** 3 December 2026  
**Codebase audited:** `compact-release/apps/site` (`release/compact`) + rendered captures in `Fllare_Design/landing/screens_v2/`  
**Benchmark bar:** Linear, Vercel, Raycast, Cursor, Perplexity, Resend, Supabase, Clerk, PostHog, Framer, Mercury, Ramp, Anthropic, Attio, Granola, Warp, Dub, Tilo (YC), Maritime (YC), Steel, Restless, and `@kail_designs` halftone studies.

---

## 1. Executive Verdict

The current 109-page site **solved the credibility and substance problem**, not yet the **visual authorship problem**:
- **What already holds up at benchmark level:** Category claim (*"The independent workspace"* / *"Own your company's communication."*), real mega-menus with keyboard accessibility, zero fake social proof, verbatim cited competitor quotes (`incumbents.ts`), explicit *"Available now"* vs *"Coming"* honesty, *"What we don't claim"* on `/security`, *"The honest table"* on `/switch`, and single-source wiring in `apps/site/src/brand.ts`.
- **Where it still looks template-like or unfinished:**
  1. **Leftover Dernby visual DNA & hardcoded copy:** The background system (`Backdrop.astro`), hero/closing animation (`Letterbox.astro`), eyebrow pills (`.slot`), and ProductTour progress bar are all built around Dernby's retired "letterbox slot in a D". Worse, `src/pages/brand.astro` literally still has hardcoded `<h1>A front door, with a letterbox.</h1>` and claims the wordmark is drawn from *"Inter Tight"* (it is Hanken Grotesk 800).
  2. **Tone regression on `/manifesto`:** Section 06 of `src/pages/manifesto.astro` is titled **"Calm is a design decision"** (*"Software that runs a company's communication should be quiet..."*)—directly contradicting the founder's directive that this must read as a billion-dollar category challenger, never a calm email utility.
  3. **Wallpaper noise in Variant A (`Backdrop.astro`):** On dark heroes (`Home`, `Manifesto`, `Developers`, `Close`), the repeating field of horizontal pills reads like highway lane markings or Morse code behind the H1, lowering contrast and fighting the typography instead of framing it.
  4. **Mis-proportioned Variant B (`Halftone.astro`):** Compared against `@kail_designs`'s 20 halftone studies (`research/backgrounds/kail_01…20.jpg`), the current `Halftone.astro` renders only 576 px of dots at the bottom of a ~1,600 px hero container. On a 1440×900 viewport, the user sees an almost solid `#0007CB` slab with no dot-ramp transition and no anchored architectural mark at the horizon edge.
  5. **Mechanical repetition across 18 sub-pages (`ContentPage.astro`):** Every Product, Solution, and Security sub-page stamps out the exact same 7-band vertical rhythm (`Hero → 4-stat bar → alternating 50/50 text + unframed screenshot → 4 steps → 8-cell icon box → FAQ → 3 related cards`). Light-mode screenshots float directly on `#FAF9F6` paper without recessed architectural stages, figure labels, or protocol spec strips—so white app chrome bleeds into the page background.
  6. **Wall-of-text utility pages (`/security`, `/developers`, `/manifesto`):** Strong writing sits in single-column prose stacks with tiny 11 px sticky TOCs and almost no visual schematics, protocol inspection blocks, or typographic punctuation below the fold.

---

## 2. Page-by-Page Audit Against Startup Benchmarks

### A. Global Chrome: Header, Mega-Menus & Footer (`Header.astro`, `Footer.astro`)
- **What looks template-like:**
  - In `Header.astro`, five dropdown triggers + `Changelog` + theme icon + `Sign in` + `Talk to us` + `Get early access` crowd the bar without structural grouping (compare **Vercel**, **Linear**, and **Stripe**, which separate primary nav from right-hand actions cleanly and avoid two competing bordered buttons next to each other).
  - Inside the mega-menus (`menu-product_paper_desktop_light.png`), the 2×3 grid of 16 px generic stroke icons in pale rounded squares looks like a Tailwind UI component kit. Compare **Linear**, **Attio**, and **Resend**, where menu items use ultra-crisp micro-diagrams, mono protocol tags, or tight typographic hierarchy, and spotlight cards show real mini-artifacts rather than plain grey text boxes.
  - The footer (`Footer.astro`) stops abruptly at a quiet hairline legal bar instead of closing with brand gravity (compare **Superhuman**, **Browserbase**, and **Vercel**, which anchor the page foot with an architectural mark or oversized cropped wordmark).
- **Redesign move:**
  - Integrate a full-height structural page frame (outer hairline rails at container edges, inspired by **Warp**, **Dub**, and **Browserbase**) that locks Header, Sections, Mega-menu columns, and Footer onto one visible architectural grid.
  - Upgrade mega-menu cells: custom geometric micro-glyphs tied to the brand grid, keyboard/protocol micro-badges (`JMAP`, `OIDC`, `SCIM`), and a rich architectural spotlight card.
  - Anchor the Footer with a cropped architectural Compact mark / wordmark watermark in hairline/panel ink.

### B. Home (`src/pages/index.astro`)
- **What looks template-like:**
  - **Hero:** Left-aligned H1 + sub-copy + floating `Letterbox` SVG floating awkwardly in dead space on the right (`w-[15rem] lg:w-[18rem]`), disconnected from `ProductTour` below. Neither Variant A (busy pill wallpaper) nor Variant B (flat blue wall above the fold) achieves the composition of `@kail_designs`, **Maritime**, or **Linear**.
  - **01 The Problem:** Three plain text columns with blockquotes—accurate, but visually flat compared to **Ramp**'s *"Systems that never spoke"* or **Plain**'s contrast tables.
  - **02 Why Now (Manifesto):** A 2×2 rounded-xl card grid (`gap-px bg-line-strong`) that looks identical to standard SaaS bento templates, rather than an editorial manifesto spread (**Anthropic**, **Linear Method**, **Acyclic**).
  - **04 Mail & 05 Calendar/Contacts/Files:** Screenshots sit directly on paper without a recessed stage (`bg-panel` frame + mono `[ FIG. 04 ]` header + live spec strip underneath like **Rive**, **Warp**, and **Dub**), followed by a standard 3-column icon-title-paragraph `FeatureGrid`.
  - **07 Move In (`DomainDiagram`, `ImportDiagram`) & 03 Platform (`Platform.astro`):** Good honest diagrams, but styled like stacked settings cards rather than sharp technical schematics (**Restless**, **Resend**, **Stripe**).
- **Redesign move:**
  - **Hero:** True two-ink duotone halftone horizon (orthogonal 8 px dot pitch, mathematical dot-radius ramp rising behind a large architectural crop of the new Compact symbol anchored bottom-right, keeping the upper-left 65% clean for the 116–132 px H1 and CTAs), flowing directly into a recessed, framed `ProductTour` tray with real browser/protocol chrome and mark-driven tab progress.
  - **01 The Problem:** Redesign as an **Incumbent Evidence Ledger**—tabular spec headers (`SOURCE`, `DATE READ`, `THEIR POLICY`), oversized numerals, and high-contrast pull-quotes.
  - **02 Why Now:** Editorial asymmetric spread with extreme scale contrast (108 px thesis lead + hairline-indexed columns, zero rounded bento boxes).
  - **04–05 Product Depth:** Place every real screenshot inside a **Stage Frame** (`#F1EEE9` / `#18181A` recessed mat, corner crosshair ticks, `[ FIG. 04 · COMPACT MAIL — JMAP / SIEVE ]` mono caption bar, and a spec footer listing protocols & shortcuts).

### C. The 18 Sub-Pages (`ContentPage.astro` → `/product/*`, `/solutions/*`, `/enterprise`, `/security/*`, `/switch/*`)
- **What looks template-like:**
  - All 18 pages share 100% identical section choreography. By page three, the visitor sees the skeleton (`Hero → 4 stats → alternating 50/50 rows → 4 steps → 8-cell grid → FAQ → 3 cards → Close`).
  - Alternating 50/50 screenshot rows (`sections.map`) leave screenshots unmatting against `#FAF9F6`, making white UI borders nearly invisible.
  - Every sub-page hero uses the exact same faint square grid (`Backdrop variant="grid"`) and 2-column header.
- **Redesign move:**
  - Introduce **3 distinct layout modes** inside `ContentPage.astro` driven by page category (`product`, `solution`, `security`) so Product pages lead with full-bleed recessed UI stages + interactive/annotated callout pins, Solutions pages lead with operational architecture & comparison ledgers, and Security sub-pages lead with technical specification matrices.
  - Frame every `Visual` component in a matted architectural stage with mono figure numbering (`[ FIG. 01 ]`) so no white screenshot ever floats naked on white paper.
  - Replace the generic `.slot` pill marker across all 18 pages with the new Compact mark's geometric primitive.

### D. `/security` (`src/pages/security.astro`)
- **What looks template-like:**
  - Five stacked `h2` + 2-column checkmark grids in a row (`Accounts`, `Data protection`, `Mail you can trust`, `Application security`, `Visibility`). Twenty-one identical `✓ Title + paragraph` cells in a row create severe visual fatigue.
- **Redesign move:**
  - Break the monotony with an **Encryption & Session Path Schematic** (Browser `HttpOnly cookie` → Rust Gateway `ChaCha20-Poly1305` → Mail Engine `DKIM/SPF/DMARC` → Append-only Audit Log), turn cryptographic primitives into a crisp mono specification table (like **Resend**'s deliverability matrix), and elevate *"06 — What we don't claim"* into a signature high-contrast honesty callout box.

### E. `/switch` (`src/pages/switch.astro`)
- **What looks template-like:**
  - *"The honest table"* and *"What your current provider requires"* have stellar, differentiated copy, but Step 01–05 is a plain vertical text list with zero visual timeline of mail cutover (`Old MX → Parallel IMAP sync → Zero-gap MX flip → Delta sync`).
- **Redesign move:**
  - Add a flat horizontal **Zero-Downtime Cutover Timeline Diagram** above the 5 steps showing exactly why zero messages drop during MX propagation, and sharpen *"The honest table"* with sticky column headers and distinct visual pills for `Available now`, `Coming`, and `Not offered`.

### F. `/developers` (`src/pages/developers.astro` — "Open standards")
- **What looks template-like:**
  - Currently reads like a static README table dump (`Protocols and ports`, `DNS records`, `OIDC`, `SCIM 2.0`), with the old pill wallpaper in the hero. Compare **Resend**, **Clerk**, and **Vercel**, where developer/standards pages feel like precision engineering instruments.
- **Redesign move:**
  - Give RFC numbers (`RFC 8620 JMAP`, `RFC 5228 Sieve`, `RFC 7644 SCIM`, `RFC 6376 DKIM`) first-class mono spec chips, style DNS records and SCIM endpoints as dark-surface terminal/inspector blocks, and unify `The stack` with the upgraded `Platform` schematic.

### G. `/manifesto` (`src/pages/manifesto.astro`)
- **What looks template-like & off-brief:**
  - Hardcoded Section 6 **"Calm is a design decision"** directly violates the brief's anti-"calm little email app" rule.
  - Visually, six uniform text blocks lack the editorial pacing of **Stripe**, **Anthropic**, or **Linear Method**.
- **Redesign move:**
  - Rewrite Section 6 around **Precision & Craft as Leverage** (*"Speed and clarity are competitive infrastructure — structure from type and hairlines, zero dark patterns, zero wasted motion, every action under your fingertips."*).
  - Format `/manifesto` like a signed foundational compact: numbered articles (`ARTICLE I` – `ARTICLE VI`), large pull-numerals, hairline marginalia for the cited incumbent quotes, and the new Compact symbol as a seal at the foot.

### H. `/brand` (`src/pages/brand.astro`)
- **What is broken right now:**
  - Line 29: `<h1>A front door, with a letterbox.</h1>` (Dernby leftover).
  - Line 32: Renders `<Letterbox />` (Dernby leftover).
  - Line 74: Claims wordmark is drawn from *"Inter Tight"* (outdated).
  - Visually sparse compared to **Linear** (`/brand`), **Vercel** (`/geist/brands`), **Raycast** (`/press`), and **Resend** (`/brand`).
- **Redesign move:**
  - Rebuild `/brand` around the locked Compact v2 mark: live interactive construction grid toggle, clear-space diagram, downloadable outlined SVGs & PNGs (light, dark, Signature Blue, monochrome), naming discipline rules (*"Compact Workspace"*, never an adjective), colour contrast table, and typeface specimens.

### I. `/help` (72 articles), `/guides`, `/changelog`, `/contact`, `/legal`
- **What looks template-like:**
  - `/help` (`help_desktop_light.png`): 72 real articles are a massive asset, but the index stacks 10 long 2-column link lists vertically (~6,000 px scroll). Adding category jump-chips and tighter dense rows (**Stripe Docs** / **Linear Docs** style) will make it scan twice as fast.
  - `/changelog`: 43 real git-derived entries—great authenticity; needs cleaner date rail + area badges (`MAIL`, `CALENDAR`, `ADMIN`, `SECURITY`) in the style of **Linear**'s `/changelog`.
  - `/contact`: Clean honest mailto composer; needs the architectural stage framing and a live preview of the prefilled email envelope so the user sees what happens before clicking *"Open the email"*.

---

## 3. Colour Audit: Keep Signature Blue (`#0007CB`), Test One Challenger

| Role | Current Token | Contrast on Paper `#FAF9F6` | Contrast on Ink `#111111` | Assessment |
|---|---|---|---|---|
| **Signature Blue (Primary Recommended)** | `#0007CB` (light) / `#8C91FF` (dark) | **10.5 : 1** (AAA) | **6.8 : 1** (`#8C91FF`, AA) | **Keep as #1 recommendation.** Unmistakable wet-ink ultramarine—distinct from Stripe blurple (`#635BFF`), Linear indigo (`#5E6AD2`), Framer (`#0099FF`), and Google blue (`#1A73E8`). Directly embodies signing a written *compact*. |
| **Challenger Tested on Board: International Vermilion ("Sealing Wax")** | `#C82808` (light) / `#FF7A5C` (dark) | **6.1 : 1** (AA) | **7.4 : 1** (`#FF7A5C`, AAA) | **Strong editorial challenger.** Evokes red sealing wax on a physical pact and editorial print rubrics (in the lineage of Swiss typography and Raycast/Tilo warmth). Trade-off: red/vermilion in an inbox product collides with destructive actions, bounce errors, and unread badges. Therefore **Signature Blue `#0007CB` wins functionally across product + marketing**, and both are shown side-by-side on the Strategy Board for founder sign-off. |
