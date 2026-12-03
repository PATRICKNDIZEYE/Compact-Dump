# Fllare design, v1

Updated 28 November 2026.

## Decisions
- **Name:** Fllare (fllare.com).
- **Modes:** dark mode is "Signal", taken from Direction A. Light mode is "Daylight", taken from Direction B. Both run on one shared set of components.
- **Brand colour:** Flare #FF5A1F, used in both modes.
  - Flare ink #C93A06 is for flare-coloured text on light backgrounds.
  - Volt #C6F432 is used only for "new" and AI summaries.
  - Ember #FFB59A is for glows and charts.
- **Logo (final, 28 Nov 2026):** "The lit L", variant B Balanced. The wordmark is the logo.
  - **Construction:** custom Ls drawn on Inter Tight ExtraBold outlines, in the font's own units. Stem 356, height 1490, gap 60, inner corners cut at 45° by 340, lit tip 300 with a 40-unit cut.
  - **Meaning:** the gap between the Ls forms an envelope flap, and the second L is a signal flare with its tip alight.
  - **Usage:** never retype the wordmark in a font, because only the SVG files carry the custom Ls. Use the mark only for app icons, favicons and small spaces, never beside the wordmark.
- **Type:** Inter Tight for display and the wordmark. Geist for the interface. Geist Mono for times, amounts and keyboard shortcuts.
- **Contrast:** every text pairing passes WCAG AA.

## Files
| File | What it is |
|---|---|
| `Fllare_Design_Directions.html` / `.png` | The three directions built from the Dribbble reference study. The reference images are in `refs/`, and each links back to its Dribbble shot. |
| `Fllare_Brand_System.html` / `.png` | Logo, construction, lockups, app icons, misuse examples, colour tokens for both modes, type scale and components. |
| `Fllare_Screens.html` / `.png` | Desktop inbox in dark and light, plus phone inbox and mobile-money checkout in dark and light. |
| `Fllare_Logo_Exploration.html` / `.png` | The first round of 8 marks, all rejected. Kept for the record. |
| `Fllare_Logo_Concept.html` / `.png` | The final logo rationale: brief, FedEx and Amazon lessons, build steps, construction, icons, uses and variants. |
| `logo_svg/` | Final vector files: wordmark (light, dark, mono black, mono white), mark (light, dark, mono), app icons (dark, flare, light) and a favicon drawn with a wider gap for 16 px. |
| `logo_png/` | App icons at 1024, 512, 192 and 180, favicons at 16, 32 and 48 plus `favicon.ico`, and wordmarks 1600 px wide with transparent backgrounds. |
| `fllare.css` | Design tokens and component styles. Light and dark mode are switched with the `.t-light` and `.t-dark` classes. This file is the starting point for development. |

## Reference credits
The images in `refs/` belong to their designers on Dribbble. They are internal mood references only and must not be published.

## Next
1. Compose window, search and command menu, calendar, admin console, and onboarding with migration.
2. Logo exported (done). Optional: a motion version of the tip lighting up, for the app launch screen.
3. Move the tokens into Tailwind or shadcn theme variables for development.
