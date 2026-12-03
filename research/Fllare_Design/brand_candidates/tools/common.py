"""Shared helpers: concept container, icon composition, export of SVG sets."""
import json
import os
import subprocess

from brandlib import *  # noqa

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), ".."))
TOOLS = os.path.dirname(os.path.abspath(__file__))

ICON = 1000  # symbol canvas, font-like units, y up, origin bottom-left
MOD = ICON / 24.0  # 24-module icon grid (41.67 units per module)


class Concept:
    def __init__(self, cid, title, font_note):
        self.id = cid
        self.title = title
        self.font_note = font_note
        self.word = []  # (path, fill)
        self.symbol = []  # (path, fill) in 0..ICON square
        self.story = ""
        self.hidden = ""
        self.notes = []
        self.word_guides = ""  # svg snippet in font units
        self.symbol_guides = ""
        self.critique = ""
        self.favicon = None  # optional simplified symbol for <=32 px

    def word_box(self, pad=0):
        w = Word(); w.items = self.word
        b = w.bounds()
        return (b[0] - pad, b[1] - pad, b[2] + pad, b[3] + pad)


def fit_symbol(items, size=ICON, frac=0.62, opt_dy=0.0, box=None):
    """Scale + centre a set of paths into the ICON square, glyph-box based.
    opt_dy: optical vertical shift as fraction of ICON (positive = up)."""
    w = Word(); w.items = items
    b = box or w.bounds()
    bw, bh = b[2] - b[0], b[3] - b[1]
    s = frac * size / max(bw, bh)
    out = []
    for p, f in items:
        q = p.transform(s, 0, 0, s, 0, 0)
        out.append((q, f))
    cx = (b[0] + b[2]) / 2 * s
    cy = (b[1] + b[3]) / 2 * s
    return [(move(p, size / 2 - cx, size / 2 - cy + opt_dy * size), f) for p, f in out], s


def word_svg(c, theme="light", pad=None, bg=False, guides=False):
    t = THEMES[theme]
    box = c.word_box()
    pad = (box[3] - box[1]) * 0.12 if pad is None else pad
    extra = c.word_guides if guides else ""
    return svg(c.word, t, pad=pad, box=box, bg=t["bg"] if bg else None, extra=extra)


def symbol_svg(c, theme="light", bg=False, guides=False, items=None):
    t = THEMES[theme]
    extra = c.symbol_guides if guides else ""
    return svg(items or c.symbol, t, pad=0, box=(0, 0, ICON, ICON), bg=t["bg"] if bg else None, extra=extra)


def icon_svg(items, tile="#111111", fg="#FAF9F6", accent=None, n=5.0, stroke=None):
    """App icon: superellipse tile, symbol in fg; accent paths in `accent`."""
    tilep = squircle(ICON / 2, ICON / 2, ICON, n=n)
    cols = {"ink": fg, "accent": accent or fg, "tile": tile}
    its = [(tilep, "tile")] + list(items)
    s = svg(its, cols, pad=0, box=(0, 0, ICON, ICON))
    if stroke:  # hairline edge for light tiles on light paper
        d = path_d(tilep)
        s = s.replace("</g>", '<path d="%s" fill="none" stroke="%s" stroke-width="6"/></g>' % (d, stroke), 1)
    return s


def render(jobs):
    jf = os.path.join("/tmp", "brand_render_jobs.json")
    with open(jf, "w") as fh:
        json.dump(jobs, fh)
    subprocess.run(["node", os.path.join(TOOLS, "render.mjs"), jf], check=True, stdout=subprocess.DEVNULL)


def concept_record(c):
    return {
        "id": c.id, "title": c.title, "font": c.font_note, "story": c.story,
        "hidden": c.hidden, "notes": c.notes, "critique": c.critique,
    }


def preview(concepts, out_png):
    """Quick contact sheet for iterating (not a deliverable)."""
    h = ['<html><body style="margin:0;background:#FAF9F6;padding:24px;font-family:sans-serif">']
    for c in concepts:
        ic = icon_svg(c.symbol, accent=ACCENT_DARK)
        h.append('<div style="display:flex;gap:24px;align-items:center;margin-bottom:28px">')
        h.append('<div style="width:560px;height:150px;display:flex;align-items:center">%s</div>' % word_svg(c).replace("<svg ", '<svg style="max-width:560px;max-height:150px" '))
        h.append('<div style="width:560px;height:200px;background:#fff">%s</div>' % word_svg(c, guides=True).replace("<svg ", '<svg style="width:560px;height:200px" '))
        h.append('<div style="width:200px;height:200px;background:#fff">%s</div>' % symbol_svg(c, guides=True).replace("<svg ", '<svg width=200 height=200 '))
        h.append('<div style="width:120px;height:120px">%s</div>' % ic.replace("<svg ", '<svg width=120 height=120 '))
        h.append('<div>%s</div>' % ic.replace("<svg ", '<svg width=32 height=32 '))
        h.append('<div>%s</div>' % ic.replace("<svg ", '<svg width=16 height=16 '))
        h.append('<div style="font-size:12px;width:120px">%s</div></div>' % c.id)
    h.append("</body></html>")
    p = "/tmp/brand_preview.html"
    open(p, "w").write("\n".join(h))
    render([{"src": p, "out": out_png, "w": 1800, "h": 300, "full": True}])
