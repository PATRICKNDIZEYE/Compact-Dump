"""The three shortlisted Compact v2 marks, engineered to final production detail:

  A  Dispatch   the C is a 20x20 block; its negative space is a forward arrow (->)
  B  Accord     two equal counterparts meet on a 20-deg pact seam to form one C
  C  Chisel     bold typography & 1-piece C with one 62-deg signature slash on 'pact'

Every coordinate sits on the 24-module symbol grid (MOD = 1000 / 24 u) or comes
from real OFL font outlines (fontTools + skia-pathops), exported as pure paths.
"""
import math

from concepts import angled_band, c_from_o_chisel, halfplane, o_metrics
from kit import *  # noqa

M = MOD


def fitT(items, frac):
    w = Word()
    w.items = items
    b = w.bounds()
    out, s = fit(items, frac=frac)
    w2 = Word()
    w2.items = out
    b2 = w2.bounds()
    return out, (s, b2[0] - b[0] * s, b2[1] - b[1] * s)


class Mark:
    T = (1.0, 0.0, 0.0)
    key = ""
    name = ""
    letter = ""
    line = ""
    mono_primary = False

    def __init__(self):
        self.build()

    @property
    def primary_symbol(self):
        return self.symbol_mono if self.mono_primary else self.symbol

    def lockup(self, kind="horizontal", sym=None):
        sym = sym or self.primary_symbol
        wb = Word()
        wb.items = self.word
        b = wb.bounds()
        sb = Word()
        sb.items = sym
        s0 = sb.bounds()
        xh = self.xh
        if kind == "horizontal":
            H = xh * self.lock_ratio
            s = H / (s0[3] - s0[1])
            ymid = xh / 2.0
            gap = H * self.lock_gap
            items = [(p.transform(s, 0, 0, s, 0, 0), f) for p, f in sym]
            items = [(move(p, b[0] - gap - s0[2] * s, ymid - (s0[1] + s0[3]) / 2.0 * s), f) for p, f in items]
            return items + list(self.word), dict(H=H, gap=gap)
        else:
            H = xh * self.stack_ratio
            s = H / (s0[3] - s0[1])
            items = [(p.transform(s, 0, 0, s, 0, 0), f) for p, f in sym]
            cxw = (b[0] + b[2]) / 2.0
            gap = xh * 0.88
            items = [(move(p, cxw - (s0[0] + s0[2]) / 2.0 * s, b[3] + gap - s0[1] * s), f) for p, f in items]
            return items + list(self.word), dict(H=H, gap=gap)


# ====================================================================== A · Dispatch
class Dispatch(Mark):
    key = "dispatch"
    name = "Dispatch"
    letter = "A"
    line = "The C is a 20x20 block; the negative space inside it is a forward arrow. C + arrow = whole block."
    mono_primary = True
    lock_ratio = 1.54
    lock_gap = 0.34
    stack_ratio = 2.95

    # Published 24-module construction constants
    BLOCK = (2.0, 22.0)       # 20 x 20 modules
    RADIUS = 4.6              # 23% continuous corner ratio (matches iOS icon mask)
    SX0 = 6.4                 # inner counter left wall -> 4.4-module spine (optical: vertical looks heavier)
    SX1 = 12.8                # barb plane x
    SHAFT_H = 7.4             # generous 7.4-module counter height -> reads as C first, never a keyhole
    SHAFT_R = 2.2             # inner left corner fillet
    BARB_H = 11.8             # 2.2-module vertical barb step above & below shaft
    MOUTH_H = 5.2             # open right mouth -> converging 23.8-deg jaws

    def arrow_shape(self, fav=False, ext=60.0):
        a, b = (1.2, 22.8) if fav else self.BLOCK
        sx0 = (6.0 if fav else self.SX0) * M
        sx1 = (12.4 if fav else self.SX1) * M
        sh = (8.0 if fav else self.SHAFT_H) * M
        bh = (12.6 if fav else self.BARB_H) * M
        mh = ((5.9 if fav else self.MOUTH_H) / 2.0) * M
        cy = 12.0 * M
        shaft = rrect(sx0, cy - sh / 2.0, sx1 + 2.5 * M, cy + sh / 2.0, (2.4 if fav else self.SHAFT_R) * M)
        slope = (bh / 2.0 - mh) / (b * M - sx1)
        head = poly([
            (sx1, cy - bh / 2.0),
            (b * M + ext, cy - (mh - slope * ext)),
            (b * M + ext, cy + (mh - slope * ext)),
            (sx1, cy + bh / 2.0),
        ])
        return union(shaft, head)

    def block_shape(self, fav=False):
        a, b = (1.2, 22.8) if fav else self.BLOCK
        r = 4.9 if fav else self.RADIUS
        return rrect(a * M, a * M, b * M, b * M, r * M)

    def build(self):
        blk = self.block_shape(fav=False)
        arr = self.arrow_shape(fav=False)
        self.C = diff(blk, arr)
        self.arrow = inter(blk, arr)
        self.symbol = [(self.C, "ink"), (self.arrow, "accent")]
        self.symbol_mono = [(self.C, "ink")]

        fblk = self.block_shape(fav=True)
        farr = self.arrow_shape(fav=True)
        self.favicon = [(diff(fblk, farr), "ink")]
        self.favicon_colour = [(diff(fblk, farr), "ink"), (inter(fblk, farr), "accent")]

        # Wordmark: Hanken Grotesk 800 (OFL), custom dispatch-jaw c's
        f = font("hanken", 800)
        self.font = f
        self.xh = 493
        o, ob, ocx, ocy, *_ = o_metrics(f)
        self.cc = diff(o, poly([
            (ocx - 10, ocy - 92),
            (ocx + 55, ocy - 92),
            (ocx + 55, ocy - 148),
            (ob[2] + 50, ocy - 90),
            (ob[2] + 50, ocy + 90),
            (ocx + 55, ocy + 148),
            (ocx + 55, ocy + 92),
            (ocx - 10, ocy + 92),
        ]))
        self.kern = {"co": -8, "om": 4, "mp": -2, "pa": -10, "ac": -14, "ct": -14}
        self.tracking = -14
        pl = set_text(f, "compact", tracking=self.tracking, kern=self.kern)
        self.placed = pl
        self.word = [(move(self.cc, x, 0), "ink") if ch == "c" else (g, "ink") for ch, g, x in pl]


# ====================================================================== B · Accord
class Accord(Mark):
    key = "accord"
    name = "Accord"
    letter = "B"
    line = "Two equal counterparts meet across a 20-degree pact seam to form one C."
    mono_primary = False
    lock_ratio = 1.48
    lock_gap = 0.32
    stack_ratio = 2.85

    S = 20.0
    WALL = 4.9
    DEG = 20.0
    SEAM = 1.22
    AP = 6.6

    def parts(self, fav=False):
        S = (21.6 if fav else self.S) * M
        w = (5.5 if fav else self.WALL) * M
        sm = (1.70 if fav else self.SEAM) * M
        ap_h = (7.4 if fav else self.AP) * M
        cx = cy = 12.0 * M
        outer = squircle(cx, cy, S, n=4.2, steps=384)
        inner = squircle(cx, cy, S - 2 * w, n=4.2, steps=384)
        ring_sq = diff(outer, inner)

        px_mouth = cx + S * 0.36
        mouth_cut = inter(angled_band(px_mouth, cy, ap_h, self.DEG), rect(cx + 0.8 * M, 0, ICON + 200, ICON))
        C_whole = diff(ring_sq, mouth_cut)

        px_spine = cx - S * 0.36
        spine_seam = inter(angled_band(px_spine, cy, sm, self.DEG), rect(0, 0, cx, ICON))
        C_split = diff(C_whole, spine_seam)

        left_upper = inter(C_split, inter(halfplane(px_spine, cy, self.DEG, side=1), rect(0, 0, cx, ICON)))
        right_upper = inter(C_split, rect(cx, cy, ICON, ICON))
        upper = union(left_upper, right_upper)
        lower = diff(C_split, upper)
        return upper, lower

    def build(self):
        upper, lower = self.parts(fav=False)
        self.upper = upper
        self.lower = lower
        self.symbol = [(upper, "ink"), (lower, "accent")]
        self.symbol_mono = [(upper, "ink"), (lower, "ink")]

        fu, fl = self.parts(fav=True)
        self.favicon = [(fu, "ink"), (fl, "ink")]
        self.favicon_colour = [(fu, "ink"), (fl, "accent")]

        # Wordmark: Inter Tight 750 (OFL), 20-deg chiseled c's and t crown
        f = font("intertight", 750)
        self.font = f
        self.xh = 1126
        self.cc = c_from_o_chisel(f, 520, deg=20)
        t_g = f.glyph("t")
        tb = t_g.bounds
        self.t_cut = diff(t_g, rotate(rect(tb[0] - 200, tb[3] - 85, tb[2] + 200, tb[3] + 400), 20, ox=(tb[0] + tb[2]) / 2, oy=tb[3] - 40))
        self.kern = {"co": -16, "om": 4, "mp": -4, "pa": -14, "ac": -22, "ct": -20}
        self.tracking = -20
        pl = set_text(f, "compact", tracking=self.tracking, kern=self.kern)
        self.placed = pl
        items = []
        for i, (ch, g, x) in enumerate(pl):
            if ch == "c":
                items.append((move(self.cc, x, 0), "ink"))
            elif ch == "t":
                items.append((move(self.t_cut, x, 0), "ink"))
            else:
                items.append((g, "ink"))
        self.word = items


# ====================================================================== C · Chisel
class Chisel(Mark):
    key = "chisel"
    name = "Chisel"
    letter = "C"
    line = "Bold typography with one 62-degree signature slash illuminating 'pact' inside 'compact'."
    mono_primary = False
    lock_ratio = 1.46
    lock_gap = 0.32
    stack_ratio = 2.80

    S = 20.0
    WALL = 5.0
    AP = 6.0
    DEG = 62.0
    SEAM = 1.15

    def parts(self, fav=False):
        S = (21.6 if fav else self.S) * M
        w = (5.6 if fav else self.WALL) * M
        cx = cy = 12.0 * M
        outer = squircle(cx, cy, S, n=4.3, steps=384)
        inner = squircle(cx, cy, S - 2 * w, n=4.3, steps=384)
        ring_sq = diff(outer, inner)
        ap = (6.8 if fav else self.AP) * M
        p_cut = poly([
            (cx + 1.0 * M, cy - ap * 0.52),
            (ICON + 100, cy - ap * 0.52),
            (ICON + 100, cy + ap * 0.62),
            (cx + 2.6 * M, cy + ap * 0.62),
        ])
        C_base = diff(ring_sq, p_cut)
        seam = (1.55 if fav else self.SEAM) * M
        px, py = 18.6 * M, 17.6 * M
        band = inter(angled_band(px, py, seam, self.DEG), rect(14 * M, 12 * M, 24 * M, 24 * M))
        carved = diff(C_base, band)
        hp = inter(halfplane(px, py, self.DEG, side=-1), rect(14 * M, 12 * M, 24 * M, 24 * M))
        seal = inter(carved, hp)
        body = diff(carved, seal)
        return body, seal, C_base

    def build(self):
        body, seal, C_base = self.parts(fav=False)
        self.body = body
        self.seal = seal
        self.C_base = C_base
        self.symbol = [(body, "ink"), (seal, "accent")]
        self.symbol_mono = [(C_base, "ink")]

        fb, fs, fbase = self.parts(fav=True)
        # 1-piece unbroken contour for monochrome favicon, 2-part for colour favicon!
        self.favicon = [(fbase, "ink")]
        self.favicon_colour = [(fb, "ink"), (fs, "accent")]

        # Wordmark: Hanken Grotesk 800, lone 62-deg Signature Blue facet on the second c ('pact')
        f = font("hanken", 800)
        self.font = f
        self.xh = 493
        o, ob, ocx, ocy, *_ = o_metrics(f)
        cc_plain = diff(o, poly([(ocx + 20, ocy - 92), (ob[2] + 60, ocy - 92), (ob[2] + 60, ocy + 115), (ocx + 85, ocy + 115)]))
        px, py = ob[2] - 88, ocy + 145
        band_w = inter(angled_band(px, py, 28, self.DEG), rect(ocx, ocy, ob[2] + 100, ob[3] + 100))
        cc_split = diff(cc_plain, band_w)
        hpw = inter(halfplane(px, py, self.DEG, side=-1), rect(ocx, ocy + 40, ob[2] + 100, ob[3] + 100))
        self.seal_w = inter(cc_split, hpw)
        self.body_w = diff(cc_split, self.seal_w)
        self.cc_plain = cc_plain
        self.kern = {"co": -10, "om": 4, "mp": -2, "pa": -10, "ac": -14, "ct": -14}
        self.tracking = -15
        pl = set_text(f, "compact", tracking=self.tracking, kern=self.kern)
        self.placed = pl
        items = []
        for i, (ch, g, x) in enumerate(pl):
            if i == 0:
                items.append((move(cc_plain, x, 0), "ink"))
            elif i == 5:
                items.append((move(self.body_w, x, 0), "ink"))
                items.append((move(self.seal_w, x, 0), "accent"))
            else:
                items.append((g, "ink"))
        self.word = items


def build_marks():
    return [Dispatch(), Accord(), Chisel()]
