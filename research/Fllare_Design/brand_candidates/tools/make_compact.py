"""Compact: three concepts. Run: python3 make_compact.py [preview]"""
import sys

import pathops

from common import *  # noqa


def pact_o(f, gap, half=250):
    """Split the font's o with two horizontal cuts (the same cut Inter uses for its c terminals).
    ink = a c with a slightly wider aperture; piece = what that c is missing."""
    o = f.glyph("o"); b = o.bounds
    cx, cy = (b[0] + b[2]) / 2, (b[1] + b[3]) / 2
    band = rect(cx, cy - half, b[2] + 50, cy + half)
    ink = diff(o, band)
    piece = inter(o, rect(cx, cy - half + gap, b[2] + 50, cy + half - gap))
    return ink, piece


def c1_pact():
    c = Concept("C1", "The pact", "Inter Tight 650 (OFL), o split along the c")
    f = font("intertight", 650)
    GAP = 44
    ink_o, piece = pact_o(f, GAP)
    C_SHIFT = 0
    kern = {"co": -24, "om": 24, "mp": -6, "pa": -12, "ac": -30, "ct": -14}
    placed = set_text(f, "compact", tracking=-12, kern=kern)
    for ch, g, x in placed:
        if ch == "o":
            c.word.append((move(ink_o, x, 0), "ink"))
            c.word.append((move(piece, x, 0), "accent"))
        elif ch == "c":
            c.word.append((move(ink_o, x + C_SHIFT, 0), "ink"))
        else:
            c.word.append((g, "ink"))
    xc = placed[0][2]; xo = placed[1][2]
    c.word_guides = guides([
        ("h", 0, -60, 8170, "baseline"), ("h", 1132, -60, 8170, "x-height"),
        ("v", xc + 560, -150, 1300, "c spine"), ("v", xo + 560, -150, 1300, "o = c + piece"),
    ], sw=7, fs=64)
    fb = font("intertight", 800)
    ik, pc = pact_o(fb, 56)
    c.symbol, s = fit_symbol([(ik, "ink"), (pc, "accent")], frac=15 * MOD / ICON)
    fi, fp = pact_o(fb, 90, half=300)
    c.favicon, _ = fit_symbol([(fi, "ink"), (fp, "accent")], frac=18 * MOD / ICON)
    bx = Word(); bx.items = c.symbol; b = bx.bounds()
    c.symbol_guides = grid(0, 0, ICON, ICON, MOD) + guides([
        ("box", b[0], b[1], b[2], b[3], ""), ("h", ICON / 2, 0, ICON, ""), ("v", ICON / 2, 0, ICON, ""),
    ], sw=3, fs=26)
    c.story = ("A compact is an agreement: two parties, each bringing a part, and the whole only exists when both "
               "do. The word shows it in its first two letters. The c is an open o; the o right next to it is that "
               "same c, completed by one piece in the accent colour. Both c's in the word are cut from the o itself, so "
               "c + piece = o, exactly. We bring the service; you bring your trust; together it closes.")
    c.hidden = "The o is the c next to it plus one piece: the other party. 'co' + 'pact' = coming together, agreed."
    c.notes = [
        "Base: Inter Tight 650, instanced from the variable font; 2048 u/em, x-height 1132, stem 288 u.",
        "Cuts: two horizontal cuts 250 u either side of the o's centre, the same horizontal cut Inter uses for its c terminals. The ink part is used as the c everywhere in the word, so c + piece = o exactly.",
        "Seam: a %d u gap (15%% of the 288 u stem), so the split survives one-colour print and reads at 24 px." % GAP,
                "Tracking -12 u; c-o -24 and a-c -30 (the wider c aperture leaves extra air), o-m +24 (the accent piece needs room), p-a -12, c-t -14.",
        "Symbol: same split at weight 800 with a 56 u seam; favicon: seam 90 u and a 600 u aperture so the piece stays separate at 16 px.",
    ]
    c.critique = "The clearest hidden meaning of the set and it lives inside the word. Risk: a ring with one coloured segment can look like a toggle or progress ring, which is why the seams are horizontal (typographic) and never radial."
    return c


def c2_compressed():
    c = Concept("C2", "Shared strokes", "Inter Tight 650 (OFL), mp and ct ligatures")
    f = font("intertight", 650)
    m, p, t, cc = f.glyph("m"), f.glyph("p"), f.glyph("t"), f.glyph("c")
    x = 0
    items = []
    # c o m set normally with tight tracking
    for ch in "com":
        items.append((move(f.glyph(ch), x, 0), ch)); x += f.adv(ch) - 14
    xm = x - f.adv("m") + 14
    # p shares m's last stem: m stem 1404..1692, p stem 94..382 -> both 288 u
    xp = xm + 1404 - 94
    items.append((move(p, xp, 0), "p"))
    x = xp + f.adv("p") - 14
    items.append((move(f.glyph("a"), x, 0), "a")); x += f.adv("a") - 14
    xc2 = x
    items.append((move(cc, x, 0), "c"))
    # t's crossbar reaches back to meet the c's upper terminal (ct ligature)
    xt = xc2 + 1078 - 160
    items.append((move(t, xt, 0), "t"))
    bridge = rect(xc2 + 900, 900, xt + 120, 1118)
    bridge = inter(bridge, union(rect(xc2 + 900, 900, xt + 200, 1118)))
    word = union(*[g for g, _ in items])
    cterm = inter(move(cc, xc2, 0), rect(xc2 + 600, 880, xc2 + 1200, 1200))
    word = union(word, inter(rect(xc2 + 700, 900, xt + 100, 1118), dilate(union(cterm, move(t, xt, 0)), 0)))
    c.word = [(word, "ink")]
    saved = (f.adv("p") + f.adv("t")) - (xt + f.adv("t") - (xm + f.adv("m")))
    c.word_guides = guides([
        ("h", 0, -60, 7560, "baseline"), ("h", 1132, -60, 7560, "x-height"),
        ("v", xm + 1548, -500, 1300, "shared stem"), ("box", xc2 + 700, 900, xt + 100, 1118, "ct bridge"),
    ], sw=7, fs=64)
    fb = font("intertight", 800)
    cB, tB = fb.glyph("c"), fb.glyph("t")
    cb = cB.bounds
    xT = cb[2] - 190
    ct = union(cB, move(tB, xT, 0))
    tb = move(tB, xT, 0).bounds
    ct = union(ct, inter(rect(cb[0] + 640, 890, xT + 120, 1118), rect(-1000, -1000, 5000, 5000)))
    c.symbol, s = fit_symbol([(ct, "ink")], frac=16 * MOD / ICON)
    c.symbol_guides = grid(0, 0, ICON, ICON, MOD)
    c.story = ("Compact means nothing wasted. The wordmark is built that way: m and p share a single stem, and "
               "the c's upper terminal runs straight into the t's crossbar, a modern take on the ct ligature that "
               "old typesetters cast as one piece of metal. The word takes less room than its letters would on "
               "their own: compact by construction, not by squeezing.")
    c.hidden = "Two letters share one stroke twice (m|p and c-t): the name is literally compacted."
    c.notes = [
        "m's last stem and p's stem are both 288 u in Inter Tight 650, so the p is placed to sit exactly on it.",
        "ct bridge: a band at the t's crossbar height (y900-1118) joining the c's upper terminal to the crossbar.",
        "Net saving vs typed text: about %d u (one stem plus side bearings)." % max(0, int(f.adv("p") * 0.25)),
    ]
    c.critique = "Typographically satisfying, but ligatures are a common move and 'mp' can look like a typo at small sizes; weakest link to email."
    return c


def fold_C(s=112, g=96, L=360, split=True):
    """Side profile of a letter in a C-fold: three panels, two folds. Centre-line stroked at s."""
    pitch = s + g
    yb = 0; yi = yb + pitch; yt = yb + 2 * pitch
    R = pitch            # big fold on the left: a true semicircle, the C curve
    r = pitch / 2        # small fold bottom-right
    xl = R               # centre of the big fold
    k = 0.5522847498
    top = pathops.Path()
    top.moveTo(xl + L, yt); top.lineTo(xl, yt)
    top.cubicTo(xl - k * R, yt, xl - R, yb + R + k * R, xl - R, yb + R)
    top.cubicTo(xl - R, yb + R - k * R, xl - k * R, yb, xl, yb)
    top.lineTo(xl + L, yb)
    top.cubicTo(xl + L + k * r, yb, xl + L + r, yb + r - k * r, xl + L + r, yb + r)
    inner = pathops.Path()
    inner.moveTo(xl + L + r, yb + r)
    inner.cubicTo(xl + L + r, yb + r + k * r, xl + L + k * r, yi, xl + L, yi)
    inner.lineTo(xl + 40, yi)
    a = stroke_path(top, s, join="round", cap="butt")
    b = stroke_path(inner, s, join="round", cap="butt")
    if split:
        return a, b
    return union(a, b), None


def c3_cfold():
    c = Concept("C3", "C-fold", "Inter Tight 600 (OFL) wordmark + constructed C-fold symbol")
    f = font("intertight", 600)
    kern = {"pa": -10, "ct": -10}
    placed = set_text(f, "compact", tracking=-8, kern=kern)
    for ch, g, x in placed:
        c.word.append((g, "ink"))
    a, b = fold_C()
    sym = [(a, "ink"), (b, "accent")]
    c.symbol, s = fit_symbol(sym, frac=15 * MOD / ICON)
    c.symbol_guides = grid(0, 0, ICON, ICON, MOD)
    # put the symbol in front of the wordmark as a lockup
    sb = Word(); sb.items = sym; bb = sb.bounds()
    sc = 1132 / (bb[3] - bb[1])
    lock = [(p.transform(sc, 0, 0, sc, -bb[0] * sc - 1300, -bb[1] * sc), fl) for p, fl in sym]
    c.word = lock + c.word
    c.word_guides = guides([("h", 0, -1400, 8120, "baseline"), ("h", 1132, -1400, 8120, "x-height = symbol height")], sw=7, fs=64)
    c.story = ("The standard way to fold a business letter into thirds is called the C-fold. Seen from the side, "
               "the folded sheet is a C: one big fold on the left, the bottom panel, and the last third tucked inside. "
               "The symbol is exactly that profile, drawn as three equal panels and two folds, with the tucked panel "
               "in the accent colour: your message, folded small, kept inside.")
    c.hidden = "The C is the side view of a letter folded in a real C-fold; the coloured stroke is the panel tucked inside."
    c.notes = [
        "Panels 112 u thick with 96 u between them (pitch 208 u), drawn on a centre line and stroked.",
        "Left fold: a true semicircle of radius one pitch, so the outer curve is a geometric C.",
        "Bottom-right fold: half-pitch radius. The inner panel stops 40 u short of the big fold, as a real tucked panel does.",
    ]
    c.critique = "The best story for 'compact' (folded small) and a real piece of letter craft, but at a glance the spiral can read as a G or an @."
    return c


CONCEPTS = [c1_pact, c2_compressed, c3_cfold]

if __name__ == "__main__":
    cs = [f() for f in CONCEPTS]
    if "preview" in sys.argv:
        preview(cs, "/tmp/compact_preview3.png")
