"""kit: shared pieces for the Compact identity generators.

Coordinates: font units, y up, baseline 0. Symbols live on a 1000 u square
(ICON) with a 24-module grid (MOD = 41.67 u), the same grid used for the
earlier Fllare marks, so app-icon keylines line up.
"""
import json
import os
import subprocess

from brandlib import *  # noqa

TOOLS = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.abspath(os.path.join(TOOLS, ".."))

ICON = 1000
MOD = ICON / 24.0

# Brand colours (see README: "Signature Blue")
PAPER = "#FAF9F6"
INK = "#111111"
BLUE = "#0007CB"
BLUE_DARK = "#8C91FF"
STONE = "#E9E6DF"  # paper tint for tiles on paper

THEMES = {
    "light": {"ink": INK, "accent": BLUE, "bg": PAPER},
    "dark": {"ink": PAPER, "accent": BLUE_DARK, "bg": INK},
    "blue": {"ink": "#FFFFFF", "accent": "#FFFFFF", "bg": BLUE},
    "mono_black": {"ink": INK, "accent": INK, "bg": None},
    "mono_white": {"ink": "#FFFFFF", "accent": "#FFFFFF", "bg": None},
}


class Concept:
    def __init__(self, num, cid, title, territory, font_note):
        self.num = num
        self.id = cid
        self.title = title
        self.territory = territory
        self.font_note = font_note
        self.word = []          # (path, fill) font units
        self.symbol = []        # (path, fill) in the ICON square
        self.favicon = None     # optional <=32 px cut
        self.story = ""
        self.hidden = ""
        self.notes = []
        self.critique = ""
        self.scores = {}
        self.word_guides = ""
        self.symbol_guides = ""
        self.symbol_only_word = False

    def word_box(self):
        w = Word(); w.items = self.word
        return w.bounds()


def fit(items, frac=0.75, size=ICON, dy=0.0, box=None):
    """Scale + centre items into the ICON square (bounding-box based)."""
    w = Word(); w.items = items
    b = box or w.bounds()
    s = frac * size / max(b[2] - b[0], b[3] - b[1])
    cx, cy = (b[0] + b[2]) / 2 * s, (b[1] + b[3]) / 2 * s
    out = [(move(p.transform(s, 0, 0, s, 0, 0), size / 2 - cx, size / 2 - cy + dy * size), f) for p, f in items]
    return out, s


def word_svg(c, theme="light", pad=None, bg=False, guides=False, items=None):
    t = THEMES[theme]
    items = items or c.word
    w = Word(); w.items = items
    box = w.bounds()
    pad = (box[3] - box[1]) * 0.14 if pad is None else pad
    return svg(items, t, pad=pad, box=box, bg=t["bg"] if bg else None, extra=c.word_guides if guides else "")


def symbol_svg(c, theme="light", bg=False, guides=False, items=None):
    t = THEMES[theme]
    return svg(items or c.symbol, t, pad=0, box=(0, 0, ICON, ICON), bg=t["bg"] if bg else None,
               extra=c.symbol_guides if guides else "")


def tile_svg(items, tile=INK, fg=PAPER, accent=None, shape="squircle", inset=0.0, stroke=None):
    """App icon / avatar tile with the symbol on it."""
    if shape == "squircle":
        t = squircle(ICON / 2, ICON / 2, ICON, n=5.0)
    elif shape == "circle":
        t = circle(ICON / 2, ICON / 2, ICON / 2)
    elif shape == "square":
        t = rect(0, 0, ICON, ICON)
    else:  # ios-like continuous corner via rounded rect 22.37%
        t = rrect(0, 0, ICON, ICON, ICON * 0.2237)
    cols = {"ink": fg, "accent": accent or fg, "tile": tile}
    its = [(t, "tile")] + [(scale(p, 1 - inset, ox=ICON / 2, oy=ICON / 2), f) for p, f in items]
    s = svg(its, cols, pad=0, box=(0, 0, ICON, ICON))
    if stroke:
        d = path_d(t)
        s = s.replace("</g>", '<path d="%s" fill="none" stroke="%s" stroke-width="6"/></g>' % (d, stroke), 1)
    return s


def inline(svgtext, **attrs):
    a = " ".join('%s="%s"' % (k.replace("_", "-"), v) for k, v in attrs.items())
    return svgtext.replace("<svg ", "<svg %s " % a, 1)


def render(jobs):
    jf = "/tmp/compact_render_jobs.json"
    with open(jf, "w") as fh:
        json.dump(jobs, fh)
    subprocess.run(["node", os.path.join(TOOLS, "render.mjs"), jf], check=True, stdout=subprocess.DEVNULL)


def kern_text(f, text, tracking=0, kern=None):
    return set_text(f, text, tracking=tracking, kern=kern)


def counter(f, ch):
    """Inner contour(s) of a glyph as a filled path (the counter)."""
    g = f.glyph(ch)
    b = g.bounds
    hull = rect(b[0] - 1, b[1] - 1, b[2] + 1, b[3] + 1)
    holes = diff(hull, g)
    # keep only parts not touching the hull edge
    out = P()
    for c in split_contours(holes):
        cb = c.bounds
        if cb[0] > b[0] + 2 and cb[2] < b[2] - 2 and cb[1] > b[1] + 2 and cb[3] < b[3] - 2:
            out = union(out, c) if list(out.segments) else c
    return out


def split_contours(p):
    """Split a path into separately filled pieces (outer + its holes)."""
    pieces = []
    for cont in p.contours:
        q = pathops.Path()
        cont.draw(q.getPen())
        pieces.append(q)
    # group holes with the outer that contains them
    outers = []
    for q in pieces:
        if q.area > 0 and not any(_inside(q, o) for o in pieces if o is not q and abs(o.area) > abs(q.area)):
            outers.append(q)
    res = []
    for o in outers:
        acc = pathops.simplify(o, fix_winding=True)
        for q in pieces:
            if q is o:
                continue
            if _inside(q, o) and abs(q.area) < abs(o.area):
                acc = diff(acc, pathops.simplify(q, fix_winding=True))
        res.append(acc)
    return res


def _inside(a, b):
    ab, bb = a.bounds, b.bounds
    return ab[0] >= bb[0] - 1 and ab[1] >= bb[1] - 1 and ab[2] <= bb[2] + 1 and ab[3] <= bb[3] + 1
