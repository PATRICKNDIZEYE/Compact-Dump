# Landing site direction

2 December 2026. Built in `fllare-landing/apps/site` (branch `feat/landing`). Research is in `RESEARCH.md`: Part 1 covers the email and workspace references and the incumbents; Part 2 covers how category-defining companies speak.

**Revision.** The first pass was calm and modest ("A proper address for your company"). The founder's verdict was "This direction can not make us raise a billion." This document replaces that pass. It keeps what was right: real product, no fakes, a flat system, honesty. It changes the voice. We now claim a category, argue a point of view and show ambition, and we keep ambition visibly separate from what is shipped.

## 1. Direction in five lines
1. **Category:** *the independent workspace*. It is the communication layer a company owns: its domain, its people, its mail, its identity. It runs on open standards and is not rented from Google or Microsoft.
2. **Point of view:** every company runs on communication it doesn't control. Open standards, cheap switching and AI make now the moment to own it.
3. **Proof:** the real product, in motion, from the first screen. Every screenshot is the running app. Competitor statements are quoted from their own pages, with links.
4. **Look:** editorial scale and cinematic dark sections, alternating with warm paper. One signature device, the letterbox **slot** taken from the mark, plus one signature motion: a letter posted into the D.
5. **Honesty as a weapon:** "Available now" and "Coming" sit side by side. "What we don't claim" sits on the Security page. "Not offered" rows sit in the switch table.

## 2. Positioning statement
For companies that run on email, **{Brand} is the independent workspace**: email, calendar, contacts and files on the company's own domain, built on open standards, with enterprise identity and an audit trail from the first seat. Google Workspace and Microsoft 365 sell communication as part of a suite with tiered controls and usage meters. {Brand} treats communication as infrastructure the company owns, and it is designed so a company could leave tomorrow.

**Category claim, one line:** *The independent workspace. Own your company's communication.*

### Why this category and not the others we explored
| Framing | Verdict |
|---|---|
| "The communication infrastructure every company runs on" | Big and Stripe-like ("financial infrastructure for the internet"). It promises an API and platform depth we don't ship yet. We kept it as the destination, in the manifesto line "the communication layer a company owns". |
| "The independent alternative to Google and Microsoft for the next billion businesses" | Strong, but "next billion" is a number we can't support, and naming the rivals in the category makes us their footnote. The word **independent** survived. |
| "AI-native workspace on open standards" | The assistant isn't shipped. Leading with AI would put an unbuilt feature in the headline. We kept AI in "Why now" as a reason to own your data, which is true today ("your mail is not training data"). |
| "Own your company's communication" | It is an action and a belief together. It is true of the product today (your domain, open protocols, export any time), it scales to the platform vision, and it is a question no incumbent can answer the same way. **Chosen as the headline.** |
| **"The independent workspace"** | It is a category noun, the way Vercel says "the frontend cloud" and Rippling says "workforce platform". It is short, ownable and true. **Chosen as the category.** |

## 3. Headline options (five pairs)
| # | Headline | Sub-headline | Rationale |
|---|---|---|---|
| 1 | **Own your company's communication.** | {Brand} is email, calendar, contacts and files on your own domain. Built on open standards, run independently of Google and Microsoft, and designed so you could leave tomorrow. That's why companies stay. | An imperative with a belief inside it. "Own" sets up the whole argument: lock-in, data, standards, exit. The sub-line turns the exit right into a reason to stay, which is a confident move. **Picked.** |
| 2 | The communication layer every company runs on. | Mail, calendar, identity and files on open standards, with an admin console that answers to you. | It sounds the most like infrastructure (Stripe, Vercel). The risk is that it describes a platform scope we haven't fully shipped (no public API yet). |
| 3 | Your domain. Your data. Your rules. | The independent workspace for companies that would rather own than rent. | Punchy, but a triplet slogan reads like a template, and every privacy product says it. |
| 4 | Email is how the world reaches your company. Own it. | {Brand} is the independent workspace on open standards. | A good manifesto opening; too long for a hero. Kept in spirit as thesis 01, "Your domain is your identity". |
| 5 | The workspace, rebuilt to belong to you. | Twenty years of suites rented your company's communication back to you. {Brand} gives it back. | It has a narrative, but "rebuilt" is vague about what we are, and the sub-line edges into claims about the incumbents that we can't cite. |

## 4. Messaging hierarchy
1. **Category:** The independent workspace.
2. **Promise:** Own your company's communication.
3. **Pillars:** a platform open end to end; real depth in mail, calendar, contacts and files; trust as the product; moving in without starting over; enterprise controls from the first seat.
4. **Proof:** real screenshots, the architecture, the protocols list, cited competitor facts, "Available now" next to "Coming", "What we don't claim".
5. **Action:** Get early access (primary). Read why, Talk to us, Plan a switch with us, and "Have an invitation code? Create your workspace" (secondary).

## 5. Page structure: Home, section by section (with the reference behind each)
| # | Section | What it does | Reference |
|---|---|---|---|
| Hero (dark) | Eyebrow "The independent workspace", H1 at up to 132px, the sub-line, CTAs. The Letterbox D posts a letter on load. Below it, a **product tour**: Mail, Calendar, Contacts and Files tabs on real screenshots, auto-advancing every 6 s with the slot filling as progress, and a Pause button. | Category claim, then product as hero, at once. | Vercel's category line and dark hero; Fastmail's switchable product view; Notion's pause control; Linear's product under the H1 |
| 01 The problem | "Every company runs on communication it doesn't control." Three numbered cards, each with a **quoted, linked** fact from Google's or Microsoft's own pages: controls sold by tier, AI billed by usage, a 300-seat ceiling. | The enemy, stated with evidence and no adjectives. | Proton Business comparison, minus jurisdiction; Ramp's "money lost" framing (Part 2) |
| 02 Why now (dark) | The manifesto: one large sentence, then four theses (identity, open standards with RFC 8620, the collapse of switching costs, AI raising the stakes), then a two-tone closing line. | The reason this company exists now. | Stripe "about", Anthropic and Linear Method manifesto pages, Superhuman's early essay (Part 2) |
| 03 Platform | A layer stack: where people work → apps → identity and policy → gateway (Rust) → mail engine (pinned, contract-tested) → open standards → **your domain** (the one accent band). "Coming" is marked in place (Assistant, engine adapter). | Shows we are a system, not an app. | Stripe and Vercel platform diagrams, Linear's "FIG" labels |
| 04 Mail | Real screenshot that opens on scroll (scroll-linked clip), plus six features on a hairline grid. | Depth. | Linear feature index, Attio grid |
| 05 Calendar, contacts, files | Calendar full width; contacts and files side by side. | Breadth on one identity. | Fastmail, Notion |
| 06 Trust (dark) | "Trust is the product." in mega type, then a datasheet (mono key, plain statement) of eight lines ending with "Not claimed", and a link to /security. | A first-class pillar, not a footer link. | Proton, Vercel security pages |
| 07 Move in | Domain checklist diagram and import diagram, side by side, in the product's own language (statuses, records, presets). | Lowers the perceived switching cost. | Proton "Switch with confidence", Arc timeline |
| 08 For the enterprise | SSO, SCIM, roles and four-eyes approval (marked **Coming**), with the real admin security screen. | Enterprise signal from the first seat. | Rippling and Deel enterprise blocks (Part 2) |
| 09 Available now / Coming | Two panels: solid "Available now", grouped by area, and dashed "Coming", labelled "Not available yet". | Ambition without overstatement. | Linear changelog honesty, Raycast roadmap |
| FAQ | Eight straight answers, including pricing ("not set"), certifications ("not yet") and AI ("your mail is not training data"). | Removes doubts. FAQPage structured data. | HEY, Fastmail |
| Close (dark) | "Give your company a proper address." The D posts a letter when scrolled into view. CTA pair. | Ends on the brand story. | Linear and Vercel closing bands |

**Other pages**
- **/security:** a dark hero ("Trust is the product."), then five numbered sections with a sticky table of contents (sign-in, data, mail authenticity, application, visibility), then **What we don't claim** (no ISO or SOC 2, no passkeys yet, not end-to-end), then responsible disclosure.
- **/switch:** a dark hero ("Take your address with you."), five steps with "no gap in your mail", **the honest table** (Available now / Coming / Not offered, including meetings, document editing and chat), and the provider rules for IMAP import quoted from Google's and Microsoft's own documentation.
- **/contact:** early access. The fields compose an email in the visitor's own mail app. The page says plainly that nothing is sent or stored, because the gateway has no lead endpoint. It also lists the four contact routes.
- **/legal and /legal/<doc>:** rendered statically from the product's own `apps/web/src/legal/documents.ts`, so there is one source, with the brand name swapped in. The draft banner, version and date match the product.
- **404:** "Nothing was delivered here.", with the Letterbox.

## 6. Visual approach
- **Tokens:** the product's own tokens, copied verbatim and checked by `pnpm test` (`scripts/tokens.mjs --check`). The colours are paper #FAF9F6, panel #F1EEE9, ink #111, hairline #DEDBD6, strong line #CFCBC4, accent #0007CB (dark #8C91FF). Dark sections apply the product's `.dark` token set to the section, so they are the product's dark theme, not a new palette.
- **Type** (Geist and Geist Mono; measured against the references in Part 1):
  - mega: 48–132 px, line-height 0.92, tracking -0.055em, weight 450 (cinematic: Notion 80, HEY 83, Arc 76; we go larger and lighter);
  - display: 44–84 px, tracking -0.045em;
  - h2: 32–52 px, tracking -0.04em;
  - manifesto: 28–56 px, weight 400, tracking -0.04em;
  - lede: 17–20 px in ink-2;
  - mono eyebrows: 11 px, +0.08em, uppercase.
- **Rhythm:** sections run 80–144 px vertically. Dark and paper alternate: hero, Why now, Trust and Close are dark. Hairline grids replace cards. No shadows, glows or gradients anywhere, including the OG images.
- **Signature system: the slot.** The letterbox from the D becomes a rounded bar 20×5 px. It is used as the eyebrow marker, the tour progress bar, the thesis markers, the "Your domain" band in the architecture, and the accent rule on OG cards. If the name changes, `brand.slot` can be removed and the motif degrades to a plain bar.
- **Signature motion: the Letterbox.** The symbol is drawn very large, and a letter (an accent bar exactly the slot's size) slides in and settles into the slot. It plays once on load in the hero and once on view in the closing band. With reduced motion it is static, with the letter already posted.
- **Product imagery:** fresh captures of the running app (`apps/site/scripts/capture.mjs`) on the demo workspace, 2× resolution, light and dark. Before each capture the product's mark and name are swapped for the brand's in the DOM, and the dev workspace "Fllare dev" on fllare.test becomes "Meridian" on the reserved `meridian.example`, so no real company is implied as a customer. Admin shots are cropped to avoid QA noise and personal names. Product frames get a 1px strong hairline and a 12 px radius, and open with a scroll-linked clip-path (CSS scroll-driven animations only, off under reduced motion).
- **Diagrams** (domain checklist, import, architecture) are built in HTML from the product's real vocabulary, and each figure caption says it is a diagram.

## 7. CTA strategy (decided)
- **Primary: "Get early access" → /contact.** In production the gateway's signup mode defaults to `invite` (`FLLARE_SIGNUP_MODE`, CONTRACT.md). An open "Start free" would be a false promise, and there is no pricing. Early access is also the CTA that fits a company opening carefully (Superhuman's waitlist era; Part 2).
- **Secondary in the hero: "Read why" (→ manifesto).** For a category story, the second action is to understand it, not to buy.
- **Invitation path: "Have an invitation code? Create your workspace" → `{appUrl}/signup`.** It is real self-serve signup for people who already have a code.
- **Human path: "Talk to us" and "Plan a switch with us"** open mail to sales with a prefilled subject (and body on /switch).
- **Header:** Sign in as a text button (→ app), and Get early access in the accent colour (Linear, Intercom, Raycast).

## 8. SEO plan (implemented)
- One H1 per page. Titles are 40–60 characters. Each page has its own meta description and canonical (`trailingSlash: never`).
- **OG and Twitter:** each page has its own 1200×630 card, generated from `brand.ts` with satori and resvg (`scripts/og.mjs`). It is flat, with the wordmark, the slot rule and the H1. `summary_large_image` is set.
- **JSON-LD:**
  - every page: Organization (logo, sales and support contact points), WebSite and WebPage;
  - sub-pages: BreadcrumbList;
  - home: FAQPage and SoftwareApplication, with no offers and no ratings, since none exist.
- **Crawl files:** `sitemap-index.xml` (from @astrojs/sitemap, 404 excluded) and `robots.txt` pointing to it.
- **Performance:**
  - static HTML with CSS inlined;
  - Geist latin preloaded;
  - AVIF and WebP at several widths with exact sizes;
  - only the first tour image is eager (fetchpriority high), and the other tour frames are warmed after load;
  - JavaScript is limited to small inline modules (theme, menu, consent, tour, reveal).
- **Rename-safe:** the name, domain, emails, entity, marks, favicons and OG images all come from `apps/site/src/brand.ts`.

## 9. Honesty rules we followed
- No logos, testimonials, user counts, ratings, certifications or press.
- Competitor statements appear only in `src/content/incumbents.ts`, each with its exact quote, URL and date read. The page renders the quote and the link.
- Unbuilt features appear only under **Coming** or as "Coming" tags: the assistant, passkeys, file sharing, four-eyes approval, the engine adapter and pricing.
- The Security page lists what we don't have. The switch table lists what we don't offer.

## 10. Needs the founder
- **Name** (Dernby is the default; switching is one line in `brand.ts`), and the domain plus `appUrl` (`https://app.dernby.com` is assumed).
- **Contact mailboxes:** hello@, support@, security@ and privacy@ (on the brand domain) must exist before launch.
- **Legal entity:** the footer shows the brand name until `legalEntity` is filled in. The legal pages still carry the [COMPANY LEGAL NAME] placeholders from the product.
- **Pricing:** not decided. The FAQ says so, and Terms §"Plans and fees" governs.
- **Cookie Policy:** the product's Cookie Policy describes the app. Counsel should add one line for the website: it stores only `<brand>.consent`, plus `<brand>.theme` if Preferences is allowed, and uses no cookies.
- Whether to name the open-source mail engine publicly. The site says "open-source mail engine" and does not name it.

---

## Iteration 2 (3 Dec 2026): real navigation, a page for every item, a background system

The founder's feedback was "the navbar is so basic it feels not real", "study the best startups, not corporate email", and "content is a must". Research is in RESEARCH.md:
- **Part 3:** navigation, from 12 sites with their menus open;
- **Part 4:** 27 design-led startups, five galleries, six YC Fall 2026 sites, and the halftone backgrounds post on X.

### Navigation
- **Five mega-menus, defined once in `apps/site/src/nav.ts`:**
  - **Product:** Mail, Calendar, Contacts, Files, Admin console, Assistant (marked Coming). Spotlight: "Move in from Google or Microsoft" and "Your domain, live in minutes".
  - **Solutions:** by stage (Startups, Growing teams, Enterprise) and by need (Multi-domain and agencies, Privacy-sensitive organisations, Switching from Google Workspace, Switching from Microsoft 365).
  - **Security:** overview, trust and privacy, identity and SSO, data ownership and export, responsible disclosure. Spotlight: "What we don't claim".
  - **Resources:** help center, setup guides, open standards, changelog, brand assets.
  - **Company:** manifesto, contact, legal.
- **Header:** a plain Changelog link, then Sign in, Talk to us (outlined) and Get early access.
- **Menu behaviour** (from Part 3):
  - real buttons with aria-expanded;
  - opens on hover after 120 ms, or on click;
  - Enter, Space or ArrowDown opens, Escape returns focus to the trigger, tabbing out closes;
  - 160 ms fade with a 4 px slide;
  - flat panels: a hairline under the header and a panel-tinted spotlight column, with no shadow.
- **Compact on scroll:** the header goes from 64 to 52 px, because the brief asked for it. Part 3 notes that none of the 12 sites shrink theirs.
- **Phone:** a full-screen menu with accordions, and the actions pinned at the bottom.
- **Footer:** the full sitemap, the legal row and "Public status page: coming". No social links, because no accounts exist.

### Pages (109 in the sitemap)
- **Product:** /product/mail, calendar, contacts, files, admin, domains, assistant (Coming).
- **Solutions:** /solutions/startups, growing-teams, multi-domain, privacy, plus /enterprise.
- **Security:** /security, /security/trust, identity, data-ownership, disclosure.
- **Switch:** /switch, /switch/google-workspace, /switch/microsoft-365.
- **Resources:**
  - /help, with 72 searchable articles (26 ported from the assistant branch, 46 new);
  - /guides;
  - /developers;
  - /changelog, 43 entries from the real git history;
  - /brand.
- **Company:** /manifesto, /contact, /legal plus 8 policies, and the home page.
- **One template:** every product, solution and security page is data in `content/pages/*.ts`, rendered by `ContentPage.astro`. The rhythm is: hero, facts, deep sections with real UI or a diagram, how it works, grid, FAQ, related, close.
- **Screenshots:** 23 new close-ups captured from the running app, in UTC so no city appears.

### Background system
- **A (default, flat):** a **slot field**, rows of the letterbox slot from the mark drawn as an SVG mask in the hairline colour. A few slots light up in the accent like mail arriving; with reduced motion they stay still.
  - Supporting variants: a **dot matrix** (help, changelog), a **hairline grid** (content pages and guides, after Warp and Dub), and the slot field on ink for dark heroes.
- **B (reference, `?bg=halftone`):** faithful to the post. It is a two-ink halftone: an ink-blue field with paper dots that grow toward the bottom edge, and empty sky at the top for the headline.
  - It is still flat: solid dots, and the ramp is dot size only.
  - It applies to the home hero, the "Why now" manifesto and the closing band, and the header joins it.
  - We use the technique with our own mark, never landmarks, because of the no-location rule.

### Corrections found while writing
- CalDAV and CardDAV aren't exposed in the deployment (only 993, 465 and HTTPS), so earlier claims of calendar and contacts sync were removed.
- Import over IMAP doesn't work for Microsoft 365 work accounts, and is restricted for Google Workspace accounts. The site says so and offers a planned move.
