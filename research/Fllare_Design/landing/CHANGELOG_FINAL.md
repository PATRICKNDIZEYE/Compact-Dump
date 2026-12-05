# Compact Brand Identity (v2) & Marketing Site Finalization — Change Log

**Date:** 5 December 2026  
**Active Domain:** `https://runcompact.com` (`https://app.runcompact.com`)  
**Locked Brand Mark:** **A · Dispatch** (Round 2, Shortlist A — 24/25)  
**Brand Palette:** Signature Blue `#0007CB` (`#8C91FF` on dark), Paper `#FAF9F6`, Panel `#F1EEE9`, Ink `#111111`, Hairline `#DEDBD6`

---

## 1. Domain Migration: `compact.so` → `runcompact.com`

- **Single-source marketing site config (`apps/site/src/brand.ts`, `apps/site/src/site.ts`, `apps/site/README.md`):**
  - Switched `domain` to `runcompact.com`, `siteUrl` to `https://runcompact.com`, `appUrl` to `https://app.runcompact.com`, and all contact addresses (`hello@`, `support@`, `security@`, `privacy@`, `legal@`) to `@runcompact.com`.
  - Updated `PRODUCT_EMAIL_DOMAIN` in `src/site.ts` so legal policies imported from `apps/web/src/legal` rewrite cleanly to `@runcompact.com`.
  - Regenerated all Open Graph cards (`public/og/*.png`), sitemap (`dist/sitemap-index.xml`, `dist/sitemap-0.xml`), `robots.txt`, and `/brand` vector/raster downloads.
- **Product web app (`apps/web`):**
  - Updated `BRAND.domain` in `src/brand/brand.ts`, support & legal addresses in `src/frame/HelpSheet.tsx`, `src/legal/versions.ts`, `src/legal/documents.ts`, and QA scripts (`qa/e2e_editor.mjs`, `qa/calshots.mjs`) to `runcompact.com`.
- **Rust gateway (`services/gateway`):**
  - Tightened the support assistant's link & email exfiltration allowlist (`src/support/redact.rs`) and system prompt (`src/support/mod.rs`) exclusively to `runcompact.com` (removing unregistered `compact.so`).
  - Pointed SCIM 2.0 discovery (`src/scim.rs` `documentationUri`) to the live specification anchor `https://runcompact.com/developers#scim`.
  - Updated test fixtures and environment checks across `src/` and `tests/`.
- **Deployment, contract & operator docs:**
  - Aligned `deploy/PRODUCTION.md`, `CONTRACT.md`, `STATUS.md`, `README.md`, `docs/REBRAND.md`, `docs/security/assistant-threat-model.md`, and `fllare-admin/README.md` to `runcompact.com`.
- **Brand boards & application mockups (`Fllare_Design/compact_brand_v2/`):**
  - Regenerated all 3 shortlist kits, all 9 real-world application mockups (`dispatch_hero.png`, `dispatch_signin.png`, `dispatch_tabs.png`, `dispatch_signature.png`, `dispatch_card.png`, `dispatch_deck.png`, `dispatch_social.png`, `dispatch_billboard.png`), and all 9 presentation boards (`BOARD.html`, `board_01…09.png`) for `runcompact.com`.

---

## 2. Locked Dispatch Brand System Across All Three Codebases

- **Outlined artwork & favicons:** Replaced the temporary plain-`c` wordmark and retired Dernby/Keyhold remnants across `apps/site/src/brand.ts`, `apps/web/src/brand/brand.ts` (`apps/web/public/brand/*`), and `fllare-admin/src/components/Logo.tsx` with pure outlined SVG paths of **Dispatch** (20×20 continuous-corner `C` block with negative-space 23.8° outbound forward arrow, plus boolean-cut Hanken Grotesk 800 wordmark) and its dedicated ≤32 px optical favicon cut.
- **Flat brand motion:** Wired `DispatchMotion.tsx` (`BRAND.motion` in `apps/web`) and `Letterbox.astro` (`apps/site`) using flat CSS `clip-path` animation ("Send through"), strictly honouring `prefers-reduced-motion`.
- **Signature duotone halftone & architectural grid:**
  - Upgraded `Halftone.astro` to a full-bleed flat two-ink halftone horizon (solid Paper `#FAF9F6` dots on Signature Blue `#0007CB` in light mode; `#8C91FF` dots on `#111111` Ink in dark mode) anchored by a cropped architectural Dispatch `C`, mathematically masked away from headline copy and CTAs for 11.1:1 AAA readability.
  - Added outer structural column rails (`global.css`), 72 px crosshair architectural grids (`Backdrop.astro`), `.slot` Dispatch arrow markers, and recessed `.stage` UI mats (`Visual.astro`).

---

## 3. Compact Assistant Promoted to "Available now"

- Captured real 2× light and dark UI screenshots (`assistant-light.png`, `assistant-dark.png`, `assistant-handoff-light.png`, `assistant-handoff-dark.png`) from `apps/web` running with the Dispatch mark.
- Promoted Compact Assistant from `"Coming"` to `"Available now"` across mega-menus (`nav.ts`), Home `ProductTour` (5th interactive tab), `roadmap.ts`, `/product/assistant` (`assistant.ts`), `/switch` comparison table, `/help` (`assistant-privacy.md`, `/help` footer, `/help/[id]` footer), and `/changelog` (`changelog.ts` entry backed by commits `97cb2ff`, `bd1876c`, `f2fead0`, `f22cc32`).

---

## 4. Page-by-Page Site Elevation (Gates 4 & 5 — All 109 Pages)

- **Home (`/`):** Full-bleed Signature Blue halftone hero flowing into a framed 5-tab `ProductTour`; Incumbent Evidence Ledger (`01`) with cited policies and dates read; asymmetric editorial thesis spread (`02`); recessed `.stage` frames with figure captions across Mail, Calendar, Contacts, Files, and Admin; and a closing halftone set-piece.
- **Global Chrome (`Header.astro`, `Footer.astro`):** Cleaner action hierarchy, protocol micro-badges (`JMAP`, `OIDC`, `SCIM`) inside mega-menus, and a full-width architectural wordmark watermark anchoring the footer.
- **18 Content Sub-Pages (`ContentPage.astro` — `/product/*`, `/solutions/*`, `/enterprise`, `/security/*`, `/switch/*`):** Category-driven hero treatments, sticky specification rails, and matted `.stage` UI figures so white app chrome never bleeds into `#FAF9F6` paper.
- **Security (`/security`):** Added the 4-stage `Request, Secret & Mail Boundary Schematic`, sticky specification index, mono protocol headers, and elevated `"06 — What we don't claim"`.
- **Switch (`/switch`):** Added the 4-phase `Zero-Gap MX Cutover Sequence` schematic and distinct status badges (`Available now`, `Coming`, `Not offered`) on `"The honest table"`.
- **Manifesto (`/manifesto`):** Replaced off-brief `"Calm is a design decision"` copy with `"Precision is competitive leverage"`, formatted as six numbered foundational articles (`ARTICLE I`–`VI`) with cited marginalia and a Dispatch seal.
- **Brand (`/brand`):** Removed leftover Dernby `"A front door, with a letterbox"` / `"Inter Tight"` copy; rebuilt with 24-module Dispatch construction stage, downloadable SVG/PNG kit, naming rules, AAA/AA colour contrast ledger, and Hanken Grotesk / Geist specimens.
- **Open Standards (`/developers`):** Fixed DNS ownership record accuracy (`_fllare-verify` via `VERIFY_RECORD`), added IETF RFC specification badges, sticky specification index, `.stage`-framed port/DNS/SCIM matrices, compiled RFC 5228 Sieve example, explicit `"Not exposed yet"` boundaries, and closing halftone band.
- **Setup Guides (`/guides`):** Added 3-phase jump matrix (`DNS`, `Cutover`, `Clients`), `.stage`-framed `DnsFlow` and `Migration` schematics, protocol-badged client cards (`IMAPS 993 · SMTPS 465`), and closing halftone band.
- **Help Center (`/help` & 72 `/help/[id]` articles):** Added `/` keyboard-shortcut instant search stage, numbered 10-category matrix, sticky article navigation rails, and in-app `"Need a hand?"` + `support@runcompact.com` escalation cards.
- **Changelog (`/changelog`):** Added commit-verified Compact Assistant milestone, per-area entry counts, live `aria-live="polite"` filter announcements, sticky month rails, Dispatch area badges, and commit-hash pills.
- **Early Access (`/contact`), Legal (`/legal`, `/legal/[doc]`), & 404 (`/404`):** Framed the zero-tracking `mailto:` composer inside a `.stage` with a live updating `TO` / `SUBJECT` envelope preview; upgraded `/legal` policy cards with version badges and sticky counsel-draft rails; and staged `/404` with the Dispatch motion mark.
