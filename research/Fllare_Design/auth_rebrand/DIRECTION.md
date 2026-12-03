# Fllare auth rebrand: direction (1 Dec 2026)

Screenshots of the references are in `research/` (captured with Playwright and Chrome at 1440×900).

## What the trusted products do

| Product | What makes it feel real | What we take |
|---|---|---|
| **Intercom** (`intercom_signin`) | Paper background (#FAF9F6), a plain form with no decoration, and a single framed "New release" card beside it: a real product moment in a flat card with a hairline border, a mono eyebrow and one sentence. A "Your Privacy Choices" link sits in the corner. | The split layout: the form on paper and one framed product card. An eyebrow, a headline and a quiet privacy link in the footer. |
| **Linear** (`linear_login`, `linear_privacy`) | Almost nothing on screen. Confident, short copy. Legal pages use a large display title, a mono "effective date" and a numbered TOC in mono. | The legal reading layout: display title, mono version and date, numbered TOC, 720px column. |
| **Stripe** (`stripe_register`) | The dashboard sits behind the signup, so you see the product you're about to get. The marketing opt-in is unticked by default. | Show the real app, not a stock illustration. No pre-ticked consent and no dark patterns. |
| **Attio** (`attio_login`) | A split card with a calm right panel and plain legal text under the form. Its customer quote only works because it's real. | The calm brand panel. We **don't** take the testimonial: we have no customers to quote, so we use true product facts instead. |
| **Notion / Vercel** | Identifier-first: email first, then the methods that domain uses. SSO buttons with real provider marks. Terms and Privacy linked in small type. | Our identifier-first flow and SSO buttons stay. The footer carries the legal links. |
| **Proton** (`proton_login`) | A product family row and "Privacy by default." under the form. "Trouble signing in?" and a help bubble in the corner. | A "Need help?" path that is calm and specific. That's the stuck helper. |
| **Fastmail** (`fastmail_signup`) | Every field has a helper sentence ("The name we'll put on email you send"). Plain-English rules. | Helper text that says *why* a field is asked. We already do this in signup and keep it. |
| **HEY** (`hey_signin`) | Big, friendly headline ("Welcome back. Let's sign in."). Forgot-password copy that reassures. | Human headlines. Honest copy where there is no self-serve reset ("your admin resets it"). |
| **Superhuman** | A single statement and a single action. | Fewer words in the panel: one headline, three facts. |

## The direction: "Paper desk"

- **Layout.** Desktop is a split: the form on paper (left, up to 400px wide) and a brand panel on panel (#F1EEE9, right) with a hairline between them. Phones stack: form first, then a short brand strip with the illustration and the facts. No cards around the form and no modal walls.
- **Brand panel.** It has three layers, all true:
  1. A mono eyebrow ("FLLARE WORKSPACE") and a display headline in Geist at -0.04em.
  2. A **real screenshot** of Fllare Mail, or Calendar on the calendar-related screens, from the running app with the demo workspace. It's framed flat with a 1px hairline, radius 8, no shadow, bleeds off the panel's right edge like a desk surface, and swaps light and dark with the theme. It's served as AVIF and WebP with a PNG fallback at 960, 1440 and 1920 widths, lazy-loaded off the critical path.
  3. **Three product facts** that are true of what is built: mail, calendar, contacts and files on your own domain; two-step sign-in, app passwords and an audit log; tracking images blocked by default.
- **Illustration.** Original line art drawn from the logo: the lit L's slanted cut becomes the **envelope flap**. Inbox rows, a calendar block and a file card are drawn in ink strokes (1.5px) on paper fills, and one shape per drawing takes the deep ink blue. No gradients, shadows or people, and no place imagery, so it stays global. The SVGs use theme tokens, so they invert cleanly in dark mode.
- **Type and colour.** Geist with Geist Mono eyebrows. Ink #111 on paper. The **only** accent is deep ink blue #0007CB (dark #8C91FF), used for the primary button, the selected option, focus rings and links. The orange tip of the logo is part of the brand mark, not UI.
- **Copy tone.** Clear, confident and human: short sentences that say what happens next. Never "Oops". No marketing superlatives, invented numbers, testimonials, customer logos or certifications we don't hold.
- **Trust details.** Footer: © Fllare, then Terms, Privacy, Cookies, Security, Legal (all policies) and Cookie settings. The legal pages are public and readable without signing in. A "Draft, to be reviewed by counsel" banner stays until the founder replaces it.
- **Consent.** A flat card in the bottom-left on desktop and a bottom sheet on phones, never a wall. "Necessary only", "Accept all" and "Customise" are equal-weight buttons. Analytics is shown switched off with the plain truth: "We don't use analytics cookies today."
- **Stuck helper.** A flat card slides up in the bottom-right with a mono "Need a hand?" eyebrow, one specific sentence about this step and 1–3 actions. It's announced politely and never takes focus.

## Why

The founder's complaint was "no effort / no brainer" and "vibe-coded". The references that feel expensive (Intercom, Linear, Stripe) are not decorated. They feel real because they show the actual product and every word on the page is precise. So the effort goes into true imagery of our own app, an illustration language derived from our own logo, and microcopy that answers the question a person has at that moment. Nothing here is a placeholder pretending to be content, except the legal entity details, which are clearly marked for the founder to supply.
