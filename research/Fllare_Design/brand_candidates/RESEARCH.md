# Research: how wordmarks in this tier are made

Research date: 2 December 2026. Purpose: set the bar for the Dernby, Traycom and Compact marks. Where no primary source exists for a claim, the entry says so.

## 1. Precedents

| Brand | What they did with letters and symbol | Source |
|---|---|---|
| Linear | The wordmark is the main asset, and the symbol is kept for tight spaces. Brand rules favour monochrome and generous clear space. | https://linear.app/brand |
| Stripe | A wordmark-only identity for years, in slate, blurple or white. In 2025 it added a single-stripe symbol. There is no primary write-up of the 2016 and 2020 wordmark refinements. | https://stripe.com/about/resources · https://designcompass.org/en/2025/09/25/extremely-minimal-new-symbol-of-stripe |
| Notion | A blocky "N" cube symbol. Whether the wordmark is custom is disputed, so it is not cited as a craft example. | https://designcompass.org/en/2025/01/20/notion/ |
| Proton (2022) | One "P" symbol whose depth echoes the product icons and hints at encryption keys. All product icons were redrawn to one size and weight. Type is ABC Arizona, chosen to feel more human than tech sans-serifs. | https://proton.me/blog/new-visual-universe |
| Fastmail (2019) | The envelope-and-circle symbol was made more geometric so it matches its sister product Topicbox. "FastMail" became "Fastmail", dropping the camel-case capital. | https://www.fastmail.com/blog/fastmail-new-logo/ |
| HEY | A deliberately imperfect, hand-drawn hand. Its signature is personality, not geometry. | https://37signals.com/podcast/manos-hands-of-hey/ |
| Superhuman (2025, Smith & Diction) | An evolution, not a replacement. They kept the tracked wordmark, made it bolder, and customised only the P and R. The brand fonts got rounded dots and punctuation to match the "Hero" symbol. | https://hn.jakechampion.name/reader/https://medium.com/smith-diction/branding-superhuman-and-grammarly-and-coda-8c57f970bead |
| Attio | Rules: never type the name in place of the wordmark, and keep the symbol for avatars, app icons and favicons. | https://attio.com/brand |
| Vercel (basement.studio) | The logo was redrawn together with the Geist typeface so both share one geometry. The goals were "cleaner geometry, improved balance, and optimized scalability". | https://basement.studio/post/scaling-vercel-years-of-building-refining-and-elevating · https://vercel.com/blog/introducing-geist-serif |
| Arc | No authoritative craft source. It is now in maintenance mode after Atlassian bought it. Not used as a reference. | https://en.wikipedia.org/wiki/Arc_(web_browser) |

General technique:
- **FedEx** (Lindon Leader, Landor, 1994): the arrow appeared in the negative space during critique, after more than 200 drafts. It was never drawn as an add-on, and it disappears at favicon size. https://www.retailbrew.com/stories/2022/10/07/logo-big-or-go-home-how-fedex-s-secret-arrow-was-created-accidentally
- **Mastercard** (Pentagram, 2016): the name was set in lowercase FF Mark so its curves echo the circles of the symbol. https://www.fontsinuse.com/uses/13945/mastercard-identity-2016
- **Kerning and custom letters in logos**: problem pairs, tracking, and testing at many sizes. https://www.smashingmagazine.com/2024/08/mastering-typography-in-logo-design/
- **Overshoot and optical sizing**: round letters must go past flat letters' heights to look equal. https://glyphsapp.com/learn/hinting-postscript-autohinting

## 2. Principles we applied
1. **The wordmark is the brand** (Linear, Attio). Every concept here starts from a wordmark, and the symbol is a reduction of it, never a separate drawing.
2. **Start from a real typeface and change one or two letters** (Superhuman's P and R). All marks are drawn from Inter Tight or Newsreader outlines, loaded with fontTools, and changed with boolean operations in the font's own units.
3. **Symbol and letters share one geometry** (Vercel with Geist). Each symbol uses the same stroke, the same cut and the same proportions as its wordmark letter.
4. **The idea lives inside a letter, not next to it** (FedEx, the earlier "lit L"). The D is the letterbox, the T is the tray, and the o is the completed pact.
5. **Optical over mathematical.** Slots sit above centre, problem pairs are hand-kerned (r-n in Dernby to avoid the "Demby" collapse), and accent seams are sized to survive small sizes.
6. **Design for 16 px separately.** Each final mark has a favicon cut with wider slots, deeper rims or wider seams, as FedEx shows hidden details die at small sizes.
7. **Monochrome first.** Every mark works in one colour. The accent is an enhancement (Compact's piece) or absent (Dernby, Traycom).
8. **Remove before adding** (Vercel, Fastmail). No gradients, shadows, outlines or extra ornament. Cuts and gaps only.
9. **The meaning must fit the category** (Proton's key, Fastmail's envelope). Each story is about mail: letterbox, in-tray, a sealed agreement.

## 3. What each name suggests

**Dernby** (DERN-bee)
- Sounds like a place. The ending "-by" is Old Norse for "village" or "settlement": Derby comes from Djúra-bý ("village of the deer"), and Whitby and Grimsby follow the same pattern. https://en.wikipedia.org/wiki/Derby
- Brand feel: settled, long-standing, institutional. It suggests a place you live, not an app you try.
- Letter geometry: the cap D (a big flat-and-round form) and the d/b mirror pair in lowercase. The "rn" pair is a known legibility trap (it can read as "m").
- No existing place, company or software called Dernby was found in targeted searches. The nearest names are the surname Dern and the German villages called Dernbach. https://forebears.io/surnames/dern
- Risks:
  - Search engines will autocorrect it to Derby (the city, the horse race and Apache Derby). https://db.apache.org/derby/
  - "Dern" is US dialect for "darn", with archaic senses of "dark, drear". https://www.merriam-webster.com/dictionary/dern

**Traycom / TRAYCOM** (TRAY-kom)
- The in-tray is the original inbox. "-com" reads as both "communications" and ".com".
- Letter geometry:
  - A and Y are an up/down pair once the A loses its crossbar.
  - The T's crossbar can become a tray.
  - The o, seen from above, is the shape of a tray.
- Existing uses:
  - Traycom LLC (inactive) and Traycom Global LLC (active), both in Florida.
  - A Traycom in Guadalajara that sells and repairs Kenwood radio equipment. https://www.facebook.com/p/Traycom-100070291173851/
- Nearby names: Tray.ai (formerly Tray.io), an automation SaaS, is the closest software conflict. https://tray.ai/blog/welcome-to-tray-ai
- Tone risk: "-com" combined with a radio-communications namesake reads as telecom or hardware.

**Compact** (KOM-pakt)
- Two meanings:
  - Small and efficient.
  - An agreement between parties ("com" = together, "pact" = agreement), as in the Mayflower Compact and the UN Global Compact.
- Letter geometry: c and o sit side by side, and a c is literally an o with a piece missing.
- Risks:
  - A crowded trademark register, including pending COMPACT filings in software classes. https://trademarks.justia.com/983/59/compact-98359983.html · https://trademarks.justia.com/994/30/compact-99430505.html
  - Midnight's smart-contract language is called Compact. https://midnight.network/blog/compact-the-smart-contract-language-of-midnight
  - compact.com is held privately.
  - Search competition from compact disc, compact car and the UN Global Compact is practically unwinnable. https://unglobalcompact.org

These checks are a pre-screen only. A professional clearance search in the USPTO, EUIPO and WIPO databases is still needed before committing.
