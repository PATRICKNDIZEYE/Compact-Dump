"""Traycom / TRAYCOM: three concepts. Run: python3 make_traycom.py [preview]"""
import math
import sys

from common import *  # noqa


def superellipse(cx, cy, w, h, n=4.0, steps=240):
    pts = []
    for i in range(steps):
        t = 2 * math.pi * i / steps
        c, s = math.cos(t), math.sin(t)
        pts.append((cx + w / 2 * math.copysign(abs(c) ** (2 / n), c), cy + h / 2 * math.copysign(abs(s) ** (2 / n), s)))
    return poly(pts)


def open_A(f):
    """Remove the A's crossbar exactly between the inner edges of the legs."""
    A = f.glyph("A")
    lo, hi = 300, 600
    l0, r0 = slice_x(A, lo)[0][1], slice_x(A, lo)[1][0]
    l1, r1 = slice_x(A, hi)[0][1], slice_x(A, hi)[1][0]
    def at(y):
        t = (y - lo) / (hi - lo)
        return l0 + (l1 - l0) * t, r0 + (r1 - r0) * t
    y0, y1 = 250, 700
    a0, b0 = at(y0); a1, b1 = at(y1)
    return diff(A, poly([(a0, y0), (b0, y0), (b1, y1), (a1, y1)]))


def t1_in_out():
    c = Concept("T1", "In & Out", "Inter Tight 600 caps (OFL), A without crossbar")
    f = font("intertight", 600)
    A = open_A(f)
    kern = {"TR": -10, "RA": -40, "AY": -150, "YC": -50, "CO": 0, "OM": 0}
    placed = set_text(f, "TRAYCOM", tracking=70, kern=kern)
    for ch, g, x in placed:
        c.word.append((move(A, x, 0) if ch == "A" else g, "ink"))
    xa = [x for ch, g, x in placed if ch == "A"][0]
    xy = [x for ch, g, x in placed if ch == "Y"][0]
    c.word_guides = guides([
        ("h", 0, -60, 10170, "baseline"), ("h", 1490, -60, 10170, "cap"),
        ("line", xa + 11, 0, xa + 702, 1490, ""), ("line", xa + 702, 1490, xa + 1394, 0, "A = up / send"),
        ("line", xy + 6, 1490, xy + 684, 600, ""), ("line", xy + 684, 600, xy + 1360, 1490, "Y = down / receive"),
    ], sw=7, fs=70)
    # Symbol: the heart of the word, cropped: the up A (accent) and the down Y (ink)
    fb = font("intertight", 700)
    Ab = open_A(fb)
    Yb = move(fb.glyph("Y"), fb.adv("A") - 80, 0)
    c.symbol, s = fit_symbol([(Ab, "accent"), (Yb, "ink")], frac=17 * MOD / ICON)
    c.symbol_guides = grid(0, 0, ICON, ICON, MOD)
    c.story = ("A desk has two trays: in and out. In the middle of TRAYCOM the A loses its crossbar and becomes a "
               "plain chevron pointing up (out, sent), and the Y right beside it points down (in, received). "
               "Send and receive sit next to each other inside the word 'tray', at an angle the eye reads without "
               "being told.")
    c.hidden = "Inside tr-A-Y the A points up (send) and the Y points down (receive): the out-tray and the in-tray."
    c.notes = [
        "Base: Inter Tight 600 caps, tracked +70 u (4.7% of em) for a calm, wide-set caps line.",
        "A crossbar removed exactly between the inner edges of the legs (edges measured at y300 and y600, cut extrapolated linearly).",
        "A-Y kerned -150 u so the two diagonals sit parallel, one stroke-width apart.",
    ]
    c.critique = "The hidden idea is good, but caps plus up/down arrows plus '-COM' pushes it toward telecom and network hardware, the exact risk of this name."
    return c


def tray_T(f, rim_h, rim_w, accent_gap=None):
    """A T whose crossbar is a tray in side view: two rims rise at its ends."""
    T = f.glyph("T")
    cap = 1490
    bar = slice_y(T, 300)[0]; bar_t = bar[1] - bar[0]
    stem = slice_x(T, 700)[0]
    xl, xr = slice_x(T, cap - 40)[0]
    top = cap - rim_h
    shape = union(
        rect(stem[0], 0, stem[1], top - bar_t + 1),
        rect(xl, top - bar_t, xr, top),
        rect(xl, top - 1, xl + rim_w, cap),
        rect(xr - rim_w, top - 1, xr, cap),
    )
    letter = None
    if accent_gap is not None:
        letter = rect(xl + rim_w + accent_gap, top + accent_gap, xr - rim_w - accent_gap, cap)
    return shape, letter, dict(bar_t=bar_t, top=top, xl=xl, xr=xr, stem=stem)


def t2_tray_T():
    c = Concept("T2", "The tray", "Inter Tight 700 (OFL), custom T")
    f = font("intertight", 700)
    T, _, m = tray_T(f, rim_h=130, rim_w=150)
    kern = {"Tr": -60, "ra": 0, "ay": -10, "yc": -10}
    placed = set_text(f, "Traycom", tracking=-16, kern=kern)
    for ch, g, x in placed:
        c.word.append((T if ch == "T" else g, "ink"))
    c.word_guides = guides([
        ("h", 0, -60, 8260, "baseline"), ("h", 1490, -60, 8260, "cap = rim top"),
        ("h", m["top"], -60, 2700, "tray floor: rims 130 x 150"), ("h", 1132, 1300, 8260, "x-height"),
    ], sw=7, fs=64)
    fb = font("intertight", 800)
    S, L, mm = tray_T(fb, rim_h=170, rim_w=190)
    c.symbol, s = fit_symbol([(S, "ink")], frac=15 * MOD / ICON)
    F, _, _ = tray_T(fb, rim_h=260, rim_w=250)   # favicon: deeper tray so the rims survive 16 px
    c.favicon, _ = fit_symbol([(F, "ink")], frac=17 * MOD / ICON)
    c.symbol_guides = grid(0, 0, ICON, ICON, MOD)
    c.story = ("Before there were inboxes there were in-trays: the shallow tray on every desk where the post landed. "
               "The T of Traycom is drawn as one. Its crossbar gains two short rims and becomes a tray in side view, "
               "standing on its stem. It still reads as a plain, sturdy T, and once you have seen the tray you "
               "cannot unsee it. It also pulls the name toward 'tray' and away from 'telecom'.")
    c.hidden = "The crossbar of the T is an in-tray seen from the side; the icon holds one letter."
    c.notes = [
        "Base: Inter Tight 700, crossbar weight 258 u kept; crossbar lowered by the rim height so the T stays exactly cap height.",
        "Rims: 130 u tall (half the 258 u bar) x 150 u wide (58% of the bar) in the wordmark, so the T reads as a T first.",
        "The stem stays 310 u and centred; the crossbar keeps Inter Tight's full 1224 u span.",
        "T-r kerned -60 u to tuck the r under the tray.",
        "Symbol: weight 800, rims 170 x 190; favicon: rims 260 x 250 (a deeper tray, so the rims don't fill in at 16 px).",
    ]
    c.critique = "The most direct link between name and mark, and it works at 16 px. Risk: at a glance the T can look slightly serifed, so the rims must stay short."
    return c


def t3_zero():
    c = Concept("T3", "Inbox zero", "Inter Tight 650 (OFL), squircle o")
    f = font("intertight", 650)
    o = f.glyph("o"); b = o.bounds
    sx = slice_x(o, 555)[0]; sy = slice_y(o, (b[0] + b[2]) / 2)[0]
    vs, hs = sx[1] - sx[0], sy[1] - sy[0]   # vertical / horizontal stroke weights
    W, H = b[2] - b[0], b[3] - b[1]
    cx, cy = (b[0] + b[2]) / 2, (b[1] + b[3]) / 2
    ring = diff(superellipse(cx, cy, W - 10, H - 20, n=3.6), superellipse(cx, cy, W - 10 - 2 * vs, H - 20 - 2 * hs, n=3.2))
    kern = {"tr": -10, "co": -10, "om": 0}
    placed = set_text(f, "traycom", tracking=-14, kern=kern)
    for ch, g, x in placed:
        c.word.append((move(ring, x, 0) if ch == "o" else g, "ink"))
    xo = [x for ch, g, x in placed if ch == "o"][0]
    c.word_guides = guides([
        ("h", 0, -60, 7650, "baseline"), ("h", 1132, -60, 7650, "x-height"),
        ("box", xo + b[0], b[1], xo + b[2], b[3], "o = superellipse n3.6 / 3.2"),
    ], sw=7, fs=64)
    ring2 = diff(superellipse(500, 500, 640, 640, n=3.6), superellipse(500, 500, 640 - 2 * 150, 640 - 2 * 150, n=3.2))
    c.symbol = [(ring2, "ink")]
    c.symbol_guides = grid(0, 0, ICON, ICON, MOD)
    c.story = ("Seen from above, a tray is a rounded rectangle with a raised rim: exactly the shape of an app icon. "
               "The o in traycom is redrawn as that tray, and it is empty. It is also a zero: inbox zero, the calm "
               "every email product promises. The icon is the o on its own: a tray inside a tray.")
    c.hidden = "The o is a tray seen from above, and it is empty: a zero, as in inbox zero."
    c.notes = [
        "o rebuilt as a superellipse ring, outer n 3.6, inner n 3.2 (softer inside keeps the counter from looking pinched).",
        "Stroke weights copied from the font's own o (vertical %d u, horizontal %d u)." % (vs, hs),
    ]
    c.critique = "Calm and very product-like, but a rounded square ring is generic and easy to confuse with other app icons."
    return c


CONCEPTS = [t1_in_out, t2_tray_T, t3_zero]

if __name__ == "__main__":
    cs = [f() for f in CONCEPTS]
    if "preview" in sys.argv:
        preview(cs, "/tmp/traycom_preview.png")
