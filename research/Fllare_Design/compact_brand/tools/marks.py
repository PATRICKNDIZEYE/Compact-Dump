"""The three shortlisted Compact marks, drawn to final detail.

  A  Keyhold    the C is a block; the space cut out of it is a key
  B  Full stop  the c's missing piece becomes the full stop: c + . = o
  C  Keystone   the o is an arch closed by its keystone

Each Mark exposes: symbol (colour), symbol_mono, favicon (16-32 px cut),
word (wordmark items), lockups, construction drawings and a motion spec.
All geometry is in font units / the 24-module symbol grid (MOD).
"""
import math

from concepts import keyhole_c, o_metrics, ring, wedge
from kit import *  # noqa

M = MOD


def fitT(items, frac):
    """fit() that also returns the transform (s, tx, ty) so guides can follow the geometry."""
    w = Word(); w.items = items; b = w.bounds()
    out, s = fit(items, frac=frac)
    w2 = Word(); w2.items = out; b2 = w2.bounds()
    return out, (s, b2[0] - b[0] * s, b2[1] - b[1] * s)


class Mark:
    T = (1.0, 0.0, 0.0)
    key = ""
    name = ""
    line = ""

    def __init__(self):
        self.build()

    # lockup geometry -------------------------------------------------
    def word_items(self, theme_accent=True):
        return self.word

    def lockup(self, kind="horizontal", sym=None):
        """Symbol + wordmark in font units. Symbol scaled so its drawn height = sym_h."""
        sym = sym or self.symbol
        wb = Word(); wb.items = self.word; b = wb.bounds()
        sb = Word(); sb.items = sym; s0 = sb.bounds()
        xh = self.xh
        if kind == "horizontal":
            H = xh * self.lock_ratio
            s = H / (s0[3] - s0[1])
            ymid = xh / 2
            gap = H * self.lock_gap
            items = [(p.transform(s, 0, 0, s, 0, 0), f) for p, f in sym]
            items = [(move(p, b[0] - gap - s0[2] * s, ymid - (s0[1] + s0[3]) / 2 * s), f) for p, f in items]
            return items + list(self.word), dict(H=H, gap=gap)
        else:
            H = xh * self.stack_ratio
            s = H / (s0[3] - s0[1])
            items = [(p.transform(s, 0, 0, s, 0, 0), f) for p, f in sym]
            cxw = (b[0] + b[2]) / 2
            gap = xh * 0.9
            items = [(move(p, cxw - (s0[0] + s0[2]) / 2 * s, b[3] + gap - s0[1] * s), f) for p, f in items]
            return items + list(self.word), dict(H=H, gap=gap)


# ====================================================================== A
class Keyhold(Mark):
    key = "keyhold"
    name = "Keyhold"
    letter = "A"
    line = "The C is a block; the space cut out of it is a key. C + key = a solid block."
    lock_ratio = 1.56
    lock_gap = 0.34
    stack_ratio = 3.0

    # symbol parameters, modules on the 24 grid
    BLOCK = (2.0, 22.0)      # block spans 20 modules
    RADIUS = 4.4             # corner radius (22% of the block, the iOS ratio)
    BOW_C = (11.0, 12.25)    # bow centre: 1 module left of centre, 0.25 up (optical)
    BOW_R = 4.75
    BLADE = 3.5              # blade height (= 37% of the bow diameter)
    BIT = (16.9, 19.3, 1.75) # x0, x1, depth below the blade
    HOLE = 1.45              # bow hole

    def key_shape(self, blade=None, bit=True, hole=True, ext=1.0):
        a, b = self.BLOCK
        bx, by = self.BOW_C
        h = blade or self.BLADE
        k = circle(bx * M, by * M, self.BOW_R * M)
        k = union(k, rect(bx * M, (by - h / 2) * M, (b + ext) * M, (by + h / 2) * M))
        if bit:
            x0, x1, d = self.BIT
            k = union(k, rect(x0 * M, (by - h / 2 - d) * M, x1 * M, (by - h / 2 + 0.05) * M))
        if hole:
            k = diff(k, circle(bx * M, by * M, self.HOLE * M))
        return k

    def block(self):
        a, b = self.BLOCK
        return rrect(a * M, a * M, b * M, b * M, self.RADIUS * M)

    def build(self):
        blk = self.block()
        key = self.key_shape()
        self.C = diff(blk, key)
        self.keypiece = inter(key, blk)
        self.symbol = [(self.C, "ink"), (self.keypiece, "accent")]
        self.symbol_mono = [(self.C, "ink")]
        # favicon cut: no hole, no bit, blade opened to 4.6 modules, bow r 5.2; block fills 22 modules
        fk = union(circle(11.2 * M, 12 * M, 5.3 * M), rect(11.2 * M, 9.6 * M, 24 * M, 14.4 * M))
        fb = rrect(1 * M, 1 * M, 23 * M, 23 * M, 4.6 * M)
        self.favicon = [(diff(fb, fk), "ink")]
        self.favicon_colour = [(diff(fb, fk), "ink"), (inter(fb, fk), "accent")]
        # wordmark: Hanken Grotesk 800, keyhole c's
        f = font("hanken", 800)
        self.font = f
        self.xh = 493
        kc, self.slot_h = keyhole_c(f, slot_frac=0.34)
        self.kc = kc
        self.kern = {"co": -6, "om": 4, "mp": -2, "pa": -10, "ac": -14, "ct": -12}
        self.tracking = -14
        pl = set_text(f, "compact", tracking=self.tracking, kern=self.kern)
        self.placed = pl
        items = []
        for ch, g, x in pl:
            items.append((move(kc, x, 0), "ink") if ch == "c" else (g, "ink"))
        self.word = items

    # ----------------------------------------------------- construction
    def symbol_construction(self):
        a, b = self.BLOCK
        bx, by = self.BOW_C
        h = self.BLADE
        x0, x1, d = self.BIT
        g = [("box", a * M, a * M, b * M, b * M, ""),
             ("circle", bx * M, by * M, self.BOW_R * M, ""),
             ("circle", bx * M, by * M, self.HOLE * M, ""),
             ("h", (by + h / 2) * M, 0, ICON, ""), ("h", (by - h / 2) * M, 0, ICON, ""),
             ("h", 12 * M, 0, ICON, ""), ("v", 12 * M, 0, ICON, ""),
             ("v", bx * M, 0, ICON, ""),
             ("v", x0 * M, 0, (by - h / 2) * M, ""), ("v", x1 * M, 0, (by - h / 2) * M, ""),
             ("circle", (a + self.RADIUS) * M, (b - self.RADIUS) * M, self.RADIUS * M, "")]
        labels = [
            (bx * M, (by + self.BOW_R) * M + 22, "bow r 4.75"),
            ((b - 0.3) * M, (by + h / 2) * M + 10, "blade 3.5", "end"),
            (x0 * M, (by - h / 2 - d) * M - 34, "bit 2.4 x 1.75"),
            ((a + 0.3) * M, (b + 0.5) * M, "block 20 x 20 · r 4.4"),
            (bx * M + 60, by * M + 6, "hole r 1.45"),
            (12 * M + 8, 0.5 * M, "centre"),
            (bx * M - 8, 0.5 * M, "bow -1 / +0.25", "end"),
        ]
        return g, labels


# ====================================================================== B
class FullStop(Mark):
    key = "fullstop"
    name = "Full stop"
    letter = "B"
    line = "The c's missing piece becomes the full stop: c + . = o."
    lock_ratio = 1.30
    lock_gap = 0.30
    stack_ratio = 2.6

    S = 17.0      # superellipse width (modules)
    WALL = 4.25   # wall
    N = 4.0       # superellipse exponent
    C0 = (10.2, 12.9)
    DROP = 0.9    # gap between c and stop

    def parts(self, wall=None, gapx=0.0):
        S, st, n = self.S * M, (wall or self.WALL) * M, self.N
        cx, cy = self.C0[0] * M, self.C0[1] * M
        outer = squircle(cx, cy, S, n=n, steps=512)
        inner = squircle(cx, cy, S - 2 * st, n=n, steps=512)
        rg = diff(outer, inner)
        # gap: one wall tall, cut through the right wall (from inside the counter to beyond the edge)
        gap = rect(cx + S / 2 - st - 0.8 * M, cy - st / 2, cx + S / 2 + 40, cy + st / 2)
        C = diff(rg, gap)
        piece = inter(rg, gap)
        pb = piece.bounds
        dot = move(piece, (cx + S / 2 + self.DROP * M + gapx) - pb[0], (cy - S / 2) - pb[1])
        return C, piece, dot, (cx, cy, S, st)

    def build(self):
        C, piece, dot, geo = self.parts()
        self.geo = geo
        self.piece = piece
        self.C = C
        self.dot = dot
        # centre the whole symbol (c + stop) on the grid
        items, self.T = fitT([(C, "ink"), (dot, "accent")], frac=20.5 / 24)
        self.symbol = items
        self.symbol_mono = [(p, "ink") for p, _ in items]
        Cf, _, dotf, _ = self.parts(wall=5.0)
        self.favicon, _ = fit([(Cf, "ink"), (dotf, "ink")], frac=22.5 / 24)
        self.favicon_colour, _ = fit([(Cf, "ink"), (dotf, "accent")], frac=22.5 / 24)
        # wordmark: Schibsted Grotesk 800; c aperture = one vertical stem; stop = stem square
        f = font("schibsted", 800)
        self.font = f
        self.xh = 1080
        o, ob, ocx, ocy, sh, sv, inner = o_metrics(f)
        self.stem = sh
        ap = 300  # aperture height (u)
        cc = diff(o, rect(ocx + 40, ocy - ap / 2, ob[2] + 80, ocy + ap / 2))
        self.cc = cc
        self.ap = ap
        self.kern = {"co": -18, "om": 0, "pa": -16, "ac": -26, "ct": -18}
        self.tracking = -24
        pl = set_text(f, "compact", tracking=self.tracking, kern=self.kern)
        items = []
        for ch, g, x in pl:
            items.append((move(cc, x, 0), "ink") if ch == "c" else (g, "ink"))
        xe = pl[-1][2] + f.bounds("t")[2] + 70
        self.stop = rect(xe, 0, xe + sh, sh)
        items.append((self.stop, "accent"))
        self.word = items
        self.placed = pl

    def symbol_construction(self):
        cx, cy, S, st = self.geo
        # construction in un-fitted space, transformed with the same fit
        return None, None


# ====================================================================== C
class CoNested(Mark):
    key = "conested"
    name = "Co."
    letter = "C"
    line = "c + o = Co.: the company holds what is its own."
    lock_ratio = 1.40
    lock_gap = 0.32
    stack_ratio = 2.8

    R, r, AP = 10.0, 6.35, 5.0          # c ring and aperture (modules)
    OR, Ori, ODX = 3.55, 1.5, 0.45       # the o: radii and optical shift right

    def parts(self, R=None, r=None, ap=None, oR=None, ori=None):
        R = (R or self.R) * M; r = (r or self.r) * M; ap = (ap or self.AP) * M
        oR = (oR or self.OR) * M; ori = (ori if ori is not None else self.Ori) * M
        cx = cy = 12 * M
        C = diff(ring(cx, cy, R, r), rect(cx + 1.2 * M, cy - ap / 2, cx + R + 40, cy + ap / 2))
        o = ring(cx + self.ODX * M, cy, oR, ori) if ori > 0 else circle(cx + self.ODX * M, cy, oR)
        return C, o

    def build(self):
        C, o = self.parts()
        self.symbol, self.T = fitT([(C, "ink"), (o, "accent")], frac=20 / 24)
        self.symbol_mono = [(p, "ink") for p, _ in self.symbol]
        Cf, of_ = self.parts(r=5.9, ap=5.6, oR=3.3, ori=0)
        self.favicon, _ = fit([(Cf, "ink"), (of_, "ink")], frac=22.5 / 24)
        self.favicon_colour, _ = fit([(Cf, "ink"), (of_, "accent")], frac=22.5 / 24)
        f = font("intertight", 700)
        self.font = f
        self.xh = 1118
        seam = 50
        self.kern = {"co": -170, "om": 8, "pa": -12, "ac": -22, "ct": -20}
        self.tracking = -18
        pl = set_text(f, "compact", tracking=self.tracking, kern=self.kern)
        gc, go = pl[0][1], pl[1][1]
        items = [(diff(gc, dilate(go, seam)), "ink"), (go, "ink")]
        items += [(g, "ink") for _, g, _ in pl[2:]]
        self.word = items
        self.placed = pl
        self.seam = seam


MARKS = [Keyhold, FullStop, CoNested]


def build_marks():
    return [m() for m in MARKS]


if __name__ == "__main__":
    import sys
    ms = build_marks()
    h = ['<body style="background:#FAF9F6;margin:20px;font:12px monospace">']
    for m in ms:
        lk, _ = m.lockup("horizontal")
        st, _ = m.lockup("stacked")
        h.append("<h3>%s</h3><div style='display:flex;gap:20px;align-items:center'>" % m.name)
        h.append(inline(svg(m.symbol_mono, THEMES["light"], box=(0, 0, ICON, ICON)), width=220, height=220, style="background:#fff"))
        h.append(inline(svg(m.symbol, THEMES["light"], box=(0, 0, ICON, ICON)), width=220, height=220, style="background:#fff"))
        h.append(inline(svg(lk, THEMES["light"], pad=60), style="height:90px"))
        h.append(inline(svg(st, THEMES["light"], pad=60), style="height:200px"))
        for px in (32, 24, 16):
            h.append(inline(svg(m.favicon, THEMES["light"], box=(0, 0, ICON, ICON)), width=px, height=px))
        h.append("</div>")
        h.append(inline(svg(m.word, THEMES["light"], pad=40), style="width:900px;display:block;margin:10px 0"))
    open("/tmp/cb/marks.html", "w").write("\n".join(h))
    render([{"src": "/tmp/cb/marks.html", "out": "/tmp/cb/marks.png", "w": 1200, "h": 400, "full": True}])
