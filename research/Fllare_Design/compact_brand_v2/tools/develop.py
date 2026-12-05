"""Develop the three shortlisted Compact v2 marks into complete identity systems:

  shortlist/A_dispatch/
  shortlist/B_accord/
  shortlist/C_chisel/

Each folder contains:
  svg/          outlined-path SVGs only (zero live fonts): symbol, wordmark,
                horizontal & stacked lockups, adaptive favicon, macOS/iOS/Android icons
  png/          1024/512/180 renders, real-pixel 16/24/32/48 px cuts, x8 pixel proofs, .ico
  sheets/       6 full specification boards (HTML + PNG): construction, lockups,
                small_sizes, app_icons, colour, motion
  motion.html   interactive flat CSS animation preview (honours prefers-reduced-motion)
"""
import math
import os

from PIL import Image

from kit import *  # noqa
from marks import Accord, Chisel, Dispatch, build_marks
from page import page, write as wfile

SL = os.path.join(ROOT, "shortlist")
M = MOD
GUIDE = BLUE
VERMILION = "#C82808"
VERMILION_DARK = "#FF7A5C"


def mdir(m):
    return os.path.join(SL, "%s_%s" % (m.letter, m.key))


def labels_svg(labels, fs=17, colour=GUIDE, anchor="start"):
    o = []
    for it in labels:
        x, y, t = it[:3]
        an = it[3] if len(it) > 3 else anchor
        o.append('<text x="%.1f" y="%.1f" font-family="Geist Mono, monospace" font-size="%g" fill="%s" text-anchor="%s">%s</text>'
                 % (x, -y, fs, colour, an, t))
    return "\n".join(o)


# ----------------------------------------------------------------- construction data per mark
def symbol_construction(m):
    if isinstance(m, Dispatch):
        a, b = m.BLOCK
        cy = 12 * M
        sx0, sx1 = m.SX0 * M, m.SX1 * M
        sh, bh, mh = m.SHAFT_H * M, m.BARB_H * M, m.MOUTH_H * M
        g = [
            ("box", a * M, a * M, b * M, b * M, ""),
            ("v", sx0, 0, ICON, ""),
            ("v", sx1, 0, ICON, ""),
            ("h", cy + sh / 2, 0, sx1 + 2 * M, ""),
            ("h", cy - sh / 2, 0, sx1 + 2 * M, ""),
            ("h", cy, 0, ICON, ""),
            ("line", sx1, cy + bh / 2, b * M, cy + mh / 2, ""),
            ("line", sx1, cy - bh / 2, b * M, cy - mh / 2, ""),
            ("circle", (a + m.RADIUS) * M, (b - m.RADIUS) * M, m.RADIUS * M, ""),
        ]
        lab = [
            ((a + 0.3) * M, (b + 0.45) * M, "block 20 x 20 · r 4.6 (23%)"),
            (sx0 - 8, 0.55 * M, "spine 4.4", "end"),
            (sx1 + 8, (b + 0.45) * M, "barbs 11.8 at x 12.8"),
            (sx0 + 18, cy + sh / 2 + 18, "counter 7.4 · r 2.2"),
            ((b - 0.2) * M, cy + mh / 2 + 22, "mouth 5.2 · 23.8 deg", "end"),
        ]
        return g, lab

    if isinstance(m, Accord):
        cx = cy = 12 * M
        S, w = m.S * M, m.WALL * M
        rad = math.radians(m.DEG)
        px_s = cx - S * 0.36
        px_m = cx + S * 0.36
        g = [
            ("box", cx - S / 2, cy - S / 2, cx + S / 2, cy + S / 2, ""),
            ("box", cx - S / 2 + w, cy - S / 2 + w, cx + S / 2 - w, cy + S / 2 - w, ""),
            ("h", cy, 0, ICON, ""),
            ("v", cx, 0, ICON, ""),
            ("line", 0, cy - px_s * math.tan(rad), cx, cy + (cx - px_s) * math.tan(rad), ""),
            ("line", cx, cy - (px_m - cx) * math.tan(rad), ICON, cy + (ICON - px_m) * math.tan(rad), ""),
        ]
        lab = [
            (2.2 * M, 22.45 * M, "superellipse n 4.2 · 20 x 20"),
            (7.1 * M, 17.4 * M, "wall 4.9"),
            (1.2 * M, 9.2 * M, "20 deg pact seam · 1.22"),
            (22.0 * M, 15.8 * M, "mouth 6.6 on 20 deg chord", "end"),
        ]
        return g, lab

    if isinstance(m, Chisel):
        cx = cy = 12 * M
        S, w = m.S * M, m.WALL * M
        rad = math.radians(m.DEG)
        px, py = 18.6 * M, 17.6 * M
        dx, dy = math.cos(rad) * 6 * M, math.sin(rad) * 6 * M
        g = [
            ("box", cx - S / 2, cy - S / 2, cx + S / 2, cy + S / 2, ""),
            ("box", cx - S / 2 + w, cy - S / 2 + w, cx + S / 2 - w, cy + S / 2 - w, ""),
            ("h", cy + m.AP * M * 0.62, cx, ICON, ""),
            ("h", cy - m.AP * M * 0.52, cx, ICON, ""),
            ("line", px - dx, py - dy, px + dx, py + dy, ""),
        ]
        lab = [
            (2.2 * M, 22.45 * M, "superellipse n 4.3 · 20 x 20"),
            (7.2 * M, 17.3 * M, "wall 5.0"),
            (21.8 * M, 22.45 * M, "62 deg slash · seam 1.15", "end"),
            (21.8 * M, 8.2 * M, "asymmetric mouth 6.8", "end"),
        ]
        return g, lab


def word_construction(m):
    wb = Word()
    wb.items = m.word
    b = wb.bounds()
    x0, x1 = b[0] - 80, b[2] + 80
    g = [("h", 0, x0, x1, ""), ("h", m.xh, x0, x1, "")]
    lab = [(x1, 14, "baseline", "end"), (x1, m.xh + 14, "x-height %d" % m.xh, "end")]
    f = m.font
    o = f.glyph("o")
    ob = o.bounds
    ocx, ocy = (ob[0] + ob[2]) / 2.0, (ob[1] + ob[3]) / 2.0

    if isinstance(m, Dispatch):
        for ch, _, x in m.placed:
            if ch == "c":
                g.append(("line", x + ocx + 55, ocy + 148, x + ob[2] + 50, ocy + 90, ""))
                g.append(("line", x + ocx + 55, ocy - 148, x + ob[2] + 50, ocy - 90, ""))
        lab.append((m.placed[0][2] + ocx, ocy + 170, "23.8 deg dispatch jaws"))
        specs = [
            "Base: Hanken Grotesk 800 (SIL OFL 1.1), 1000 u/em, x-height 493 u.",
            "Both c's are cut boolean-clean from the font's o with 23.8-degree converging jaws and subtle inner barb shoulders.",
            "Tracking %d u; optical kerning %s." % (m.tracking, ", ".join("%s %+d" % (k, v) for k, v in m.kern.items())),
        ]
    elif isinstance(m, Accord):
        for ch, _, x in m.placed:
            if ch == "c":
                g.append(("line", x + ocx, ocy + 210, x + ob[2] + 80, ocy + 300, ""))
                g.append(("line", x + ocx, ocy - 310, x + ob[2] + 80, ocy - 220, ""))
        xt = m.placed[-1][2]
        tb = f.glyph("t").bounds
        g.append(("line", xt + tb[0] - 40, tb[3] - 90, xt + tb[2] + 40, tb[3] + 10, ""))
        lab.append((m.placed[0][2] + ocx, m.xh + 45, "20 deg parallel chisel"))
        specs = [
            "Base: Inter Tight 750 (SIL OFL 1.1), 2048 u/em, x-height 1126 u.",
            "Both c mouths and the t ascender crown are cut on the exact +20-degree pact angle.",
            "Tracking %d u; optical kerning %s." % (m.tracking, ", ".join("%s %+d" % (k, v) for k, v in m.kern.items())),
        ]
    else:
        x5 = m.placed[5][2]
        sb = move(m.seal_w, x5, 0).bounds
        g.append(("box", sb[0], sb[1], sb[2], sb[3], ""))
        lab.append((sb[0] - 20, sb[3] + 24, "62 deg Signature Blue facet on 'ct'", "end"))
        specs = [
            "Base: Hanken Grotesk 800 (SIL OFL 1.1), 1000 u/em, x-height 493 u.",
            "Both c's share a 62-degree forward-leaning upper slash; only the second c ('pact') carries the separated Signature Blue facet.",
            "Tracking %d u; optical kerning %s." % (m.tracking, ", ".join("%s %+d" % (k, v) for k, v in m.kern.items())),
        ]
    return g, lab, specs


# ----------------------------------------------------------------- app icon artwork
def dispatch_field_art(m, field, scale_to, centre=(ICON / 2, ICON / 2)):
    """For Dispatch, the whole icon tile IS the C, and the arrow exits its right edge under ANY OS mask."""
    a, b = m.BLOCK
    s = scale_to / ((b - a) * M)
    arr = m.arrow_shape(fav=False, ext=400)
    arr = arr.transform(s, 0, 0, s, centre[0] - 12 * M * s, centre[1] - 12 * M * s)
    return [(diff(field, arr), "ink"), (inter(field, arr), "accent")]


def icon_items(m, shape):
    if shape == "macos":
        field = squircle(ICON / 2, ICON / 2, ICON * 824 / 1024, n=5.0)
        size = ICON * 824 / 1024
    else:
        field = rect(0, 0, ICON, ICON)
        size = ICON
    if isinstance(m, Dispatch):
        return dispatch_field_art(m, field, size), None
    sym = [(scale(p, size / ICON * 0.76, ox=ICON / 2, oy=ICON / 2), f) for p, f in m.symbol]
    return sym, field


def icon_svg(m, shape, scheme):
    cols = {
        "blue": {"tile": BLUE, "fg": "#FFFFFF", "acc": "#FFFFFF"},
        "ink": {"tile": INK, "fg": PAPER, "acc": BLUE_DARK},
        "paper": {"tile": PAPER, "fg": INK, "acc": BLUE},
    }[scheme]
    items, field = icon_items(m, shape)
    if isinstance(m, Dispatch):
        arrc = {"blue": PAPER, "ink": BLUE_DARK, "paper": BLUE}[scheme]
        return svg(items, {"ink": cols["tile"], "accent": arrc}, pad=0, box=(0, 0, ICON, ICON))
    its = [(field, "tile")] + items
    return svg(its, {"tile": cols["tile"], "ink": cols["fg"], "accent": cols["acc"]}, pad=0, box=(0, 0, ICON, ICON))


def android_layers(m, scheme="blue"):
    U = ICON / 108.0
    cols = {"blue": (BLUE, PAPER, "#FFFFFF"), "ink": (INK, PAPER, BLUE_DARK)}[scheme]
    bg = [(rect(0, 0, ICON, ICON), "tile")]
    if isinstance(m, Dispatch):
        arr = m.arrow_shape(fav=False, ext=400)
        s = 72 * U / (20 * M)
        arr = arr.transform(s, 0, 0, s, ICON / 2 - 12 * M * s, ICON / 2 - 12 * M * s)
        fg = [(inter(arr, rect(0, 0, ICON, ICON)), "ink")]
        colmap = {"tile": cols[0], "ink": cols[1] if scheme == "blue" else BLUE_DARK}
    else:
        fg = [(scale(p, 54 * U / ICON, ox=ICON / 2, oy=ICON / 2), f) for p, f in m.symbol]
        colmap = {"tile": cols[0], "ink": cols[1], "accent": cols[2]}
    return bg, fg, colmap


def masked(items, mask, colmap):
    out = []
    for p, f in items:
        q = inter(p, mask)
        out.append((q, f))
    return svg(out, colmap, pad=0, box=(0, 0, ICON, ICON))


# ----------------------------------------------------------------- motion (flat, reduced-motion safe)
def motion_svg(m, cls="mark"):
    parts = []
    if isinstance(m, Dispatch):
        parts.append('<path d="%s" fill="%s"/>' % (path_d(m.C), INK))
        parts.append('<path class="m-act" d="%s" fill="%s"/>' % (path_d(m.arrow), BLUE))
        css = """
@media (prefers-reduced-motion: no-preference){
  .%(c)s .m-act{animation:mDisp 3.0s infinite}
}
@keyframes mDisp{
  0%%,14%%{clip-path:inset(0 100%% 0 0);animation-timing-function:cubic-bezier(.2,.85,.2,1)}
  44%%,78%%{clip-path:inset(0 0 0 0);animation-timing-function:cubic-bezier(.65,0,.85,.35)}
  96%%,100%%{clip-path:inset(0 0 0 100%%)}
}
""" % dict(c=cls)
    elif isinstance(m, Accord):
        rad = math.radians(m.DEG)
        dx, dy = math.cos(rad) * 90, -math.sin(rad) * 90  # SVG y-down inside flipped group -> font y-up
        fdx, fdy = math.cos(rad) * 85, math.sin(rad) * 85
        parts.append('<path class="m-up" d="%s" fill="%s"/>' % (path_d(m.upper), INK))
        parts.append('<path class="m-lo" d="%s" fill="%s"/>' % (path_d(m.lower), BLUE))
        css = """
.%(c)s .m-up,.%(c)s .m-lo{transform-box:view-box}
@media (prefers-reduced-motion: no-preference){
  .%(c)s .m-up{animation:mUp 3.2s cubic-bezier(.22,1,.36,1) infinite}
  .%(c)s .m-lo{animation:mLo 3.2s cubic-bezier(.22,1,.36,1) infinite}
}
@keyframes mUp{0%%,12%%{transform:translate(-%(x).0fpx,-%(y).0fpx)} 38%%,82%%{transform:translate(0,0)} 100%%{transform:translate(-%(x).0fpx,-%(y).0fpx)}}
@keyframes mLo{0%%,12%%{transform:translate(%(x).0fpx,%(y).0fpx)} 38%%,82%%{transform:translate(0,0)} 100%%{transform:translate(%(x).0fpx,%(y).0fpx)}}
""" % dict(c=cls, x=fdx, y=fdy)
    else:
        rad = math.radians(m.DEG)
        fdx, fdy = math.cos(rad) * 95, math.sin(rad) * 95
        parts.append('<path d="%s" fill="%s"/>' % (path_d(m.body), INK))
        parts.append('<path class="m-seal" d="%s" fill="%s"/>' % (path_d(m.seal), BLUE))
        css = """
.%(c)s .m-seal{transform-box:view-box}
@media (prefers-reduced-motion: no-preference){
  .%(c)s .m-seal{animation:mSeal 3.0s cubic-bezier(.22,1,.36,1) infinite}
}
@keyframes mSeal{0%%,14%%{transform:translate(%(x).0fpx,%(y).0fpx)} 40%%,82%%{transform:translate(0,0)} 100%%{transform:translate(%(x).0fpx,%(y).0fpx)}}
""" % dict(c=cls, x=fdx, y=fdy)

    cp = '<clipPath id="clip-%s"><rect x="0" y="0" width="1000" height="1000"/></clipPath>' % cls
    g = '<g transform="scale(1 -1)" clip-path="url(#clip-%s)">%s</g>' % (cls, "".join(parts))
    s = '<svg class="%s" xmlns="http://www.w3.org/2000/svg" viewBox="0 -1000 1000 1000"><defs>%s</defs>%s</svg>' % (cls, cp, g)
    return s, css


def motion_frames(m, n=6):
    frames = []
    for i in range(n):
        t = i / float(n - 1)
        e = 1.0 - (1.0 - t) ** 3
        if isinstance(m, Dispatch):
            ab = m.arrow.bounds
            xr = ab[0] + (ab[2] - ab[0]) * e
            its = [(m.C, "ink")] + ([(inter(m.arrow, rect(ab[0] - 2, 0, xr, ICON)), "accent")] if e > 0.01 else [])
        elif isinstance(m, Accord):
            rad = math.radians(m.DEG)
            d = (1.0 - e) * 75.0
            dx, dy = math.cos(rad) * d, math.sin(rad) * d
            its = [(move(m.upper, -dx, -dy), "ink"), (move(m.lower, dx, dy), "accent")]
        else:
            rad = math.radians(m.DEG)
            d = (1.0 - e) * 85.0
            dx, dy = math.cos(rad) * d, math.sin(rad) * d
            its = [(m.body, "ink"), (move(m.seal, dx, dy), "accent")]
        frames.append(svg(its, THEMES["light"], pad=0, box=(0, 0, ICON, ICON)))
    return frames


MOTION_TEXT = {
    "dispatch": ("Send through", [
        "The C stands open in Ink. Signature Blue enters the counter bowl from the left and shoots forward through the negative-space arrow shaft and out the mouth (760 ms, cubic-bezier(.2,.85,.2,1)), temporarily making the 20x20 block whole before exiting right.",
        "Honest geometry: nothing scales, blurs or fades. The arrow simply travels along its own negative-space channel.",
        "Product hooks (`BRAND.motion`): message sent, app boot, sign-in complete and background sync.",
        "Accessibility: under `prefers-reduced-motion: reduce`, the animation pauses cleanly in its resting frame.",
    ]),
    "accord": ("Counterpart lock", [
        "Upper and lower counterparts start offset by 1.8 modules along the 20-degree pact vector and glide smoothly into alignment (820 ms, cubic-bezier(.22,1,.36,1))—two sides meeting in agreement.",
        "Zero scaling, zero rotation, zero opacity fade: pure 1-axis translation along the mark's own 20-degree chord.",
        "Product hooks (`BRAND.motion`): SSO handshake, domain verified, workspace boot.",
        "Accessibility: static aligned lockup under `prefers-reduced-motion: reduce`.",
    ]),
    "chisel": ("Sign off", [
        "The primary C stands still while the 62-degree Signature Blue keystone facet glides down the 62-degree slash axis into place (720 ms, cubic-bezier(.22,1,.36,1)), like the final stroke of a pen on a contract.",
        "Pure linear translation along the 62-degree cut; the C body never moves.",
        "Product hooks (`BRAND.motion`): sign-in success, message sent, onboarding complete.",
        "Accessibility: static completed mark under `prefers-reduced-motion: reduce`.",
    ]),
}


MARK_NOTES = {
    "dispatch": {
        "construction": [
            "Block: 20 x 20 modules with continuous corner radius 4.6 (23%, matching Apple's iOS icon curvature), so the symbol and the app tile are one and the same object.",
            "Optical wall balance: vertical spine is 4.4 modules while top and bottom horizontal beams are 6.3 modules (stepping to 4.1 at the barbs and thickening to 7.4 at the jaws), countering optical vertical heaviness.",
            "Counter & shaft: 7.4 modules tall with r = 2.2 inner left fillets—generous enough to read unmistakably as a C in 0.1 s, with zero circular keyhole bulb.",
            "Hidden arrow: at x = 12.8 modules, barbs step 2.2 modules outward (total span 11.8) and converge at 23.8 degrees to a 5.2-module open mouth at x = 22.",
            "Favicon cut (<= 32 px): expanded to 21.6 modules, shaft 8.0, mouth 5.9—stays wide open at 16 x 16 real pixels.",
        ],
        "min": [
            "Horizontal lockup: 88 px wide on screen / 22 mm in print.",
            "Wordmark alone: 64 px wide / 16 mm.",
            "Symbol: >= 33 px standard cut; 16–32 px optical favicon cut.",
        ],
        "hierarchy": [
            ("Wordmark", "Running brand headers, press, investor deck covers where the icon already sits in the browser tab or chrome."),
            ("Symbol", "App icon, browser favicon, social avatar, top-left workspace switcher and `BRAND.motion` state. Monochrome Ink by default; arrow fills Signature Blue in motion and icon states."),
            ("Horizontal lockup", "First-contact surfaces: runcompact.com header, sign-in screen, business card, OOH billboard."),
        ],
        "small": "Because Dispatch is a single closed contour with a 5.9-module open mouth in its favicon cut, there are zero tiny detached dots or thin inner rings to clog at 16 px. Even at 16 x 16 pixels, both the C and the forward arrow remain legible.",
        "icon": "The tile IS the C, and the negative-space arrow runs straight out through its right edge. Under every OS mask (iOS squircle, macOS tile, Android circle, squircle or teardrop), the arrow breaches the right edge so the icon always reads as a C.",
        "colour": "Monochrome first (FedEx rule: the arrow lives in negative space, never relying on two colours). Signature Blue fills the arrow in the 'active dispatch' state and serves as the primary app-icon field.",
    },
    "accord": {
        "construction": [
            "Superellipse ring (n = 4.2), 20 x 20 modules, 4.9-module wall—packing maximum open counter into a square footprint.",
            "Right mouth: 6.6 modules tall, centered optically at y = 12 and chiseled at +20 degrees so both jaws carry equal weight.",
            "Spine pact seam: 1.22 modules wide on the parallel +20-degree chord, splitting the C into two balanced counterparts.",
            "Favicon cut (<= 32 px): 21.6 modules, 5.5-module wall, 1.70-module seam and 7.4-module mouth.",
        ],
        "min": [
            "Horizontal lockup: 92 px wide on screen / 23 mm in print.",
            "Wordmark alone: 64 px wide / 16 mm.",
            "Symbol: 16 px using the widened-seam favicon cut.",
        ],
        "hierarchy": [
            ("Horizontal lockup", "Primary site and product signature: two-tone symbol + monochrome Inter Tight wordmark."),
            ("Symbol", "App icon, favicon, avatar and SSO handshake animation."),
            ("Wordmark", "Editorial running heads, legal headers and compact spaces."),
        ],
        "small": "Widening the 20-degree spine seam from 1.22 to 1.70 modules in the <=32 px cut guarantees at least 1.2 clear pixels between counterparts at 16 x 16 px.",
        "icon": "Set on Signature Blue (all-paper counterparts) or Ink (paper upper + #8C91FF lower counterpart) with generous safe-zone margin across all Android/iOS masks.",
        "colour": "Two-part colour tells the pact story immediately on light and dark; in one colour the 20-degree seam carries the exact same division.",
    },
    "chisel": {
        "construction": [
            "Superellipse C (n = 4.3), 20 x 20 modules, 5.0-module wall.",
            "Asymmetric mouth (6.8 modules total) with a 62-degree calligraphic slash across the upper overhang.",
            "Keystone facet: separated by a 1.15-module parallel seam on the upper jaw, mirroring the lone blue facet on the second c in 'compact'.",
            "Favicon cut (<= 32 px): merges the upper facet into one unbroken 1-piece C contour for absolute 16 px clarity.",
        ],
        "min": [
            "Wordmark: 68 px wide on screen / 17 mm in print (carries its own Signature Blue facet on 'ct').",
            "Symbol: 16 px (1-piece favicon cut); >= 32 px (2-part chiseled cut).",
            "Lockup: 92 px wide on screen.",
        ],
        "hierarchy": [
            ("Wordmark-first", "Like Stripe and Anthropic, the custom wordmark with its lone blue 'ct' facet can lead solo on the marketing site and deck."),
            ("Symbol", "Standalone chip for favicons, app icons, avatars and tight product chrome."),
            ("Lockup", "External campaigns, billboards and co-branding."),
        ],
        "small": "Dropping the facet seam below 32 px yields a pure 1-piece geometric C—matching Vercel's triangle for zero-artefact 16 px rendering.",
        "icon": "Crisp geometric emblem centered inside iOS, macOS and Android safe zones in Signature Blue, Ink and Paper.",
        "colour": "Restrained 95% Ink / 5% Signature Blue ratio: colour appears solely on the 62-degree 'pact' facet.",
    },
}


# ----------------------------------------------------------------- export & sheets
def word_svg_m(m, th):
    wb = Word()
    wb.items = m.word
    b = wb.bounds()
    return svg(m.word, THEMES[th], pad=0, box=b)


def rel(d, p):
    return os.path.relpath(p, d)


def export(m):
    d = mdir(m)
    sv = lambda name, text: wfile(os.path.join(d, "svg", name + ".svg"), text)
    jobs = []
    pngs = os.path.join(d, "png")

    for th in ("light", "dark", "mono_black", "mono_white", "blue"):
        items = m.symbol if th in ("light", "dark") else m.symbol_mono
        sv("symbol_" + th, svg(items, THEMES[th], pad=0, box=(0, 0, ICON, ICON)))
    sv("symbol_mono_on_paper", svg(m.symbol_mono, THEMES["light"], pad=0, box=(0, 0, ICON, ICON)))

    for th in ("light", "dark", "blue", "mono_black", "mono_white"):
        sv("wordmark_" + th, word_svg_m(m, th))

    for kind in ("horizontal", "stacked"):
        items, _ = m.lockup(kind, sym=m.primary_symbol)
        for th in ("light", "dark", "mono_black", "mono_white", "blue"):
            sv("lockup_%s_%s" % (kind, th), svg(items, THEMES[th], pad=0))
        items_col, _ = m.lockup(kind, sym=m.symbol)
        sv("lockup_%s_colour_light" % kind, svg(items_col, THEMES["light"], pad=0))
        sv("lockup_%s_colour_dark" % kind, svg(items_col, THEMES["dark"], pad=0))

    items_sm, _ = m.lockup("horizontal", sym=m.favicon)
    sv("lockup_small_light", svg(items_sm, THEMES["light"], pad=0))

    fav = svg(m.favicon, {"ink": INK, "accent": INK}, pad=0, box=(0, 0, ICON, ICON))
    fav = fav.replace('<g transform', '<style>path{fill:#111111}@media (prefers-color-scheme: dark){path{fill:#FAF9F6}}</style><g transform', 1)
    sv("favicon", fav)
    sv("favicon_on_dark", svg(m.favicon, {"ink": PAPER, "accent": PAPER}, pad=0, box=(0, 0, ICON, ICON)))
    sv("favicon_colour", svg(m.favicon_colour, THEMES["light"], pad=0, box=(0, 0, ICON, ICON)))

    for shape in ("macos", "ios"):
        for sc in ("blue", "ink", "paper"):
            sv("icon_%s_%s" % (shape, sc), icon_svg(m, shape, sc))
    bg, fg, colmap = android_layers(m, "blue")
    sv("icon_android_background", svg(bg, colmap, pad=0, box=(0, 0, ICON, ICON)))
    sv("icon_android_foreground", svg(fg, colmap, pad=0, box=(0, 0, ICON, ICON)))

    S = lambda n: os.path.join(d, "svg", n + ".svg")
    P = lambda n: os.path.join(pngs, n + ".png")
    for th in ("light", "dark", "mono_black", "blue"):
        jobs.append(dict(src=S("symbol_" + th), out=P("symbol_%s_1024" % th), w=1024, h=1024))
    for th in ("light", "dark", "blue"):
        jobs.append(dict(src=S("wordmark_" + th), out=P("wordmark_%s_1600" % th), w=1600, h=520, bg={"light": PAPER, "dark": INK, "blue": BLUE}[th]))
    for kind in ("horizontal", "stacked"):
        for th in ("light", "dark"):
            jobs.append(dict(src=S("lockup_%s_%s" % (kind, th)), out=P("lockup_%s_%s" % (kind, th)),
                             w=1600 if kind == "horizontal" else 900, h=420 if kind == "horizontal" else 900,
                             bg=PAPER if th == "light" else INK))
    for shape in ("macos", "ios"):
        for sc in ("blue", "ink", "paper"):
            for px in (1024, 512, 180):
                if shape == "ios" or px == 1024:
                    jobs.append(dict(src=S("icon_%s_%s" % (shape, sc)), out=P("icon_%s_%s_%d" % (shape, sc, px)), w=px, h=px))
    for px in (16, 24, 32, 48, 180, 512):
        jobs.append(dict(src=S("favicon"), out=P("favicon_%d" % px), w=px, h=px))
        jobs.append(dict(src=S("favicon_on_dark"), out=P("favicon_dark_%d" % px), w=px, h=px, bg=INK))
    for px in (16, 24, 32):
        jobs.append(dict(src=S("symbol_mono_black"), out=P("symbol_scaled_%d" % px), w=px, h=px))
        jobs.append(dict(src=S("favicon_colour"), out=P("favicon_colour_%d" % px), w=px, h=px))
    for hpx in (12, 16, 24):
        jobs.append(dict(src=S("wordmark_mono_black"), out=P("wordmark_h%d" % hpx), w=int(hpx * 4.4), h=hpx + 6))
        jobs.append(dict(src=S("lockup_small_light"), out=P("lockup_h%d" % hpx), w=int(hpx * 5.8), h=hpx + 6))
    render(jobs)

    ims = [Image.open(P("favicon_%d" % px)).convert("RGBA") for px in (16, 24, 32, 48)]
    ims[-1].save(os.path.join(pngs, "favicon.ico"), sizes=[(16, 16), (24, 24), (32, 32), (48, 48)])
    for name in ["favicon_16", "favicon_24", "favicon_32", "favicon_dark_16", "favicon_dark_32",
                 "symbol_scaled_16", "symbol_scaled_24", "symbol_scaled_32", "favicon_colour_16", "favicon_colour_32"]:
        im = Image.open(P(name))
        im.resize((im.width * 8, im.height * 8), Image.NEAREST).save(P(name + "_x8"))


def construction_sheet(m):
    d = mdir(m)
    g, lab = symbol_construction(m)
    gl = grid(0, 0, ICON, ICON, M, colour=GUIDE, sw=1, opacity=0.22)
    gl += guides(g, sw=2.2, fs=16, colour=GUIDE)
    gl += labels_svg(lab, fs=15.5)
    sym = svg(m.symbol_mono, {"ink": "#DCD8D0"}, pad=0, box=(0, 0, ICON, ICON), extra=gl)
    sym = sym.replace('fill="#DCD8D0"', 'fill="#DCD8D0" stroke="#111111" stroke-width="1.6"')
    wg, wl, specs = word_construction(m)
    wb = Word()
    wb.items = m.word
    b = wb.bounds()
    fsz = m.font.upm * 0.022
    wsvg = svg([(p, "ink") for p, _ in m.word], {"ink": "#DCD8D0"}, pad=m.font.upm * 0.14, box=b,
               extra=guides(wg, sw=m.font.upm * 0.0022, fs=fsz, colour=GUIDE) + labels_svg(wl, fs=fsz))
    wsvg = wsvg.replace('fill="#DCD8D0"', 'fill="#DCD8D0" stroke="#111111" stroke-width="%g"' % (m.font.upm * 0.0012))
    notes = MARK_NOTES[m.key]["construction"]
    body = """<div class="sheet">
<div class="eyebrow"><b>%s · %s</b> &nbsp; construction &amp; optical corrections</div><h2>%s</h2>
<div class="grid" style="grid-template-columns:660px 1fr;margin-top:22px">
 <div class="card" style="padding:20px">%s<div class="cap">symbol on the 24-module grid (1 module = 41.67 u = 1/24 icon)</div></div>
 <div><h3>Symbol geometry</h3><ul>%s</ul><h3 style="margin-top:22px">Wordmark outlines</h3><ul>%s</ul></div>
</div>
<div class="card" style="margin-top:16px;padding:26px">%s<div class="cap">wordmark boolean-cut from real OFL font outlines; black hairline = final outline, Signature Blue = construction</div></div>
</div>""" % (m.letter, m.name, m.line, inline(sym, width=618, height=618),
             "".join("<li>%s</li>" % x for x in notes), "".join("<li>%s</li>" % x for x in specs),
             inline(wsvg, style="width:100%;height:auto"))
    p = os.path.join(d, "sheets", "construction.html")
    wfile(p, page(body))
    return p


def lockup_sheet(m):
    d = mdir(m)
    rows = []
    for kind in ("horizontal", "stacked"):
        items, info = m.lockup(kind, sym=m.primary_symbol)
        wb = Word()
        wb.items = items
        b = wb.bounds()
        X = m.xh
        extra = guides([("box", b[0] - X, b[1] - X, b[2] + X, b[3] + X, ""), ("box", b[0], b[1], b[2], b[3], "")],
                       sw=m.font.upm * 0.002, fs=m.font.upm * 0.03, colour=GUIDE)
        for (cx_, cy_) in [(b[0] - X, b[3]), (b[2], b[1] - X)]:
            extra += '<rect x="%g" y="%g" width="%g" height="%g" fill="%s" opacity=".12"/>' % (cx_, -(cy_ + X), X, X, BLUE)
        s = svg(items, THEMES["light"], pad=X * 1.25, box=b, extra=extra)
        rows.append((kind, s, info))
    sym_cs = svg(m.primary_symbol, THEMES["light"], pad=ICON * 0.25, box=(0, 0, ICON, ICON),
                 extra=guides([("box", -ICON * 0.25, -ICON * 0.25, ICON * 1.25, ICON * 1.25, ""), ("box", 0, 0, ICON, ICON, "")], sw=3, fs=20, colour=GUIDE))
    mins = MARK_NOTES[m.key]["min"]
    sizes = ""
    for w in (220, 160, 120, 88):
        items, _ = m.lockup("horizontal", sym=m.primary_symbol if w > 150 else m.favicon)
        sizes += '<div style="display:flex;flex-direction:column;gap:6px">%s<div class="cap">%d px wide</div></div>' % (
            inline(svg(items, THEMES["light"], pad=0), style="width:%dpx" % w), w)
    hcards = "".join('<div class="card stone"><h3>%s</h3><p class="muted" style="font-size:14px">%s</p></div>' % (a, b)
                     for a, b in MARK_NOTES[m.key]["hierarchy"])
    body = """<div class="sheet">
<div class="eyebrow"><b>%s · %s</b> &nbsp; lockups, clear space &amp; minimum sizes</div><h2>Lockups</h2>
<div class="grid" style="grid-template-columns:1.5fr 1fr;margin-top:18px">
 <div class="card">%s<div class="cap">horizontal · symbol height %.2f x-height · gap %.2f symbol · clear space = 1 x-height (blue squares)</div></div>
 <div class="card">%s<div class="cap">stacked · clear space = 1 x-height</div></div>
</div>
<div class="grid" style="grid-template-columns:1fr 2fr;margin-top:16px">
 <div class="card">%s<div class="cap">symbol alone · clear space = 1/4 symbol width</div></div>
 <div class="card"><h3>Minimum sizes</h3><ul>%s</ul><div class="row" style="margin-top:18px;align-items:flex-end;gap:28px">%s</div></div>
</div>
<div class="grid" style="grid-template-columns:repeat(3,1fr);margin-top:16px">%s</div>
</div>""" % (m.letter, m.name, inline(rows[0][1], style="width:100%%"), m.lock_ratio, m.lock_gap,
             inline(rows[1][1], style="width:100%%;max-height:420px"), inline(sym_cs, style="width:100%%"),
             "".join("<li>%s</li>" % x for x in mins), sizes, hcards)
    p = os.path.join(d, "sheets", "lockups.html")
    wfile(p, page(body))
    return p


def small_sheet(m):
    d = mdir(m)
    P = lambda n: rel(os.path.join(d, "sheets"), os.path.join(d, "png", n + ".png"))
    def cell(name, cap, bg="#fff"):
        return '<div style="display:flex;flex-direction:column;align-items:flex-start"><div style="background:%s;padding:10px;border:1px solid #E4E1DA;border-radius:8px"><img src="%s" style="image-rendering:pixelated;display:block"></div><div class="cap">%s</div></div>' % (bg, P(name), cap)
    actual = "".join('<div style="text-align:center"><img src="%s" style="display:block;margin:auto"><div class="cap">%s</div></div>' % (P(n), c)
                     for n, c in [("favicon_16", "16"), ("favicon_24", "24"), ("favicon_32", "32"), ("favicon_48", "48")])
    actual_dark = "".join('<img src="%s" style="display:block">' % P(n) for n in ("favicon_dark_16", "favicon_dark_24", "favicon_dark_32", "favicon_dark_48"))
    words = "".join('<div><img src="%s" style="display:block"><div class="cap">wordmark %s px</div></div>' % (P("wordmark_h%d" % h), h) for h in (12, 16, 24))
    locks = "".join('<div><img src="%s" style="display:block"><div class="cap">lockup %s px</div></div>' % (P("lockup_h%d" % h), h) for h in (12, 16, 24))
    body = """<div class="sheet">
<div class="eyebrow"><b>%s · %s</b> &nbsp; small-size legibility (real rasterized pixels, magnified 8x)</div><h2>16, 24, 32 px</h2>
<p class="muted">%s</p>
<div class="row" style="margin-top:20px;gap:22px;align-items:flex-start;flex-wrap:wrap">%s%s%s%s%s</div>
<div class="row" style="margin-top:18px;gap:22px;align-items:flex-start;flex-wrap:wrap">%s%s%s</div>
<div class="grid" style="grid-template-columns:1fr 1fr 1.4fr;margin-top:22px">
 <div class="card"><div class="row" style="gap:26px;align-items:flex-end">%s</div><div class="cap">favicon cut, actual 1:1 size, light tab</div></div>
 <div class="card inkbg"><div class="row" style="gap:26px;align-items:flex-end">%s</div><div class="cap" style="color:#999">actual 1:1 size, dark tab</div></div>
 <div class="card"><div class="row" style="gap:28px;align-items:flex-end">%s</div><div class="row" style="gap:28px;align-items:flex-end;margin-top:14px">%s</div></div>
</div></div>""" % (m.letter, m.name, MARK_NOTES[m.key]["small"],
                   cell("favicon_16_x8", "favicon cut · 16"), cell("favicon_24_x8", "favicon cut · 24"), cell("favicon_32_x8", "favicon cut · 32"),
                   cell("favicon_dark_16_x8", "dark · 16", INK), cell("favicon_colour_32_x8", "colour cut · 32"),
                   cell("symbol_scaled_16_x8", "unadjusted symbol · 16"), cell("symbol_scaled_24_x8", "unadjusted · 24"),
                   cell("symbol_scaled_32_x8", "unadjusted · 32"), actual, actual_dark, words, locks)
    p = os.path.join(d, "sheets", "small_sizes.html")
    wfile(p, page(body))
    return p


def icons_sheet(m):
    d = mdir(m)
    sq = squircle(ICON / 2, ICON / 2, ICON, n=5.0)
    ios = []
    for sc in ("blue", "ink", "paper"):
        items, field = icon_items(m, "ios")
        if isinstance(m, Dispatch):
            arrc = {"blue": PAPER, "ink": BLUE_DARK, "paper": BLUE}[sc]
            tile = {"blue": BLUE, "ink": INK, "paper": PAPER}[sc]
            s = masked(items, sq, {"ink": tile, "accent": arrc})
        else:
            cols = {"blue": (BLUE, "#FFFFFF", "#FFFFFF"), "ink": (INK, PAPER, BLUE_DARK), "paper": (PAPER, INK, BLUE)}[sc]
            s = masked([(field, "tile")] + items, sq, {"tile": cols[0], "ink": cols[1], "accent": cols[2]})
        if sc == "paper":
            s = s.replace("</g>", '<path d="%s" fill="none" stroke="#DDD9D0" stroke-width="5"/></g>' % path_d(sq), 1)
        ios.append(s)
    mac = icon_svg(m, "macos", "blue")
    keyl = guides([("box", ICON * 100 / 1024, ICON * 100 / 1024, ICON * 924 / 1024, ICON * 924 / 1024, ""),
                   ("circle", ICON / 2, ICON / 2, ICON * 412 / 1024, "")], sw=2, fs=14, colour="#E0483B")
    mac_k = mac.replace("</svg>", keyl + "</svg>")

    U = ICON / 108.0
    bg, fg, colmap = android_layers(m, "blue")
    vis = 72 * U
    masks = {
        "circle": circle(ICON / 2, ICON / 2, vis / 2),
        "squircle": squircle(ICON / 2, ICON / 2, vis, n=4.0),
        "rounded square": rrect(ICON / 2 - vis / 2, ICON / 2 - vis / 2, ICON / 2 + vis / 2, ICON / 2 + vis / 2, vis * 0.18),
        "teardrop": union(circle(ICON / 2, ICON / 2, vis / 2), rect(ICON / 2, ICON / 2 - vis / 2, ICON / 2 + vis / 2, ICON / 2)),
    }
    andr = []
    for nm, mk in masks.items():
        s = masked(bg + fg, mk, colmap)
        andr.append('<div style="text-align:center">%s<div class="cap">%s</div></div>' % (inline(s, width=148, height=148), nm))
    full = svg(bg + fg, colmap, pad=0, box=(0, 0, ICON, ICON),
               extra=guides([("circle", ICON / 2, ICON / 2, 33 * U, ""), ("circle", ICON / 2, ICON / 2, 36 * U, "")], sw=3, fs=14, colour="#E0483B"))
    body = """<div class="sheet">
<div class="eyebrow"><b>%s · %s</b> &nbsp; app icons &amp; OS launcher masks</div><h2>App icons</h2><p class="muted">%s</p>
<div class="grid" style="grid-template-columns:repeat(3,1fr);margin-top:20px">
 <div class="card"><div class="row" style="justify-content:space-around">%s%s</div><div class="cap">macOS · 824 px body on 1024 grid (Apple keyline in red) / final</div></div>
 <div class="card"><div class="row" style="justify-content:space-around">%s%s%s</div><div class="cap">iOS · full-bleed artwork under system squircle: Signature Blue, Ink, Paper</div></div>
 <div class="card"><div class="row" style="justify-content:space-around">%s<div class="mono" style="font-size:11px;color:#6B6862;max-width:150px">108 dp canvas<br>72 dp visible<br>66 dp safe zone (red)</div></div><div class="cap">Android adaptive · foreground + background layers</div></div>
</div>
<div class="card" style="margin-top:16px"><div class="row" style="justify-content:space-around">%s</div><div class="cap">identical Android adaptive layers clipped under four launcher masks</div></div>
<div class="card stone" style="margin-top:16px"><div class="row" style="gap:30px;align-items:flex-end">%s</div><div class="cap">home-screen &amp; Spotlight sizes: 180, 120, 87, 60, 40 px</div></div>
</div>""" % (m.letter, m.name, MARK_NOTES[m.key]["icon"],
             inline(mac_k, width=188, height=188), inline(mac, width=188, height=188),
             inline(ios[0], width=126, height=126), inline(ios[1], width=126, height=126), inline(ios[2], width=126, height=126),
             inline(full, width=188, height=188), "".join(andr),
             "".join(inline(ios[0], width=s, height=s) for s in (180, 120, 87, 60, 40)))
    p = os.path.join(d, "sheets", "app_icons.html")
    wfile(p, page(body))
    return p


def colour_sheet(m):
    d = mdir(m)
    items, _ = m.lockup("horizontal", sym=m.primary_symbol)
    items_c, _ = m.lockup("horizontal", sym=m.symbol)
    tiles = []
    spec = [
        (THEMES["light"], "Primary · Ink on Paper (#FAF9F6)", PAPER, items),
        (THEMES["light"], "Accent state · Signature Blue (#0007CB)", PAPER, items_c),
        (THEMES["dark"], "Dark · Paper & #8C91FF on Ink (#111111)", INK, items_c),
        (THEMES["blue"], "Inverted · White on Signature Blue (#0007CB)", BLUE, items),
        (THEMES["mono_black"], "One-colour black (print / fax)", "#FFFFFF", items),
        ({"ink": INK, "accent": VERMILION, "bg": PAPER}, "Challenger test · Sealing Wax (#C82808)", PAPER, items_c),
    ]
    for colmap, nm, bg, its in spec:
        s = svg(its, colmap, pad=0)
        tiles.append('<div class="card" style="background:%s;border-color:%s;height:220px;display:flex;flex-direction:column;justify-content:space-between">'
                     '<div style="flex:1;display:flex;align-items:center;justify-content:center">%s</div><div class="cap" style="color:%s">%s</div></div>'
                     % (bg, "#E4E1DA" if bg in (PAPER, "#FFFFFF") else bg, inline(s, style="width:300px"),
                        "#6B6862" if bg in (PAPER, "#FFFFFF") else "#C9C7FF" if bg == BLUE else "#9A978F", nm))
    syms = "".join(inline(svg(items_, cmap, pad=0, box=(0, 0, ICON, ICON), bg=bgc), width=116, height=116)
                   for cmap, items_, bgc in [
                       (THEMES["light"], m.symbol, PAPER),
                       (THEMES["light"], m.symbol_mono, PAPER),
                       (THEMES["dark"], m.symbol, INK),
                       (THEMES["blue"], m.symbol_mono, BLUE),
                       ({"ink": INK, "accent": VERMILION}, m.symbol, PAPER),
                   ])
    body = """<div class="sheet">
<div class="eyebrow"><b>%s · %s</b> &nbsp; colour versions &amp; challenger test</div><h2>Colour</h2><p class="muted">%s</p>
<div class="grid" style="grid-template-columns:repeat(3,1fr);margin-top:20px">%s</div>
<div class="card" style="margin-top:16px"><div class="row" style="gap:16px">%s</div><div class="cap">symbol: Signature Blue state, monochrome, dark (#8C91FF), inverted blue, and Sealing Wax challenger (#C82808)</div></div>
</div>""" % (m.letter, m.name, MARK_NOTES[m.key]["colour"], "".join(tiles), syms)
    p = os.path.join(d, "sheets", "colour.html")
    wfile(p, page(body))
    return p


def motion_sheet(m):
    d = mdir(m)
    s, css = motion_svg(m, cls="mv")
    frames = motion_frames(m)
    title, lines = MOTION_TEXT[m.key]
    fr = "".join('<div style="text-align:center">%s<div class="cap">%d ms</div></div>' % (inline(f, width=150, height=150), int(i * 800 / 5))
                 for i, f in enumerate(frames))
    body = """<div class="sheet">
<div class="eyebrow"><b>%s · %s</b> &nbsp; flat motion primitive (`BRAND.motion`)</div><h2>Motion: "%s"</h2>
<div class="grid" style="grid-template-columns:420px 1fr;margin-top:18px">
 <div class="card" style="display:flex;align-items:center;justify-content:center;height:400px">%s</div>
 <div><ul>%s</ul><p class="mono muted" style="margin-top:16px">Interactive preview: open shortlist/%s_%s/motion.html (flat CSS transforms/clips on outlined SVG paths; zero blur, zero opacity fade).</p></div>
</div>
<div class="card" style="margin-top:16px"><div class="row" style="justify-content:space-between">%s</div><div class="cap">computed motion storyboard frames (0 to 800 ms)</div></div>
</div>""" % (m.letter, m.name, title, inline(s, width=320, height=320), "".join("<li>%s</li>" % x for x in lines), m.letter, m.key, fr)
    p = os.path.join(d, "sheets", "motion.html")
    wfile(p, page(body, extra_css=css))

    s2, css2 = motion_svg(m, cls="big")
    wfile(os.path.join(d, "motion.html"),
          page('<div style="height:100vh;display:flex;align-items:center;justify-content:center;flex-direction:column;gap:24px">%s<div class="mono muted">%s · "%s" · respects prefers-reduced-motion</div></div>'
               % (inline(s2, width=420, height=420), m.name, title), extra_css=css2))
    return p


def build_all():
    ms = build_marks()
    sheets = []
    for m in ms:
        export(m)
        for fn in (construction_sheet, lockup_sheet, small_sheet, icons_sheet, colour_sheet, motion_sheet):
            sheets.append(fn(m))
    jobs = [dict(src=p, out=p.replace(".html", ".png"), w=1600, h=900, full=True) for p in sheets]
    render(jobs)
    return ms


if __name__ == "__main__":
    build_all()
    print("Developed all 3 marks successfully.")
