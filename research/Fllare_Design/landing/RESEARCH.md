# Landing site reference research

Working name: Dernby. Business email + workspace (custom-domain email, calendar, contacts, files, admin console, SSO/SCIM, security).

## Method

- Date: 2 Dec 2026.
- Tool: Playwright driving installed Chrome (headless). Script kept outside the repo (`/tmp/landing_research/shoot.mjs`).
- For each site:
  - `<name>_hero.png`: 1440x900 viewport, captured after load + 2.5 s.
  - `<name>_full.png`: 1440 wide full page, captured after a slow scroll through the page (600 px steps, 250 ms each). Height capped at 12,000 px.
  - `<name>_phone.png`: 390x844 at 2x, iPhone user agent.
- From the live DOM (`page.evaluate`): title, meta description, og:title / og:description / og:image (real image dimensions loaded), twitter:card, canonical, JSON-LD `@type`s, computed H1 and body text styles, visible H2 list, links above the fold. Raw data: `research/meta.json`. Capture problems are listed in `meta.json._capture.notes`.
- Cookie banners: none of the clicks were needed except Attio, whose banner stayed in the hero shot.
- Every observation below comes from these screenshots or measurements. Where a capture was incomplete (scroll-triggered content that did not render headless), that is stated.

Capture caveats:
- Linear phone: blank under the nav in two attempts (entrance animation did not fire headless). The H1 size was still measured.
- Fastmail full page: the sticky right-hand media column is blank. Vercel full page: the lower half is blank (scroll-triggered). I checked Vercel again with viewport shots at scroll offsets.
- Raycast: the hero has a large empty area, probably WebGL.
- Attio (17,627 px), Stripe (15,077 px) and Raycast (14,661 px) are cut off at 12,000 px.
- arc.net now serves "A farewell to Arc" (Arc is being shut down on 22 Dec 2026). It is a shutdown page, not a product page.

## Measured H1 and body type

| Site | H1 font | Size / weight | Line height | Tracking | Phone H1 | Body (measured) |
|---|---|---|---|---|---|---|
| Linear | Inter Variable | 64px / 510 | 64px (1.0) | -1.408px (-0.022em) | 38px | 15/24px, grey #8A8F98 |
| Vercel | GeistSans | 64px / 400 | 64px (1.0) | -3.84px (-0.06em) | 48px (-0.06em) | 24/32px, 450, -0.04em |
| Attio | interDisplay | 64px / 600 | 60.8px (0.95) | -1.28px (-0.02em) | 40px | Inter 18/23.4px, 500, grey |
| Intercom | Saans | 64px / 400 | 64px (1.0) | -2.4px (-0.0375em) | 40px | Serrif (serif) 16/22.4px, 300 |
| Raycast | Inter | 64px / 600 | 64px (1.0) | -1.28px (-0.02em) | 36px | 18px, +0.2px |
| Superhuman | Super Sans VF | 64px / 440 | 61.4px (0.96) | normal | 32px | 14/21px, 360 |
| Microsoft 365 | Segoe UI Variable Display | 62px / 500 | 72px (1.16) | -1.55px (-0.025em) | not measured | n/a |
| Fastmail | Roca (serif) | 58.2px / 400 | 64.7px (1.11) | normal | 46.5px | Proxima Nova 16/24px |
| Google Workspace | Google Sans | 54px / 700 | 64px (1.19) | -0.5px | 36px | Google Sans Text 16/24px, grey |
| Proton Mail / Business | ProtonSerif | 48px / 400 | 54px (1.125) | -1.92px (-0.04em) | 36px | ProtonSans 16/26px (Mail), 16/24px (Business) |
| Stripe | sohne-var | 48px / 300 | 55.2px (1.15) | -0.96px (-0.02em) | 34px | H1 holds headline and subhead in two colours |
| Notion | Die Grotesk | 80px / 500 | 80px (1.0) | normal | 40px | 18/28px |
| Arc (farewell) | Exposure VAR (serif) | 76px / 600 | 86.6px | -4.33px (-0.057em) | 52px | ABC Oracle 20/28.4px, 55% white |
| HEY / HEY World | Really Sans Large | 83.2px / 900 | 91.5px (1.1) | normal | 44px | Moniker 27.2/38px |
| The Browser Company | EB Garamond italic | 28px / 400 | 33.6px | normal | 28px | same element |

What the numbers show:
- The best-crafted product sites converge on a 64px H1 with line-height about 1.0.
- Tracking ranges from -0.02em to -0.06em. Vercel, the only reference that uses Geist, uses -0.06em at 64px and keeps it at 48px on phone.
- The H1 shrinks to 36-40px on phone (about 0.6x).

---

## Per-site notes

### Linear — https://linear.app
- **Hero:**
  - Dark page. Left-aligned two-line H1: "The product development system for teams and agents".
  - One-line grey subhead: "Purpose-built for planning and building products. Designed for the AI era."
  - No hero buttons. The only CTAs are in the nav: "Log in" (text) and "Sign up" (pill). A small "New  Loops →" link sits at the right of the subhead row.
- **Product display:** a full-width, high-fidelity recreation of the real app directly under the hero: sidebar, issue "Faster app launch", activity feed, and an agent panel showing a PR diff. It is real UI, not illustration.
- **Narrative (H2s in order):**
  1. Logo row, with a mono caption "POWERING THE COMPANIES BUILDING THE FUTURE"
  2. "A new species of product tool…" (two-tone statement: white lead, grey continuation)
  3. Three line-art isometric figures labelled "FIG 0.1/0.2/0.3"
  4. "Intake and integrations"
  5. "Planning and monitoring"
  6. "AI and automations"
  7. "Build, review, and ship"
  8. "Changelog"
  9. Two customer quote cards
  10. "Built for the future. Available today."
- Each feature section uses the same layout: H2 on the left, paragraph and "Learn more →" on the right, a UI panel below, and a hairline-divided feature index row ("Features / Linear Agent + / Triage +").
- **Proof:**
  - A dated Changelog strip: four entries, e.g. "Bring your own key (BYOK)", NOV 12, 2026, with mono dates.
  - The product UI itself.
  - One stat line: "Linear powers over 50,000 product teams."
- **CTA:** the final band has "Get started" (light pill) and "Contact sales" (dark pill). "Log in" stays in the nav at all times.
- **Type:** see the table. Body is small (15px) and grey. Mono is used for captions and dates.
- **Rhythm:** very large vertical gaps (roughly 200px+ between sections), and hairline borders separate the feature index rows.
- **Motion:** the hero/phone content animates in (it did not render headless on phone).
- **Footer:** logo mark plus six columns (Product, Features, Company, Resources, Connect). The "Company" column includes "Method", "Quality" and "Brand". The bottom line has only "Privacy · Terms · Other Policies".
- **Meta:**
  - Title "Linear – The system for product development".
  - OG image generated dynamically (`/api/og/main?title=Linear`), 1200x630. twitter:card summary_large_image.
  - Canonical set. No JSON-LD.

### Superhuman — https://superhuman.com
- **Hero:**
  - Centred H1 "Superpowers, everywhere you work", subhead "Mail, Docs, and AI that works in every app and tab".
  - One CTA, "Get Superhuman", a dark button with an arrow chip.
  - A lavender announcement bar: "Looking for Superhuman Mail? Learn more".
- **Product display:**
  - Full-bleed photo of a person against the sky, with floating glass UI cards over it: a chat assistant, an inbox split ("Important 12 / Calendar 13 / Docs 8 / Other 19") and a doc editor.
  - Lower sections use cropped real UI on coloured panels (bento grid).
- **Narrative:**
  1. Logo grid ("Trusted by the most innovative organizations in the world")
  2. Superhuman Go: "Get help from agents right where you work", with a bento and tabs (Featured / Prep for meetings / Write and edit / Automate your emails / Build agents)
  3. Big pull quote
  4. Superhuman Mail: "Save 4+ hours every week on email and scheduling"
  5. Superhuman Docs: "Align your team with collaborative AI documents"
  6. "Designed for humans, built for enterprise"
  7. Closing band: "Make it your best workday yet"
- **Proof:** logos, one quote, and an outcome number ("Save 4+ hours every week").
- **CTA:**
  - Each product section has a filled button ("Try Go", "Get Mail", "Try Docs") plus a "Learn more >" text link. The enterprise section uses "Request a demo".
  - In the nav: "Contact sales" (text) and "Sign in" (outlined, dropdown).
- **Type:** 64px, weight 440, no negative tracking. Headings mix two weights/colours ("Align your team **with** collaborative AI documents").
- **Footer:** maroon background with a giant faded "SUPERHUMAN" wordmark. Columns: Products / Company / Legal / Connect. Legal includes "Customer Business Agreement" and "Your Privacy Choices".
- **Meta:**
  - Title "Superhuman: Docs, Mail, and AI That Work Everywhere".
  - The OG image is an animated GIF (900x472). No JSON-LD.

### HEY — https://www.hey.com (and https://www.hey.com/world/)
- **Hero:**
  - Above the H1: three five-star mini quotes ("Finally a privacy-respecting inbox").
  - H1 "We finally fixed your email + calendar!" in a 900-weight display face with a purple-to-pink gradient.
  - Second line: "Gmail, Outlook, and Apple got complacent and took their eye off the ball. Then along came HEY."
  - CTA "TRY HEY FREE FOR 30-DAYS", with "No obligation, no CC required." under it.
- **Product display:** real product screens, one per feature ("The Screener", "Imbox", "Paper Trail", "The Feed", Calendar), each as a large framed screenshot under a gradient headline. The hero has a "See how HEY works" video.
- **Narrative:**
  1. Hero
  2. "People *really* like HEY" (grid of attributed social posts)
  3. Five feature sections, each a named concept plus a screenshot
  4. "And there's so much more"
  5. A full signed letter from Jason Fried, CEO
  6. "HEY has a calendar now!" band
  7. Newsletter signup
  8. A cloud of about 40 pill links to deep pages ("No spy tracking", "Moving from Gmail", "Apple vs. HEY", "Our policies", "System status")
- **Proof:**
  - Named concepts with real screenshots.
  - The founder letter, which works as a manifesto and positions against Gmail/Outlook/Apple directly.
  - Named public posts.
- **CTA:** "SIGN IN" (grey pill) and "TRY HEY FREE" (blue pill) in a floating rounded nav. A sticky "TRY HEY FREE" pill also appears mid-page.
- **Type:** H1 83.2px / 900. Body 27–32px. This is a deliberately loud, opinionated voice.
- **Footer:** "HEY™ is designed, built, and backed by 37signals™", plus copyright.
- **HEY World:** H1 "Email the web", subhead "Now blogging is as easy as emailing world@hey.com.", and a gradient world-map illustration.
- **Meta:** OG 2400x1260, summary_large_image, canonical set, no JSON-LD.

### Proton Mail — https://proton.me/mail
- **Hero:**
  - Centred serif H1 "Secure email that protects your privacy". Subhead: "Keep your conversations private with Proton Mail, an encrypted email service based in Switzerland."
  - CTAs: "Create a free account" (filled) and "Get Mail for Business >" (text link).
  - Proof row: "Trusted by over 100 million users and organizations", "4.5+ app rating", TechCrunch/Forbes/PCMag "Recommended by the experts".
- **Product display:**
  - A hand holding a phone with the inbox. The open email shows ciphertext over a flight confirmation, with floating chips "No trackers found" and "Phishing and spam blocked".
  - Mixed photo and UI illustration throughout.
- **Narrative:**
  1. "What makes encrypted email better?"
  2. "Because what's in your email is your business". This section names Gmail and Outlook as able to "technically scan your inbox".
  3. "No more trackers in your inbox" ("We protected you from 7 trackers")
  4. "Import your messages, calendars, and contacts in one click": three numbered steps, Step 1 "Choose your provider", Step 2 "Log in to your old account", Step 3 "Say hello to privacy"
  5. Four principle columns ("Ad free, always free", "Highest standards of privacy", "Switch to Proton Mail in one click", "Open source and independently audited")
  6. Pricing
  7. Celebrity/press collage
  8. Features carousel
  9. "Keep your communications private"
  10. Product icon row
  11. "An easy alternative" (to "Big Tech services and their surveillance business models")
  12. "Secure your business" card
  13. FAQ
- **Proof:** "open source and independently audited", user count, app ratings, press, migration steps.
- **CTA:** nav has "Get Proton Mail" (filled) and "Sign in" (text, far right). There are repeated purple filled buttons with verb-first labels ("Get your encrypted email", "Block email trackers", "Switch to Proton Mail", "Take back control").
- **Type:** 48px serif / 400, -0.04em. Purple ink colour (rgb 55,37,128).
- **Footer:**
  - Wide link map: Products (2 cols), Privacy, Company, Connect.
  - Row: System status / Report abuse / Report a problem / Report a security issue / Request a feature.
  - Legal row: Privacy Policy / Terms & conditions / Transparency report.
  - The company address is printed.
- **Meta:** OG 1200x630. JSON-LD WebPage, Corporation, WebSite, SoftwareApplication, FAQPage (the richest set here). No twitter:card.

### Proton Business — https://proton.me/business
- **Hero:**
  - Dark navy. H1 "Full business protection. One encrypted suite.", subhead "Proton Workspace empowers your team to collaborate efficiently without ever putting your company's data at risk."
  - CTAs: "View plans" (cyan filled) and "Contact us" (outlined). Nav: "Get started" / "Contact sales".
- **Product display:**
  - The hero shows a grid of outlined app tiles (Email, VPN, Cloud storage, Lumo AI, Password manager, Docs, Sheets, Calendar, Meet) that fade out at the edges.
  - Then six dark cards, each with real UI on a device.
- **Narrative:**
  1. Logo bar "Trusted by leading organizations"
  2. "A privacy-first collaborative workspace"
  3. Product cards
  4. **Comparison table "Team collaboration tools you can trust"**: Proton Workspace vs Google vs Microsoft 365. Rows: End-to-end encrypted by default, Fully open-source, Outside of US-jurisdiction, Ad-free business model, Not controlled by investors, VPN, Password manager. Proton gets ticks, the others crosses.
  5. Pricing ("Where productivity meets privacy")
  6. "Secure your business, end-to-end": four cards, including "Simplify regulatory compliance": ISO 27001, SOC 2 Type II, HIPAA, CCPA, GDPR
  7. "Easy to set up, simple to manage": "Switch with confidence" (Easy Switch from Google Workspace / Microsoft 365), "Get started instantly", "Manage teams effortlessly" with a real "Users and addresses" admin table showing ACTIVE / DISABLED badges
  8. "How businesses use Proton Workspace" (six industries)
  9. Stats ("30k+ … 10k+ … 15k+ … 20+ EU Government Organizations … +100 million Accounts")
  10. Two quotes
  11. CTA band
  12. FAQ
- **Proof:** the certifications list, the comparison table, the admin UI, migration from Google/Microsoft.
- **Footer:** same structure as Mail, titled "Proton For Business".
- **Meta:** OG 1200x630. JSON-LD WebPage, Corporation, WebSite, FAQPage.

### Fastmail — https://www.fastmail.com
- **Hero:**
  - Navy. Serif H1 "Email and calendar / made better" (second line in light blue). Subhead "Fast, private email hosting for you or your business."
  - CTAs: "Try free for 30 days" (blue filled) and "For business" (outlined, same width). Under them: "No obligation, no credit card required."
  - A banner above the hero: "Choose your primary data residency: EU or USA. Learn more".
- **Product display:**
  - A real, dense, full web-app screenshot (mail + calendar side panel).
  - A segmented switcher above it: Mail / Contacts / Calendar, plus a theme toggle (sun icon) that swaps the screenshot.
  - A "Why Fastmail?" video pill sits over the screenshot. Decorative confetti shapes.
- **Narrative:**
  1. Three five-star quotes
  2. "Better for staying on top of it all" (sticky scroll: "Boost your productivity", "Protect your privacy", "Get organized", "Stay focused" as bullet lists with bold keywords)
  3. "Better isn't easy to describe, but you know it when you see it" (three named quotes)
  4. "Better for your peace of mind": four cards, "Private", "Secure", "Personal support", "No lock-in"
  5. "Better for everyone": open standards and JMAP. "We won't let email become just another closed messaging service owned by big tech."
  6. "Featured in" press row
  7. Closing band: "Your inbox, anywhere — even offline", "Easily migrate your mail, calendars, and contacts."
- **Proof:**
  - JMAP / open-source contributions.
  - "over 20 years" in service.
  - "No lock-in" ("it's your data, not ours").
  - 24/7 support.
- **CTA:** "Log in" (text) and "Try for free" (outlined) in the nav.
- **Footer:**
  - Has a "How to" column: Move from Gmail / Outlook / Yahoo / Proton / HEY, Get email for your domain, Stop spam, Achieve inbox zero.
  - A "Security" link sits in the Product column.
  - Bottom row: System status, Terms, Privacy, app store badges.
- **Meta:** OG 1200x630, summary_large_image, canonical set, no JSON-LD.

### Notion — https://www.notion.com
- **Hero:**
  - Announcement bar ("New  Introducing Notion Notetaker  Learn more →").
  - Centred H1 "A shared brain for your team and agents.", subhead "Notion turns your team's knowledge into the context your AI is missing."
  - CTAs: "Get Notion free" (black pill) and "Request a demo" (grey pill).
  - Nav right: Pricing, Request a demo, account icon, "Try Notion".
- **Product display:** the real app window over a painted/photographic backdrop, animated (a ChatGPT window moves over a Notion doc, macOS dock below). Lower sections use animated diagrams (integration logos orbiting a card; "Company OS" wiring).
- **Narrative:** short page (4,820px).
  1. "Notion knows what your agents don't."
  2. "All your context, in one place."
  3. "The smartest teams already work this way." (customer workspace carousel: OpenAI, A24, Figma, Ramp, Cursor)
  4. "Join the new way of working."
- **Proof:** real customer workspaces, in-product. One quantified claim: "spending up to 91% fewer tokens".
- **Motion:** animated illustrations each have a visible pause button (bottom right). That is a good accessibility pattern.
- **Footer:**
  - Logo plus a McLuhan quote.
  - Columns: Product, Resources, Company (includes Security, Status, Terms & privacy, Your privacy rights) and "Notion for".
  - Language selector and "Cookie settings".
- **Meta:** OG 2400x1260. JSON-LD Organization, WebSite, SoftwareApplication. lang en-us.

### Attio — https://attio.com
- **Hero:**
  - Black announcement bar, then a pill link above the H1 ("GTM lessons from Elena Verna and more >").
  - H1 "Welcome to agentic revenue.", subhead (grey, 2 lines) "Attio is the platform that builds pipeline, advances deals, and grows accounts around the clock."
  - CTAs: "Talk to sales" (outlined) and "Start for free" (dark). The order puts the primary on the right.
- **Product display:** a macOS-framed app window right under the hero ("Good morning, Alex", AI prompt box, meetings). Every section after it is real UI: tables with ICP scores, email drafts, workflow node graph, kanban pipeline, a SQL tool-call trace, charts.
- **Narrative:**
  1. Logo grid
  2. "The intelligent system that never sleeps…" with a left vertical tab list (Build pipeline / Convert leads / Run sales motions / Forecast revenue / Retain and expand) driving a long UI story
  3. "Live from day one…"
  4. Dark section: "Universal Context™", "All of the signals, none of the noise.", "Your whole stack, connected.", "SDK. API. MCP. Build anything on Attio."
  5. Scale, customers, "New features every week", final CTA
- **Proof:** product depth (actual tables, code, SQL), API/MCP, a "New features every week" section.
- **Type:** two-tone statement headings (black lead + grey continuation), the same device Linear and Stripe use. Small coloured label pills ("Platform", "Self-building", "Signals", "Connectivity").
- **Rhythm:** a hairline grid frame runs down the page (visible vertical rules at the content edges).
- **Meta:** OG 1200x630. JSON-LD Organization, WebSite, SoftwareApplication. **No canonical tag.**

### Stripe — https://stripe.com
- **Hero:**
  - Above the H1, a live counter: "Global GDP running on Stripe: 1.75967068%".
  - The H1 is one element, two colours: "Financial infrastructure to grow your revenue." (dark) followed by "Accept payments, handle business banking, and implement custom revenue models—from your first transaction to your billionth." (lighter). It is 48px, weight 300.
  - CTAs: "Get started >" and "Sign up with Google". Nav: "Sign in", "Contact sales".
  - A large gradient ribbon on the right.
- **Product display:**
  - Bento of real UI fragments: POS terminal, checkout, usage-billing meter, card issuing, connected-accounts table. Each tile has an expand icon.
  - Later: a dashboard on a gradient, an architecture diagram ("ERP / CRM / Subscriptions → SDK → stripe → PSP"), and code in a Vim-like editor.
- **Narrative:**
  1. Logos
  2. "Flexible solutions for every business model." (bento)
  3. Sessions event banner
  4. "The backbone of global commerce": numbers 135+ currencies, $1.9T volume in 2025, 99.999% historical uptime, 200M+ subscriptions
  5. "Powering businesses of all sizes." (enterprise, startups, platforms, with case studies)
  6. "Reliable, extensible infrastructure for every stack." ("View developer docs", "View Stripe's GitHub"); "Scale with confidence" (500M+ API requests per day, etc.); "Choose an integration path"
  7. "What's happening"
- **Proof:** precise operational numbers (uptime, request rates), GitHub, docs, architecture diagram.
- **Type:** 48px / 300 with -0.02em. Statement headings use the two-tone device throughout ("Flexible solutions for every business model. Grow your business with…").
- **Rhythm:** content sits inside a bordered column with visible vertical hairlines at the page edges.
- **Meta:** OG 2048x1024. JSON-LD WebSite, Organization.

### Intercom — https://www.intercom.com
- **Hero:**
  - "Over 2,000 five-star reviews on G2" above the H1. The H1 is three lines in a light grotesk, with the middle line darker: "A complete system for / AI and human / customer service".
  - Body copy is set in a **serif** (Serrif, 16px / 300).
  - CTAs: "Start free trial" (black) and "View demo" (outlined), with "14 day free trial. No credit card required." Nav: "Log in", "Contact sales", "View demo", "Start free trial", "Fin AI Agent →".
  - Small artful photos crop in from the left and right edges.
- **Product display:** real UI on textured photo backgrounds, with tabs "Intercom helpdesk / Fin AI Agent". Ink-drawing illustrations (butterfly, figures, kite) sit beside the section text.
- **Narrative:**
  1. "Two products, one seamless experience"
  2. Logo wall ("TRUSTED BY 30,000+ LEADING BRANDS")
  3. "Intercom is a fully-featured AI-powered helpdesk"
  4. "Fin is the highest-performing AI agent"
  5. "Together, they deliver better support experiences"
  6. Customer tab quote (Anthropic, with the metric highlighted in blue)
  7. "Works with the tools you already use"
  8. "Transparent pricing" ($19 per seat/mo + $0.99 per outcome)
  9. "Perfect customer experiences"
- **Details:**
  - Mono uppercase eyebrows with small coloured squares ("■ INTERCOM HELPDESK  ■ FIN AI AGENT").
  - Corner tick marks frame each section (a print/registration-mark motif).
- **Footer:** columns in mono-caps headings. "EVALUATE" includes "Safety & security" and "ROI calculator". Bottom: Terms / Privacy / Security / Your Privacy Choices.
- **Meta:** OG 2400x1260. The most JSON-LD of any site here: WebSite, Organization, WebPage, Product+SoftwareApplication x3, ItemList, BreadcrumbList.

### The Browser Company — https://www.thebrowser.company and Arc — https://arc.net
- **thebrowser.company:**
  - One screen, beige paper background (similar to our #FAF9F6 direction).
  - Centred seal logo, one italic EB Garamond sentence "We're building better ways to use the internet with Dia and Arc.", dotted-underlined product names.
  - Mono uppercase links (DIA BROWSER, ARC BROWSER, COMPANY VALUES, JOBS, NEWSLETTER).
  - A "THEME" toggle in the top-left corner, and a mono "COPYRIGHT 2025" bottom right.
  - Shows how far restraint can go. OG image URL is broken (relative `?auto=format…`).
- **arc.net (farewell page):**
  - H1 "A farewell to Arc" (76px serif, -0.057em), then "Arc is shutting down in 20 days".
  - Sections: "Timeline" (dated steps, Oct 22 to Dec 22), "Bring your Arc setup to Dia" (tabbed: Spaces / Themes / Folders / Sidebar / Pinned Tabs / Air Traffic Control, each with a real UI card), "Questions" (accordion).
  - A sticky bar "Import your Arc setup to Dia" with "Download Dia".
  - Useful as a reference for **migration communication**: dated timeline, what moves over, FAQ.

### Vercel — https://vercel.com
- **Hero:**
  - Light grey page. Left-aligned H1 "Agentic Infrastructure" (Geist, 64px / 400, -0.06em), with the black triangle mark in the centre and three short lines on the right ("For coding agents / To ship apps and agents / Automated by agents").
  - CTAs: "Deploy now" (black pill) and "Talk to sales" (white pill). Nav: "Get a Demo", "Log In", "Sign Up".
- **Product display:**
  - Each section pairs a big H2 with a real customer's product UI (a Notion AI chat, a Zapier page) and a stat line set in two tones: "**Notion powers millions** of agent conversations daily on Vercel." / "**Mintlify powers documentation for over 20,000** companies on Vercel."
  - Under each stat sits a small "Features" list.
- **Narrative:**
  1. Logo row
  2. "Build agents on infrastructure that thinks like them"
  3. "Ship apps that scale from zero to millions instantly"
  4. "Host platforms that serve every customer"
  5. Product cards (Backends, Sandbox…)
  6. "Built by you, or your agents" ("Deploy now", plus "Onboard your agent" with a copy-to-clipboard icon)
- **Footer:**
  - Twelve columns of plain links, including "Legal & Trust": Privacy Policy, Terms, Cookie Policy, DPA, Acceptable Use Policy, Trust Center, Status.
  - **A live "● ALL SYSTEMS NORMAL." status line in mono blue** and a system/light/dark theme switcher.
- **Meta:** OG 2400x1350. JSON-LD Organization, Service, SoftwareApplication.

### Raycast — https://www.raycast.com
- **Hero:**
  - Black background. Floating rounded nav (Store, Pro, AI, iOS, Windows, Teams, Enterprise, Blog, Pricing / "Log in" / "Download").
  - Centred H1 "Your shortcut to everything." (64px / 600), two-line subhead "A collection of powerful productivity tools all within an extendable launcher. Fast, ergonomic and reliable."
  - Lower down: "Download for Mac", with mono small print "macOS Tahoe and Apple Silicon required" and "Install via Homebrew | Download V1".
  - The 3D hero visual did not render headless.
- **Narrative:**
  1. "It's not about saving time."
  2. "There's an extension for that." (extension cards: Linear, Google Translate, Spotify)
  3. "Meet your new virtual assistant" (AI Chat, Quick AI, AI Extensions, all real UI)
  4. "Built for professionals like you." (named people with a "Favorite Feature" / "Top Extension" spec sheet)
  5. "Don't repeat yourself."
  6. Developer section ("Built-in UI", "Batteries included", "Publish to the Store")
  7. "Take the short way."
- **Proof:** spec-like detail in mono (system requirements, Homebrew), "Reliable. 99.8% crash-free rate" on a keyboard key tile, and a public extension store.
- **Details:** mono "FIG_05" figure labels on a hairline grid, the same device as Linear's "FIG 0.1".
- **Meta:** OG 1200x630, but **og:description differs from meta description**. JSON-LD Organization, WebSite.

### Google Workspace — https://workspace.google.com/intl/en/business/
See the positioning section below.
- **Hero:**
  - App icon row (Gmail, Calendar, Drive, Docs, Meet, Gemini).
  - H1 "Grow and run your business more efficiently" (54px / 700). Subhead: "Google Workspace smoothly integrates the business solutions your team needs in one place. And now with premium AI included in Workspace plans, you can boost your organization's productivity and creativity with the power of generative AI."
  - One CTA, "Get started". Nav: "Admin console" (text), "Contact sales", "Get started".
  - A chat bubble pops up bottom right ("Hi there 👋 What brings you to Google Workspace today?").
- **Product display:** stock-photo people (a flower shop) with UI chips laid over them (chat, Gemini panel, email "To Ruth@cymbal.com").
- **Narrative:**
  1. "Flexible, helpful business collaboration solutions…" (accordion)
  2. "Get even more from the apps you know and love" (18 app icons)
  3. "Top features for streamlining your business"
  4. Security block
  5. Pricing ("Find the right plan for your business. Try it free for 14 days.")
  6. "Solutions for business of all sizes"
  7. "Move to Google Workspace"
  8. Customer quote
  9. "Learn more about the future of work" (including a "Google Workspace vs. Microsoft 365" download)
  10. FAQ
  11. "Show the world how it's done."
  12. Newsletter form
- **Footer:** large link map (Included applications, Security and management, Pricing, Add-ons, Workspace Migration, Resources, Learning and support, More from Google).
- **Meta:**
  - Title "Business Streamlining & Collaboration Solutions | Google Workspace".
  - **No og:description.** Canonical points to `/business/`. JSON-LD FAQPage only.

### Microsoft 365 Business — https://www.microsoft.com/en-us/microsoft-365/business
See the positioning section below.
- **Hero:**
  - Pale blue gradient. H1 "Grow your business with Microsoft 365" (62px / 500), subhead "Elevate your work with intelligent apps that help you look professional, stay organized, and scale."
  - CTAs: "Compare plans and pricing" (dark) and "Try Copilot for free" (outlined).
  - Nav: "Contact Sales", "Try for free", "Admin center" (outlined), "Sign in" with an avatar.
  - A video of a small warehouse business with a play button. A floating "Ask Microsoft" chat.
- **Narrative:**
  1. Sticky sub-nav (Overview / Pricing / Features / Resources / Get started, with both CTAs repeated)
  2. "Do more of what you love with Microsoft 365" (persona accordion: Real estate agent, Fitness instructor, Veterinarian, Café owner, Freelance designer)
  3. Pricing (three plans)
  4. "Find out which Microsoft 365 Business plan is right for you" ("Help me choose" quiz)
  5. "Work smarter with Copilot Chat"
  6. Features grid
  7. "Get seamless integration with your favorite apps"
  8. Articles
  9. Resources
  10. "Get started with Microsoft 365"
  11. FAQ
  12. Footnotes
- **Footnotes:** "Some AI experiences require usage-based billing and may result in charges based on usage, beyond your license fees."
- **Meta:**
  - Title "Microsoft 365 for Work: Business Productivity Apps".
  - **No og:image**, twitter:card "summary". No JSON-LD.

---

## Cross-cutting findings

### Hero patterns

| Pattern | Sites | Notes |
|---|---|---|
| Left-aligned H1, product UI directly below, no hero buttons | Linear | CTAs only in the nav; the product does the selling |
| Left-aligned H1 + mark + three-line side list | Vercel | Asymmetric three-column hero, very sparse |
| Centred H1 + 1–2 line subhead + 2 buttons + framed app window | Notion, Attio, Fastmail, Intercom | The most common serious-SaaS pattern |
| Centred H1 + one button + photo with floating UI | Superhuman, Google Workspace, Microsoft 365 | Lifestyle-led; reads as corporate (GW, M365) |
| Two-tone single-paragraph H1 | Stripe (also Linear/Attio/Stripe H2s) | Lead sentence dark, continuation grey |
| Loud manifesto headline naming competitors | HEY | "Gmail, Outlook, and Apple got complacent…" |
| Proof row under hero | Proton Mail (user count, ratings, press), Intercom (G2 reviews), HEY (star quotes), Fastmail (star quotes) | All rely on third-party proof we do not have |
| Pure typography, no product | The Browser Company, Raycast (3D aside) | Works only with brand recognition |

### How the product is shown

| Approach | Sites |
|---|---|
| High-fidelity real UI, full width, under the hero | Linear, Attio, Fastmail, Notion |
| Real UI fragments in a bento grid | Stripe, Superhuman, Linear (sections), Proton Business |
| Real screenshots, one per named feature | HEY, Arc/Dia |
| UI chips over stock photography | Google Workspace, Superhuman (hero), Proton Mail |
| Device in hand / phone mockup | Proton Mail, Proton Business |
| Customer product as proof (their UI hosted on you) | Vercel, Notion (customer workspaces) |
| Diagrams / line art | Linear (FIG isometrics), Stripe (architecture), Attio (workflow graph), Notion (integration wiring) |
| Video / photo only | Microsoft 365 |
| Switchable UI (tabs swap the screenshot, plus a theme toggle) | Fastmail (Mail/Contacts/Calendar + light/dark), Arc (Spaces/Themes/…), Superhuman (tabs) |

### CTA labels

| Site | Primary | Secondary | Sign-in placement |
|---|---|---|---|
| Linear | Sign up (nav) / Get started (final) | Contact sales | Nav, text "Log in" left of the pill |
| Vercel | Deploy now | Talk to sales | Nav "Log In" (outlined) between "Get a Demo" and "Sign Up" |
| Notion | Get Notion free | Request a demo | Account icon in nav |
| Attio | Start for free | Talk to sales | Nav "Sign in" (outlined) |
| Stripe | Get started | Sign up with Google | Nav "Sign in" |
| Intercom | Start free trial | View demo | Nav "Log in" text |
| Superhuman | Get Superhuman | Learn more (text) | Nav "Sign in" (outlined, dropdown) |
| HEY | Try HEY free for 30-days | — | Nav "SIGN IN" (grey pill) |
| Fastmail | Try free for 30 days | For business | Nav "Log in" text |
| Proton Mail | Create a free account | Get Mail for Business > | Nav, far right, text "Sign in" |
| Proton Business | View plans | Contact us | Nav "Contact sales" |
| Raycast | Download for Mac | Install via Homebrew | Nav "Log in" text |
| Google Workspace | Get started | Contact sales | Nav "Admin console" (no "Sign in" label seen in the header) |
| Microsoft 365 | Compare plans and pricing | Try Copilot for free | Nav "Admin center" + "Sign in" |

Patterns:
- Pairs are verb-first and 2–4 words.
- The secondary is nearly always a human route (sales/demo).
- Admin-product competitors (Google, Microsoft) put an admin console link in the header.
- Several add risk-reversal microcopy under the primary ("No obligation, no credit card required." — Fastmail, HEY, Intercom).

### Type scale (from the measurements)

- **H1:** 64px is the modal size (Linear, Vercel, Attio, Intercom, Raycast, Superhuman). The spread runs from 48px (Stripe/Proton, both lighter weights) to 80px+ (Notion, HEY).
- **H1 line height:** 0.95–1.0 on the most refined sites. The corporate sites use 1.16–1.19 (Microsoft, Google).
- **Tracking:** -0.02em (Linear, Attio, Raycast, Stripe), -0.0375em (Intercom), -0.04em (Proton serif), -0.06em (Vercel/Geist). Google and Microsoft use almost none.
- **Weight:** the refined set sits at 400–600 (Vercel 400, Intercom 400, Linear 510, Notion 500, Attio/Raycast 600). Google uses 700 and HEY 900.
- **Phone H1:** 32–48px. Vercel keeps the same -0.06em tracking on phone at 48px.
- **Body:** 15–18px for the lead/subhead, usually in a muted grey (Linear #8A8F98, Attio grey, Google rgb 95,99,104). Vercel's section stat lines are 24/32px.
- **Mono as a secondary voice:** Linear (captions, changelog dates), Raycast (system requirements, FIG labels), Intercom (eyebrows, footer headings), Vercel (status line), Browser Company (all nav).

### Footer patterns

- Multi-column link maps are universal. The serious ones include trust links in the footer itself:
  - Vercel: DPA, Trust Center, Status, Acceptable Use.
  - Proton: Report a security issue, Transparency report, System status.
  - Fastmail: System status, Security.
  - Notion: Security, Status.
- A live status indicator appears in the footer: Vercel "● ALL SYSTEMS NORMAL."
- Theme switcher in the footer or corner: Vercel (system/light/dark), The Browser Company ("THEME").
- Migration links in the footer: Fastmail ("Move from Gmail / Outlook / Yahoo / Proton / HEY"), Google ("Workspace Migration" column).
- Linear's footer is the most minimal at the legal level: "Privacy · Terms · Other Policies".
- The company address is printed in the footer (Proton). We should not show a location, so skip it.

### SEO / meta findings

- **Titles:** "Brand – category claim" (Linear, Superhuman, Attio, Stripe, Intercom, Raycast) or "Claim | Brand" (Notion, Fastmail, Google). 45–75 characters.
- **OG images:** 1200x630 (Linear, Proton, Fastmail, Attio, Raycast, Google) or 2x at 2400x1260 (HEY, Notion, Intercom). Vercel is 2400x1350, Stripe 2048x1024. Linear generates its OG image from an API route.
- **twitter:card:** summary_large_image almost everywhere. Missing on Proton. "summary" on Microsoft.
- **JSON-LD:**
  - Richest: Intercom, Proton (incl. FAQPage), Vercel, Notion, Attio (Organization + WebSite + SoftwareApplication).
  - None: Linear, Superhuman, HEY, Fastmail, Microsoft.
- **Errors seen:** Attio has no canonical. Google has no og:description. Microsoft has no og:image. The Browser Company's og:image URL is broken. Raycast's og:description differs from its meta description.

---

## How Google Workspace and Microsoft 365 position themselves

### Google Workspace — https://workspace.google.com/intl/en/business/ (canonical https://workspace.google.com/business/)
- **Lead claim:** efficiency + integration + AI. "Grow and run your business more efficiently"; "smoothly integrates the business solutions your team needs in one place"; "premium AI included in Workspace plans".
- **AI is first-class:**
  - Gemini appears in the hero, the feature list ("Unlock generative AI features"), and every plan.
  - Starter includes "Chat with AI in Gemini, your company data is not used to train models".
- **Security claims (quotable from the security block):**
  - "designed to support stringent privacy and security standards based on industry best practices"
  - "A cloud-first, browser-based approach that is constantly updated – no need for local devices, native apps, or email attachments"
  - "Built in controls, encryption, and verification with a Zero Trust approach that enables employees to work from anywhere and eliminates the need for VPNs"
  - "Operating on a global scale to protect your organization's information from phishing, malware, ransomware, and supply chain attacks – no add-ons required"
  - "Making everyone safer with secure endpoints (company-provided or BYOD) that don't require patching and strong account takeover protections"
- **Pricing shown on the page** (annual toggle on, "Save 16% with one-year commitment"; "All prices $USD"):
  - Starter $7, Standard $14, Plus $22 per user/month.
  - Enterprise: "Contact sales for pricing".
- **Plan limits and tiering (quotable):**
  - "Business Starter, Business Standard, and Business Plus plans can be purchased for a maximum of 300 users."
  - Storage: Starter "30 GB pooled storage per user", Standard "2 TB", Plus "5 TB".
  - Security/admin features are gated by tier:
    - Starter: "Security and management controls".
    - Plus: "Vault to retain, archive, and search data", "Secure LDAP", "Advanced endpoint management", "+ eDiscovery".
    - Enterprise: "Data Loss Prevention (DLP)", "Context-Aware Access (CAA)", "Enterprise data regions", "S/MIME encryption", "Cloud Identity Premium".
- **Migration:** the "Move to Google Workspace" section offers "Migration Resources". The Standard tier lists "Google Workspace Migrate tool for data migration".
- **Competitive framing:** a "Google Workspace vs. Microsoft 365" download sits in the resources row.
- **Tone:** stock-photo small-business people, Google brand colours, a chatbot popup, a newsletter form.

### Microsoft 365 Business — https://www.microsoft.com/en-us/microsoft-365/business
- **Lead claim:** growth + "intelligent apps" + professionalism. "Grow your business with Microsoft 365"; "Elevate your work with intelligent apps that help you look professional, stay organized, and scale."
- **Copilot is the main upsell:**
  - The secondary hero CTA is "Try Copilot for free".
  - Two of the three plans are named "with Copilot".
  - A "Work smarter with Copilot Chat" section.
- **Pricing shown on the page** (with Teams, "user/month, paid yearly", "Annual subscription—auto renews"):
  - Business Basic $7.00.
  - Business Standard with Copilot $23.50.
  - Business Premium with Copilot $32.00.
  - A "With Teams / Without Teams" toggle.
- **Quotable plan lines:**
  - Basic: "Core identity and access management for up to 300 users", "Custom business email (you@yourbusiness.com)", "1 TB of cloud storage per user", "Web and mobile versions of Word, Excel, PowerPoint, and Outlook".
  - Premium: "Policy-based identity and access management for up to 300 users"; "Advanced device management, threat protection against phishing and cyber attacks, and information protection".
- **Billing caveat (footnote 1):** "Some AI experiences require usage-based billing and may result in charges based on usage, beyond your license fees." Paid subscriptions have "a 7-day cancellation window to receive a prorated refund".
- **Trial (footnote 2):** "After your one-month free trial ends, your subscription will automatically convert to a paid subscription… A credit card is required to sign up."
- **Feature grid claims:** "Secure cloud storage", "Email protection" ("help to protect it from threats like phishing, spam, and malware"), "Security updates" ("monthly updates and never goes out of support").
- **Tone:** persona accordion (real estate agent, café owner…), a video, articles, a quiz ("Help me choose"), a floating "Ask Microsoft" assistant.

### What this means for our positioning (from the observations above, not new claims)
- Both lead with growth/efficiency + AI, use stock or lifestyle imagery, and show pricing on the home page. Neither shows its admin console UI on these pages; both only link to it from the header.
- Both gate stronger security/admin controls (DLP, context-aware access, device management, eDiscovery/Vault, S/MIME) behind higher tiers. Both cap the core business tiers at 300 users.
- Proton Business attacks the same two with a tick/cross table and a migration story ("Switch with confidence" from Google Workspace / Microsoft 365). It is the clearest precedent for positioning against them. Its rows lean on jurisdiction, which we must not use.

---

## What we take / what we avoid

1. **H1 at 64px, Geist, weight 400–500, line-height 1.0, tracking about -0.04em to -0.05em, two lines max (Vercel, Linear).** Vercel runs Geist at -0.06em, which is tight for a two-line sentence. Linear's -0.022em is the other bound. Phone: 40px, same tracking (Vercel keeps its tracking at 48px).
2. **One-sentence subhead, 18px, muted ink, max about 60 characters per line (Linear, Notion, Attio).** Linear's subhead is one line at 15px. Notion's is one line at 18/28. Ours should not run to two paragraphs the way Google's does.
3. **Show the real product right under the hero, full width, at real density (Linear, Attio, Fastmail).** The admin console is our differentiator: Google and Microsoft only link to theirs. Show the actual mail UI and an admin screen (users, domains, DNS status), the way Proton Business shows its "Users and addresses" table with status badges.
4. **Switchable hero product view: Mail / Calendar / Contacts / Admin tabs plus a light/dark toggle (Fastmail).** Fastmail swaps the screenshot with a segmented control and a theme button. It proves light+dark without a separate section.
5. **Two-tone statement headings: ink lead sentence, grey continuation (Linear, Stripe, Attio, Vercel stat lines).** It gives editorial rhythm with no gradients or shadows, and fits our flat rule.
6. **Mono as a second voice for captions, figure labels, dates and specs (Linear "FIG 0.1", Raycast "FIG_05", Intercom eyebrows, Vercel status).** Use Geist Mono for section eyebrows, DNS/record snippets and spec lines (e.g. "SPF · DKIM · DMARC · MTA-STS").
7. **Proof without fake social proof: a dated changelog strip (Linear).** Four entries with mono dates is honest, verifiable proof of momentum. We can ship it from day one.
8. **Proof without fake social proof: trust links and a live status line in the footer (Vercel "ALL SYSTEMS NORMAL.", Proton "Report a security issue / Transparency report").** Link Security, DPA, Status and Responsible disclosure from the footer. Show live status only once a real status page exists.
9. **A comparison table against Google Workspace and Microsoft 365, using only facts we can cite (Proton Business).** Do not copy Proton's jurisdiction rows. Compare on things their public pages state, e.g. security controls gated to higher tiers, 300-user caps on core plans, and usage-based AI charges (Microsoft footnote 1). Link each cell to the source URL.
10. **Migration as a first-class section, done as numbered steps (Proton Mail "Step 1 / 2 / 3"; Arc's dated timeline).** "Move from Google Workspace / Microsoft 365" also belongs in the footer (Fastmail's "How to" column).
11. **CTA pair: verb-first primary plus a human secondary, with risk-reversal microcopy (Attio "Start for free / Talk to sales"; Fastmail and Intercom "No credit card required.").** Since we show no pricing, the primary should be something like "Start free" or "Get early access". Put "Sign in" as a text link left of the primary in the nav (Linear, Intercom, Raycast). Also add an "Admin console" link, as Google and Microsoft do.
12. **Hairline structure instead of cards with shadows (Linear feature index rows, Attio and Stripe vertical edge rules, Raycast grid).** Use #DEDBD6 rules to frame sections. Intercom's corner tick marks are another flat option.
13. **Restraint on paper: The Browser Company.** A beige page, one italic serif sentence, mono uppercase links and a theme toggle prove the paper background can carry a page with almost nothing on it. Keep the deep blue #0007CB for the primary button and links only.
14. **Animated product views need a pause control (Notion).** Every looping illustration on Notion has a visible pause button. Match that and respect reduced motion. Avoid hero content that only appears after a JS animation: Linear's phone hero rendered blank in our headless capture, which also hurts crawlers and previews.
15. **Meta hygiene (Proton, Intercom, Vercel).** Set a canonical, og:description, a 1200x630 (or 2400x1260) OG image and summary_large_image. Use Organization + WebSite + SoftwareApplication JSON-LD, plus FAQPage if we have an FAQ. These are the errors we saw at Attio (no canonical), Google (no og:description), Microsoft (no og:image) and The Browser Company (broken og:image).

Avoid:
- Star-rating rows, logo walls, user counts and celebrity collages (HEY, Proton Mail, Intercom, Fastmail). We have none, and the rules forbid faking them.
- Gradient headline type and gradient backgrounds (HEY, Stripe ribbon, Superhuman sky, Microsoft background).
- Stock lifestyle photography with floating UI chips (Google Workspace, Microsoft 365, Superhuman hero). This is exactly what we position against.
- Location/residency messaging (Fastmail's "EU or USA" banner, Proton's "based in Switzerland", "Outside of US-jurisdiction").
- Chat popups and floating assistants in the hero (Google, Microsoft, Stripe "Chat now").
- Pricing sections, since we have no pricing yet. When pricing comes, note that both incumbents show theirs on the page.

---

## Part 2: How category-defining companies speak (2 Dec 2026)

### Method

- Same toolchain as Part 1: Playwright + installed Chrome, headless, 1440x900. Scripts in `/tmp/category_research/` (`shoot.mjs` for screenshots and measurements, `text.mjs` for page text).
- Screenshots in `research/category/`: `<name>_hero.png` (1440x900 after load + 3 s) and `<name>_full.png` (1440 wide, after a slow scroll in 500 px steps, capped at 12,000 px). Measurements and visible H2s: `research/category/meta.json`.
- All quotes below are copied from the live page text captured on 2 Dec 2026, unless a Wayback URL is given.
- Capture caveats: Vercel's full page is blank below the second section again (scroll-triggered). Stripe (15,077 px) and Ramp (13,794 px) are cut at 12,000 px. OpenAI and Stripe /about have no H1. The Superhuman early positioning comes from the Wayback Machine, not the live site.

### Measured hero type

| Page | Hero font | Size / weight | Line height | Tracking | Colour / background |
|---|---|---|---|---|---|
| Linear /method | Tiempos Headline (serif) | 128px / 400 | 128px (1.0) | normal | near-white on #08090A |
| Linear /about | Inter Variable | 64px / 510 | 64px | -1.408px (-0.022em) | near-white on #08090A |
| Figma | figmaSans | 72px / 400 | 72px (1.0) | -1.44px (-0.02em) | black on white |
| Vercel | GeistSans | 64px / 400 | 64px | -3.84px (-0.06em) | #171717 on #FAFAFA |
| Ramp | Lausanne | 64px / 400 | 64px | about 0 | near-black on white |
| Superhuman | Super Sans VF | 64px / 440 | 61.4px | normal | white on photo |
| Deel | Bagoss Condensed | 60px / 500 | 63px | -0.19px | white on purple panel |
| Notion /about (statement H2) | NotionInter | 54px / 700 | 56px | -1.875px (-0.035em) | ink on white |
| Mercury | Arcadia Display | 49.3px / 480 | 54.3px | normal | #EDEDF3 on landscape photo |
| Stripe | sohne-var | 48px / 300 | 55.2px | -0.96px (-0.02em) | two-tone, one element |
| Rippling | Basel | 48px / 500 | 52px | -0.72px (-0.015em) | white on aubergine |
| Anthropic | anthropicSerif | 40.8px / 400 | 51px (1.25) | -0.41px (-0.01em) | #141413 on #FAF9F5 (paper) |
| The Browser Company | EB Garamond italic | 28px / 400 | 33.6px | normal | 85% black on #EEEEE7 |
| Stripe /about (no H1; lead paragraph) | sohne-var | 19px / 300 | 28.5px | -0.01em | slate grey |
| OpenAI (no H1) | OpenAI Sans | prompt heading "What can I help with?", about 28px bold in the screenshot (not measured) | | | black on white |

What the numbers show:
- The confident sites don't get louder. Stripe's H1 is 48px at weight 300. Anthropic's is 41px serif. The Browser Company's is 28px.
- The only very large type (Linear /method, 128px serif) is on a manifesto page, not a product page.
- Serif means "point of view": Linear Method, Anthropic, The Browser Company and Notion's quote blocks. Sans means "product".

### Per company

#### Stripe — https://stripe.com, https://stripe.com/about
- **Category claim (hero, exact):** "Financial infrastructure to grow your revenue. Accept payments, handle business banking, and implement custom revenue models—from your first transaction to your billionth." The category noun is *infrastructure*, not "payments".
- **Mission / why now (/about, exact):** "Stripe is a technology company focused on improving the conditions for economic growth and prosperity." / "We build programmable financial infrastructure, rethinking from first principles how financial services should work, to make it easier and cheaper for any business to start and scale."
- **Scale:**
  - A live counter above the H1: "Global GDP running on Stripe: 1.75968135%".
  - A dark section, "The backbone of global commerce", with four big numbers.
  - "Reliable, extensible infrastructure for every stack." with API requests per day/second and "99.9999% uptime" for Black Friday–Cyber Monday 2025.
  - On /about: "They process trillions of dollars a year on Stripe, equivalent to around 1.7% of global GDP."
- **Self-referential commitment (/about):** "We make upgrades to our products every single day… We maintain some of the most reliable APIs on the internet."
- **Typography & motion:**
  - Light 300-weight two-tone H1 and an animated gradient ribbon.
  - /about is almost bare: a line drawing of classical architecture (an arch elevation) above five paragraphs of 19px text. No H1, no images of people, no logos.
- **Architecture storytelling:** "Choose an integration path" plus an integration diagram. Code sits in a dark editor section.
- **Inevitability devices:**
  - A live ticking number.
  - Calling itself "backbone" and "infrastructure".
  - "from your first transaction to your billionth" (the same product scales without limit).
  - An essay-style /about that cites an economist (Deirdre McCloskey).

#### Vercel — https://vercel.com
- **Category claim (hero, exact):** "Agentic Infrastructure". Side list: "For coding agents… / To ship apps and agents… / Automated by agents…".
- **Category history:** in April 2024 the same site said "Vercel is the Frontend Cloud. Build, scale, and secure a faster, personalized web." Page title then: "Build and deploy the best Web experiences with The Frontend Cloud" (https://web.archive.org/web/20240401025742/https://vercel.com/). Vercel names a category in two words, and it renamed that category once the market moved. The noun is the product.
- **Scale:** borrowed from customers, in two tones: "Notion powers millions of agent conversations daily on Vercel." / "Zapier serves over 100 million monthly website visits on Vercel."
- **Typography & motion:** GeistSans 64/400 at -0.06em, a single black triangle mark in the centre of the hero, very sparse. Sections fade in on scroll, which is why the headless capture is blank.
- **Inevitability devices:**
  - A two-word category noun as the H1, with no verb.
  - Product nouns listed like infrastructure parts ("Durable Orchestration", "Fluid Compute", "AI Model Gateway").

#### Linear — https://linear.app/about, https://linear.app/method
- **Category claim (/about H1, exact):** "Building tools for the next era of product development". Subhead: "AI is fundamentally changing how products get built. We are shaping what comes next." H2: "A new species of product tool".
- **Why now (/about, exact):** "Software development is at an inflection point. Artificial intelligence is fundamentally reshaping how products are built."
- **Manifesto (/method, exact):**
  - H1 "Practices for building", 128px Tiempos serif on black.
  - Lead: "There is a lost art of building true quality software. To bring back the right focus, here are the foundational ideas Linear is built on."
  - A numbered table of contents (1.1, 2.1…3.6), like a book.
  - Principles include "Purpose-built" ("Flexible software lets everyone invent their own workflows, which eventually creates chaos as teams scale"), "Say no to busy work", "Simple first, then powerful" and "Write a changelog".
- **Scale:** one factual sentence: "Founded in 2019, Linear has become the tool of choice for more than 50,000 companies…". The other proof is people:
  - A 3:18 founder video.
  - A full team roster (about 230 names).
  - "Backed by the best" (named investors, many of them CEOs of other category companies).
- **Closing line (exact):** "Built for the future. Available today."
- **Inevitability devices:**
  - A codified method that exists outside the product, which makes the product an implementation of a philosophy.
  - The "lost art" framing: the incumbent era got it wrong, and we restore quality.

#### Notion — https://www.notion.com/about
- **Category claim:** the H1 is just "About Notion". The statement is the 54px heading "A story of tools and the future of work".
- **Why now (exact, a first-person narrative essay with ink illustrations):**
  - "You probably have fifteen tabs open: one for email, one for Slack, one for Google Docs, and on, and on…"
  - "Google Docs made typewriters multiplayer. Dropbox brought file cabinets to the cloud. But conceptually, they evolved little beyond their Industrial Revolution ancestors."
  - "We duct-tape everything together with emails, copy/paste, and countless open tabs."
  - "We need early adopters like you to start a movement."
- **Structure:**
  - A history lesson: Industrial Revolution → 1950s computers → 1970s pioneers (Kay, Engelbart, Nelson) → "But things didn't turn out that way" → Notion.
  - It closes with quotes from Alan Kay ("The best way to predict the future is to invent it.") and Marshall McLuhan.
- **Scale:** none. Only "In the news".
- **Inevitability device:** places the product at the end of a historical arc and names incumbents by what they failed to change, not by attacking them. **This is the most directly reusable pattern for an email company.**

#### Figma — https://www.figma.com
- **Category claim (hero, exact):** "Build with the full-stack creative canvas". Title: "Figma: The collaborative canvas for design, code, and AI". The category noun is *canvas*.
- **Category history:** around 2020 it was "Figma: the collaborative interface design tool." and the hero read "Where teams design together" (https://web.archive.org/web/20200101035925/https://www.figma.com/). Like Vercel, Figma widened its noun as the company grew.
- **Scale:** one number, with its source: "95% of the Fortune 500 uses Figma. Based on data from March 2025."
- **Typography & motion:**
  - Product-as-hero: an interactive carousel of AI prompts ("Make an infinite canvas gallery", "Make my cursor reveal an image") that build real canvases.
  - Prev/pause/next controls ("SLIDE 3 OF 8").
  - Later sections are a collage of real work.
- **Inevitability device:** the H2 "One workspace for your entire product development process.", which claims the whole workflow.

#### Ramp — https://ramp.com
- **Category claim (hero, exact):** "Time is money. Save both." Subhead: "Cards, expenses, bill payments, and banking* – in the blink of AI." H2s: "One platform for all of finance." and "One platform for the agentic era."
- **Scale:**
  - Live tickers: "US CORPORATE PAYMENTS PROCESSED BY RAMP:" above the H1, and a strip "AGENTS AT WORK TODAY: / RECEIPTS PROCESSED: / ACCOUNTING FIELDS CODED: / … / TOTAL AI ACTIONS:" under the product shot.
  - Claims: "Join 85,000 of the world's most ambitious companies growing 3.2x faster…" and "85,000 teams and counting".
- **Problem device (exact):** a section "Systems that never spoke", with the line "This is what five separate systems to reimburse a flight looks like." It shows a scattered collage of disconnected app windows. **This is a strong, honest way to depict incumbent fragmentation.**
- **Other lines:** "Switch in days, not months"; "You had a bureaucracy. Now you have a business again."
- **Typography:** Lausanne 64/400, plain. A product mock sits directly under the hero, with a yellow accent CTA.

#### Rippling — https://www.rippling.com, https://www.rippling.com/company/about
- **Category claim (hero, exact):** "Manage your entire workforce on one system". H2: "The workforce OS with intelligence built in".
- **Architecture storytelling (exact):** "Unlike 'all-in-one' platforms that simply bundle tools, Rippling's products share a deep foundation of data, which empowers people—and AI—to work smarter." Sub-points: "Your business data with people at the center", "Shared permissions and access controls" ("Define rules once and have them enforced everywhere"). **This is a direct analogue for our identity / SSO / SCIM / audit layer.**
- **Mission (/about, exact):** "We free smart people to work on hard problems" / "Rippling eliminates the friction from running a business."
- **Founder's point of view (exact, Matt MacInnis):** "nobody's saying, 'Hey, if only someone would build one global system for all your Finance, HR, and IT.' But we know that that's what we should create".
- **Scale:** star ratings plus customer metrics (5x, 80%, 2–4 hrs). Uses heavy third-party proof.

#### Deel — https://www.deel.com, https://www.deel.com/about/
- **Category claim (hero, exact):** "Hire, manage, pay, & equip anyone, anywhere." H2: "The global people platform".
- **Origin story (/about, exact):** "After graduating from MIT in 2014, Co-Founders… noticed a trend among their friends: they couldn't get high-paying jobs they were highly qualified for due to visa issues and local labor laws in other countries."
- **Architecture claim:** "Built on in-house infrastructure, with single payroll engines, owned entities, and more."
- **Scale:** a number row (150+ countries, +40,000 customers, $20B+ payroll, 90+ NPS) and review scores. Most of the page is proof.
- **Note:** Deel's "anyone, anywhere" relies on location claims, which we must not use.

#### Mercury — https://mercury.com, https://mercury.com/about
- **Category claim (hero, exact):** "Radically different banking". Subhead: "Apply online in 10 minutes to experience banking unlike anything that's come before."
- **Design:** cinematic and calm: a full-bleed landscape photo (a desk alone in misty mountains), centred 49px text, and a dark page throughout.
- **Ambition line (exact):** "You're creating something to stand the test of time. So are we." It sits above the numbers (450K+, 1 in 3, $20B+, 4.9).
- **Closing line (exact):** "Banking – redesigned from the ground up."
- **Why now (/about, exact):** "Mercury was founded with the idea of making banking better for ambitious endeavors."
- **Honesty device:** a regulatory disclaimer directly under the hero CTA ("Mercury is a fintech company, not an FDIC-insured bank…") and a long footnotes block. Precision reads as seriousness.

#### Anthropic — https://www.anthropic.com, https://www.anthropic.com/company
- **Category claim (H1, exact):** "AI research and products that put safety at the frontier. AI will have a vast impact on the world. Anthropic is a public benefit corporation dedicated to securing its benefits and mitigating its risks."
  - The mission is the H1: three sentences, serif, 41px, two-tone (the first sentence bold).
- **Values (/company, exact, sample):** "Do the simple thing that works." ("We don't invent a spaceship if all we need is a bicycle."), "Ignite a race to the top on safety.", "Hold light and shade."
- **Scale:** none on the home page. The ambition comes from governance (Public Benefit Corporation, Long-Term Benefit Trust, named board) and published commitments ("Responsible Scaling Policy", "Claude's Constitution", "Core views on AI safety").
- **Typography & motion:** warm paper background #FAF9F5, a serif voice, one large painted image card for the newest model, dated announcement cards. Close to our paper direction.
- **Inevitability device:** **publishing the rules you hold yourself to (constitution, policy, commitments) as first-class navigation items ("Commitments" is in the top nav).**

#### OpenAI — https://openai.com, https://openai.com/about/
- **Category claim:** no H1. The hero *is the product*: "What can I help with?" over a live prompt box ("Message ChatGPT"), with rotating example prompts.
- **Mission (/about, exact):** "OpenAI is an AI research and deployment company. Our mission is to ensure that artificial general intelligence benefits all of humanity."
- **Scale:** none in words. The page is a newsroom of dated research and product posts.
- **Inevitability device:** the product is so central that the marketing page becomes an input field. This only works when the product is instantly usable without signup.

#### The Browser Company — https://thebrowser.company, https://thebrowser.company/values
- **Category claim (exact):** "We're building better ways to use the internet with Dia and Arc." One italic sentence on paper, nothing else.
- **Values document (exact):**
  - Titled "Notes on Roadtrips", "Version 01, June 2022".
  - Foreword: "Corporate values make me uncomfortable."
  - Values as numbered, long-form essay chapters ("1 SHOW UP WITH HEARTFELT INTENSITY.", "2 START WITH 'WHAT COULD BE?'"), with pull quotes such as "Just because something is, doesn't mean it has to be and certainly doesn't mean it's right."
- **Inevitability device:** a versioned, dated manifesto ("Version 01"). It signals that the company will be around long enough to revise it.

#### Superhuman — https://superhuman.com (and 2019 archive)
- **Early category claim (exact, 2019):** "THE FASTEST EMAIL EXPERIENCE EVER MADE", with "REQUEST ACCESS" / "GET EARLY ACCESS" as the only CTAs (https://web.archive.org/web/20190630220408/https://superhuman.com/).
  - The whole site was one superlative, a waitlist and a jobs link. Scarcity and a single measurable promise (speed) did the positioning.
- **Founder writing (exact, Rahul Vohra, First Round Review, 12 Nov 2018):** "Superhuman — a startup building the fastest email experience in the world." The PMF essay itself, with its "very disappointed" 40% benchmark, became the brand's most-cited artefact (https://review.firstround.com/how-superhuman-built-an-engine-to-find-product-market-fit/).
- **Today (hero, exact):** "Superpowers, everywhere you work" / "Mail, Docs, and AI that works in every app and tab". It moved from one sharp promise to a suite.
- **Lesson:** early on, one falsifiable superlative plus a waitlist read as more category-defining than the later suite page.

### Cross-cutting patterns

| Pattern | Who | How it signals "category" | Needs numbers we lack? |
|---|---|---|---|
| Category noun in the H1 (infrastructure / canvas / OS / platform / system) | Stripe, Vercel, Figma, Rippling, Deel, Linear | Names the shelf the product owns rather than a feature | No |
| Renaming the category as the market moves | Vercel (Frontend Cloud → Agentic Infrastructure), Figma (interface design tool → full-stack creative canvas) | The noun is a strategic choice, revised deliberately | No |
| Mission as H1 or as /about lead | Anthropic, Stripe /about, OpenAI /about, Rippling /about | States what the company is *for* before what it sells | No |
| Historical arc essay ("tools evolved little since…") | Notion /about | Product becomes the next step in history | No |
| Codified method / manifesto, numbered like a book | Linear /method, Browser Company values ("Version 01") | Philosophy outlives the product; dated + versioned = permanence | No |
| Published commitments in top nav | Anthropic ("Commitments") | Self-binding rules read as institutional | No |
| "Systems that never spoke" fragmentation visual | Ramp | Shows the incumbent mess without naming anyone | No |
| Shared foundation vs "bundle" architecture claim | Rippling, Deel ("Built on in-house infrastructure"), Stripe ("programmable") | Moat is structural, not a feature list | No |
| Live counters / tickers | Stripe (GDP %), Ramp (payments, agent actions) | Scale in motion | Yes |
| Big-number dark band | Stripe, Mercury, Deel | Scale at rest | Yes (but product numbers can work) |
| Restraint: light weight, small or serif H1, paper background | Stripe 48/300, Anthropic 41 serif on #FAF9F5, Browser Company 28 italic | Confidence = not shouting | No |
| Cinematic full-bleed image, dark page | Mercury, Superhuman | Mood of permanence ("stand the test of time") | No |
| Product as the hero (live prompt / interactive canvas) | OpenAI, Figma | The product is self-evidently the category | No |
| Precision and disclaimers in view | Mercury (FDIC line under CTA), Stripe (footnote marker in H1) | Regulated-grade seriousness | No |
| Founder video + full team roster + named backers | Linear /about | Real people as proof | Only real names |
| One falsifiable superlative + waitlist | Superhuman 2019 | Sharp promise + scarcity | No |

### Devices we can use honestly

1. **A category noun in the H1.** Pick one noun and own it (e.g. "the open workspace", "business email infrastructure", "the standards-based workspace"). It should be a noun, not a feature list (Vercel, Figma, Stripe).
2. **A mission line that says what the company is for, ahead of the product.**
   - Stripe /about and Anthropic both lead with purpose.
   - Ours can be about who owns business communication and how portable it is.
3. **A "why now" history essay on /about or /manifesto (Notion pattern).**
   - The arc: email was the first open network; workspaces then grew into closed suites; open standards (JMAP, IMAP, CalDAV, CardDAV) let us return to an open model.
   - First person, illustrated in ink, ending in a quote. Every historical claim must be citable.
4. **A numbered, versioned manifesto ("Dernby Principles, Version 01, Dec 2026").** Use Linear /method's 1.1–3.6 numbering and the Browser Company's version stamp. Principles must be things we actually do (standards-only, export anytime, no ads, four-eyes admin actions).
5. **A Commitments page linked in the main nav (Anthropic).** Example commitments: data export in standard formats, open protocol access, a pinned public changelog, security disclosure. Only list what is implemented or contractually promised.
6. **A fragmentation visual (Ramp's "Systems that never spoke").** Draw what one admin task (offboarding a user) takes across an incumbent's separate consoles. Do this only with documented steps, without naming or depicting a vendor's UI unless it is cited.
7. **An architecture "layer stack" diagram (Rippling's shared foundation, Stripe's integration paths).**
   - Bottom layer: open protocols (SMTP, IMAP, JMAP, CalDAV, CardDAV).
   - Middle layer: identity (SSO / SCIM), the policy layer and the audit log, shared by every app.
   - Top layer: Mail, Calendar, Contacts, Files, Admin.
   - Use a flat hairline drawing in the style of Stripe /about's line art. This matches our no-shadow rule.
8. **Numbers about the product itself, in a big dark band (Stripe / Mercury layout, our facts).**
   - The count of open protocols supported.
   - "0 proprietary sync protocols required".
   - Export formats (mbox/EML, iCalendar, vCard).
   - Admin roles, audit event types, changelog entries shipped.
   - Every number must be true at publish time.
9. **"Available now / Coming next" roadmap with dates (Linear's "Built for the future. Available today.", Linear changelog).** This is honest ambition: show the destination, and separate shipped from planned.
10. **Restraint typography on paper (Anthropic, Stripe, Browser Company).**
    - Mission in serif, two-tone (bold first sentence).
    - Product headings in Geist at a light weight.
    - A small H1 can read as more confident than a huge one.
11. **Precision as seriousness (Mercury, Stripe).** Put footnotes and the source next to every incumbent comparison, and disclose plainly what is not yet available.
12. **Product-as-hero (OpenAI, Figma).** Show a real interactive mail/admin view (or a precise recreation) with a pause control, rather than lifestyle imagery.
13. **Name a single falsifiable promise early (Superhuman 2019).** For example, "Your email, on open standards, exportable any day." It is short, testable, and owned.
14. **Real people (Linear /about).** Show a founder note signed with a real name and, when it exists, a team page. No invented backers or logos.

Not usable now (they need proof we don't have): live volume counters (Stripe, Ramp), customer counts and ratings (Ramp, Deel, Mercury, Rippling), "% of Fortune 500" (Figma), customer-borrowed scale lines (Vercel).

### Incumbent facts we can cite

All quotes were copied from the official page on 2 Dec 2026. Each is listed with the publication date shown on the page.

**Google Workspace**

1. **Price increase with Gemini bundled (business plans).** Google Workspace blog, "Empowering businesses with AI", page date "January 16, 2025", with an "Updated April 28, 2025" note. https://workspace.google.com/blog/product-announcements/empowering-businesses-with-AI
   - "For example, a customer using the Workspace Business Standard plan with a Gemini Business add-on previously paid $32 per user, per month. Now, that same customer will pay just $14 per user, per month — only $2 more than they were paying for Workspace without Gemini."
   - "For existing customers, monthly subscription pricing will be updated starting March 17, 2025, or at renewal date with an Annual/Fixed-term plan, whichever is later."
   - "Updated April 28, 2025: Pricing for very small business customers will be updated starting July 7, 2025."
   - Honest framing: Business Standard went from $12 to $14 with AI included. Google presents this as a saving for add-on buyers. It is a $2 increase for customers who did not want AI.
2. **Same change on the Workspace Updates blog, Jan 2025.** https://workspaceupdates.googleblog.com/2025/01/expanding-google-ai-to-more-of-google-workspace.html
   - "we're no longer offering the Gemini for Workspace add-ons for sale, and we're making pricing adjustments to Google Workspace Business and Enterprise plans. Updating pricing will take effect for new customers on January 16, 2025."
3. **Password-based IMAP/CalDAV/CardDAV access turned off.** Google Workspace Admin Help, "Transition from less secure apps to OAuth". https://support.google.com/a/answer/14114704 (redirects to knowledge.workspace.google.com)
   - "Starting March 14, 2025, you and your users must use OAuth with third-party apps to access Gmail, Google Calendar, and Google Contacts."
   - "This restriction includes third-party apps that still use basic authentication, such as CalDAV, CardDAV, IMAP, SMTP, and POP, to access Gmail, Google Calendar, and Contacts."
   - Honest framing: this is a security move. The fact we can use is that standard clients now need Google-specific OAuth integration or app passwords. We must not imply it was anti-user.
4. **App passwords discouraged.** Google Account Help, "Sign in with app passwords". https://support.google.com/accounts/answer/185833
   - "Important: App passwords aren't recommended and are unnecessary in most cases."
   - "An app password is a 16-digit passcode that gives a less secure app or device permission to access your Google Account. App passwords can only be used with accounts that have 2-Step Verification turned on."
   - The option may be missing if "You're logged into a work, school, or another organization account." (No date shown on the page.)
5. **Data export exists. This works against a lock-in claim, so state it accurately.**
   - Google Account Help, "How to download your Google data" (Takeout). https://support.google.com/accounts/answer/3024190
     - "Depending on the amount of information in your account, this process could take from a few minutes to a few days."
   - Workspace Admin Help, "Export all your organization's data". https://support.google.com/a/answer/100458
     - "These steps initiate a full export of your organization's data and are available in all Google Workspace editions."
     - "You must be signed in as a super administrator for this task."
     - "If your organization has FedRAMP Authorization or more than 1000 users, contact Google Workspace support before you use the Data Export tool."
     - Export goes "to a Google Cloud Storage archive".
   - Implication: we cannot claim Google blocks export. At most we can say that export is an admin-run archive job, not continuous open-protocol access.

**Microsoft 365**

6. **Commercial price increase effective 1 July 2026.**
   - Microsoft blog, "Advancing Microsoft 365: New capabilities and pricing update", 4 Dec 2025. https://www.microsoft.com/en-us/microsoft-365/blog/2025/12/04/advancing-microsoft-365-new-capabilities-and-pricing-update/ (now redirects to /en-us/copilot/blog/…)
     - "The following list price changes will go into effect on July 1, 2026."
   - Microsoft Licensing, "Microsoft 365 pricing and packaging updates (effective July 2026)". https://www.microsoft.com/en-us/licensing/news/2026-m365-packaging-pricing-updates
     - "Global list prices for core commercial, government, and nonprofit Microsoft 365 suites increase by 5% to 43% starting July 1, 2026. Current subscribers keep existing rates until their next renewal."
     - Table rows (with Teams): "Microsoft 365 Business Basic 16% $6.00 → $7.00"; "Microsoft 365 Business Standard 12% $12.50 → $14.00".
     - Without Teams: Business Basic $4.40 → $5.40 (23%); Business Standard $9.29 → $10.79 (16%).
     - "Key exceptions: Standalone Microsoft Teams, Copilot SKUs, Office 365 E1, and Microsoft 365 Business Premium retain their current base pricing."
7. **A 5% premium for paying monthly on annual terms, from 1 April 2025.** Microsoft 365 Blog (Tech Community), "Flexible billing for Microsoft 365 Copilot; pricing updates for annual subscriptions", 12 Nov 2024. https://techcommunity.microsoft.com/blog/microsoft_365blog/flexible-billing-for-microsoft-365-copilot-pricing-updates-for-annual-subscripti/4288536
   - "we will standardize the monthly billing price for all new and renewing annual term subscriptions starting on April 1, 2025… This standardization will introduce a 5%* price update to the monthly billing plans for annual subscriptions across Buy Online, CSP, and MCA-E."
8. **Copilot bundled into consumer plans with a price increase (consumer only, for context).** Microsoft 365 blog, "Copilot is now included in Microsoft 365 Personal and Family", 16 Jan 2025. https://www.microsoft.com/en-us/microsoft-365/blog/2025/01/16/copilot-is-now-included-in-microsoft-365-personal-and-family/
   - "we're increasing the prices of Microsoft 365 Personal and Family in the US for the first time since its release by $3 USD per month".
   - Also: "Note: these changes only apply to our consumer subscription plans." Do not present this as a business-plan fact.
9. **Usage-based AI charges beyond license fees.** Already captured in Part 1 from https://www.microsoft.com/en-us/microsoft-365/business, footnote 1: "Some AI experiences require usage-based billing and may result in charges based on usage, beyond your license fees."
10. **Basic auth for IMAP/POP permanently off.** Microsoft Learn, "Deprecation of Basic authentication in Exchange Online". https://learn.microsoft.com/en-us/exchange/clients-and-mobile-in-exchange-online/deprecation-of-basic-authentication-exchange-online
    - "Basic authentication is now disabled in all tenants."
    - "Now no one (you or Microsoft support) can re-enable Basic authentication in your tenant."
    - "We removed the ability to use Basic authentication in Exchange Online for Exchange ActiveSync (EAS), POP, IMAP, Remote PowerShell (RPS), Exchange Web Services (EWS), Offline Address Book (OAB), Autodiscover, Outlook for Windows, and Outlook for Mac."
    - "The deprecation of basic authentication also prevents the use of app passwords with apps that don't support two-step verification."
    - Again, this is a security measure. Cite it as a fact about client compatibility, not as a criticism.
11. **IMAP/POP disabled by security defaults.** Microsoft Learn, "POP3 and IMAP4 in Exchange Online". https://learn.microsoft.com/en-us/exchange/clients-and-mobile-in-exchange-online/pop3-and-imap4/pop3-and-imap4
    - "If you've enabled security defaults in your organization, POP3 and IMAP4 are automatically disabled in Exchange Online."
    - "POP3 and IMAP4 provide access to the basic email features of Exchange Online… but don't offer rich email, calendaring, and contact management, or other features that are available when users connect with Outlook".
12. **SMTP AUTH basic auth timeline (revised).** Exchange Team Blog, "Updated Exchange Online SMTP AUTH Basic Authentication Deprecation Timeline", 27 Jan 2026. https://techcommunity.microsoft.com/blog/exchange/updated-exchange-online-smtp-auth-basic-authentication-deprecation-timeline/4489835
    - "End of December 2026: SMTP AUTH Basic Authentication will be disabled by default for existing tenants. Administrators will still be able to enable it if needed."
    - "Second half of 2027: Microsoft will announce the final removal date for SMTP AUTH Basic Authentication."
    - The earlier plan (rejections from 1 Mar 2026) was superseded, so do not cite it.

**Not verified, do not use:**
- Any claim that Google "locks in" data. The export docs contradict it.
- Exact Microsoft Business Premium "with Copilot" bundling as an official repackaging. The business page shows plans "with Copilot" (Part 1), but I found no official announcement folding Copilot into Business plan base prices. The licensing page says "Copilot SKUs" are excluded from the July 2026 update.
- Third-party summaries of Google monthly-plan prices (9to5Google, TechRepublic). Use only the Google blog figures above.

### Takeaways for Dernby (Part 2)

1. Choose one category noun and put it in the H1. Category companies sell a shelf, not features (Stripe "infrastructure", Vercel "Agentic Infrastructure", Figma "canvas", Rippling "workforce OS").
2. Write the "why now" as history, not as an attack. Notion's "Google Docs made typewriters multiplayer… evolved little beyond their Industrial Revolution ancestors" is the template for an email company.
3. Publish a numbered, dated, versioned manifesto (Linear /method, Browser Company "Version 01"). This is the cheapest strong signal of permanence, and it is fully honest.
4. Put commitments in the top nav (Anthropic). Self-binding promises about export, open protocols and admin safety stand in for the scale numbers we don't have.
5. Tell the architecture story as a shared foundation, not a bundle (Rippling). Identity, policy and audit sit under every app, with open protocols at the base. Draw it flat with hairlines.
6. Show incumbent fragmentation as a diagram of steps (Ramp's "Systems that never spoke"), sourced from vendor documentation.
7. Use the big dark band, but fill it with numbers about the product (protocols, export formats, audit event types), not customer counts.
8. Typographic restraint signals confidence: Stripe 48/300, Anthropic 41px serif on paper, Browser Company 28px italic. A serif for the mission voice and Geist for the product voice fits our paper + ink direction.
9. Pair ambition with precision (Mercury's disclaimer under the CTA, Stripe's footnote marker in the H1). Every incumbent comparison gets a footnote with URL and date. Where we can't verify, we say nothing.
10. Separate "Available now" from "Coming", with dates (Linear: "Built for the future. Available today."). It lets the site describe the full destination without overclaiming.


## Part 4: Design-leading startups, galleries and backgrounds (3 Dec 2026)

Scope: what the best-designed startup sites and the curated galleries do right now, with a focus on background systems, so the Dernby site can be bold without breaking our flat rules (paper #FAF9F6, ink #111, hairlines #DEDBD6, one ink-blue accent #0007CB / #8C91FF, Geist + Geist Mono, no shadows, glows or gradients).

### Method

- Playwright with system Chrome, 1440x900, DPR 1. Each site: wait 4.5 s, dismiss cookie button if an exact "Accept"/"Got it"-style button exists, hero screenshot, then scroll in 600 px steps (250 ms pause) to trigger lazy content, then a full-page screenshot capped at 10,000 px.
- Measured via `getComputedStyle` on the first visible `h1` (fallback: largest text in the first viewport): font size, weight, letter-spacing, line-height, family. Also collected: nav height/position/backdrop, counts of `canvas`, `video`, `svg`, elements with `box-shadow`, mask images, blend modes, blur filters, and the CSS `background-image` values in the first 1800 px.
- Motion probe (separate run): `document.getAnimations()` count and names at load, whether two hero screenshots 1.5 s apart differ, and how many elements below the fold sit at `opacity: 0` before and after a 1000 px scroll (a proxy for scroll-reveal).
- Files: `research/startups/<site>_hero.png`, `<site>_full.png`, `meta_main.json` (27 named startups), `meta_gp.json` (12 gallery picks, prefix `gp_`), `meta_yc.json` (36 YC Fall 2026 B2B sites, prefix `yc_`). Galleries in `research/galleries/`. X post images in `research/backgrounds/`.
- Caveats: some sites animate their hero in after load. Linear's hero came out as an empty dark viewport at 4.5 s (its H1 was in the DOM and measurable; see the Part 1 capture for the rendered hero). Vercel's full-page shot has blank areas below the second section because content mounts on intersection. Counts of shadows/gradients include every element on the page, including logos and icons, so treat them as relative, not absolute.

### A. The X post on backgrounds (kail_designs, 1 Dec 2026)

Accessible. The direct x.com page was not needed: `publish.twitter.com/oembed` returned the text and `api.vxtwitter.com` returned 20 media URLs (`api.fxtwitter.com` also worked). Author: Kailash (@kail_designs; bio lists Awwwards jury, backgrounds.supply, Ascii-magic.com). Post text, exact: "20 Stunning halftone backgrounds of famous places of the globe🌍 Save and use in your projects". Stats at fetch time: 288 likes, 12 reposts, 17,188 views. All 20 images downloaded at 2048x1158 as `research/backgrounds/kail_01.jpg` to `kail_20.jpg`, and every one was viewed.

What the images are (one technique, 20 variations):

- **Technique: duotone halftone over a vertical two-colour ramp.** Each image uses exactly two inks: a saturated "sky" colour and a warm cream/paper colour. The sky is a smooth top-to-bottom ramp rendered entirely as halftone, not as a gradient: at 400% zoom the sky is a strict orthogonal (0-degree, not rotated) grid of round cream dots on the coloured field, pitch about 7 px at 2048 px width (roughly 290 dots across the frame). Near the top the dots are tiny; toward the horizon they grow until they merge and the field becomes cream. A faint coarse noise/paper mottling sits under the dots in several frames (visible as blotches in 03, 04, 08, 12, 15).
- **Subject: one landmark, engraved, pushed to an edge.** The landmark is drawn like a banknote or etching (line shading, cross-hatching) in the same two inks. It is anchored to the bottom edge, a bottom corner, or a side, and fills roughly 15-35% of the frame. The other 65-85% is empty halftone sky, which is the copy space.
- **Density:** very fine, even dot grid; the image reads as a flat colour field from a distance and as print texture up close. No glow, no blur, no drop shadow; the only "gradient" is the dot-size ramp.

Per image (landmark, position, measured average colour at top / mid-height / lower-left):

| # | Landmark | Placement | Top | Mid | Lower-left |
|---|---|---|---|---|---|
| 01 | Eiffel Tower | right edge, rising from bottom | #033237 deep teal | #124C4D | #D7CF9E cream |
| 02 | Taj Mahal with reflecting water | bottom-left, horizon line | #C94304 orange | #EE7017 | #E39553 |
| 03 | Great Wall over hills | bottom band, left | #053719 forest green | #1C6237 | #6B9B6D (pale green mist) |
| 04 | Colosseum | bottom-right corner, cropped | #812008 brick | #B74821 | #EFCCA7 |
| 05 | Machu Picchu | bottom-right | #043F1E green | #1C6C34 | #F1F174 lemon |
| 06 | Christ the Redeemer on hill | bottom-right, small | #0828BD ultramarine | #505FD6 | #F3C1B8 blush |
| 07 | Giza pyramids | bottom-left on desert line | #A34004 burnt orange | #C9620F | #EAC28B |
| 08 | Petra Treasury in cliff | left edge, top to bottom | #981626 crimson | #C44B4E | #CE706B |
| 09 | Chichen Itza pyramid with trees | bottom-right | #054223 green | #19623A | #E4DFA4 |
| 10 | Sydney Opera House on harbour | bottom-left, water reflections | #1144D7 blue | #748CB4 | yellow horizon band |
| 11 | Statue of Liberty (head, torch) | right, cropped bust | #06483E teal | #1F6353 | #DDDEB7 |
| 12 | Pagoda and Mount Fuji | bottom, pagoda left, Fuji centre-right | #870B0E red | #C1332A | #D68F7C |
| 13 | Big Ben clock tower | right edge | #061D3C navy | #29425E | #CEC4A9 |
| 14 | Santorini white houses, sea | bottom-right | #094CE0 blue | #417FDF | #F6F9FB white |
| 15 | Angkor Wat with palms and reflection | bottom band | #243F05 olive | #657522 | yellow sky band |
| 16 | Leaning Tower of Pisa | right edge, cropped | #663B92 violet | #8F62AA | #EBD3CC |
| 17 | Burj Khalifa | right, spire to bottom | #0C1A79 navy-indigo | #263788 | #BAC4DD |
| 18 | Easter Island moai on slope | bottom-left diagonal | #183A4C slate | #3B5967 | #A8AB9A |
| 19 | Neuschwanstein on forested hill | bottom-right | #2918B5 blue-violet | #594BCC | #EFD9D0 |
| 20 | Itsukushima torii in water | bottom-left | #6E0B40 plum | #A13C64 | #D7A6A6 |

How content would sit on top: the empty upper 60-70% is a near-uniform dark field (top-left is always the darkest, least busy area), so a light-on-dark headline at top-left works on all 20; the landmark carries the composition from the opposite corner.

Relevance to Dernby: this is the one "rich" background style in the whole study that is fully compatible with our flat rule. A duotone halftone is two flat inks and a dot pattern, not a gradient or glow. 06 (#0828BD), 17 (#0C1A79) and 19 (#2918B5) are already close to our ink blue, which shows an ink-blue + paper version would read naturally. These specific images are landmarks (place-specific), which conflicts with our "global, no location" rule, so we would not use them; the technique (halftone ramp + engraved object at the edge) is what transfers. Tilo (YC) uses the same family of technique on a live site (see below).

### B. Galleries: what is trending

| Gallery | Outcome | What is on the index now |
|---|---|---|
| Godly (godly.website) | `godly.website` now redirects to `recent.design/?ref=godly` ("Recent — Design Inspiration"). | Feed of X posts in categories Web / Interface / Branding / Motion / Illustration / Posters / Print, plus design jobs (Pocket YC W26, pen.dev, Paper, Opendoor). Index tiles at capture: dark 3D type, small product UI animations, a dot-matrix/ASCII monitor render, an iridescent astronaut, a perforated metal object close-up. The mood is dark, tactile, motion-first. |
| Awwwards (SaaS, Sites of the Day) | Both pages returned "Forbidden" to the automated browser on 2 tries. Skipped. | — |
| Land-book | Accessible. | Category chips include "SaaS dashboard", "Gradient in background", "Outline Illustration", "Big blue button" as suggested searches. Most recent: "Zero – AI-native CRM for Startups", "Sphere" (global tax compliance), "Clusia" (AI-native compliance firm), "Span" (AI-native engineering intelligence), "Stream: Private Voice Ring". Hero tiles: a glowing orb behind a CRM headline, a full-bleed portrait, a dark serif "AI-native tax compliance" page, Framer's agent promo. |
| Lapa Ninja | Accessible. | "7,300+ landing pages". Latest: steel.dev, enclose.dev, ardia.dev, exe.dev, harbor.ai, serverobotics.com, hellosol.app, plus studio portfolios. Developer-infrastructure sites dominate the SaaS picks. |
| SaaS Landing Page (saaslandingpage.com) | Accessible. | "The home of SaaS landing pages", 860 examples. Popular fonts listed: Inter, Geist Sans, Graphik, Suisse Int'l, Geist Mono, Tiempos Headline, Roobert. Popular tags: B2B, Productivity, Dark, AI, FinTech, DevTools. Recent: Trustly, Ratel, Telli, Symmetry, Audienceful, Auto, Relato, BoardUI, Restless, TwelveLabs. |
| Dark Design (dark.design) | Accessible. | "Handpicked websites from the dark side". New: Basement, V7, Railway, Pryzm, Framer, 108, Ponder, Glyphs & Grids, xAI, Mainframe, Rig, Fey, Umbrel, Resend, Twingate, Tome, OpenAI. |
| Minimal Gallery | Accessible. | Black UI, weekly picks. Recent entries are mostly studios and portfolios (Gianluca Boccia, Julie Shannon, LORD, The Black Dial, Sidejob, Halaska Studio, Milkinside). A "SAAS" filter exists; little SaaS in the latest pages. |
| Mobbin | Marketing page public; the library needs login. | Its own hero is a useful reference: H1 "Where teams and agents find designs that work." with small app icons set inline between words (same device as Cal.com). |
| YC directory | Accessible after a 12 s wait (client-rendered). | Fall 2026 + Summer 2026, B2B: 60 companies listed; 36 sites captured. Almost every one is about agents. |

Gallery picks captured (prefix `gp_`): Railway, Steel, Restless, V7, exe.dev, Audienceful, Telli, Relato, TwelveLabs, Mainframe. Fey was captured but dropped: the site is now a closing note ("Fey joined Wealthsimple").

YC picks (prefix `yc_`, chosen from the 36 for design quality): Tilo, Acyclic, Axiomat, Maritime, Phone Harness, GrayPass.

### C. Per-site findings

H1 values are measured (size / weight / letter-spacing / line-height, family). Headlines are quoted exactly as rendered text.

#### Named startups

**Linear** (linear.app). H1 "The product development system for teams and agents", 64 / 510 / -1.408px / 64px, Inter Variable (mono: Berkeley Mono). Subhead 15px: "Purpose-built for planning and building products. Designed for the AI era." Nav 73px, fixed, transparent with `backdrop-filter: blur(20px)`. Background: near-black #08090A; very low-contrast white radial gradients (4% alpha) and 3% white overlays on panels; 23 mask images, 16 blend modes. Motion: 95 Web Animations at load, including per-dot `grid-dot-x-y-upDown` keyframes (an animated dot grid) and an `agentBorderSweep`. Storytelling: feature sections each with a two-column header (big H2 left, 15px paragraph right) then a large product UI crop, then a small "Features" link list under it; section H2s 48 / 510 / -1.056px ("Intake and integrations", "Planning and monitoring", "AI and automations", "Build, review, and ship"), a dated changelog strip, and a close "Built for the future. Available today." at 72px. Density: high; every section is a real UI panel.

**Vercel** (vercel.com). H1 "Agentic Infrastructure", 64 / 400 / -3.84px (-0.06em) / 64px, GeistSans. Three-column hero: H1 + two buttons left, a black triangle centre (a `canvas`), and a short list right ("For coding agents / To ship apps and agents / Automated by agents"). Logo row pinned to the bottom of the first viewport. Background: #FAFAFA with a noise texture image (`fallback-dark-noise.webp`) and a single fade-to-page gradient. H2s 56 / 450 / -3.36px. Story: each section pairs a customer statistic ("Notion powers millions of agent conversations daily on Vercel", "Zapier serves over 100 million monthly website visits on Vercel") with a feature list and a live UI. No CSS animations at load.

**Raycast** (raycast.com). H1 "Your shortcut to everything.", 64 / 600 / -1.28px, Inter (GeistMono for small print). Background: #07080A with a large diagonal red-to-pink striped light-streak graphic behind the H1 (1 canvas); conic and radial gradients on cards; 370 elements with box-shadow. Motion: 28 animations (`slideIn`, `fade-in-up`, `blink`, `progress`). Under the download button, mono small print: "macOS Tahoe and Apple Silicon required / Install via Homebrew | Download V1". Section H2s are small (20 / 500 / 0.2px) with a grey second sentence ("Take shortcuts, not detours. One interface, everything you need."). Story: each feature is shown as the real Raycast window.

**Cursor** (cursor.com). The page currently leads with a takeover announcement: H1 "Grok Build" (36 / 400 / 0.08px, CursorGothic), subhead "Cursor is now Grok Build." and "Designed for teams and agents to build software together." The marketing page continues below with H2 "Cursor is your coding agent for building ambitious software." (26 / 400). Background: warm paper #F7F7F4. Product screenshots are framed on painted landscape artwork (oil-painting style canvases behind app windows). Section heads are small and quiet; a changelog row and "Recent highlights" row with dates. Fonts: CursorGothic + berkeleyMono.

**Perplexity** (perplexity.ai). No marketing page: the homepage is the product. Centered H1 "What do you want to know?" 26 / 400, pplxSans, over a composer, with a left sidebar. Background #FBFBFB with two faint teal radial gradients (10-15% alpha). Lesson: the product itself is the hero.

**Resend** (resend.com). H1 "Email for developers", 96 / 400 / -0.96px / 96px, `domaine` serif (also Favorit, Commit Mono). Subhead: "The best way to reach humans instead of spam folders. Deliver transactional and marketing emails at scale." Background: black with a rendered 3D cube object right of the H1 (1 canvas, 5 videos on page) and a soft light sweep. H2s 56 / 400 / -2.8px: "Integrate this morning", "First-class developer experience", "Full email control through MCP", "Write using a delightful editor", "Develop emails using React", "Reach humans, not spam folders". Density: very high and specific. A code block with language tabs (Node.js, Serverless, Ruby, Python, PHP, CLI, Go, Rust, Elixir, Java, .NET, REST, SMTP); webhook payload rows ("HTTP 200: {...}"); a deliverability section with nine named capabilities (blocklist tracking, BIMI, dedicated IPs, suppression list, DNS verification, DMARC, etc.). Motion: `plop`, `scroll-x`, `caret-blink`.

**Supabase** (supabase.com). H1 "Build in a weekend Scale to millions" (second line in brand green), 46 / 500 / normal, Manrope. Subhead lists products: "Start your project with a Postgres database. Add Authentication, Data APIs, Edge Functions, Realtime Data, Storage, and Vector embeddings." Hero is followed immediately by a bento of product cards, each with a tick list ("100% portable / Built-in Auth with RLS / Easy to extend") and a line illustration (wireframe elephant, globe, cube). GitHub stars shown in the nav (115.7K) and later as a giant LED/dot-matrix number. Background: white, almost no gradients. Motion: `pulse`, `marquee`.

**Clerk** (clerk.com). H1 "Everything you need for authentication", 56 / 700 / -1.96px / 64px, Suisse. Subhead: "More than APIs. The complete user layer for modern apps." The hero is a live, interactive sign-up component in tabs (User Authentication / Multi-tenancy / Enterprise Authentication / Agent Authentication). Background: #F7F7F8 light sections alternating with a near-black band whose top edge has chamfered (cut) corners. 424 elements with shadows (the component previews). Motion: `marquee`, tab fades; 35 elements hidden below the fold that reveal on scroll.

**PostHog** (posthog.com). H1 "Your product's context layer", 36 / 800 / -0.9px, RoundHog. The whole site is a desktop OS metaphor: draggable windows, desktop icons left and right ("Home", "MCP", "Pricing", "Docs", "Trash"), an illustrated grass "carpet" wallpaper (`carpet_light.png`). Live stats section: "Yesterday, we ingested 8.82 billion events", "We read 161 trillion rows", "We answered 40.7 million MCP tool calls". 68 animations. Even the cookie banner is a joke ("Legally-required cookie banner"). Lesson: a strong, single metaphor executed everywhere.

**Framer** (framer.com). H1 "Framer is the pro website builder with a world-class design agent", 54 / 400 / -2.16px / 54px, GT Walsheim. Black background; hero visual is the product's chat input with a bright blue neon glow border (glow-dependent). H2s 44 / 400 / -1.76px.

**Rive** (rive.app). H1 "BUILD GAMES, APPS, AND INTERACTIVE UI", 48 / 900 / -1.44px, Orbitron (uppercase, sci-fi). A hero carousel of live Rive demos ("01 / 09 NOW PLAYING: SHOE CONFIGURATOR") with a spec block ("RUNS ON Web, mobile, desktop, kiosks / USE CASE Websites") and buttons "TRY IT LIVE" / "GET SOURCE". 31 canvases. Lesson: the spec block next to the demo (what it is, where it runs) is good content density.

**Cal.com**. H1 "Where people find the time to meet" with real UI fragments set inline between words (a photo chip, a "Intro call 30m / Booked" chip, a clock chip "KIG"), 80 / 700 / -0.8px, Cal Sans. Subhead "Making time for millions of people every month." Primary CTAs "Sign up with Google" / "Sign up with Microsoft" plus a line for agents: "For Agents: Read cal.com/auth.md". Background: white; 5 canvases. H2s 56 / 700: "Finding a time took a week of emails. Now it's one link.", "One assistant, wherever you ask.", "Give your agents a calendar.", "Frequently asked questions." 34 elements reveal on scroll.

**Dub** (dub.co). H1 "Turn clicks into revenue", 48 / 500, Satoshi. Background: #FAFAFA with a faint square grid of 1px lines behind the hero (visible in the crop), and a "tab bar" cut out of a curved light-grey band (the hero product image sits in a recessed tray). Section pattern: small coloured product label ("Dub Links"), H2 48 / 500 ("It starts with a link", "Measure what matters", "Grow with partnerships", "Built to scale"), a framed UI panel, three small feature columns, then a customer quote with logo. "Built to scale" shows live counters in mono orange: "LINKS CREATED 284,339,315", "EVENTS TRACKED 4,563,227,338", "REVENUE TRACKED $2,987,621,482.57". The page is boxed by vertical hairlines running the full height. Motion: `slide-up-fade`, `infinite-scroll-y`.

**Plain** (plain.com). H1 "Support infrastructure for humans & agents", 48 / 500 / -1px, ABC Favorit (Geist Mono for UI labels). Buttons are mono uppercase pills ("BOOK A DEMO", "TRY FOR FREE"). Background: white, a 90x90 SVG pattern tile, then full-bleed colour bands (maroon, deep green). Content density: "Migrate in days" table with named customers and numbers ("5 -> 1 tools", "2 days", "99% of tickets"), SOC 2 / GDPR badges. Section labels in mono caps ("SIDEKICK AGENT", "CUSTOMER AGENT").

**Liveblocks** (liveblocks.io). H1 "Realtime sync for collaborative apps" with a live cursor labelled "Alicia" typing into the headline, 60 / 500 / -1.2px, Suisse. Black, 3D-rendered blurred hero object (`hero-3d/content-reflection-atlas.webp`), a curved glowing horizon arc before the final CTA. Glow-dependent.

**Inngest** (inngest.com). H1 "MAKE EVERY BACKEND UNBREAKABLE." 72 / 400 / -1.44px / 68.4px, Whyte, with "UNBREAKABLE." in outline type. Background: #0C0A09 with an SVG `feTurbulence` fractal-noise grain plus `grain-bg.webp`. Hero right side is annotated code with status pills ("COMPLETED 1.2s", "RUNNING"). A full-bleed electric-blue band enters with a pixel-dissolve edge (square pixels breaking off the band). Nav labels mono uppercase.

**Mercury** (mercury.com). H1 "Radically different banking", 49 / 480, Arcadia Display, centred over a full-bleed photographic landscape (desk and chair in a misty meadow). Email capture inline. Regulatory line under the CTA. Photo-dependent.

**Ramp** (ramp.com). H1 "Time is money. Save both." 64 / 400 / -0.01px, Lausanne. Above it a live counter in a mono chip: "US CORPORATE PAYMENTS PROCESSED BY RAMP: 1.0209526%". Background: white with a light dot grid (visible in the crop). Under the hero product composition, a ticker "AGENTS AT WORK TODAY:" with running counts ("ACCOUNTING FIELDS CODED 4,096,368", "EXPENSES REVIEWED 571,417"). "Systems that never spoke" shows the incumbent mess as a diagram of screenshots. Single acid-yellow accent.

**Retool** (retool.com). H1 "Secure your vibe-coded apps", 72 / 300 / -1.584px, Saans. Dark rounded hero card with multi-colour radial "aurora" gradients and blurred app screenshots behind a prompt box. Glow-dependent.

**Anthropic** (anthropic.com). H1 is a paragraph: "AI research and products that put safety at the frontier." in bold followed by regular "AI will have a vast impact on the world. Anthropic is a public benefit corporation dedicated to securing its benefits and mitigating its risks", 40.78 / 400 / -0.41px / 51px, Anthropic Serif. Paper #FAF9F5. Then one large image card (painted horizon) with the model announcement "Claude Fable 5.2 and Mythos 5.2". Announcement cards carry spec rows ("Model Details", "System Card"). No CSS animations.

**Granola** (granola.ai). H1 "The AI notepad for back-to-back meetings", 86.4 / 400 / -1.728px / 80px, Quadrant (serif). Subhead "Notes, actions and memory." CTA "Download for free" in olive. Background system: page columns marked by dashed vertical rules (`repeating-linear-gradient` 8px dash every 22px) plus 1px rules every 80px; full-bleed colour blocks (lime, charcoal) for set pieces. Type scale is extreme: "For the doers" at 160px, "Perfect meeting memory" and "Works everywhere you do, how you do" at 108px. Product UI shown in windows over landscape photos. Motion: voice-wave and dancing-bar animations (51).

**Superhuman** (superhuman.com). H1 "Superpowers, everywhere you work", 64 / 440, Super Sans VF. Photo hero (woman in profile, purple sky) with floating product panels. Purple gradients everywhere. Footer: giant "SUPERHUMAN" wordmark cropped at the bottom edge.

**Warp** (warp.dev). H1 "The software factory infrastructure platform", 54 / 400 / normal, Azeret Semi Mono (monospace H1). Background: white with a 1px dot grid (`radial-gradient(circle at 1px 1px, rgba(26,21,34,.07) 1px, transparent 0)`) and full-height column hairlines. Figures carry mono captions: "[ fig. 1 — the factory ]", "[ fig. t4 · the factory ]". Hero figure is a matrix of small squares, some filled blue (agents working). Section H2s all 34 / 400. Content: "Cutting our cost per PR from $80 to $30", layered "Open at every layer" stack (Layer 01 Any agent ... Layer 04 Data lives where you want). Very close to our paper + hairline + mono direction.

**Replit** (replit.com). H1 "What will you build?" 64 / 400 / -3.84px, Replit Diatype. Warm off-white #F6F5F4, prompt box hero with type chips (Website, Mobile, Design, Slides, Animation). Orange radial gradients in feature cards.

**Browserbase** (browserbase.com). H1 (an H2 in markup) "Give your agents access to the whole web.", 45 / 500 / -0.9px, GT Planar, set white on orange highlight boxes. Hero background: a video of a mountain range rendered as an LED dot-matrix / dither (orange, yellow, black dots on a pale blue dot field). Page is framed by visible hairline columns. Footer: a giant orange block with the "B" logomark drawn as a solid letter with a horizontal bar cut into it, a direct cousin of our letterbox D. Stat tiles: "2.9M WEEKLY SDK DOWNLOADS", "100,000 DEVELOPERS", "10,000 COMPANIES".

**Attio** (attio.com). H1 "Welcome to agentic revenue.", 64 / 600 / -1.28px, Inter Display. Hero product window over a soft blue radial wash at the bottom of the hero. A vertical-stripe texture (`repeating-linear-gradient(90deg, white 78% 1px ...)`). Huge type moment "Universal Context™" at 96px. Sticky left sub-nav that tracks the section ("Build pipeline / Contact sales / Run sales motions ..."). Density: real tables, charts, email drafts, workflow graph.

**The Browser Company** (thebrowser.company). Holding page: circular seal logo, one italic serif line "We're building better ways to use the internet with Dia and Arc." 28px EB Garamond, mono uppercase links, paper #EEEEE7. Zero shadows, zero gradients.

#### Gallery picks

**Railway** (dark.design). H1 "Let agents ship products as fast as they write code", 54 / 500 / -1.96px, IBM Plex Serif. Hero is an illustrated night sky with stars and stylised clouds (image `transition-dusk.webp`) inside a rounded frame, with the product canvas rising from the bottom.

**Steel** (lapa.ninja). H1 "Give your AI agents a browser that works." 60 / 400 / -1.2px, Schengen. Hero band in pale blue with a blue wireframe line drawing of skyscrapers in extreme perspective (line field), plus a paper-sheet texture and an SVG grain filter. Mono uppercase nav with keyboard hints ("CONTACT SALES C", "SIGN IN S"). Large stat H2s ("1,500,000+", "35,000,000+", "4 Trillion+"). This is flat: one blue line colour on one light ground.

**Restless** (saaslandingpage.com). H1 "Make your API self-improving" (second line reversed out in a black box), 80 / 500 / -1.6px, Alpha Lyrae; Paper Mono for labels. Flat mint-green field. The hero background IS a diagram: API route boxes ("GET /v1/eve... 429", "POST /v1/auth/re... 200") joined by hairline connectors with 112 animated dotted-line segments flowing between them. Flat, no glow.

**V7** (dark.design). H1 "The operating system for repeatable work." 60 / 500 / -1.32px, with "operating system" set in an outline serif (Martina Plantijn) in orange. Background: paper #EFECE7 with a pencil-line perspective drawing of an office floor, plus a diagonal hatch (`repeating-linear-gradient(135deg, 1px every 12px)`) and dashed borders made from two linear-gradients. Flat.

**exe.dev** (lapa.ninja). H1 "A Private Computer for Your Agents." 85.8 / 300 / -2.14px, GT Alpina serif; GT Alpina Typewriter for small copy. Layout: paper #F7F4EF with a left text nav; a single slate-blue slab holds the H1, edged by dot "rivets"; an engraved breaking-wave illustration at the bottom (the same etching look as the X post). Fine vertical hairlines (`repeating-linear-gradient` 0.5px). H2s "It's Just a Computer.", "Friends Don't Make Agents Use AWS." Zero animations.

**Audienceful** (saaslandingpage.com). H1 "Agentic Email." 84 / 400 / -2.52px, with some letters rendered as pixel/bitmap glyphs. Fanned row of real email designs as the hero image. An email product with an email-native hero: show the emails.

**Telli** (saaslandingpage.com). H1 "Every customer call, handled by AI." 48 / 400, Tiempos serif. Painterly soft-gradient landscape with two people on a hill. Gradient-dependent.

**Relato** (saaslandingpage.com). H1 "One workspace for your entire content workflow." 62.4 / 400, Antique Legacy. Hero visual: a kanban (Research / Draft / Review) drawn with dashed-border columns and avatar chips for humans and agents, with marquee rows of named agents and the model each runs ("SEO Agent Claude Sonnet 4.6", "Fact Checker Agent Gemini 3.1").

**TwelveLabs** (saaslandingpage.com). H1 "The video understanding platform", 72 / 400, Milling Duplex (a single-line engraving font). Full-bleed video in a rounded frame with a faint 1px grid overlay; a Q&A card ("Did the robot clear the dishes...? Not done: mug and plate in the sink"). 29 videos on the page.

**Mainframe** (dark.design). H1 "Design in your codebase with your agents and team." 32 / 700, minimal: icon, H1, waitlist button, then one large product window on a soft wallpaper image.

#### YC Fall 2026 standouts

**Tilo** (tilo.so). Wordmark H1 "tilo" with the "o" built from red and blue halftone/dither rings; a poster grid with 2px black frame lines on grain paper #F0E9D8; a halftone dithered illustration of stars and a sun (red, blue, yellow); colour-blocked cells; bracketed mono nav "[ BLOG ] [ ABOUT ] [ OS ] [ OPEN NOW ]". "Every commit since 18 February 2026 is in the o, oldest on the inside." Zero shadows. The closest live example of the X post's halftone technique.

**Acyclic** (acyclic.dev). H1 "Agent swarms for everything." 109.44 / 400 / -2.736px, Iowan Old Style, on warm paper (oklch 0.935 0.026 92). One essay paragraph, then three hairline-ruled columns (Infrastructure / Data and models / Evals) numbered 01-03. Zero shadows, zero animations, no images.

**Axiomat** (axiomat.com). H1 "AI answers sound right. Axiomat makes sure." 74 / 400 / -2.59px, Source Serif 4 (second sentence italic in rust). Paper #FBF7F0 with a 1px square grid in 5% rust (`linear-gradient(...1px...)` both axes). Numbered steps 01-03 beside a product card.

**Maritime** (maritime.sh). H1 "The cloud for AI agents." 104 / 400 / -5.2px (-0.05em) / 98.8px, Geist. Background: a dithered dot field (`tile-dither.png`) shaped like a cloud bank drifting behind the right side of the H1, on #F4F5F7, faded out on the left by a radial mask so the text stays clean. H2s 36 / 400 / -0.9px, each a two-sentence claim: "Agents are not web apps. The cloud was not built for them.", "$1 a month per agent. Because most agents are asleep most of the time."

**Phone Harness** (phone-harness.com). H1 "Let your agent use your phone." 89.28 / 700 / -5.8px, Arial, second line in red. Paper #F6F7F1 with a 1px square grid at 10% grey. Mono eyebrow "OPEN SOURCE / PHONE CONTROL", numbered mono column labels ("01 / INTERACT", "02 / SEE", "03 / CONNECT"), price chip "First phone: Cloud iPhone $50 ~~$80~~/mo".

**GrayPass** (graypass.com). H1 "Know who's still in control." 64 / 400 / -3.84px, Geist, on #F4F4F1 with a 125-degree 1px hatch (`repeating-linear-gradient(125deg, #E2E2E2 0 1px, transparent 1px 5px)`). The hero illustration is a brain drawn entirely in small red typographic characters (ASCII/dot-matrix). Zero shadows.

### D. Background systems catalogue

| # | Technique | Seen on | How it is built | Perf cost | Flat-compatible? |
|---|---|---|---|---|---|
| 1 | Hairline square grid | Dub, Axiomat, Phone Harness, TwelveLabs (overlay) | Two `linear-gradient`s (1px line, transparent rest) on x and y with `background-size: N N`; or an SVG pattern | Negligible | Yes |
| 2 | Dot grid | Warp, Ramp, Linear (animated) | `radial-gradient(circle at 1px 1px, ink 1px, transparent 0)` with `background-size`; Linear animates each dot | Negligible static; per-dot animation is costly | Yes (static). The "radial-gradient" is a CSS mechanism for a hard dot, not a visible gradient |
| 3 | Column hairlines / page frame | Warp, Dub, Browserbase, Granola (dashed), Acyclic, Tilo (2px) | Borders on a fixed-width container, or `repeating-linear-gradient` for dashes (Granola: 8px dash / 22px period) | Negligible | Yes |
| 4 | Diagonal hatch | GrayPass (125deg, 5px), V7 (135deg, 12px) | `repeating-linear-gradient(angle, ink 0 1px, transparent 1px Npx)` | Negligible | Yes |
| 5 | Halftone / dither field | X post (all 20), Tilo, Maritime, Browserbase (video), FlashDrive (YC), Supabase (LED counter) | Pre-rendered PNG/WebP tile or image (Maritime `tile-dither.png`), video (Browserbase), or canvas; can be generated as SVG circles with sizes from a ramp | Low as an image; medium as canvas/video | Yes, if two inks only (dot size does the tonal work) |
| 6 | Engraving / line illustration | X post landmarks, exe.dev (wave), V7 (office), Supabase (wireframe icons), Steel (city) | SVG line art or a high-res bitmap | Low (SVG), low-medium (large bitmap) | Yes |
| 7 | Line field / perspective wireframe | Steel (blue skyscrapers), Restless (connector lines) | SVG paths; Restless animates dashed strokes (`stroke-dashoffset`) | Low; animated dashes are cheap if few hundred | Yes |
| 8 | Diagram-as-background | Restless (API routes), Relato (kanban), Warp (agent matrix), Ramp ("Systems that never spoke") | HTML/SVG boxes and connectors at low contrast behind or around the H1 | Low | Yes |
| 9 | Noise / grain | Vercel (noise WebP), Inngest (SVG `feTurbulence` + grain WebP), Steel (SVG grain filter), Tilo (paper grain) | Small tiled noise image, or inline SVG `feTurbulence` used as a `background-image` | Low as tile; `feTurbulence` on large live areas can cost paint time | Borderline: grain is texture, not gradient/glow, but at low opacity it can read as "effect" |
| 10 | Full-bleed colour bands | Plain (maroon, green), Granola (lime, charcoal), Inngest (blue with pixel-dissolve edge), Clerk (black band with chamfered corners), Tilo (colour-blocked cells) | Section backgrounds; Inngest's edge is a grid of square divs/SVG rects; Clerk's chamfer is `clip-path` | Negligible | Yes |
| 11 | Giant type / wordmark | Superhuman (footer wordmark), Granola (160px "For the doers"), Attio (96px "Universal Context™"), Browserbase (giant B mark), Tilo (wordmark H1) | Plain text or SVG cropped by `overflow: hidden` | Negligible | Yes |
| 12 | Product UI as the background | Perplexity (the app), Clerk (live component), Cal.com (inline UI in H1), Liveblocks (live cursor in H1), PostHog (desktop OS) | Real components rendered in HTML | Medium (JS) | Yes |
| 13 | Illustrated / painted scene | Cursor (oil-painting canvases behind screenshots), Railway (illustrated night sky), Anthropic (painted horizon), PostHog (grass carpet) | Bitmap images | Medium (image weight) | Only if the art itself is flat; most of these are painterly with soft tone |
| 14 | Photography | Mercury, Superhuman, Granola (behind UI), Ramp (customer stories) | Bitmap/video | Medium-high | Not our direction; photos bring tonal gradients by nature |
| 15 | Radial glows / aurora gradients | Linear, Raycast, Retool, Attio (blue wash), Telli, Superhuman, Perplexity (faint teal) | `radial-gradient`, `conic-gradient`, blur filters | Low CSS, but blur filters and large blended layers cost paint | No |
| 16 | 3D render / WebGL | Resend (cube), Liveblocks (3D object, glowing horizon), Vercel (triangle canvas), Framer (neon input) | WebGL canvas or pre-rendered video/WebP | High | No (relies on lighting, shading, glow) |

Summary: of 16 techniques, 12 can be done with two flat inks (1-8, 10-12), grain (9) is borderline, and 13-16 need tone, light or glow. The design-leading sites that look most "expensive" without any gradient are Warp, Tilo, Steel, Restless, exe.dev, Acyclic, Axiomat, Phone Harness and Dub. They all get richness from line, pattern and halftone, not light.

### E. Cross-cutting observations

- **Type scale.** Display H1s cluster at 48-64px with negative tracking (Linear -1.4px, Raycast -1.28px, Attio -1.28px, Clerk -1.96px). The sites that feel most editorial go much bigger with a serif or tight grotesk: Acyclic 109px serif, Maritime 104px Geist at -0.05em, Resend 96px serif, Phone Harness 89px, Granola 86px serif and 108-160px section heads, exe.dev 86px light serif. Vercel tracks Geist at -0.06em (-3.84px on 64px); Maritime uses -0.05em on Geist at 104px. Both are references for Geist at display size.
- **Mono as structure.** Mono is used for labels, figure captions, eyebrows, buttons and live numbers (Warp "[ fig. 1 — the factory ]", Plain mono buttons, Phone Harness "01 / INTERACT", Ramp counter chip, Dub counters, Inngest nav, Steel keyboard hints). Warp sets its H1 in mono.
- **Live numbers as content.** Ramp's "US corporate payments processed" percentage and "Agents at work today" ticker, Dub's links/events/revenue counters, PostHog's "Yesterday, we ingested 8.82 billion events", Supabase's star count, Browserbase's stat tiles.
- **The H1 holds UI.** Cal.com (chips and photo inline), Mobbin (app icons inline), Liveblocks (a live cursor typing into the H1), Restless (second line in a black box with a cursor), Tilo (the "o" is data).
- **Section rhythm.** The strongest pages repeat one module: label + H2 + short paragraph, one large real UI panel, 3 small feature columns, one customer quote with a number (Dub, Linear, Plain, Attio).
- **Agents everywhere.** Nearly every 2026 hero mentions agents, and many add an agent-specific path next to the human CTA (Cal.com "For Agents: Read cal.com/auth.md", Clerk "Copy prompt", Maritime "Copy instructions for your agent", Phone Harness "Prompt for LLMs", Resend "Ask your agent", Steel "COPY AGENT PROMPT").
- **Motion.** The best flat sites use little motion and specific motion: animated dotted connectors (Restless, 112 dashed segments), blinking status (Tilo "OPEN NOW", Steel terminal blink), counters, marquees of logos/agents (Relato, Supabase, Clerk), per-dot grid animation (Linear). Scroll-reveal is common but light (Clerk 35 elements, Cal.com 34, Warp 12). Several design-led sites run zero CSS animations (Anthropic, exe.dev, Acyclic, Replit).

### F. What we should steal (specific moves)

1. **Duotone halftone as our "rich" background** (X post; Tilo; Maritime). Ink blue #0007CB dots on paper, a dot-size ramp from dense to empty, used in one or two set pieces (hero edge, final CTA). Two flat inks, so it stays inside the no-gradient rule. Subject should be our own object (the letterbox D, a stack of envelopes), not a landmark.
2. **Engraved object pushed to an edge, 65%+ empty space for copy** (X post composition; exe.dev wave). Put the illustration on the bottom-right, keep the H1 top-left on plain field.
3. **Dithered field masked away from the headline** (Maritime). The halftone cloud sits behind the right half and fades out (by dot size, not opacity) before it reaches the H1.
4. **Hairline page frame with visible columns** (Warp, Dub, Browserbase, Acyclic). Our #DEDBD6 hairlines can run the full page height as the grid; sections snap to them.
5. **Mono figure captions on every visual** (Warp "[ fig. 1 — the factory ]"). Geist Mono captions number our diagrams: "[ fig. 2 — mailbox, DNS, migration ]".
6. **Diagram as the hero background** (Restless; Relato). Draw the mail path (DNS records -> MX -> mailbox -> client) as boxes and hairline connectors behind or under the H1, with a few animated dashed strokes for "messages in flight".
7. **Put real UI inside the H1** (Cal.com; Liveblocks). For example a small inline envelope/mailbox chip or a live address chip ("you@yourcompany.com") between words.
8. **A live number in a mono chip above the H1** (Ramp). Only with a real, verifiable figure (for example uptime from a status page or messages delivered), never invented.
9. **Product label + H2 + panel + three columns + quote, repeated** (Dub; Linear; Plain). One module, used for Mail, Calendar, Contacts, Admin, Migration.
10. **Spec block next to every demo** (Rive "RUNS ON / USE CASE"; Resend's SDK tabs and DMARC/BIMI list). Under each product panel: protocols (IMAP, SMTP, CalDAV, CardDAV, JMAP), auth (SPF, DKIM, DMARC), export formats.
11. **The letterbox mark as a giant footer object** (Browserbase giant "B" with a cut bar; Superhuman footer wordmark). A full-width ink-blue D with the slot, cropped by the footer edge.
12. **Colour-blocked full-bleed bands for set pieces** (Plain, Granola, Inngest). One ink-blue band (dark mode accent #8C91FF on it for text links) for the migration or security story; edges stay straight or use Inngest's square-pixel dissolve, which is still flat.
13. **Extreme type moments, sparingly** (Granola 160px "For the doers"; Attio 96px "Universal Context™"; Maritime 104px Geist at -0.05em). One or two lines at 120-160px Geist per page, tracked about -0.05em.
14. **An agent path next to the human CTA** (Cal.com "For Agents: Read cal.com/auth.md"; Clerk/Steel "Copy prompt"; Maritime "Copy instructions for your agent"). For a workspace product: "Set up with your agent" that copies DNS/migration instructions.
15. **Hatch and grid as section texture instead of tint** (GrayPass 125deg hatch; Axiomat 5% grid; Phone Harness 10% grid). Alternate plain paper sections with a 1px hatch or grid section instead of grey fills or gradients.

Not to copy: radial glows and aurora washes (Linear, Raycast, Retool, Attio, Telli), WebGL objects and neon borders (Resend, Liveblocks, Framer), photographic heroes (Mercury, Superhuman). They conflict with the flat rule and several of them are interchangeable across the category.

## Part 3: Navigation, mega-menus and footers (3 Dec 2026)

### Method

- Playwright + installed Chrome (headless). Scripts in `/tmp/nav_research/` (`desktop.mjs`, `mobile.mjs`, `kb2.mjs`-`kb5.mjs` for keyboard re-tests, `sticky.mjs` for scroll behaviour). Raw data per site: `/tmp/nav_research/data/<site>.json` and `<site>_mobile.json`.
- Screenshots in `research/nav/`: `<site>_menu_<name>.png` (1440x900, menu open), `<site>_scrolled.png` (after 800 px of wheel scrolling), `<site>_footer.png` (footer element), `<site>_mobile_menu.png` and `<site>_mobile_menu_sub.png` (390x844 at 2x, menu open, then one group expanded).
- Hover test: mouse moved onto the trigger, `aria-expanded` (or newly visible links) polled every 40 ms. "Open delay" below is time from the pointer arriving to the menu being open, so it includes any hover-intent delay. Accuracy about ±40 ms.
- Keyboard test: trigger focused by Tab from the top of the page, then Enter, Space, ArrowDown, each followed by Escape. Recorded: opens, where focus is, whether Escape closes, whether focus returns to the trigger.
- Elevation and timing values are computed styles of the open panel.
- Pages tested: stripe.com, linear.app, vercel.com, notion.com, attio.com, superhuman.com, proton.me/business, fastmail.com, intercom.com, ramp.com, workspace.google.com/business/, microsoft.com/en-us/microsoft-365/business.

Capture caveats:
- Linear mobile: the menu button (`aria-haspopup="dialog"`) never set `aria-expanded="true"` and the page went blank in repeated attempts (tap, click, keyboard). There is no Linear mobile screenshot.
- Linear desktop keyboard: Enter, Space and ArrowDown did not open the menu in 4 fresh-page tests. One earlier run looked like it opened, but a menu left open by the click test probably caused that, so I don't count it. Ramp desktop keyboard: Enter opened the menu in 2 of 4 fresh-page tests. Treat both as inconsistent.
- Ramp's "Featured" image did not load in the capture (the slot is blank grey in `ramp_menu_products.png`).
- Microsoft 365: the default Playwright screenshot timed out waiting for fonts on mobile, so the mobile shots were taken through the Chrome DevTools protocol.
- Mobile menus on Intercom, Ramp, Attio and Proton only opened after an extra 2.5 s wait (hydration) and with a touch tap.

### Per site

#### Stripe

- Top level: Products, Solutions, Developers, Resources (buttons with chevrons), Pricing (link). Utility: Sign in (outlined), Contact sales (filled, chevron). An announcement bar sits above ("OpenRouter is now part of Stripe ... Learn more").
- Products menu (1262 px, almost the full container): four headed columns, Payments, Revenue, Money Management and Embedded Finance, plus a tinted right column "More" (Product roadmap, Radar, Atlas, Climate, Identity). Items are a blue title over a grey description, with no icons, e.g. "Payments / Online payments", "Billing / Recurring revenue", "Tax / Sales tax & VAT automation". Descriptions: median 21 characters, maximum 51.
- Spotlight: an event card at the bottom of the More column (image, "Stripe Sessions 2027", "Join us in San Francisco to see what's next for the AI economy.", "Register now >"). A footer strip reads "See all products".
- Solutions: By stage (2), By use case (13), By industry (11), Ecosystem (2), all titles only. Developers: Documentation (4), Guides (7), Resources (4, including "API status"). Resources: Learn, Support, Company, Contact.
- Elevation: a white card with 6 px bottom radius, a 1 px `#E5EDF5` border and a large soft shadow (`0 18px 36px -18px rgba(0,0,0,.1), 0 30px 45px -30px rgba(50,50,93,.25)`). The page behind washes out.
- Behaviour: opens on hover (about 135-155 ms) and on click. A click-opened menu stays open after the mouse leaves. Animation: opacity 0.25 s plus transform 0.5 s, `cubic-bezier(.4,0,.2,1)`.
- Keyboard: `<button aria-expanded>`. Enter, Space and ArrowDown all open it, and focus stays on the trigger. Tab goes into the panel. Escape closes and returns focus to the trigger.
- Scroll: the header is not sticky (position relative) and scrolls away. Height 64 px, plus the 36 px announcement bar.
- Mobile: a full-screen sheet below the announcement bar, with body scroll locked. Groups drill down (chevron, then a sub-screen with a "Back" button). Sign in is a list row. Below the list is a bordered "See all products / Explore our full product catalog" card. Start now (filled) and Contact sales (outlined) are pinned side by side at the bottom.
- Footer: four visual columns separated by dashed rules, with 8 headed groups: Products and pricing (31 links), Solutions (27), Integrations and custom solutions (3), Resources (12, legal links included here), Developers (7), Company (6), Support (3), and a Sign in link. Below them: a newsletter row ("Get industry insights and updates from Stripe", email field + Continue, consent text), a region selector "United States (English)" with a globe icon, and "© 2026 Stripe, LLC.". No social links. Status appears only as an "API status" link.

#### Linear (dark)

- Top level: Product, Resources (buttons), Customers, Pricing, Now, Contact (links). The whole cluster sits right-aligned next to Log in and Sign up (light pill).
- Product menu (860 px, anchored under the triggers): a 2x2 grid of title + two-line description, with no icons, e.g. "Intake / Bring requests and context in from every tool you use", "AI and automations / Agents that follow work from conversation to code". Descriptions: median 46 characters, broken onto two lines on purpose. A right column of plain links: Integration directory, Changelog, Mobile, Security.
- Spotlight: a bottom strip, "New  Bring your own key (BYOK) ... Learn more ->".
- Resources: About, Careers, Docs, Developers (title + two-line description), plus links Switch to Linear, For enterprise, For startups, Download.
- Elevation: panel `rgba(8,9,10,.9)`, 1 px `rgba(255,255,255,.08)` border, 14 px radius, inner card `rgba(255,255,255,.05)`. It has a shadow (`0 8px 32px #08090A`), but it is the page colour, so on the dark page the border does the visible work.
- Behaviour: opens on hover almost at once (under 40 ms) and on click. A click-opened menu stays open on leave. Animation about 0.18 s.
- Keyboard: `<button aria-expanded>`, but it did not open from the keyboard in fresh-page tests (see caveats), so Escape and focus return could not be tested reliably.
- Scroll: fixed, 73 px, transparent with `backdrop-filter: blur(20px)` and a 1 px bottom rule. No change on scroll.
- Mobile: not captured (see caveats).
- Footer (dark): 6 columns: Product (6), Features (9), Company (7), Resources (8, including Status), Connect (5: Contact us, Community, X (Twitter), GitHub, YouTube), Legal (5: Privacy, Terms, Other Policies, DPA, AUP). No language selector.

#### Vercel

- Top level: Products, Resources (buttons), Enterprise, Pricing (links). Utility: Get a Demo (outlined), Log In (outlined), Sign Up (black).
- Products menu: a full-width sheet (1440 px) that continues the header background. Three headed columns, Agent Stack (6), Core Platform (7) and Tools (6), with large titles only: no descriptions, no icons, and ↗ on external items (Domains, v0). Resources: Learn (5), Build (5), Explore (5, Community ↗). There is no spotlight.
- Elevation: none. The sheet is flat `#FAFAFA`, separated from the page by a 1 px line, and the page underneath is dimmed. This is the closest of the twelve to a flat menu.
- Behaviour: hover (about 95 ms) and click. A click-opened menu closes when the mouse leaves. Opacity transition 0.3 s, `cubic-bezier(.4,0,.2,1)`.
- Keyboard: `<button aria-expanded>`. Enter moves focus to the first link ("AI SDK") and ArrowDown moves through links. Escape closes and returns focus to the trigger.
- Scroll: sticky, 64 px. At the top the background is transparent. After scrolling it becomes `#FAFAFA` with a 1 px line (`0 1px 0 rgba(0,0,0,.08)`). The height does not change.
- Mobile: a full-screen panel under the 64 px header. The button label changes from "Open menu" to "Close menu" and `aria-expanded` is set. Products and Resources expand inline. Get a Demo, Log In and Sign Up follow the list as full-width stacked buttons, not pinned.
- Footer: 12 headed groups in a 6-column grid, 2 rows: Agent Stack (7), Core Platform (5), Security (4), Tools (6), Frameworks (9), SDKs (6), Build (7), Learn (8), Explore (5), Company (10), Legal & Trust (8), Social (5: GitHub, X, LinkedIn, YouTube, Instagram). "New" pills sit next to links. A live status line, blue dot + "ALL SYSTEMS NORMAL." in mono caps, links to vercel-status.com. Theme switcher (system/light/dark). No language selector.

#### Notion

- Top level, left: Product, How to, Enterprise (plain links, no menu), Resources (the only menu). The logo is centred. Right: Pricing, Request a demo, a Log in icon, Try Notion (blue). There is an announcement bar above ("New  Introducing Notion Notetaker  Learn more ->").
- Resources menu (870 px card): three columns with small grey headings: "Notion for" (Enterprise, Small businesses, Startups, Developers, set large and bold), "Discover" (6 links) and "Learn" (3). No descriptions.
- Spotlight: a bottom strip with an icon, "New: Agent can build forms. See what's new ->" on the left and "Download the Notion app ->" on the right, above a 1 px rule.
- Elevation: white, 1 px `rgba(0,0,0,.1)` border, 8 px radius, a very faint 4-layer shadow (maximum alpha .04).
- Behaviour: hover (opens at once) and click. A click-opened menu closes on leave. Opacity + transform 0.25 s.
- Keyboard: `<button aria-expanded>`. Enter and Space open it, ArrowDown does not. Escape closes and returns focus.
- Scroll: the announcement bar scrolls away. The 64 px white nav is sticky and does not change.
- Mobile: a full-screen overlay. The label changes from "Open navigation" to "Close navigation". Resources is an accordion with `aria-expanded`. Try Notion stays in the header, and Request a demo and Log in sit at the bottom.
- Footer: logo plus a serif quote ("We shape our tools, and thereafter our tools shape us." Marshall McLuhan). Four columns with small grey headings: Product (6 + "Explore more ->"), Resources (6), Company (6, including Status, Terms & privacy), Notion for (4). Bottom row: "© 2026 Notion Labs, Inc.", Cookie settings, and a bordered "English (US)" language pill. No social links.

#### Attio

- Top level: Platform, Resources (buttons), Developers, Customers, Pricing (links). Utility: Sign in (outlined), Start for free (dark). There is an announcement bar ("The new architecture for agentic revenue is here ->").
- Platform menu (1064 px): three columns with small grey headings, Context (5), Orchestration (5) and Ecosystem (3). Items are a title + one-line description, e.g. "Universal Context / The AI context layer", "Workflows / Orchestrate any revenue motion". Descriptions: median 27 characters, maximum 31. No visible icons.
- Spotlight: a right column on a light grey inset panel. "Attio for" lists Slack, ChatGPT, Claude; "Get started" lists Attio 101, Startup program, Talk to sales, Hire an expert.
- Resources (536 px): Support (4, with descriptions), Partners (3), Company (Changelog, Announcements, Engineering blog, Careers).
- Elevation: white at 95% opacity, 16 px radius, a 1 px ring drawn with box-shadow (8% ink) plus a faint 5-layer shadow (maximum alpha .05).
- Behaviour: hover (about 15-20 ms) and click. A click-opened menu stays open on leave. Opacity + translate 0.15 s, `cubic-bezier(.65,0,.35,1)`.
- Keyboard: `<button aria-expanded>`. Enter moves focus to the first item and ArrowDown to the next. Escape closes and returns focus.
- Scroll: the nav and the announcement bar stay sticky together (116 px in total), with a 1 px bottom border. No change on scroll.
- Mobile: a panel under the header that slides in (transform 0.5 s, `cubic-bezier(.32,.72,0,1)`). Platform and Resources are accordions, and the expanded items keep their descriptions. No Sign in or CTA was visible in the first viewport of the open menu.
- Footer (near-black): 6 headed columns: Platform (5), Company (8), Import from (6: Salesforce, Hubspot, Pipedrive, Zoho, Excel, CSV), Attio for (2), Apps (9), Resources (7, including System status, Trust Center). Legal row: "© 2026 Attio Ltd. All rights reserved.", Services Agreement, Privacy Policy, LLMs, Cookie settings. Social: LinkedIn, Twitter, YouTube.

#### Superhuman

- Top level: Products, Solutions, AI, Resources, Pricing (all buttons with `aria-haspopup="menu"`), Love (link). Utility: Contact sales (text), Sign in (outlined, also a dropdown).
- Menus are small dropdowns (220-500 px wide) anchored to the trigger: Products (7 titles), Solutions ("For your team" 6, "Use cases" 5), AI ("Agents" 4, "Connections" 3), Resources (7), Pricing (4). Titles only, no icons, no spotlight. The focused item gets a blue rounded outline.
- Elevation: white, 16 px radius, a 1 px ring drawn with box-shadow plus a 6-step layered shadow (alpha .02-.04).
- Behaviour: click only, hover does not open. No transition was detected.
- Keyboard: ARIA menu pattern. Enter, Space and ArrowDown open the menu and move focus to the first `menuitem`, and arrows move between items. Escape closes and returns focus to the trigger. Tab from inside leaves the menu for the next trigger.
- Scroll: sticky, 67 px, white, 1 px bottom border. No change on scroll.
- Mobile: a full-screen `<dialog>`. The hamburger has no `aria-expanded`. Every group is an accordion. Contact sales and Sign in sit at the bottom.
- Footer (dark red-brown `#421D24`): Products (7), Company (14, including Status), Legal (5), Connect (6: LinkedIn, X, TikTok, Instagram, Threads, Facebook).

#### Proton (proton.me/business)

- Top level: Personal, Business, Download, Discover Proton, Resources (buttons), Pricing (link). Utility: "EN" language menu (globe icon), Get started (filled), Contact sales (text). The active section (Business) has a tinted pill.
- Business menu (a full-width sheet): a product column of 10 items. Each has a bordered square app icon in the product's colours, a title (category) and a sub-line (product name), e.g. "Business email / Proton Mail", "All-in-one business suite / Proton Workspace". Further columns: Industries (Tech, Healthcare, Nonprofits, News and media), Business resources (Trust center, HIPAA, GDPR, Data Breach Observatory, ISO 27001, Case studies, Business blog) and Switch from (Microsoft 365, Google Workspace).
- Spotlight: a dark card on the right with an app-icon grid, "Proton Workspace / Your whole team, one encrypted workspace" and a white "Explore Workspace" button. A footer strip with arrow links: "Discover Proton for Business ->", "Business plans ->". The Personal menu has its own card ("Proton / Choose an internet where your privacy comes first / Create a free account"). The Download menu has "Scan to get the mobile app" (QR).
- Elevation: a full-width white sheet attached to the header, 12 px bottom radius, small tinted shadow (`0 4px 8px rgba(74,45,197,.1)`).
- Behaviour: hover with a noticeable delay (about 325-350 ms) and click. Height + clip-path animation 0.32 s.
- Keyboard: `<button aria-expanded>`. Enter and Space open it, ArrowDown does not. Escape closes and returns focus. Tab enters the panel.
- Scroll: sticky, 48 px. It hides when scrolling down and comes back when scrolling up.
- Mobile: a full-screen nav that drills down (Back + section title). Sign in is in the list. Get started and an "English" selector are at the bottom.
- Footer (deep purple): the address (Proton AG, Route de la Galaise 32, Geneva), then Products (8), Resources and support (9, including "Switch to Proton", "GDPR compliance"), Company (7), Connect (help, partners, press, contact, System status, report links). An "English" language selector. Legal row: Privacy Policy, Terms & conditions, Transparency report, "© 2026 Proton AG. All rights reserved.". Social: X, YouTube, LinkedIn.

#### Fastmail

- Top level: Product tour, For business (links), Support & Resources (the only menu), Pricing. Utility: Log in (text), Try for free (blue filled).
- Support & Resources (943 px): columns Support (4: help center, contact support, System status, report a security issue), How to (8: Move from Gmail, Outlook, Yahoo, Proton, HEY; Get email for your domain; Stop spam; Achieve inbox zero) and Resources (5). Spotlight: "Get fast, private email on all your devices. Download the app".
- Elevation: white, 14 px radius, soft shadow (`0 15px 17px -3px rgba(27,30,32,.08)`, ...).
- Behaviour: built with `<details>/<summary>` (the trigger is a `<p>` inside the summary). Click only. Escape does not close it.
- Scroll: sticky, 66 px, white, 1 px bottom border.
- Mobile: the hamburger is a CSS checkbox (`<input>`). It opens a 320 px drawer from the right. Support & Resources is an accordion. Log in and Try for free sit at the bottom.
- Footer (navy): the tagline "Email and calendar made better", then Product (5), How to (8), Support & Resources (7), Company (7). Bottom row: ©, System status, Terms of service, Privacy policy. Social: Mastodon, X, LinkedIn, Facebook.

#### Intercom

- Top level: Product, Customers, Resources (buttons), Pricing. Utility (5 items): Log in, Contact sales, View demo (text), Start free trial (black), "Fin AI Agent ->" (outlined), behind a vertical divider. There is an announcement bar ("Introducing Fin 4 ...").
- Product menu (642 px): two columns split by a 1 px vertical rule. "Explore all products" (Intercom helpdesk, Fin AI Agent ↗), "Platform" (Channels, Integrations, Safety & security) and "Intercom capabilities" (7). Items are underlined links with a 1 px left rule per group. No descriptions, no icons.
- Customers (322 px): a lead link "Meet our customers -> The world's most AI-forward companies run on Intercom", then industries and company sizes. Resources: Learn (7), Support (3), Company (2), most with ↗.
- Elevation: white, 1 px `#D3CEC6` border, 8 px radius, no shadow. Fully flat.
- Behaviour: hover (opens at once) and click. A click-opened menu stays open on leave. Opacity + translate 0.2 s.
- Keyboard: `<button aria-expanded>`. Enter, Space and ArrowDown open it, and focus stays on the trigger. Tab enters the panel. Escape closes and returns focus.
- Scroll: fixed, 108 px (including the announcement bar), white. No change on scroll.
- Mobile: a panel under the header. Product, Customers and Resources are accordions with triangle markers and 1 px row rules. Log in and Contact sales are text links, then View demo (outlined) and Start free trial (filled), full width.
- Footer: 10 uppercase-headed groups: HELPDESK FEATURES (10), FIN FEATURES (3), PRICING (2), SOLUTIONS (4), LEARN (7), EVALUATE (4), SUPPORT (5, including Status), PROGRAMS (3), INTERCOM IN ACTION (4), COMPANY (3). A "Select your language" control. Terms, Privacy, Security, Your Privacy Choices.

#### Ramp

- Top level: Products, Customers, Partners, Resources (buttons), Pricing. Utility: Sign in (button with `aria-haspopup="dialog"`), See a demo (lime), Get started (black).
- Products menu (1312 px): 6 groups with uppercase grey headings and a 1 px rule, in a 3x2 grid: CARD & EXPENSE, PROCURE TO PAY, BANKING & INVOICING, ACCOUNTING & DATA, FINANCE PLATFORM, AI PLATFORM. Items are a 40 px square tinted tile with a monochrome line icon, a title and a one-line description, e.g. "Corporate Cards / Easy issuing, built-in controls", "Accounts Payable / A month of AP done in minutes". Descriptions: median 28 characters.
- Spotlight: a right "FEATURED" column on light grey ("Introducing Glass by Ramp / The AI workspace where knowledge compounds."; the image did not load). Customers has three story cards (e.g. "ElevenLabs goes global on one system / New countries plug in, not start over.") and "All customer stories", then BY COMPANY SIZE and BY INDUSTRY.
- Elevation: white, 12 px bottom radius, a heavy 6-layer shadow, and the page dims.
- Behaviour: hover with a delay (about 225-350 ms) and click. The panel's width and height animate 0.3 s between menus. The content fades and rises in (0.25 s / 0.5 s).
- Keyboard: `<button aria-expanded>`. When it opened, Escape closed it and returned focus. Opening was inconsistent (see caveats).
- Scroll: fixed, 62 px, `rgba(255,255,255,.5)` with a 1 px 5% border. It switched to a dark version over the dark footer (visible in `ramp_footer.png`).
- Mobile: a panel under the header that drills down (Back). Sign in and See a demo sit side by side at the bottom, with Get started full width under them.
- Footer (dark): 6 columns: an unheaded company list (10), Products (17), Platform (11), Partners (8), Solutions (4), Free tools and resources (16). The legal row (Terms of Service, Editorial Guidelines, Privacy Policy, Manage Preferences) is followed by long regulatory disclosures, the address, app store badges, LinkedIn, X, Facebook, and an email capture "Get started for free". No status link.

#### Google Workspace

- Top level: Solutions, Products, Industries (`<details>/<summary>`), AI, Pricing (links), Resources (summary). Utility: a search icon, Admin console (text), Contact sales (outlined), Get started (blue).
- Products menu: a full-width sheet with 3 columns of product items: a full-colour product logo, a title and a one-line description, e.g. "Gmail / Custom business email", "Voice [Separate Plan] / Cloud-based phone plans". On the right, a grey column lists AI solutions, Workspace Intelligence, Security, Add-ons and See more apps, and has a close (X) button. Solutions: FOR INDIVIDUALS, FOR BUSINESS, FOR ENTERPRISE (title + description). Industries: INDUSTRIES, DEPARTMENTS. Resources: DISCOVER, LEARN, CONNECT. Descriptions: median 23 characters.
- Elevation: the sheet itself is flat white. The header has a shadow (`0 2px 6px rgba(0,0,0,.12)` + inset 1 px line). The page dims.
- Behaviour: click only, no `aria-expanded` (native `<details>`). Enter and Space open it. Escape does not close it.
- Scroll: fixed, 64 px, white with shadow at all times.
- Mobile: hamburger on the left. A drawer `<dialog>` over a 50% black scrim, with nested accordions three levels deep (Solutions > For Individuals > Overview). Admin console, Contact sales and Get started follow the list.
- Footer: 9 headed groups, including Included applications (19), Security and management (4), Solutions (13), Pricing, Add-ons, Workspace Migration (6), Resources (11), Learning and support (9, including "Google Workspace Dashboard" status) and More from Google (6). Follow our Blog. Social: X, YouTube, LinkedIn, Instagram, Facebook. A language list. Privacy, Terms, About Google, Google Products, Help.

#### Microsoft 365 for business

- Header: Microsoft logo | "Microsoft 365 for business" (product wordmark), then Products, Resources, More (buttons, `aria-haspopup`) and Plans and pricing (link). Utility: Search, Contact Sales (text), Try for free (black), Admin center (outlined), Sign in + avatar.
- Products menu (1170 px): grey `#F2F2F2` sheet with a 1 px dark bottom border and no shadow. Six bold-headed columns: For individuals, For business, For enterprise, Microsoft Copilot, Apps and services, Related products. Titles only, many of them pricing links ("Pricing for business", "Microsoft 365 Business Premium with Copilot"). "See all apps and services". Resources (390 px): General resources, Learning resources. More: a single row "Support >".
- Behaviour: click only. Enter and Space open it, and Escape closes it and returns focus (Products). On "More", `aria-expanded` stayed false and Escape did not close it.
- Scroll: the global header is not sticky. After scrolling, a sticky in-page section bar appears (Overview, Pricing, Features, Resources, Get started + "Compare plans and pricing" filled + "Try Copilot for free" outlined).
- Mobile: there is no hamburger. The "Microsoft 365 for business" wordmark is a toggle that opens a list (Home, Products, Plans and pricing, Resources, Support, Contact Sales, Try for free, Admin center). Products expands inline.
- Footer: the global Microsoft footer, 6 headed columns (What's new, Microsoft Store, Education, Business, Developer & IT, Company), "English (United States)", Your Privacy Choices, Consumer Health Privacy, Sitemap, Contact Microsoft, Privacy, Terms of use, Trademarks, Safety & eco, Recycling, About our ads, "© Microsoft 2026". No social links, no status.

### Cross-cutting summary

| Site | Menus | Panel width | Anatomy | Spotlight | Opens on | Open delay | Esc + focus return | Elevation | Sticky (height) | Mobile |
|---|---|---|---|---|---|---|---|---|---|---|
| Stripe | 4 | 1262 | title + desc, no icon | event card + "See all" strip | hover + click | ~140 ms | yes / yes | border + big shadow | no (64) | drill-down, CTAs pinned |
| Linear | 2 | 860 | title + 2-line desc | "New" strip | hover + click | ~0 | not testable (kbd open failed) | border, dark | fixed (73), blur | not captured |
| Vercel | 2 | 1440 sheet | title only | none | hover + click | ~95 ms | yes / yes, focus into panel | none, 1 px line, dim | sticky (64), bg on scroll | full screen, inline CTAs |
| Notion | 1 | 870 | title only | "New" + download strip | hover + click | ~0 | yes / yes | border + faint shadow | sticky (64) | full screen, accordion, CTAs bottom |
| Attio | 2 | 1064 / 536 | title + desc | grey side panel | hover + click | ~15 ms | yes / yes, focus into panel | ring + faint shadow | sticky (116 incl. bar) | accordion |
| Superhuman | 5 | 220-500 | title only | none | click | n/a | yes / yes, ARIA menu | ring + layered shadow | sticky (67) | full-screen dialog, accordion |
| Proton | 5 | 1440 sheet | icon + category + product | dark card + arrow links | hover + click | ~330 ms | yes / yes | small tinted shadow | hide on scroll down (48) | drill-down |
| Fastmail | 1 | 943 | title only | download app | click (`details`) | n/a | no | shadow | sticky (66) | right drawer 320 px |
| Intercom | 3 | 642 / 322 | underlined title | lead link | hover + click | ~0 | yes / yes | 1 px border only | fixed (108 incl. bar) | accordion, CTAs inline |
| Ramp | 4 | 1312 | icon tile + title + desc | "Featured" column | hover + click | ~225-350 ms | yes / yes (kbd open flaky) | heavy shadow + dim | fixed (62), translucent | drill-down, CTAs pinned |
| Google | 4 | 1440 sheet | colour logo + title + desc | grey side column | click (`details`) | n/a | no | header shadow + dim | fixed (64) | left drawer, nested accordion |
| M365 | 3 | 1170 | title only | none | click | n/a | yes / yes (Products) | none, 1 px bottom border | no; sticky section bar | wordmark toggles list |

Patterns:
- No header changed height on scroll. The only scroll change seen was Vercel's background (transparent to solid + 1 px line) and Proton hiding on scroll down.
- 10 of 12 use `<button aria-expanded>` triggers. Google Workspace and Fastmail use `<details>`, which gives no `aria-expanded` and no Escape. Superhuman uses the ARIA `menu` pattern, which moves focus into the menu and changes how Tab works.
- Every button-based trigger whose keyboard opening could be tested closed on Escape and returned focus to the trigger. The one exception was Microsoft's "More".
- Title + description menus keep descriptions short: medians are 21 (Stripe), 23 (Google), 27 (Attio) and 28 (Ramp) characters. Linear is the exception at about 46, broken onto two lines on purpose.
- Icons, where used, sit in a fixed square: Ramp's tinted tile with a monochrome glyph, Proton's bordered square, Google's bare full-colour logos.
- The utility area runs from secondary to primary, with the filled CTA at the far right (Stripe, Attio, Vercel, Ramp, Google, Linear). Intercom (5 items) and Microsoft (6) are the crowded cases.
- Footers: 4-6 headed columns on product-led sites (Linear 6, Notion 4, Attio 6, Fastmail 4, Superhuman 4). Big platforms run 8-12 groups (Vercel, Stripe, Intercom, Google). Status appears as a link on most sites and as a live indicator on Vercel only.
- Email-specific: Proton ("Switch from: Microsoft 365, Google Workspace") and Fastmail ("Move from Gmail / Outlook / Yahoo / Proton / HEY") put migration paths in the nav itself.

### Elevation and our flat rule

How each site lifts the menu off the page:
- Shadow-led: Stripe, Ramp, Fastmail, Superhuman, Attio and Notion (the last three use very faint layered shadows plus a 1 px ring or border).
- Border-only or flat: Intercom (1 px warm grey border, 8 px radius, no shadow), Microsoft (grey sheet with a 1 px bottom border), Vercel (a sheet in the header colour with a 1 px line and the page dimmed), Linear (1 px light border on dark), Google (flat sheet, but the shadow is on the header).

A flat alternative for us, combining the Intercom and Vercel approaches:
- An anchored panel on paper, 1 px border in ink at about 12% opacity, 10-12 px radius, no shadow.
- Separate the panel from the page with contrast between two paper tones, not with depth. Panel = page paper; the aside (spotlight) column = a slightly darker paper tint split off by a 1 px vertical rule (Stripe "More", Attio, Ramp "Featured" do this with tint).
- If the page behind needs to recede, use a flat scrim: solid paper at about 60% opacity, no blur, no gradient. Vercel and Google dim the page in the same way.
- Show the open state on the trigger with a flat tinted pill (Attio, Proton, Notion), not an underline glow.

### Recommendations for our nav

1. Top level: 3 menu triggers plus 1-2 plain links (Pricing, and a direct link such as Customers or Security). The observed range is 1-5 menus, and the strongest product-led sites use 2-4 (Linear 2, Vercel 2, Attio 2, Intercom 3).
2. Width: anchor the panel under its trigger at 640-880 px for 2-3 columns (Intercom 642, Linear 860, Notion 870). Use a container-width panel (about 1200 px) only for a 4-column product menu (Stripe 1262, Ramp 1312).
3. Columns: up to 3 content columns plus 1 aside column for the spotlight. Give each column a small grey heading in sentence case, not uppercase (Attio, Notion). Keep 3-5 items per column. Attio's 5 is the comfortable maximum, and Stripe's 10 per column reads as a sitemap.
4. Item anatomy for the product menu: title (14 px, ink) + one-line description of at most 32 characters, never wrapping. Attio's median is 27 and maximum 31; Ramp's median is 28. Example form: "Mail / Your domain, your inbox". Resources menus can use titles only (Vercel, Notion).
5. Icons: a monochrome line glyph in a 32 px square tile with a 1 px border, in ink blue, on paper. This follows Ramp's tile and Proton's bordered square, without Google's full-colour logos. Use them only in the product menu and leave the other menus as text.
6. Spotlight: one per menu, in the aside column on the tinted paper. Content should be text-first so it never depends on an image loading (Ramp's featured image was blank in our capture). Good uses: "What's new" with a date, "Switch from Google Workspace / Microsoft 365" (Proton), "Import your mail" (Fastmail's "Move from ..." list). End with a single arrow link.
7. Bottom strip in large menus: one row under a 1 px rule with "See all features ->" on the left and "Changelog ->" on the right (Stripe "See all products", Linear "New ... Learn more", Notion "See what's new").
8. Hover intent: open after about 120 ms (Stripe 135-155 ms, Vercel about 95 ms). Instant opening (Linear, Notion, Intercom) catches pointers passing on their way to the CTA, and 300 ms or more (Proton, Ramp) feels slow. Close about 200 ms after the pointer leaves both the trigger and the panel. Once one menu is open, switching to the next trigger should be instant.
9. Animation: opacity + 4 px translate-Y over 150-200 ms, ease-out (Attio 0.15 s, Intercom 0.2 s, Notion 0.25 s). Don't animate height or width (Proton, Ramp). Use no animation under `prefers-reduced-motion`.
10. Triggers: use `<button type="button" aria-expanded aria-controls>`, opening on both hover and click. A click-opened menu stays open until Escape, an outside click or another trigger (Stripe, Attio, Intercom). Don't use `<details>` (no Escape, no `aria-expanded`: Google, Fastmail) or `role="menu"` for link lists (Superhuman). Use the disclosure pattern.
11. Focus: Enter and Space open the menu with focus left on the trigger, Tab moves into the panel in reading order, and Escape closes and returns focus to the trigger. Every button-based site we could test does this, except Microsoft's "More". Add ArrowDown to open (Stripe, Vercel, Attio, Intercom). Test that opening works on a fresh page load, since Linear and Ramp failed that in our runs.
12. Header: sticky, 64 px, with no compaction on scroll (none of the 12 compact). At the top of the page it is transparent on the paper. After about 8 px of scroll it becomes solid paper with a 1 px ink rule at about 8% (Vercel). Don't blur (Linear, Ramp), keep a shadow (Google) or hide on scroll (Proton). Don't use an announcement bar that stays sticky with the nav (Attio 116 px, Intercom 108 px).
13. Utility area: at most 3 items, ordered Sign in (text) -> Contact sales (outlined) -> primary CTA (filled ink) at the far right. This matches Stripe, Attio, Ramp, Google and Vercel. Intercom's 5 and Microsoft's 6 look crowded.
14. Mobile: a full-screen sheet under the header with body scroll locked. Use accordions, not drill-down, because with 3 groups everything stays on one screen (Notion, Attio, Intercom, Superhuman). Use 56 px rows split by 1 px rules. Pin Sign in and the primary CTA at the bottom (Stripe, Ramp, Notion, Superhuman). The hamburger should swap its label between "Open menu" and "Close menu" and set `aria-expanded` (Vercel, Notion).
15. Footer: 5 headed columns (Product, Switch from, Resources, Company, Legal), 4-7 links each. Linear and Attio use 6 columns, Notion and Fastmail 4. The bottom row holds ©, Privacy, Terms, DPA, a status link with a live dot (Vercel's "ALL SYSTEMS NORMAL." pattern, set as plain text and dot, no glow) and a bordered language pill (Notion "English (US)"). Social links are optional, and few if any; Stripe and Notion have none. Put "Move from Gmail / Outlook / Google Workspace / Microsoft 365" in the footer as well, as Fastmail and Proton do.
