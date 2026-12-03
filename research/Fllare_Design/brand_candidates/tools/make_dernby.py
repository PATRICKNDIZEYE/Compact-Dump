"""Dernby: three concepts. Run: python3 make_dernby.py [preview]"""
import sys

from common import *  # noqa


def letterbox_D(f, slot_h, slot_cy=760, inset=30):
    """Fill the D's counter, then cut a single rounded letterbox slot."""
    D = f.glyph("D")
    cnt = slice_x(D, 745)            # [(stem), (bowl)] at the counter's mid-height
    x0, x1 = cnt[0][1], cnt[1][0]    # inner edge of stem, inner edge of bowl
    solid = union(D, rect(x0 - 5, 200, x1 + 5, 1300))
    slot = rrect(x0 - inset, slot_cy - slot_h / 2, x1 + inset, slot_cy + slot_h / 2, slot_h / 2)
    return diff(solid, slot), (x0 - inset, x1 + inset)


def d1_letterbox():
    c = Concept("D1", "Letterbox", "Inter Tight 650 (OFL), custom solid D")
    f = font("intertight", 650)
    SLOT_H = 150          # = 0.51 of the 294 u stem; 10% of cap
    SLOT_CY = 760         # counter centre is 746: +14 u optical lift
    D, (sx0, sx1) = letterbox_D(f, SLOT_H, SLOT_CY)
    kern = {"De": 20, "rn": 36, "by": -12, "er": -6}
    placed = set_text(f, "Dernby", tracking=-14, kern=kern)
    for ch, g, x in placed:
        c.word.append((move(D, x, 0) if ch == "D" else g, "ink"))
    xD = placed[0][2]
    xr = [x for ch, g, x in placed if ch == "r"][0]
    xn = [x for ch, g, x in placed if ch == "n"][0]
    c.word_guides = guides([
        ("h", 0, -60, 6860, "baseline"), ("h", 1490, -60, 6860, "cap 1490"),
        ("h", 1132, 1300, 6860, "x-height 1132 · slot axis y760 = counter centre +14"),
        ("h", SLOT_CY, xD - 60, xD + 1350, ""),
        ("box", xD + sx0, SLOT_CY - SLOT_H / 2, xD + sx1, SLOT_CY + SLOT_H / 2, ""),
        ("v", xn + 94, -120, 1300, "rn +36"),
    ], sw=6, fs=58)

    # Symbol: same construction at weight 800, slot opened to 12.5% of cap for small sizes
    fb = font("intertight", 800)
    S, _ = letterbox_D(fb, 186, 770, inset=24)
    c.symbol, s = fit_symbol([(S, "ink")], frac=14 * MOD / ICON, opt_dy=0)
    F, _ = letterbox_D(fb, 300, 770, inset=0)   # favicon: slot = stem/1.2
    c.favicon, _ = fit_symbol([(F, "ink")], frac=16 * MOD / ICON)
    bx = Word(); bx.items = c.symbol; b = bx.bounds()
    c.symbol_guides = grid(0, 0, ICON, ICON, MOD) + guides([
        ("box", b[0], b[1], b[2], b[3], ""),
        ("h", ICON / 2, 0, ICON, ""), ("v", ICON / 2, 0, ICON, ""),
        ("circle", b[2] - (b[3] - b[1]) / 2 * 0.98, ICON / 2, (b[3] - b[1]) / 2, ""),
    ], sw=3, fs=26)
    c.story = ("Dernby sounds like a place that has stood for two hundred years: the Old Norse ending -by means "
               "'settlement', as in Derby or Whitby. A settlement is made of front doors, and every front door has a "
               "letterbox. So the D is drawn as a solid door with one slot cut through it: mail enters the name the "
               "way it enters a house. Turn the D on its side and it is the round-topped silhouette of a mailbox.")
    c.hidden = "The D's counter is closed up and replaced by a single letterbox slot; on its side the D is a mailbox."
    c.notes = [
        "Base: Inter Tight, variable font instanced at weight 650; 2048 u/em, cap 1490, stem 294 u.",
        "Counter filled from the stem's inner edge (x396) to the bowl's inner edge (x1054), then one slot cut: 150 u tall (51% of stem, 10% of cap), round ends (radius 75).",
        "Slot axis at y760, 14 u above the counter's geometric centre (746): a centred slot reads as sagging.",
        "Slot overshoots the old counter by 30 u each side so its ends sit inside the stem and bowl evenly.",
        "Kerning: D-e +20 (the solid D needs more air than an open D), r-n +36 so 'rn' never reads 'm' (Demby), b-y -12.",
        "Symbol: same recipe at weight 800, slot 186 u (12.5% of cap); favicon slot 300 u so it stays open at 16 px.",
    ]
    c.critique = "Strong, simple, ownable and about mail. The solid D is heavier than the rest of the word on purpose (it acts as a built-in monogram); it needs the D-e space."
    return c


def d2_signed_by():
    c = Concept("D2", "Signed by", "Newsreader 500, display optical size (OFL), custom y")
    f = font("newsreader", 500, opsz=72)
    kern = {"De": -30, "rn": 30, "by": -20}
    placed = set_text(f, "Dernby", tracking=0, kern=kern)
    xb = [x for ch, g, x in placed if ch == "b"][0]
    bb = [g for ch, g, x in placed if ch == "b"][0].bounds
    RULE_T, RULE_H = -236, 64  # thin-stroke weight of Newsreader at this size
    for ch, g, x in placed:
        if ch == "y":
            g = inter(g, rect(x - 200, RULE_T, x + 2000, 2000))
            # thin diagonal at y -236 sits at x+490..x+562
            rule = poly([(bb[0] + 10, RULE_T - RULE_H), (x + 520, RULE_T - RULE_H), (x + 566, RULE_T + 2), (bb[0] + 10, RULE_T + 2)])
            g = union(g, rule)
            c.word.append((g, "ink"))
            continue
        c.word.append((g, "ink"))
    c.word_guides = guides([
        ("h", 0, -60, 7030, "baseline"), ("h", f.cap, -60, 7030, "cap"),
        ("h", RULE_T - RULE_H / 2, bb[0] - 100, 7030, "signature rule = thin stroke 64 u"),
        ("v", bb[0] + 10, RULE_T - 300, 1500, "starts under the b"),
    ], sw=6, fs=58)
    D = f.glyph("D")
    db = D.bounds
    under = rect(db[0], -260, db[2], -260 + 90)
    c.symbol, s = fit_symbol([(D, "ink"), (under, "accent")], frac=14 * MOD / ICON)
    c.symbol_guides = grid(0, 0, ICON, ICON, MOD)
    c.story = ("Every letter ends the same way: a name, then a line. In 'Dernby' the last two letters are 'by', the word "
               "you sign with. The y drops its curl and becomes a single straight signature rule that runs back under "
               "'by': the wordmark signs itself. A bookish serif gives the heritage of a place-name.")
    c.hidden = "'by' is underlined by the y itself: the name is a signature."
    c.notes = [
        "Base: Newsreader 500 at its 72 pt optical size (high-contrast display cut), 2000/em.",
        "y tail replaced by a 64 u rule: exactly the weight of the font's thin strokes, cut at y -236 where the diagonal is still straight.",
        "Rule starts at the b's left edge so it underlines 'by' only, ending in the y's own 45° diagonal.",
        "rn opened by +30 u to keep 'rn' from reading 'm'.",
    ]
    c.critique = "Elegant but bookish; a serif reads more law firm or publisher than workspace software. The symbol is weak (a serif D with an underline)."
    return c


def d3_bookends():
    c = Concept("D3", "Bookends", "Inter Tight 650 (OFL), b redrawn as a mirror of d")
    f = font("intertight", 650)
    d = f.glyph("d"); db = d.bounds
    kern = {"de": -6, "rn": 36, "by": -12}
    placed = set_text(f, "dernby", tracking=-12, kern=kern)
    for ch, g, x in placed:
        if ch == "b":
            m = mirror_x(d, (db[0] + db[2]) / 2)
            g = move(m, x + f.sidebearings("b")[0] - m.bounds[0], 0)
        c.word.append((g, "ink"))
    xd = placed[0][2]; xb = placed[4][2]
    c.word_guides = guides([
        ("h", 0, -60, 6650, "baseline"), ("h", 1132, -60, 6650, "x-height"), ("h", 1490, -60, 6650, "ascender"),
        ("v", (db[0] + db[2]) / 2, -100, 1600, "d"), ("v", xb + (db[2] - db[0]) / 2 + f.sidebearings("b")[0], -100, 1600, "b = mirror(d)"),
    ], sw=6, fs=58)
    # Symbol: d and its mirror share one stem
    st = slice_x(d, 1300)[0]  # stem run near the top
    axis = (st[0] + st[1]) / 2
    sym = union(d, mirror_x(d, axis))
    c.symbol, s = fit_symbol([(sym, "ink")], frac=15 * MOD / ICON)
    c.symbol_guides = grid(0, 0, ICON, ICON, MOD) + guides([("v", ICON / 2, 0, ICON, "")], sw=3)
    c.story = ("A conversation has two sides and one thread. In lowercase, 'dernby' opens with a d and closes with "
               "a b: the same letter facing opposite ways, holding the word between them like bookends. We redraw the b "
               "as a true mirror of the d. The symbol joins them on one shared stem: two parties, one line.")
    c.hidden = "d and b are exact mirrors; the icon is both letters sharing one stem, a thread with two sides."
    c.notes = [
        "b replaced by the d reflected about its own centre, so the two bowls are identical.",
        "Symbol: d plus its mirror around the stem axis, unioned; symmetric about the icon's vertical centre.",
        "rn opened by +36 u (anti-'m').",
    ]
    c.critique = "Clever on paper, but the symbol reads as a generic 'db' or a dumbbell and drifts away from email."
    return c


CONCEPTS = [d1_letterbox, d2_signed_by, d3_bookends]

if __name__ == "__main__":
    cs = [f() for f in CONCEPTS]
    if "preview" in sys.argv:
        preview(cs, "/tmp/dernby_preview.png")
