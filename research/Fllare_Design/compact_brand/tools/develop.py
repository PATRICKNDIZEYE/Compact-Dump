"""Develop the three shortlisted marks into full systems.

For each mark writes  shortlist/<letter>_<key>/
  svg/   symbol, wordmark, lockups, favicon, app-icon artwork (outlined paths only)
  png/   renders of the above, real-pixel favicons, .ico
  sheets/*.html + *.png   construction, lockups & clear space, small sizes,
                          app icons & masks, colour versions, motion
  motion.html             live CSS animation preview
"""
import math
import os

from PIL import Image

from kit import *  # noqa
from marks import build_marks, Keyhold, FullStop, CoNested
from page import page, write as wfile

SL = os.path.join(ROOT, "shortlist")
M = MOD
GUIDE = BLUE


def mdir(m):
    return os.path.join(SL, "%s_%s" % (m.letter, m.key))


# ----------------------------------------------------------------- transforms
def tx(m, x, y):
    s, a, b = m.T
    return s * x + a, s * y + b


def tg(m, g):
    """Transform a guide tuple by the mark's fit transform."""
    s = m.T[0]
    k = g[0]
    if k == "h":
        _, y, x0, x1, lab = g; return ("h", tx(m, 0, y)[1], x0, x1, lab)
    if k == "v":
        _, x, y0, y1, lab = g; return ("v", tx(m, x, 0)[0], y0, y1, lab)
    if k == "circle":
        _, cx, cy, r, lab = g; X, Y = tx(m, cx, cy); return ("circle", X, Y, r * s, lab)
    if k == "box":
        _, x0, y0, x1, y1, lab = g; a = tx(m, x0, y0); b = tx(m, x1, y1); return ("box", a[0], a[1], b[0], b[1], lab)
    if k == "line":
        _, x0, y0, x1, y1, lab = g; a = tx(m, x0, y0); b = tx(m, x1, y1); return ("line", a[0], a[1], b[0], b[1], lab)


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
    if isinstance(m, Keyhold):
        g, lab = m.symbol_construction()
        return g, lab
    if isinstance(m, FullStop):
        cx, cy, S, st = m.geo
        pb = m.piece.bounds; db = m.dot.bounds
        raw = [("box", cx - S / 2, cy - S / 2, cx + S / 2, cy + S / 2, ""),
               ("box", cx - S / 2 + st, cy - S / 2 + st, cx + S / 2 - st, cy + S / 2 - st, ""),
               ("h", cy + st / 2, 0, ICON, ""), ("h", cy - st / 2, 0, ICON, ""),
               ("box", pb[0], pb[1], pb[2], pb[3], ""), ("box", db[0], db[1], db[2], db[3], ""),
               ("line", (pb[0] + pb[2]) / 2, (pb[1] + pb[3]) / 2, (db[0] + db[2]) / 2, (db[1] + db[3]) / 2, ""),
               ("h", cy - S / 2, 0, ICON, ""), ("v", cx, 0, ICON, "")]
        g = [tg(m, x) for x in raw]
        L = lambda x, y, t, a="start": (tx(m, x, y)[0], tx(m, x, y)[1], t, a)
        lab = [L(cx - S / 2, cy + S / 2 + 14, "superellipse n 4 · 17 modules"),
               L(cx - S / 2 + st + 10, cy + 8, "wall 4.25"),
               L(pb[2] + 10, pb[3] + 18, "gap = 1 wall"),
               L(db[0], db[1] - 34, "stop = the gap piece"),
               L(cx - S / 2, cy - S / 2 - 34, "stop sits on the c's foot line")]
        return g, lab
    if isinstance(m, CoNested):
        cx = cy = 12 * M
        R, r, ap = m.R * M, m.r * M, m.AP * M
        raw = [("circle", cx, cy, R, ""), ("circle", cx, cy, r, ""),
               ("circle", cx + m.ODX * M, cy, m.OR * M, ""), ("circle", cx + m.ODX * M, cy, m.Ori * M, ""),
               ("h", cy + ap / 2, 0, ICON, ""), ("h", cy - ap / 2, 0, ICON, ""),
               ("v", cx, 0, ICON, ""), ("v", cx + m.ODX * M, 0, ICON, ""), ("v", cx + 1.2 * M, cy - ap / 2, cy + ap / 2, ""),
               ("h", cy, 0, ICON, "")]
        g = [tg(m, x) for x in raw]
        L = lambda x, y, t, a="start": (tx(m, x, y)[0], tx(m, x, y)[1], t, a)
        lab = [L(cx - R, cy + R + 14, "c: r 10 / 6.35 modules"),
               L(cx + m.ODX * M + 10, cy + m.OR * M + 16, "o: r 3.55 / 1.5"),
               L(cx + R + 4, cy + ap / 2 + 14, "aperture 5.0", "end"),
               L(cx + m.ODX * M + 10, cy - R + 30, "o +0.45 right (optical)"),
               L(cx - 10, cy - R + 30, "centre", "end")]
        return g, lab


def word_construction(m):
    """Guides (font units) + labels + spec lines for the wordmark."""
    wb = Word(); wb.items = m.word; b = wb.bounds()
    x0, x1 = b[0] - 80, b[2] + 80
    g = [("h", 0, x0, x1, ""), ("h", m.xh, x0, x1, "")]
    lab = [(x1, 14, "baseline", "end"), (x1, m.xh + 14, "x-height %d" % m.xh, "end")]
    f = m.font
    specs = []
    if isinstance(m, Keyhold):
        o = f.glyph("o"); ob = o.bounds; cx = (ob[0] + ob[2]) / 2; cy = (ob[1] + ob[3]) / 2
        h = m.slot_h
        for ch, gg, x in m.placed:
            if ch == "c":
                g.append(("box", x + cx, cy - h / 2, x + ob[2] + 30, cy + h / 2, ""))
                g.append(("circle", x + cx, cy, 124, ""))
        lab.append((m.placed[0][2] + cx, cy + h / 2 + 20, "slot %d u = 34%% of counter" % h))
        specs = ["Base: Hanken Grotesk 800 (OFL), 1000 u/em, x-height 493.",
                 "c: the font's o minus a parallel slot from the counter's centre outward. Every c is a keyhole: round counter, narrow blade.",
                 "Slot %d u = 34%% of the counter height; the symbol's blade is 37%% of the bow, the same proportion within optical tolerance." % h,
                 "Tracking %d u; kerning %s." % (m.tracking, ", ".join("%s %+d" % (k, v) for k, v in m.kern.items()))]
    elif isinstance(m, FullStop):
        o = f.glyph("o"); ob = o.bounds; cx = (ob[0] + ob[2]) / 2; cy = (ob[1] + ob[3]) / 2
        for ch, gg, x in m.placed:
            if ch == "c":
                g.append(("box", x + cx + 40, cy - m.ap / 2, x + ob[2] + 40, cy + m.ap / 2, ""))
        sb = m.stop.bounds
        g.append(("box", sb[0], sb[1], sb[2], sb[3], ""))
        g.append(("v", sb[0], -200, m.xh + 200, ""))
        lab.append((sb[0], sb[3] + 30, "stop = stem %d u" % m.stem))
        specs = ["Base: Schibsted Grotesk 800 (OFL), 2048 u/em, x-height 1080, vertical stem 364 u.",
                 "c: the o with a flat horizontal aperture of %d u, so both c's share the symbol's square-cut mouth." % m.ap,
                 "Full stop: a square exactly one stem wide, in Signature Blue, 70 u after the t.",
                 "Tracking %d u; kerning %s." % (m.tracking, ", ".join("%s %+d" % (k, v) for k, v in m.kern.items()))]
    elif isinstance(m, CoNested):
        go = m.placed[1][1]; gb = go.bounds
        g.append(("box", gb[0] - m.seam, gb[1] - m.seam, gb[2] + m.seam, gb[3] + m.seam, ""))
        lab.append((gb[0], gb[3] + m.seam + 26, "seam %d u around the o" % m.seam))
        specs = ["Base: Inter Tight 700 (OFL), 2048 u/em, x-height 1118.",
                 "c-o kerned %d u: the o is tucked into the c's mouth, and the c is cut back by a %d u seam around it." % (m.kern["co"], m.seam),
                 "The only overlap in the word, so 'co' (company) reads as one unit.",
                 "Tracking %d u; kerning %s." % (m.tracking, ", ".join("%s %+d" % (k, v) for k, v in m.kern.items()))]
    return g, lab, specs


# ----------------------------------------------------------------- app icon artwork
def keyhold_field_art(m, field, scale_to, centre=(ICON / 2, ICON / 2), keycol="accent"):
    """Keyhold icon: the whole field is the C; the key runs out to the field's edge."""
    a, b = m.BLOCK
    s = scale_to / ((b - a) * M)
    key = m.key_shape(ext=60)
    key = key.transform(s, 0, 0, s, centre[0] - 12 * M * s, centre[1] - 12 * M * s)
    return [(diff(field, key), "ink"), (inter(field, key), keycol)]


def icon_items(m, shape):
    """Return (items, tile_path) on the 1000 canvas for macOS / iOS artwork."""
    if shape == "macos":
        field = squircle(ICON / 2, ICON / 2, ICON * 824 / 1024, n=5.0)
        size = ICON * 824 / 1024
    else:  # ios full-bleed square, system applies the mask
        field = rect(0, 0, ICON, ICON)
        size = ICON
    if isinstance(m, Keyhold):
        return keyhold_field_art(m, field, size), None
    sym = [(scale(p, size / ICON * 0.80, ox=ICON / 2, oy=ICON / 2), f) for p, f in m.symbol]
    return sym, field


def icon_svg(m, shape, scheme):
    """scheme: 'blue' (Signature Blue field), 'ink' (ink field), 'paper' (paper field)."""
    cols = {"blue": {"tile": BLUE, "fg": "#FFFFFF", "acc": "#FFFFFF"},
            "ink": {"tile": INK, "fg": PAPER, "acc": BLUE_DARK},
            "paper": {"tile": PAPER, "fg": INK, "acc": BLUE}}[scheme]
    items, field = icon_items(m, shape)
    if isinstance(m, Keyhold):
        # field drawn as 'ink' slot = tile colour; key = paper (or blue key on paper/ink)
        keyc = {"blue": PAPER, "ink": BLUE_DARK, "paper": BLUE}[scheme]
        return svg(items, {"ink": cols["tile"], "accent": keyc}, pad=0, box=(0, 0, ICON, ICON))
    its = [(field, "tile")] + items
    return svg(its, {"tile": cols["tile"], "ink": cols["fg"], "accent": cols["acc"]}, pad=0, box=(0, 0, ICON, ICON))


def android_layers(m, scheme="blue"):
    """Adaptive icon: 108 dp canvas -> 1000 u. Visible mask 72 dp, safe zone 66 dp."""
    U = ICON / 108.0
    cols = {"blue": (BLUE, PAPER, "#FFFFFF"), "ink": (INK, PAPER, BLUE_DARK)}[scheme]
    bg = [(rect(0, 0, ICON, ICON), "tile")]
    if isinstance(m, Keyhold):
        key = m.key_shape(ext=40)
        s = 72 * U / (20 * M)
        key = key.transform(s, 0, 0, s, ICON / 2 - 12 * M * s, ICON / 2 - 12 * M * s)
        fg = [(inter(key, rect(0, 0, ICON, ICON)), "ink")]
        colmap = {"tile": cols[0], "ink": cols[1] if scheme == "blue" else BLUE_DARK}
    else:
        fg = [(scale(p, 60 * U / ICON, ox=ICON / 2, oy=ICON / 2), f) for p, f in m.symbol]
        colmap = {"tile": cols[0], "ink": cols[1], "accent": cols[2]}
    return bg, fg, colmap


def masked(items, mask, colmap):
    out = []
    for p, f in items:
        q = inter(p, mask)
        out.append((q, f))
    return svg(out, colmap, pad=0, box=(0, 0, ICON, ICON))


# ----------------------------------------------------------------- motion
def motion_svg(m, cls="mark"):
    """Inline SVG with CSS animation hooks (flat, transform-only)."""
    t = THEMES["light"]
    parts = []
    if isinstance(m, Keyhold):
        parts.append('<path d="%s" fill="%s"/>' % (path_d(m.C), INK))
        parts.append('<path class="k-key" d="%s" fill="%s"/>' % (path_d(m.keypiece), BLUE))
        kb = m.keypiece.bounds
        css = """
.%(c)s .k-key{animation:kKey 3.2s infinite}
@keyframes kKey{0%%,15%%{clip-path:inset(0 100%% 0 0);animation-timing-function:cubic-bezier(.2,.8,.2,1)}
 40%%,82%%{clip-path:inset(0 0 0 0);animation-timing-function:cubic-bezier(.6,0,.8,.4)}
 96%%,100%%{clip-path:inset(0 0 0 100%%)}}
""" % dict(c=cls)
        clip = True
    elif isinstance(m, FullStop):
        s = m.T[0]
        pb = m.piece.bounds; db = m.dot.bounds
        DX = (db[0] - pb[0]) * s; DY = (db[1] - pb[1]) * s
        C = m.symbol[0][0]; dot = m.symbol[1][0]
        parts.append('<path d="%s" fill="%s"/>' % (path_d(C), INK))
        parts.append('<path class="f-dot" d="%s" fill="%s"/>' % (path_d(dot), BLUE))
        css = """
.%(c)s .f-dot{animation:fDot 3.2s infinite}
@keyframes fDot{0%%,15%%{transform:translate(%(a).0fpx,%(b).0fpx);animation-timing-function:cubic-bezier(.4,0,.2,1)}
 32%%{transform:translate(0px,%(b).0fpx);animation-timing-function:cubic-bezier(.6,0,.9,.5)}
 46%%{transform:translate(0,0)} 49%%{transform:translate(0,6px)} 52%%,82%%{transform:translate(0,0);animation-timing-function:cubic-bezier(.4,0,.2,1)}
 100%%{transform:translate(%(a).0fpx,%(b).0fpx)}}
""" % dict(c=cls, a=-DX, b=-DY)
        clip = False
    else:
        C = m.symbol[0][0]; o = m.symbol[1][0]
        parts.append('<path d="%s" fill="%s"/>' % (path_d(C), INK))
        parts.append('<path class="c-o" d="%s" fill="%s"/>' % (path_d(o), BLUE))
        css = """
.%(c)s .c-o{animation:cO 3.2s cubic-bezier(.2,.8,.2,1) infinite}
.%(c)s .c-o{transform-box:fill-box;transform-origin:center}
@keyframes cO{0%%,10%%{transform:scale(0)}40%%,80%%{transform:scale(1)}96%%,100%%{transform:scale(0)}}
""" % dict(c=cls)
        clip = True
    cp = ""
    if clip:
        cp = '<clipPath id="clip-%s"><rect x="0" y="0" width="1000" height="1000"/></clipPath>' % cls
    g = '<g transform="scale(1 -1)" %s>%s</g>' % ('clip-path="url(#clip-%s)"' % cls if clip else "", "".join(parts))
    s = '<svg class="%s" xmlns="http://www.w3.org/2000/svg" viewBox="0 -1000 1000 1000"><defs>%s</defs>%s</svg>' % (cls, cp, g)
    css += ".%s .f-dot{transform-box:view-box}" % cls
    return s, css


def motion_frames(m, n=6):
    """Static frames of the motion for the board (computed, not screenshots)."""
    frames = []
    for i in range(n):
        t = i / (n - 1)
        e = 1 - (1 - t) ** 3
        if isinstance(m, Keyhold):
            kb = m.keypiece.bounds
            xr = kb[0] + (kb[2] - kb[0]) * e
            its = [(m.C, "ink")] + ([(inter(m.keypiece, rect(kb[0] - 1, 0, xr, ICON)), "accent")] if e > 0.001 else [])
        elif isinstance(m, FullStop):
            s = m.T[0]; pb = m.piece.bounds; db = m.dot.bounds
            DX = (db[0] - pb[0]) * s; DY = (db[1] - pb[1]) * s
            if t < 0.5:
                u = t / 0.5; ox, oy = -DX * (1 - u), -DY
            else:
                u = (t - 0.5) / 0.5; ox, oy = 0, -DY * (1 - u * u)
            its = [(m.symbol[0][0], "ink"), (move(m.symbol[1][0], ox, oy), "accent")]
        else:
            ob = m.symbol[1][0].bounds
            ocx, ocy = (ob[0] + ob[2]) / 2, (ob[1] + ob[3]) / 2
            its = [(m.symbol[0][0], "ink")] + ([(scale(m.symbol[1][0], e, ox=ocx, oy=ocy), "accent")] if e > 0.001 else [])
        frames.append(svg(its, THEMES["light"], pad=0, box=(0, 0, ICON, ICON)))
    return frames


MOTION_TEXT = {
    "keyhold": ("Ink in", [
        "The C waits with its key cut out. Signature Blue flows into the cutout from the bow to the tip, like ink into a signature (800 ms, ease-out cubic-bezier(.2,.8,.2,1)), and the block is whole. It drains out through the tip to reset.",
        "Nothing crosses a wall: the key is never dragged over the block, the space simply fills, so the motion keeps the construction honest.",
        "Uses: app launch, sign-in success (the key fills blue), 'sent', and the loading state (fill and drain on a loop).",
        "Rule: only the key's fill moves. The block never scales, spins or fades."]),
    "fullstop": ("Sign off", [
        "The mark starts as a closed o. The square piece slides out of the c's wall (300 ms), then drops to the baseline "
        "and lands with a 6 px settle: c + . = o, played backwards.",
        "Uses: 'message sent' (the stop drops as the mail leaves), end of onboarding, the closing frame of every video.",
        "Rule: the stop only moves on two axes, out then down. Never bounce more than once."]),
    "conested": ("Hold", [
        "The blue o grows from a point at the c's optical centre to full size (ease-out, 900 ms): the company takes hold of what is its own. It never passes over the c's stroke.",
        "Uses: import complete ('your mail is home'), domain verified, app launch.",
        "Rule: one move, scale from the o's own centre; no rotation, no bounce."]),
}


# ----------------------------------------------------------------- export everything for one mark
def export(m):
    d = mdir(m)
    sv = lambda name, text: write(os.path.join(d, "svg", name + ".svg"), text)
    jobs = []
    pngs = os.path.join(d, "png")

    # symbol
    for th in ("light", "dark", "mono_black", "mono_white", "blue"):
        items = m.symbol if th in ("light", "dark") else m.symbol_mono
        sv("symbol_" + th, svg(items, THEMES[th], pad=0, box=(0, 0, ICON, ICON)))
    sv("symbol_mono_on_paper", svg(m.symbol_mono, THEMES["light"], pad=0, box=(0, 0, ICON, ICON)))
    # wordmark
    for th in ("light", "dark", "blue", "mono_black", "mono_white"):
        sv("wordmark_" + th, word_svg_m(m, th))
    # lockups
    for kind in ("horizontal", "stacked"):
        primary = m.symbol_mono if isinstance(m, Keyhold) else m.symbol
        items, info = m.lockup(kind, sym=primary)
        for th in ("light", "dark", "mono_black", "mono_white"):
            sv("lockup_%s_%s" % (kind, th), svg(items, THEMES[th], pad=0))
    items, _ = m.lockup("horizontal", sym=m.favicon)
    sv("lockup_small_light", svg(items, THEMES["light"], pad=0))
    # favicon (adaptive light/dark via media query)
    fav = svg(m.favicon, {"ink": INK, "accent": INK}, pad=0, box=(0, 0, ICON, ICON))
    fav = fav.replace('<g transform', '<style>path{fill:#111111}@media (prefers-color-scheme: dark){path{fill:#FAF9F6}}</style><g transform', 1)
    sv("favicon", fav)
    sv("favicon_on_dark", svg(m.favicon, {"ink": PAPER, "accent": PAPER}, pad=0, box=(0, 0, ICON, ICON)))
    sv("favicon_colour", svg(m.favicon_colour, THEMES["light"], pad=0, box=(0, 0, ICON, ICON)))
    # app icons
    for shape in ("macos", "ios"):
        for sc in ("blue", "ink", "paper"):
            sv("icon_%s_%s" % (shape, sc), icon_svg(m, shape, sc))
    bg, fg, colmap = android_layers(m, "blue")
    sv("icon_android_background", svg(bg, colmap, pad=0, box=(0, 0, ICON, ICON)))
    sv("icon_android_foreground", svg(fg, colmap, pad=0, box=(0, 0, ICON, ICON)))

    # PNG renders
    S = lambda n: os.path.join(d, "svg", n + ".svg")
    P = lambda n: os.path.join(pngs, n + ".png")
    for th in ("light", "dark", "mono_black", "blue"):
        jobs.append(dict(src=S("symbol_" + th), out=P("symbol_%s_1024" % th), w=1024, h=1024))
    for th in ("light", "dark", "blue"):
        jobs.append(dict(src=S("wordmark_" + th), out=P("wordmark_%s_1600" % th), w=1600, h=520, bg={"light": PAPER, "dark": INK, "blue": BLUE}[th]))
    for kind in ("horizontal", "stacked"):
        for th in ("light", "dark"):
            jobs.append(dict(src=S("lockup_%s_%s" % (kind, th)), out=P("lockup_%s_%s" % (kind, th)), w=1600 if kind == "horizontal" else 900,
                             h=420 if kind == "horizontal" else 900, bg=PAPER if th == "light" else INK))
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
        jobs.append(dict(src=S("wordmark_mono_black"), out=P("wordmark_h%d" % hpx), w=int(hpx * 4.2), h=hpx + 6))
        jobs.append(dict(src=S("lockup_small_light"), out=P("lockup_h%d" % hpx), w=int(hpx * 5.6), h=hpx + 6))
    render(jobs)
    # ico
    ims = [Image.open(P("favicon_%d" % px)).convert("RGBA") for px in (16, 24, 32, 48)]
    ims[-1].save(os.path.join(pngs, "favicon.ico"), sizes=[(16, 16), (24, 24), (32, 32), (48, 48)])
    # magnified small-size crops
    for name in ["favicon_16", "favicon_24", "favicon_32", "favicon_dark_16", "favicon_dark_32", "symbol_scaled_16", "symbol_scaled_24",
                 "symbol_scaled_32", "favicon_colour_16", "favicon_colour_32"]:
        im = Image.open(P(name))
        im.resize((im.width * 8, im.height * 8), Image.NEAREST).save(P(name + "_x8"))


def word_svg_m(m, th, pad=None):
    wb = Word(); wb.items = m.word; b = wb.bounds()
    return svg(m.word, THEMES[th], pad=0, box=b)


# ----------------------------------------------------------------- sheets
def rel(d, p):
    return os.path.relpath(p, d)


def construction_sheet(m):
    d = mdir(m)
    g, lab = symbol_construction(m)
    gl = grid(0, 0, ICON, ICON, M, colour=GUIDE, sw=1, opacity=0.22)
    gl += guides(g, sw=2.2, fs=16, colour=GUIDE)
    gl += labels_svg(lab, fs=16)
    sym = svg(m.symbol_mono, {"ink": "#DCD8D0"}, pad=0, box=(0, 0, ICON, ICON), extra=gl)
    sym = sym.replace('fill="#DCD8D0"', 'fill="#DCD8D0" stroke="#111111" stroke-width="1.6"')
    wg, wl, specs = word_construction(m)
    wb = Word(); wb.items = m.word; b = wb.bounds()
    fsz = m.font.upm * 0.022
    wsvg = svg([(p, "ink") for p, _ in m.word], {"ink": "#DCD8D0"}, pad=m.font.upm * 0.12, box=b,
               extra=guides(wg, sw=m.font.upm * 0.0022, fs=fsz, colour=GUIDE) + labels_svg(wl, fs=fsz))
    wsvg = wsvg.replace('fill="#DCD8D0"', 'fill="#DCD8D0" stroke="#111111" stroke-width="%g"' % (m.font.upm * 0.0012))
    notes = MARK_NOTES[m.key]["construction"]
    body = """<div class="sheet">
<div class="eyebrow"><b>%s · %s</b> &nbsp; construction</div><h2>%s</h2>
<div class="grid" style="grid-template-columns:680px 1fr;margin-top:22px">
 <div class="card" style="padding:20px">%s<div class="cap">symbol on the 24-module grid (1 module = 1/24 of the icon)</div></div>
 <div><h3>Symbol</h3><ul>%s</ul><h3 style="margin-top:22px">Wordmark</h3><ul>%s</ul></div>
</div>
<div class="card" style="margin-top:16px;padding:26px">%s<div class="cap">wordmark built from real font outlines; hairline = drawn outline, blue = construction</div></div>
</div>""" % (m.letter, m.name, m.line, inline(sym, width=636, height=636), "".join("<li>%s</li>" % x for x in notes),
             "".join("<li>%s</li>" % x for x in specs), inline(wsvg, style="width:100%;height:auto"))
    p = os.path.join(d, "sheets", "construction.html")
    wfile(p, page(body))
    return p


def lockup_sheet(m):
    d = mdir(m)
    primary = m.symbol_mono if isinstance(m, Keyhold) else m.symbol
    rows = []
    for kind in ("horizontal", "stacked"):
        items, info = m.lockup(kind, sym=primary)
        wb = Word(); wb.items = items; b = wb.bounds()
        X = m.xh
        extra = guides([("box", b[0] - X, b[1] - X, b[2] + X, b[3] + X, ""), ("box", b[0], b[1], b[2], b[3], "")],
                       sw=m.font.upm * 0.002, fs=m.font.upm * 0.03, colour=GUIDE)
        # x marker squares in the corners
        for (cx_, cy_) in [(b[0] - X, b[3]), (b[2], b[1] - X)]:
            extra += '<rect x="%g" y="%g" width="%g" height="%g" fill="%s" opacity=".12"/>' % (cx_, -(cy_ + X), X, X, BLUE)
        s = svg(items, THEMES["light"], pad=X * 1.25, box=b, extra=extra)
        rows.append((kind, s, info))
    sym_cs = svg(m.symbol_mono, THEMES["light"], pad=ICON * 0.25, box=(0, 0, ICON, ICON),
                 extra=guides([("box", -ICON * 0.25, -ICON * 0.25, ICON * 1.25, ICON * 1.25, ""), ("box", 0, 0, ICON, ICON, "")], sw=3, fs=20, colour=GUIDE))
    mins = MARK_NOTES[m.key]["min"]
    sizes = ""
    for w in (220, 160, 120, 88):
        items, _ = m.lockup("horizontal", sym=primary if w > 150 else m.favicon)
        sizes += '<div style="display:flex;flex-direction:column;gap:6px">%s<div class="cap">%d px wide</div></div>' % (
            inline(svg(items, THEMES["light"], pad=0), style="width:%dpx" % w), w)
    body = """<div class="sheet">
<div class="eyebrow"><b>%s · %s</b> &nbsp; lockups, clear space, minimum sizes</div><h2>Lockups</h2>
<div class="grid" style="grid-template-columns:1.5fr 1fr;margin-top:18px">
 <div class="card">%s<div class="cap">horizontal · symbol height %.2f x-height · gap %.2f symbol · clear space = x (the x-height), blue squares</div></div>
 <div class="card">%s<div class="cap">stacked · clear space = x</div></div>
</div>
<div class="grid" style="grid-template-columns:1fr 2fr;margin-top:16px">
 <div class="card">%s<div class="cap">symbol alone · clear space = 1/4 of its size</div></div>
 <div class="card"><h3>Minimum sizes</h3><ul>%s</ul><div class="row" style="margin-top:18px;align-items:flex-end;gap:28px">%s</div></div>
</div>
<div class="grid" style="grid-template-columns:repeat(3,1fr);margin-top:16px">%s</div>
</div>""" % (m.letter, m.name, inline(rows[0][1], style="width:100%%"), m.lock_ratio, m.lock_gap,
             inline(rows[1][1], style="width:100%%;max-height:420px"), inline(sym_cs, style="width:100%%"),
             "".join("<li>%s</li>" % x for x in mins), sizes, hierarchy_cards(m))
    p = os.path.join(d, "sheets", "lockups.html")
    wfile(p, page(body))
    return p


def hierarchy_cards(m):
    h = MARK_NOTES[m.key]["hierarchy"]
    return "".join('<div class="card stone"><h3>%s</h3><p class="muted" style="font-size:14px">%s</p></div>' % (a, b) for a, b in h)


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
<div class="eyebrow"><b>%s · %s</b> &nbsp; small sizes (real pixels, magnified 8x without smoothing)</div><h2>16, 24, 32 px</h2>
<p class="muted">%s</p>
<div class="row" style="margin-top:20px;gap:22px;align-items:flex-start;flex-wrap:wrap">%s%s%s%s%s</div>
<div class="row" style="margin-top:18px;gap:22px;align-items:flex-start;flex-wrap:wrap">%s%s%s</div>
<div class="grid" style="grid-template-columns:1fr 1fr 1.4fr;margin-top:22px">
 <div class="card"><div class="row" style="gap:26px;align-items:flex-end">%s</div><div class="cap">favicon cut, actual size, light</div></div>
 <div class="card inkbg"><div class="row" style="gap:26px;align-items:flex-end">%s</div><div class="cap" style="color:#999">actual size, dark tab</div></div>
 <div class="card"><div class="row" style="gap:28px;align-items:flex-end">%s</div><div class="row" style="gap:28px;align-items:flex-end;margin-top:14px">%s</div></div>
</div></div>""" % (m.letter, m.name, MARK_NOTES[m.key]["small"],
                   cell("favicon_16_x8", "favicon cut · 16"), cell("favicon_24_x8", "favicon cut · 24"), cell("favicon_32_x8", "favicon cut · 32"),
                   cell("favicon_dark_16_x8", "dark · 16", INK), cell("favicon_colour_32_x8", "colour cut · 32"),
                   cell("symbol_scaled_16_x8", "full symbol scaled · 16 (why a cut exists)"), cell("symbol_scaled_24_x8", "full symbol · 24"),
                   cell("symbol_scaled_32_x8", "full symbol · 32"), actual, actual_dark, words, locks)
    p = os.path.join(d, "sheets", "small_sizes.html")
    wfile(p, page(body))
    return p


def icons_sheet(m):
    d = mdir(m)
    sq = squircle(ICON / 2, ICON / 2, ICON, n=5.0)
    ios = []
    for sc in ("blue", "ink", "paper"):
        items, field = icon_items(m, "ios")
        if isinstance(m, Keyhold):
            keyc = {"blue": PAPER, "ink": BLUE_DARK, "paper": BLUE}[sc]
            tile = {"blue": BLUE, "ink": INK, "paper": PAPER}[sc]
            s = masked(items, sq, {"ink": tile, "accent": keyc})
        else:
            cols = {"blue": (BLUE, "#FFFFFF", "#FFFFFF"), "ink": (INK, PAPER, BLUE_DARK), "paper": (PAPER, INK, BLUE)}[sc]
            s = masked([(field, "tile")] + items, sq, {"tile": cols[0], "ink": cols[1], "accent": cols[2]})
        if sc == "paper":
            s = s.replace("</g>", '<path d="%s" fill="none" stroke="#DDD9D0" stroke-width="5"/></g>' % path_d(sq), 1)
        ios.append(s)
    mac = svg([], {}, pad=0, box=(0, 0, ICON, ICON))
    mac = icon_svg(m, "macos", "blue")
    keyl = guides([("box", ICON * 100 / 1024, ICON * 100 / 1024, ICON * 924 / 1024, ICON * 924 / 1024, ""),
                   ("circle", ICON / 2, ICON / 2, ICON * 412 / 1024, "")], sw=2, fs=14, colour="#E0483B")
    mac_k = mac.replace("</svg>", keyl + "</svg>")
    # android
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
        andr.append('<div style="text-align:center">%s<div class="cap">%s</div></div>' % (inline(s, width=150, height=150), nm))
    full = svg(bg + fg, colmap, pad=0, box=(0, 0, ICON, ICON),
               extra=guides([("circle", ICON / 2, ICON / 2, 33 * U, ""), ("circle", ICON / 2, ICON / 2, 36 * U, "")], sw=3, fs=14, colour="#E0483B"))
    note = MARK_NOTES[m.key]["icon"]
    body = """<div class="sheet">
<div class="eyebrow"><b>%s · %s</b> &nbsp; app icon and masks</div><h2>App icons</h2><p class="muted">%s</p>
<div class="grid" style="grid-template-columns:repeat(3,1fr);margin-top:20px">
 <div class="card"><div class="row" style="justify-content:space-around">%s%s</div><div class="cap">macOS · 824 px body on the 1024 grid (keyline in red) / final</div></div>
 <div class="card"><div class="row" style="justify-content:space-around">%s%s%s</div><div class="cap">iOS · full-bleed artwork under the system mask: Signature Blue (primary), ink, paper</div></div>
 <div class="card"><div class="row" style="justify-content:space-around">%s<div class="mono" style="font-size:11px;color:#6B6862;max-width:150px">108 dp canvas<br>72 dp visible<br>66 dp safe zone (red)</div></div><div class="cap">Android adaptive · layered artwork</div></div>
</div>
<div class="card" style="margin-top:16px"><div class="row" style="justify-content:space-around">%s</div><div class="cap">the same Android layers under four launcher masks</div></div>
<div class="card stone" style="margin-top:16px"><div class="row" style="gap:30px;align-items:flex-end">%s</div><div class="cap">home-screen sizes: 180, 120, 87, 60, 40 px</div></div>
</div>""" % (m.letter, m.name, note,
             inline(mac_k, width=190, height=190), inline(mac, width=190, height=190),
             inline(ios[0], width=128, height=128), inline(ios[1], width=128, height=128), inline(ios[2], width=128, height=128),
             inline(full, width=190, height=190), "".join(andr),
             "".join(inline(ios[0], width=s, height=s) for s in (180, 120, 87, 60, 40)))
    p = os.path.join(d, "sheets", "app_icons.html")
    wfile(p, page(body))
    return p


def colour_sheet(m):
    d = mdir(m)
    primary = m.symbol_mono if isinstance(m, Keyhold) else m.symbol
    items, _ = m.lockup("horizontal", sym=primary)
    items_c, _ = m.lockup("horizontal", sym=m.symbol)
    tiles = []
    spec = [("light", "Ink on Paper", PAPER, items), ("light", "Colour lockup", PAPER, items_c), ("dark", "Paper on Ink", INK, items_c),
            ("blue", "White on Signature Blue", BLUE, items), ("mono_black", "One colour black", "#FFFFFF", items), ("mono_white", "One colour white (photo, emboss)", "#55534E", items)]
    for th, nm, bg, its in spec:
        s = svg(its, THEMES[th], pad=0)
        tiles.append('<div class="card" style="background:%s;border-color:%s;height:230px;display:flex;flex-direction:column;justify-content:space-between">'
                     '<div style="flex:1;display:flex;align-items:center;justify-content:center">%s</div><div class="cap" style="color:%s">%s</div></div>'
                     % (bg, "#E4E1DA" if bg in (PAPER, "#FFFFFF") else bg, inline(s, style="width:300px"), "#6B6862" if bg in (PAPER, "#FFFFFF") else "#C9C7FF" if bg == BLUE else "#9A978F", nm))
    syms = "".join(inline(svg(items_, THEMES[th], pad=0, box=(0, 0, ICON, ICON), bg=THEMES[th]["bg"] or bgc), width=120, height=120)
                   for th, items_, bgc in [("light", m.symbol, PAPER), ("light", m.symbol_mono, PAPER), ("dark", m.symbol, INK), ("blue", m.symbol_mono, BLUE)])
    body = """<div class="sheet">
<div class="eyebrow"><b>%s · %s</b> &nbsp; colour versions</div><h2>Colour</h2><p class="muted">%s</p>
<div class="grid" style="grid-template-columns:repeat(3,1fr);margin-top:20px">%s</div>
<div class="card" style="margin-top:16px"><div class="row" style="gap:16px">%s</div><div class="cap">symbol: colour, one colour, dark, on Signature Blue</div></div>
</div>""" % (m.letter, m.name, MARK_NOTES[m.key]["colour"], "".join(tiles), syms)
    p = os.path.join(d, "sheets", "colour.html")
    wfile(p, page(body))
    return p


def motion_sheet(m):
    d = mdir(m)
    s, css = motion_svg(m, cls="mv")
    frames = motion_frames(m)
    title, lines = MOTION_TEXT[m.key]
    fr = "".join('<div style="text-align:center">%s<div class="cap">%d ms</div></div>' % (inline(f, width=150, height=150), int(i * 900 / 5))
                 for i, f in enumerate(frames))
    body = """<div class="sheet">
<div class="eyebrow"><b>%s · %s</b> &nbsp; motion</div><h2>Motion: "%s"</h2>
<div class="grid" style="grid-template-columns:420px 1fr;margin-top:18px">
 <div class="card" style="display:flex;align-items:center;justify-content:center;height:420px">%s</div>
 <div><ul>%s</ul><p class="mono muted" style="margin-top:16px">Live preview: open motion.html (CSS keyframes on the outlined SVG paths; transform only, no opacity, no blur).</p></div>
</div>
<div class="card" style="margin-top:16px"><div class="row" style="justify-content:space-between">%s</div><div class="cap">key frames</div></div>
</div>""" % (m.letter, m.name, title, inline(s, width=340, height=340), "".join("<li>%s</li>" % x for x in lines), fr)
    p = os.path.join(d, "sheets", "motion.html")
    wfile(p, page(body, extra_css=css))
    # standalone live preview
    s2, css2 = motion_svg(m, cls="big")
    wfile(os.path.join(d, "motion.html"), page('<div style="height:100vh;display:flex;align-items:center;justify-content:center;flex-direction:column;gap:24px">%s<div class="mono muted">%s · %s · loops every 3.2 s</div></div>'
                                                % (inline(s2, width=420, height=420), m.name, title), extra_css=css2))
    return p


# ----------------------------------------------------------------- copy (per mark)
MARK_NOTES = {
    "keyhold": {
        "construction": [
            "Block: 20 x 20 modules, corner radius 4.4 (22%, the iOS icon ratio), so the symbol and the app icon are the same object.",
            "Bow: radius 4.75, centred 1 module left of the block's centre and 0.25 up. Walls: back 4.25, top 5.0, bottom 5.5. The thinner back keeps the C open, the heavier foot keeps it standing, and the lift puts the bow on the optical centre.",
            "Blade: 3.5 modules tall, running out through the right edge. This is the C's aperture.",
            "Bit: 2.4 x 1.75 modules, set 2.7 modules in from the edge, so the lower jaw keeps a solid tip.",
            "Hole: radius 1.45, concentric with the bow. Without it the key reads as a lollipop; with it, as a key.",
            "Favicon cut (32 px and below): no hole, no bit, blade opened to 4.8, bow 5.3, block 22 modules.",
        ],
        "min": ["Lockup: 88 px wide on screen, 22 mm in print.", "Wordmark alone: 64 px wide, 16 mm.",
                "Symbol: 33 px and above uses the full key; 16 to 32 px uses the favicon cut.", "Never below 16 px."],
        "hierarchy": [("Wordmark", "The name in running brand contexts: site header, deck covers, press. Lockup only where the symbol has not yet appeared."),
                      ("Symbol", "App icon, favicon, avatar, product corner, loading state. One colour by default; the key turns blue only when it is 'in use'."),
                      ("Lockup", "First impression surfaces: sign-in, email signature, business card, billboard.")],
        "small": "The full symbol (with hole and bit) is drawn for 33 px and up. At 16 to 32 px the favicon cut takes over: the key becomes a plain keyhole, so the C reads first and nothing turns to mush. The wordmark's keyhole c's stay open down to 12 px because the slot is 34% of the counter.",
        "icon": "The icon is the symbol itself: the whole tile is the C, and the key runs out through its right edge. Whatever mask the system applies (squircle, circle, teardrop), the key still reaches the edge, so the icon is always a C. Primary icon: Signature Blue with a paper key.",
        "colour": "One colour first. The primary symbol is ink with the key in negative space, so the hidden meaning lives in one colour, the way FedEx's arrow does. The blue key is the 'complete' state: app icon, sign-in success, motion end-frame.",
    },
    "fullstop": {
        "construction": [
            "c: a superellipse ring (n = 4), 17 modules wide with a 4.25-module wall. Squarer than a circle: it holds more counter in the same width, which is literally compact.",
            "Aperture: one wall tall, cut through the right wall at the c's centre line, so the removed piece is a square.",
            "Full stop: that piece, moved 0.9 module right and down to the c's foot. c + . = o, exactly.",
            "The pair is centred on the grid as a unit and fills 20.5 of 24 modules.",
            "Favicon cut: wall thickened to 5.0 modules so the aperture stays one wall tall and the stop stays square at 16 px.",
        ],
        "min": ["Wordmark: 72 px wide on screen, 18 mm in print (it already carries the stop, so it rarely needs the symbol).",
                "Symbol: 16 px with the favicon cut.", "Lockup (symbol + wordmark): only on very wide formats; prefer the wordmark."],
        "hierarchy": [("Wordmark", "compact. is the primary brand: the full stop is already in it, so there is no need to repeat the symbol beside it."),
                      ("Symbol", "c. for app icon, favicon, avatar, and as the product's corner mark."),
                      ("Stop", "The blue square alone is a brand device: bullets, a send indicator, the end of every sentence in campaigns.")],
        "small": "The c. pair is two very simple shapes and survives 16 px almost unchanged; the favicon cut only thickens the wall. Risk: at 16 px it can read as a generic C with a dot; the colour stop helps when colour is available.",
        "icon": "c. sits on an ink tile with the stop in light Signature Blue, or white on Signature Blue. The tile is a container, not part of the idea.",
        "colour": "The stop is the only blue in the identity; in one colour it is still a full stop. Ink, paper and Signature Blue only.",
    },
    "conested": {
        "construction": [
            "c: a circular ring, outer radius 10, inner 6.35 modules (stroke 3.65), aperture 5 modules cut horizontally from 1.2 modules right of centre.",
            "o: ring 3.55 / 1.5, moved 0.45 module right of the c's centre because the c's weight sits on the left; geometric centring looks off-centre.",
            "Gap between o and c: 2.35 modules on the right, 3.25 on the left, always wider than the o's stroke (2.05), so the letters never merge.",
            "Favicon cut: the o becomes a solid dot (r 3.3) and the aperture opens to 5.6 modules.",
        ],
        "min": ["Lockup: 96 px wide, 24 mm.", "Wordmark: 64 px wide.", "Symbol: 16 px with the favicon cut (solid dot)."],
        "hierarchy": [("Wordmark", "Primary in running contexts; the tucked co pair is the signature."),
                      ("Symbol", "App icon, favicon, avatar."),
                      ("Lockup", "Sign-in, signatures, cards.")],
        "small": "The ring-in-ring closes up below 24 px, so the favicon cut swaps the o for a solid dot. It then reads as a C with a dot, which is close to the copyright sign at a glance.",
        "icon": "Paper c with a light-blue o on ink, or white on Signature Blue.",
        "colour": "The o carries the colour: the owned thing. In one colour it is a c holding an o.",
    },
}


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
