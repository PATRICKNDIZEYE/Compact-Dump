# Brand candidates: Dernby, Traycom, Compact

2 December 2026. These are brand marks for three candidate names for the business email and workspace product, ready to evaluate side by side. Open `BOARD.html`, or the PNG pages: `board_dernby.png`, `board_traycom.png`, `board_compact.png` and `board_comparison.png`.

Domains (checked live today): dernby.com and dernby.app are free; traycom.com and traycom.app are free; compact.com is taken and compact.app is free.

## Method
1. **Research first** (`RESEARCH.md`): Linear, Stripe, Proton, Fastmail, HEY, Superhuman, Attio and Vercel, plus FedEx and Mastercard for technique. Nine principles came out of it, all of which the marks follow:
   - the wordmark is the brand;
   - change only one or two letters of a real typeface;
   - the idea lives inside a letter;
   - optical corrections;
   - a separate 16 px cut;
   - monochrome first;
   - flat only.
2. **Three concepts per name**, nine in total. Every wordmark is drawn from real Inter Tight or Newsreader outlines, loaded with fontTools and changed with skia-pathops boolean operations in the font's own units. Every symbol sits on a 24-module icon grid.
3. **One concept per name taken to finished**:
   - wordmark in light, dark, accent, mono black and mono white;
   - symbol;
   - app icons (dark, light, accent) at 1024, 512 and 180;
   - a favicon cut at 16, 24, 32 and 48 plus `.ico`;
   - a small-size test.
4. **Flat mockups**: sign-in, inbox lockup, browser tab with address bar, "Sent with" footer and business card.

## The chosen marks

**Dernby: D1 "Letterbox"**
- Dernby sounds like a place: the Old Norse ending *-by* means "settlement", as in Derby and Whitby. A settlement is made of front doors.
- The D is drawn as a solid door with one letterbox slot cut through it, so mail enters the name the way it enters a house. On its side, the D is the round-topped silhouette of a mailbox.
- Construction:
  - Inter Tight 650, with the counter filled and replaced by one 150 u round-ended slot.
  - The slot sits 14 u above centre as an optical lift.
  - r-n is opened by 36 u so "rn" never reads as "m".
  - The favicon cut has a 300 u slot.

**Traycom: T2 "The tray"**
- Before inboxes there were in-trays. The T's crossbar gains two short rims and becomes a tray in side view, standing on its stem.
- It still reads as a plain T, and once you have seen the tray you cannot unsee it. It also pulls the name toward "tray" and away from "telecom".
- Construction:
  - Inter Tight 700. The crossbar is lowered by the rim height so the T stays exactly cap height.
  - Rims are 130 x 150 u (half the bar's weight).
  - The favicon uses deeper 260 u rims.
- The caps version TRAYCOM was explored as T1 "In & Out": the A loses its crossbar and points up (send), and the Y points down (receive). It is the most elegant wordmark of the three Traycom concepts, but it pushes the name further toward telecom.

**Compact: C1 "The pact"**
- A compact is an agreement between two parties. In the word, the c is an open o, and the o next to it is that same c completed by one piece in the accent colour.
- Both c's are cut from the o itself, so c + piece = o, exactly. We bring the service, you bring your trust, and together it closes.
- Construction:
  - Inter Tight 650, with two horizontal cuts 250 u either side of the o's centre (the same kind of cut Inter uses on its c).
  - The seam is 44 u.
  - Kerning is rebalanced for the wider c.

## The six explored concepts (kept on the board)
- **D2 "Signed by"**: a Newsreader serif whose y tail becomes a signature rule under "by". Elegant, but reads more like a publisher.
- **D3 "Bookends"**: b redrawn as a true mirror of d, with a "db" shared-stem symbol. It drifts away from mail.
- **T1 "In & Out"**: caps, with the A and Y as up and down arrows. Reads as telecom.
- **T3 "Inbox zero"**: a squircle o, an empty tray. Calm, but generic.
- **C2 "Shared strokes"**: mp shares a stem and c joins t. Typographically nice, but the weakest link to mail.
- **C3 "C-fold"**: the side profile of a letter folded in a real C-fold. The best "compact" story, but it reads as a G or a paperclip.

## Comparison verdict
Totals out of 80 (reasons for every score are on the comparison page):

| Name | Total |
|---|---|
| Dernby | 60 |
| Traycom | 55 |
| Compact | 52 |

**Recommendation: Dernby, with the Letterbox D.**
- It is the only name we can own outright: both domains are free, no conflicting company or product turned up, and it has the strongest mark.
- Its cost is spelling. Heard once, some people will type derby.com, which belongs to someone else. This is a milder version of the Fllare problem, because the n is spoken, not silent or doubled. Run a "hear it, type it" test before committing.
- Compact has the best story and the easiest spelling, but it cannot be owned: the .com is taken, the word is descriptive, the trademark classes are crowded, and search is unwinnable.
- Traycom is clear and both domains are free, but it sounds like a telecom supplier, and Tray.ai sits in the same space.
- Before committing to any name, commission a professional trademark clearance search (USPTO, EUIPO and WIPO) in classes 9, 38 and 42.

## Files
| Path | What it is |
|---|---|
| `RESEARCH.md` | Precedents, principles, word analysis and risk checks, with sources |
| `FONTS.md` | Font sources and licences (all SIL OFL 1.1) |
| `<name>/concepts/` | SVGs for all three concepts: wordmark, construction, symbol, symbol on grid, icon. PNGs are in `png/`. |
| `<name>/final/svg/` | Finished mark: wordmark (light, dark, accent, mono black, mono white), symbol, icons (dark, light, accent), favicon, construction drawings. Outlined paths only, no live fonts. |
| `<name>/final/png/` | Wordmarks at 1600 px, icons at 1024, 512 and 180, favicons at 16, 24, 32 and 48 plus `.ico` |
| `<name>/final/<name>_small_size_test.png` | Real-pixel test at 16, 24 and 32 px, plus the wordmark at 12, 16 and 24 px |
| `<name>/mockups/` | Sign-in, inbox, browser, signature and card PNGs; source HTML is in `html/` |
| `BOARD.html`, `board_*.png`, `board_pages/` | The evaluation board |
| `tools/` | Generators: `brandlib.py` (font loading, boolean operations, guides, SVG), `make_<name>.py` (concepts), `build_all.py` (exports and mockups), `board.py`, `render.mjs` (headless Chromium) |

## Rebuild
```
# fonts into /tmp/brand_fonts (see FONTS.md), then:
pip3 install --user skia-pathops fonttools pillow
cd tools && python3 build_all.py && python3 board.py
```
`render.mjs` uses the Playwright install that already exists in `../../fllare-admin/node_modules`. Override this with `PW_FROM=/path/to/package.json`. To change a mark, edit the numbers in `make_<name>.py`, which are named and commented (slot height, rim size, seam, kerning), then rebuild.
