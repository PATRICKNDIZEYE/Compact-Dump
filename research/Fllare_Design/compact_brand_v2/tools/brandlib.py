"""brandlib: tiny toolkit for drawing logo marks from real font outlines.

Everything works in font units (y up, baseline = 0) using skia-pathops for
boolean operations, and exports flat SVG paths (no live fonts).

Fonts are loaded from /tmp/brand_fonts (all SIL Open Font Licence, see
../FONTS.md). Variable fonts are instanced at an exact weight with
fontTools.varLib.instancer so the outlines are reproducible.
"""
import math
import os
from functools import lru_cache

import pathops
from fontTools.pens.svgPathPen import SVGPathPen
from fontTools.ttLib import TTFont
from fontTools.varLib import instancer

FONT_DIR = os.environ.get(
    "BRAND_FONTS",
    os.path.abspath(os.path.join(os.path.dirname(__file__), "..", "assets", "fonts")),
)

FONTS = {
    "intertight": "InterTight-Variable.ttf",
    "geist": "Geist-Variable.ttf",
    "geistmono": "GeistMono-Variable.ttf",
    "hanken": "HankenGrotesk-Variable.ttf",
}

# Design system colours
PAPER = "#FAF9F6"
INK = "#111111"
ACCENT = "#0007CB"
ACCENT_DARK = "#8C91FF"


class Font:
    def __init__(self, key, **axes):
        path = os.path.join(FONT_DIR, FONTS[key])
        f = TTFont(path)
        if "fvar" in f:
            full = {a.axisTag: a.defaultValue for a in f["fvar"].axes}
            full.update(axes)
            f = instancer.instantiateVariableFont(f, full)
        self.tt = f
        self.key = key
        self.axes = axes
        self.upm = f["head"].unitsPerEm
        self.cmap = f.getBestCmap()
        self.gs = f.getGlyphSet()
        os2 = f["OS/2"]
        self.xh = getattr(os2, "sxHeight", 0) or self._h("x")
        self.cap = getattr(os2, "sCapHeight", 0) or self._h("H")

    def _h(self, ch):
        return self.glyph(ch).bounds[3]

    def name(self, ch):
        return self.cmap[ord(ch)]

    def glyph(self, ch):
        p = pathops.Path()
        self.gs[self.name(ch)].draw(p.getPen())
        return pathops.simplify(p, fix_winding=True)

    def adv(self, ch):
        return self.gs[self.name(ch)].width

    def bounds(self, ch):
        return self.glyph(ch).bounds  # xmin, ymin, xmax, ymax

    def sidebearings(self, ch):
        b = self.bounds(ch)
        return b[0], self.adv(ch) - b[2]


@lru_cache(maxsize=None)
def font(key, wght=400, **kw):
    return Font(key, wght=wght, **kw)


# ---------------------------------------------------------------- geometry
def P():
    return pathops.Path()


def poly(pts):
    p = pathops.Path()
    p.moveTo(*pts[0])
    for pt in pts[1:]:
        p.lineTo(*pt)
    p.close()
    return p


def rpoly(pts, r):
    """Closed polygon with rounded corners; r can be a float or per-vertex list."""
    n = len(pts)
    rs = [r] * n if isinstance(r, (int, float)) else list(r)
    p = pathops.Path()
    for i in range(n):
        p0 = pts[(i - 1) % n]
        p1 = pts[i]
        p2 = pts[(i + 1) % n]
        ri = rs[i]
        v1 = (p0[0] - p1[0], p0[1] - p1[1])
        v2 = (p2[0] - p1[0], p2[1] - p1[1])
        l1 = math.hypot(*v1)
        l2 = math.hypot(*v2)
        if ri <= 0 or l1 < 1e-6 or l2 < 1e-6:
            if i == 0:
                p.moveTo(*p1)
            else:
                p.lineTo(*p1)
            continue
        u1 = (v1[0] / l1, v1[1] / l1)
        u2 = (v2[0] / l2, v2[1] / l2)
        dot = max(-0.9999, min(0.9999, u1[0] * u2[0] + u1[1] * u2[1]))
        half = math.acos(dot) / 2.0
        d = min(ri / max(math.tan(half), 1e-4), l1 * 0.48, l2 * 0.48)
        actual_r = d * math.tan(half)
        a = (p1[0] + u1[0] * d, p1[1] + u1[1] * d)
        b = (p1[0] + u2[0] * d, p1[1] + u2[1] * d)
        sweep = math.pi - 2 * half
        k = (4.0 / 3.0) * math.tan(sweep / 4.0) * actual_r
        c1 = (a[0] - u1[0] * k, a[1] - u1[1] * k)
        c2 = (b[0] - u2[0] * k, b[1] - u2[1] * k)
        if i == 0:
            p.moveTo(*a)
        else:
            p.lineTo(*a)
        p.cubicTo(c1[0], c1[1], c2[0], c2[1], b[0], b[1])
    p.close()
    return pathops.simplify(p, fix_winding=True)


def rect(x0, y0, x1, y1):
    return poly([(x0, y0), (x1, y0), (x1, y1), (x0, y1)])


K = 0.5522847498  # cubic circle constant


def ellipse(cx, cy, rx, ry):
    p = pathops.Path()
    p.moveTo(cx + rx, cy)
    p.cubicTo(cx + rx, cy + K * ry, cx + K * rx, cy + ry, cx, cy + ry)
    p.cubicTo(cx - K * rx, cy + ry, cx - rx, cy + K * ry, cx - rx, cy)
    p.cubicTo(cx - rx, cy - K * ry, cx - K * rx, cy - ry, cx, cy - ry)
    p.cubicTo(cx + K * rx, cy - ry, cx + rx, cy - K * ry, cx + rx, cy)
    p.close()
    return p


def circle(cx, cy, r):
    return ellipse(cx, cy, r, r)


def rrect(x0, y0, x1, y1, r):
    r = min(r, (x1 - x0) / 2, (y1 - y0) / 2)
    p = pathops.Path()
    k = K * r
    p.moveTo(x0 + r, y0)
    p.lineTo(x1 - r, y0)
    p.cubicTo(x1 - r + k, y0, x1, y0 + r - k, x1, y0 + r)
    p.lineTo(x1, y1 - r)
    p.cubicTo(x1, y1 - r + k, x1 - r + k, y1, x1 - r, y1)
    p.lineTo(x0 + r, y1)
    p.cubicTo(x0 + r - k, y1, x0, y1 - r + k, x0, y1 - r)
    p.lineTo(x0, y0 + r)
    p.cubicTo(x0, y0 + r - k, x0 + r - k, y0, x0 + r, y0)
    p.close()
    return p


def squircle(cx, cy, size, n=5.0, steps=256):
    """Superellipse app-icon shape (|x|^n + |y|^n = 1)."""
    h = size / 2
    pts = []
    for i in range(steps):
        t = 2 * math.pi * i / steps
        c, s = math.cos(t), math.sin(t)
        x = h * math.copysign(abs(c) ** (2 / n), c)
        y = h * math.copysign(abs(s) ** (2 / n), s)
        pts.append((cx + x, cy + y))
    return poly(pts)


def union(*ps):
    ps = [p for p in ps if p is not None]
    out = ps[0]
    for p in ps[1:]:
        out = pathops.op(out, p, pathops.PathOp.UNION, fix_winding=True)
    return out


def diff(a, *bs):
    for b in bs:
        a = pathops.op(a, b, pathops.PathOp.DIFFERENCE, fix_winding=True)
    return a


def inter(a, b):
    return pathops.op(a, b, pathops.PathOp.INTERSECTION, fix_winding=True)


def move(p, dx=0, dy=0):
    return p.transform(1, 0, 0, 1, dx, dy)


def scale(p, s, sy=None, ox=0, oy=0):
    sy = s if sy is None else sy
    return p.transform(s, 0, 0, sy, ox - ox * s, oy - oy * sy)


def rotate(p, deg, ox=0, oy=0):
    a = math.radians(deg)
    c, s = math.cos(a), math.sin(a)
    # rotate around (ox, oy)
    return p.transform(c, s, -s, c, ox - c * ox + s * oy, oy - s * ox - c * oy)


def mirror_x(p, axis_x):
    return p.transform(-1, 0, 0, 1, 2 * axis_x, 0)


def bbox(p):
    return p.bounds


def width(p):
    b = p.bounds
    return b[2] - b[0]


# ---------------------------------------------------------------- layout
class Word:
    """A list of (path, colour) items laid out in font units."""

    def __init__(self):
        self.items = []  # (path, fill_key)

    def add(self, path, fill="ink"):
        self.items.append((path, fill))
        return self

    def bounds(self):
        xs0, ys0, xs1, ys1 = [], [], [], []
        for p, _ in self.items:
            b = p.bounds
            if b == (0, 0, 0, 0):
                continue
            xs0.append(b[0]); ys0.append(b[1]); xs1.append(b[2]); ys1.append(b[3])
        return min(xs0), min(ys0), max(xs1), max(ys1)

    def merged(self):
        """Union per fill colour (fewer overlapping paths in the SVG)."""
        groups = {}
        for p, f in self.items:
            groups.setdefault(f, []).append(p)
        w = Word()
        for f, ps in groups.items():
            w.add(union(*ps), f)
        return w


def set_text(fnt, text, tracking=0, kern=None, x=0):
    """Place glyphs; returns list of (char, path, x_origin). kern: {pair: units}."""
    kern = kern or {}
    out = []
    prev = None
    for ch in text:
        if prev is not None:
            x += tracking + kern.get(prev + ch, 0)
        g = move(fnt.glyph(ch), x, 0)
        out.append((ch, g, x))
        x += fnt.adv(ch)
        prev = ch
    return out


# ---------------------------------------------------------------- export
def path_d(p):
    pen = SVGPathPen(None, ntos=lambda v: ("%.1f" % v).rstrip("0").rstrip("."))
    p.draw(pen)
    return pen.getCommands()


def svg(items, colours, pad=0, box=None, bg=None, extra=""):
    """items: list of (path, fill_key). colours: {fill_key: '#hex'}.
    Font units are y-up; we flip into SVG space. box = (x0, y0, x1, y1) in font units."""
    if box is None:
        w = Word(); w.items = items
        box = w.bounds()
    x0, y0, x1, y1 = box
    x0 -= pad; y0 -= pad; x1 += pad; y1 += pad
    W, H = x1 - x0, y1 - y0
    out = ['<svg xmlns="http://www.w3.org/2000/svg" viewBox="%g %g %g %g">' % (x0, -y1, W, H)]
    if bg:
        out.append('<rect x="%g" y="%g" width="%g" height="%g" fill="%s"/>' % (x0, -y1, W, H, bg))
    out.append('<g transform="scale(1 -1)">')
    for p, f in items:
        d = path_d(p)
        if d:
            out.append('<path d="%s" fill="%s"/>' % (d, colours.get(f, f)))
    out.append("</g>")
    if extra:
        out.append(extra)
    out.append("</svg>")
    return "\n".join(out)


def write(path, text):
    os.makedirs(os.path.dirname(path), exist_ok=True)
    with open(path, "w") as fh:
        fh.write(text)


THEMES = {
    "light": {"ink": INK, "accent": ACCENT, "bg": PAPER},
    "dark": {"ink": PAPER, "accent": ACCENT_DARK, "bg": INK},
    "mono_black": {"ink": INK, "accent": INK, "bg": None},
    "mono_white": {"ink": "#FFFFFF", "accent": "#FFFFFF", "bg": None},
    "accent": {"ink": "#FFFFFF", "accent": "#FFFFFF", "bg": ACCENT},
}


# ---------------------------------------------------------------- measuring
def slice_x(p, y, x0=-500, x1=3000, step=2):
    """Horizontal runs of ink at height y: list of (start, end)."""
    runs, inside, s = [], False, None
    x = x0
    while x <= x1:
        c = p.contains((x, y))
        if c and not inside:
            s, inside = x, True
        elif not c and inside:
            runs.append((s, x)); inside = False
        x += step
    return runs


def slice_y(p, x, y0=-800, y1=2000, step=2):
    runs, inside, s = [], False, None
    y = y0
    while y <= y1:
        c = p.contains((x, y))
        if c and not inside:
            s, inside = y, True
        elif not c and inside:
            runs.append((s, y)); inside = False
        y += step
    return runs


# ---------------------------------------------------------------- guides
def guides(items, sw=4, colour="#0007CB", fs=40, dash=True):
    """Construction overlay in font units (y up). items:
    ('h', y, x0, x1, label) / ('v', x, y0, y1, label) / ('line', x0, y0, x1, y1, label)
    / ('circle', cx, cy, r, label) / ('box', x0, y0, x1, y1, label)"""
    da = ' stroke-dasharray="%g %g"' % (sw * 3, sw * 3) if dash else ""
    o = []
    st = 'stroke="%s" stroke-width="%g" fill="none"%s' % (colour, sw, da)
    tx = 'font-family="Geist Mono, ui-monospace, monospace" font-size="%g" fill="%s"' % (fs, colour)
    for it in items:
        k = it[0]
        if k == "h":
            _, y, x0, x1, lab = it
            o.append('<line x1="%g" y1="%g" x2="%g" y2="%g" %s/>' % (x0, -y, x1, -y, st))
            if lab:
                o.append('<text x="%g" y="%g" %s text-anchor="end">%s</text>' % (x1, -y - fs * 0.45, tx, lab))
        elif k == "v":
            _, x, y0, y1, lab = it
            o.append('<line x1="%g" y1="%g" x2="%g" y2="%g" %s/>' % (x, -y0, x, -y1, st))
            if lab:
                o.append('<text x="%g" y="%g" %s text-anchor="middle">%s</text>' % (x, -y1 - fs * 0.5, tx, lab))
        elif k == "line":
            _, x0, y0, x1, y1, lab = it
            o.append('<line x1="%g" y1="%g" x2="%g" y2="%g" %s/>' % (x0, -y0, x1, -y1, st))
            if lab:
                o.append('<text x="%g" y="%g" %s text-anchor="end">%s</text>' % (x1, -y1 - fs * 0.6, tx, lab))
        elif k == "circle":
            _, cx, cy, r, lab = it
            o.append('<circle cx="%g" cy="%g" r="%g" %s/>' % (cx, -cy, r, st))
            if lab:
                o.append('<text x="%g" y="%g" %s>%s</text>' % (cx + r + fs * 0.3, -cy, tx, lab))
        elif k == "box":
            _, x0, y0, x1, y1, lab = it
            o.append('<rect x="%g" y="%g" width="%g" height="%g" %s/>' % (x0, -y1, x1 - x0, y1 - y0, st))
            if lab:
                o.append('<text x="%g" y="%g" %s>%s</text>' % (x0, -y1 - fs * 0.4, tx, lab))
    return "\n".join(o)


def grid(x0, y0, x1, y1, step, colour="#0007CB", sw=1.5, opacity=0.25):
    o = ['<g stroke="%s" stroke-width="%g" opacity="%g">' % (colour, sw, opacity)]
    x = x0
    while x <= x1 + 0.01:
        o.append('<line x1="%g" y1="%g" x2="%g" y2="%g"/>' % (x, -y0, x, -y1)); x += step
    y = y0
    while y <= y1 + 0.01:
        o.append('<line x1="%g" y1="%g" x2="%g" y2="%g"/>' % (x0, -y, x1, -y)); y += step
    o.append("</g>")
    return "\n".join(o)


def stroke_path(p, w, join="round", cap="round"):
    """Outline of a centre-line path stroked at width w."""
    q = pathops.Path()
    q.addPath(p)
    J = {"round": pathops.LineJoin.ROUND_JOIN, "miter": pathops.LineJoin.MITER_JOIN, "bevel": pathops.LineJoin.BEVEL_JOIN}[join]
    C = {"round": pathops.LineCap.ROUND_CAP, "butt": pathops.LineCap.BUTT_CAP, "square": pathops.LineCap.SQUARE_CAP}[cap]
    q.stroke(w, C, J, 4)
    q.convertConicsToQuads()
    return pathops.simplify(q, fix_winding=False)


def dilate(p, d):
    """Grow a filled shape by d units (round joins)."""
    return union(p, stroke_path(p, 2 * d))
