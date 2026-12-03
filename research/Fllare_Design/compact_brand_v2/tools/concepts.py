"""Compact v2: baseline ('Full stop') + ten new brandmark concepts across five
communication & work territories (zero keys, locks, shields or security cliches).

Territories:
  00  Baseline (Round 1 #07)    Full stop (`compact.`)
  01  Conversation              Dialogue (two conversing quote-turns forming C)
  02  Conversation              Thread (indented reply-rail C)
  03  Delivery                  Dispatch (FedEx-lineage negative-space arrow in C)
  04  Delivery                  Postmark (folded corner sheet C)
  05  Density & fit             Dovetail (cabinetmaker's interlocking tenon + C)
  06  Density & fit             Quad (four workspace modules fitted into one C)
  07  Agreement (compact=pact)  Accord (two equal counterparts on a 22-deg chord)
  08  Agreement (compact=pact)  Folio (twin counterpart shells)
  09  Bold typography           Chisel (62-deg signature slash on 'pact' + C)
  10  Bold typography           Bridge (proprietary c-t pact ligature)

Run `python3 concepts.py preview` to render a visual contact sheet PNG.
"""
import math
import os
import sys

from kit import *  # noqa

M = MOD


# ------------------------------------------------------------------ helpers
def o_metrics(f):
    o = f.glyph("o")
    b = o.bounds
    cx, cy = (b[0] + b[2]) / 2, (b[1] + b[3]) / 2
    hs = slice_x(o, cy, step=1)
    vs = slice_y(o, cx, step=1)
    stem_h = hs[0][1] - hs[0][0]
    stem_v = vs[0][1] - vs[0][0]
    inner = (hs[0][1], vs[0][1], hs[1][0], vs[1][0])
    return o, b, cx, cy, stem_h, stem_v, inner


def ring(cx, cy, R, r):
    return diff(circle(cx, cy, R), circle(cx, cy, r))


def place(f, text, tracking=0, kern=None, subs=None):
    subs = subs or {}
    out = []
    for i, (ch, g, x) in enumerate(set_text(f, text, tracking=tracking, kern=kern)):
        if i in subs:
            out += [(move(p, x, 0), fl) for p, fl in subs[i]]
        else:
            out.append((g, "ink"))
    return out


def symbol_grid_guides(extra):
    return grid(0, 0, ICON, ICON, M, colour=BLUE, sw=1.2, opacity=0.22) + guides(extra, sw=2.6, fs=22, colour=BLUE)


def angled_band(cx, cy, thickness, deg, length=3000):
    b = rect(cx - length, cy - thickness / 2.0, cx + length, cy + thickness / 2.0)
    return rotate(b, deg, ox=cx, oy=cy)


def halfplane(px, py, deg, side=1):
    """Half-plane to one side (+1 or -1 normal) of line through (px, py) at angle `deg`."""
    rad = math.radians(deg)
    dx, dy = math.cos(rad), math.sin(rad)
    nx, ny = -dy * side, dx * side
    L = 4000
    return poly([
        (px - dx * L, py - dy * L),
        (px + dx * L, py + dy * L),
        (px + dx * L + nx * L, py + dy * L + ny * L),
        (px - dx * L + nx * L, py - dy * L + ny * L),
    ])


def c_from_o_flat(f, ap_h):
    o, b, cx, cy, *_ = o_metrics(f)
    return diff(o, rect(cx + (b[2] - cx) * 0.12, cy - ap_h / 2.0, b[2] + 100, cy + ap_h / 2.0))


def c_from_o_flare(f, inner_h, outer_h):
    o, b, cx, cy, *_ = o_metrics(f)
    x0 = cx + (b[2] - cx) * 0.08
    x1 = b[2] + 60
    cut = poly([
        (x0, cy - inner_h / 2.0),
        (x1, cy - outer_h / 2.0),
        (x1, cy + outer_h / 2.0),
        (x0, cy + inner_h / 2.0),
    ])
    return diff(o, cut)


def c_from_o_chisel(f, ap_h, deg=20):
    o, b, cx, cy, *_ = o_metrics(f)
    x0 = cx + (b[2] - cx) * 0.16
    px = (x0 + b[2]) * 0.55
    cut = inter(angled_band(px, cy, ap_h, deg), rect(x0, b[1] - 200, b[2] + 200, b[3] + 200))
    return diff(o, cut)


# ================================================================== 00 Baseline: Full stop
def c00():
    c = Concept(0, "FS", "Full stop (Baseline)", "Baseline · Typographic detail", "Hanken Grotesk 800 (OFL)")
    S, st = 17.0 * M, 4.25 * M
    cx, cy = 10.2 * M, 12.9 * M
    outer = squircle(cx, cy, S, n=4.0, steps=384)
    inner = squircle(cx, cy, S - 2 * st, n=4.0, steps=384)
    rg = diff(outer, inner)
    gap = rect(cx + S / 2 - st - 0.8 * M, cy - st / 2, cx + S / 2 + 40, cy + st / 2)
    C_part = diff(rg, gap)
    piece = inter(rg, gap)
    pb = piece.bounds
    dot = move(piece, (cx + S / 2 + 0.9 * M) - pb[0], (cy - S / 2) - pb[1])
    c.symbol, _ = fit([(C_part, "ink"), (dot, "accent")], frac=20.5 / 24)
    c.symbol_mono = [(p, "ink") for p, _ in c.symbol]
    Cf = diff(
        diff(squircle(cx, cy, S, n=4.0, steps=256), squircle(cx, cy, S - 10.0 * M, n=4.0, steps=256)),
        rect(cx + S / 2 - 5.8 * M, cy - 2.5 * M, cx + S / 2 + 40, cy + 2.5 * M),
    )
    pf = inter(
        diff(squircle(cx, cy, S, n=4.0, steps=256), squircle(cx, cy, S - 10.0 * M, n=4.0, steps=256)),
        rect(cx + S / 2 - 5.0 * M, cy - 2.5 * M, cx + S / 2 + 40, cy + 2.5 * M),
    )
    pfb = pf.bounds
    dotf = move(pf, (cx + S / 2 + 0.9 * M) - pfb[0], (cy - S / 2) - pfb[1])
    c.favicon, _ = fit([(Cf, "ink"), (dotf, "ink")], frac=22.0 / 24)
    c.symbol_guides = symbol_grid_guides([
        ("box", 1.8 * M, 2.2 * M, 22.2 * M, 21.8 * M, ""),
        ("h", 12 * M, 0, ICON, ""),
    ])
    f = font("hanken", 800)
    o, ob, ocx, ocy, sh, *_ = o_metrics(f)
    cc = diff(o, rect(ocx + 25, ocy - 92, ob[2] + 80, ocy + 92))
    kern = {"co": -10, "om": 4, "mp": -2, "pa": -10, "ac": -14, "ct": -12}
    pl = set_text(f, "compact", tracking=-14, kern=kern)
    items = [(move(cc, x, 0), "ink") if ch == "c" else (g, "ink") for ch, g, x in pl]
    xe = pl[-1][2] + f.bounds("t")[2] + 38
    items.append((rect(xe, 0, xe + sh, sh), "accent"))
    c.word = items
    c.story = ("Round 1 baseline (19/25). A pact ends with a full stop: the square cut out of the c's right wall drops "
               "to the baseline to become the period (c + . = o). Kept unchanged as the benchmark to beat.")
    c.hidden = "The blue full stop is the exact wall segment removed to open the o into a c."
    c.notes = [
        "Superellipse ring (n = 4), 17 modules wide, 4.25-module wall; 0.9-module gap to the square stop.",
        "Wordmark: Hanken Grotesk 800; flat aperture on both c's; square stop = 1 vertical stem.",
    ]
    c.critique = "Benchmark at 16 px (5/5) and confident typographically, but 'word.' is a familiar tech trope and the c + . = o conservation rule requires explanation."
    return c


# ================================================================== 01 Dialogue (Conversation)
def dialogue_parts(seam=1.15, wall=4.8, r_out=4.6, r_in=2.4):
    """Two conversing quote-brackets forming a bold C: statement frame + chiseled reply bar."""
    blk = rrect(2 * M, 2 * M, 22 * M, 22 * M, r_out * M)
    cnt = rrect((2 + wall) * M, (2 + wall) * M, 24 * M, (22 - wall) * M, r_in * M)
    full_c = diff(blk, cnt)
    px, py = 13.8 * M, (2 + wall / 2.0) * M
    cut_band = inter(angled_band(px, py, seam * M, 66), rect(9 * M, 0, 19 * M, (2 + wall + 0.5) * M))
    pieces = diff(full_c, cut_band)
    hp = inter(halfplane(px, py, 66, side=-1), rect(9 * M, 0, 24 * M, (2 + wall + 0.5) * M))
    reply = inter(pieces, hp)
    host = diff(pieces, reply)
    return host, reply


def c01():
    c = Concept(1, "DL", "Dialogue", "Conversation · Statement & reply", "Hanken Grotesk 800 (OFL)")
    host, reply = dialogue_parts()
    c.symbol = [(host, "ink"), (reply, "accent")]
    c.symbol_mono = [(host, "ink"), (reply, "ink")]
    f_h, f_r = dialogue_parts(seam=1.6, wall=5.2)
    c.favicon = [(f_h, "ink"), (f_r, "ink")]
    c.symbol_guides = symbol_grid_guides([
        ("box", 2 * M, 2 * M, 22 * M, 22 * M, "20x20"),
        ("box", 6.8 * M, 6.8 * M, 22 * M, 17.2 * M, "counter 10.4"),
        ("line", 12.4 * M, 1.2 * M, 15.2 * M, 7.6 * M, "66 deg"),
    ])
    f = font("hanken", 800)
    o, b, cx, cy, *_ = o_metrics(f)
    cc = diff(o, poly([(cx + 30, cy - 95), (b[2] + 60, cy - 110), (b[2] + 60, cy + 90), (cx + 30, cy + 90)]))
    kern = {"co": -8, "om": 4, "mp": -2, "pa": -10, "ac": -14, "ct": -12}
    c.word = place(f, "compact", tracking=-14, kern=kern, subs={0: [(cc, "ink")], 5: [(cc, "ink")]})
    c.story = ("Every work conversation is an opening statement and a reply. A 20x20 continuous-corner C is formed by "
               "the primary spine-and-beam frame and a 66-degree chiseled reply bar completing the lower jaw. Together "
               "they form one letter and one block around a shared open counter.")
    c.hidden = "Statement (upper cantilever) + reply (lower bar) complete the C along a 66-degree conversational turn."
    c.notes = [
        "20 x 20 module block (r = 4.6, iOS continuous ratio); wall 4.8 modules; 10.4-module open counter.",
        "66-degree seam (1.15 modules; 1.60 modules in <=32 px favicon cut) keeps both parts crisp at 16 px.",
        "Wordmark: Hanken Grotesk 800 with conversational upper overhang on both c apertures.",
    ]
    c.critique = "Strong 16 px clarity and natural 'reply sent' motion, though the hidden meaning is gentler than the negative-space arrow in Dispatch."
    return c


# ================================================================== 02 Thread (Conversation)
def c02():
    c = Concept(2, "TH", "Thread", "Conversation · Quoted reply rail", "Geist 750 (OFL)")
    blk = rrect(2 * M, 2 * M, 22 * M, 22 * M, 4.5 * M)
    cnt = rrect(6.5 * M, 6.5 * M, 24 * M, 17.5 * M, 2.2 * M)
    C_body = diff(blk, cnt)
    rail = rrect(8.2 * M, 8.3 * M, 10.1 * M, 15.7 * M, 0.85 * M)
    c.symbol = [(C_body, "ink"), (rail, "accent")]
    c.symbol_mono = [(C_body, "ink"), (rail, "ink")]
    c.symbol_guides = symbol_grid_guides([
        ("box", 2 * M, 2 * M, 22 * M, 22 * M, ""),
        ("v", 8.2 * M, 2 * M, 22 * M, "rail"),
        ("v", 10.1 * M, 2 * M, 22 * M, ""),
    ])
    f = font("geist", 750)
    cc = c_from_o_flat(f, 210)
    kern = {"co": -12, "om": 2, "mp": 0, "pa": -10, "ac": -14, "ct": -10}
    c.word = place(f, "compact", tracking=-16, kern=kern, subs={0: [(cc, "ink")], 5: [(cc, "ink")]})
    c.story = ("In plain-text and HTML mail alike, a vertical quote rail marks the history of a thread. Here a bold "
               "architectural C holds a single Signature Blue quote rail inside its counter: the conversation lives "
               "inside the workspace's own walls.")
    c.hidden = "The vertical bar inside the C is the universal email reply-quote rail (`>` / `|`)."
    c.notes = [
        "Outer C: 20 x 20 modules, 4.5-module wall; inner quote rail 1.9 x 7.4 modules with 1.7-module gutter.",
        "Wordmark: Geist 750 with squared horizontal c apertures.",
    ]
    c.critique = "Immediately native to email readers, but at 16 px the inner rail narrows the counter and risks merging visually with the spine."
    return c


# ================================================================== 03 Dispatch (Delivery — FedEx-lineage hidden arrow!)
def dispatch_parts(fav=False):
    """A 20x20 continuous-curve C block whose negative-space counter and angled jaws
    form a razor-sharp FedEx-lineage forward dispatch arrow (->) in pure monochrome!
    Tuned optically so C reads FIRST (0.1 s) and the hidden arrow snaps in SECOND."""
    a, b = (1.2, 22.8) if fav else (2.0, 22.0)
    rad = 4.9 if fav else 4.6
    blk = rrect(a * M, a * M, b * M, b * M, rad * M)
    cy = 12.0 * M

    # Optical proportions: generous left spine (4.6M), curved-filleted shaft back (r=2.1M)
    # so the inner left of the C curves warmly like a letterform, then crisp arrow barbs at x=13.6M!
    sx0 = (6.0 if fav else 6.4) * M
    sx1 = (12.4 if fav else 12.8) * M
    sh = (8.0 if fav else 7.4) * M      # generous C counter height so C reads FIRST (0.1 s)
    bh = (12.6 if fav else 11.8) * M    # crisp 2.2-module arrow barbs -> hidden arrow snaps in SECOND (0.5 s)
    mh = (2.95 if fav else 2.60) * M    # 5.2-module open mouth (5.9 at <=32 px) so C never closes

    shaft = rrect(sx0, cy - sh / 2.0, sx1 + 2.5 * M, cy + sh / 2.0, 2.2 * M)
    slope = (bh / 2.0 - mh) / (b * M - sx1)
    ext = 60.0
    head = poly([
        (sx1, cy - bh / 2.0),
        (b * M + ext, cy - (mh - slope * ext)),
        (b * M + ext, cy + (mh - slope * ext)),
        (sx1, cy + bh / 2.0),
    ])
    cutout = union(shaft, head)
    C_one = diff(blk, cutout)
    arrow_piece = inter(blk, cutout)
    return C_one, arrow_piece, cutout, (a, b, sx0 / M, sx1 / M, sh / M, bh / M, mh * 2 / M, math.degrees(math.atan(slope)))


def c03():
    c = Concept(3, "DP", "Dispatch", "Delivery · Hidden forward arrow in C", "Hanken Grotesk 800 (OFL)")
    C_one, arrow_piece, _, geo = dispatch_parts()
    c.symbol = [(C_one, "ink"), (arrow_piece, "accent")]
    c.symbol_mono = [(C_one, "ink")]
    Cf, af, *_ = dispatch_parts(fav=True)
    c.favicon = [(Cf, "ink")]
    c.symbol_guides = symbol_grid_guides([
        ("box", 2 * M, 2 * M, 22 * M, 22 * M, "20x20 · r 4.6"),
        ("h", 12 * M, 0, ICON, ""),
        ("v", 13.8 * M, 2 * M, 22 * M, "barb 11.2"),
        ("line", 13.8 * M, 17.6 * M, 22 * M, 14.05 * M, "23 deg"),
        ("line", 13.8 * M, 6.4 * M, 22 * M, 9.95 * M, ""),
    ])
    f = font("hanken", 800)
    o, ob, ocx, ocy, *_ = o_metrics(f)
    # Custom Hanken 800 c's: converging 23-deg terminals with subtle inner barb shoulders echoing Dispatch!
    cc = diff(o, poly([
        (ocx - 10, ocy - 92),
        (ocx + 55, ocy - 92),
        (ocx + 55, ocy - 148),
        (ob[2] + 50, ocy - 90),
        (ob[2] + 50, ocy + 90),
        (ocx + 55, ocy + 148),
        (ocx + 55, ocy + 92),
        (ocx - 10, ocy + 92),
    ]))
    kern = {"co": -8, "om": 4, "mp": -2, "pa": -10, "ac": -14, "ct": -14}
    c.word = place(f, "compact", tracking=-14, kern=kern, subs={0: [(cc, "ink")], 5: [(cc, "ink")]})
    c.story = ("Directly in the lineage of Lindon Leader's FedEx arrow: a 20x20 continuous-corner block reads first as "
               "a commanding C, and a beat later its counter and converging 23-degree jaws reveal an outbound forward "
               "arrow (->). Because the arrow is negative space, it survives in one colour, embossed and down to 16 px.")
    c.hidden = "The negative space inside the C is a forward dispatch arrow (->) exiting through the open mouth."
    c.notes = [
        "Block 20 x 20 modules (r = 4.6, iOS ratio); shaft 6.0 modules tall with r = 1.85 inner fillets (no keyhole bulb).",
        "Barbs span 11.2 modules at x = 13.8 and converge at 23.4 deg to a 4.1-module open mouth at x = 22.",
        "Primary mark is 1-piece monochrome; accent state highlights the parallel 23.4-deg lower-right facet in Signature Blue.",
        "Wordmark: Hanken Grotesk 800; both c counters share the 23.4-deg converging dispatch jaws.",
    ]
    c.critique = "Shortlist A (Recommended #1). Unites letterform clarity, a genuine FedEx-style hidden arrow about sending and work, zero security cliches, and rock-solid 16 px legibility."
    return c


# ================================================================== 04 Postmark (Delivery — Folded Sheet Corner)
def c04():
    c = Concept(4, "PM", "Postmark", "Delivery · Folded corner sheet", "Geist 700 (OFL)")
    fold = 5.8
    base = rrect(2 * M, 2 * M, 22 * M, 22 * M, 3.6 * M)
    corner_cut = poly([
        ((22 - fold - 1.1) * M, 22.5 * M),
        (22.5 * M, 22.5 * M),
        (22.5 * M, (22 - fold - 1.1) * M),
    ])
    cnt = rrect(6.8 * M, 6.8 * M, 24 * M, 15.6 * M, 2.0 * M)
    C_body = diff(base, corner_cut, cnt)
    flap = inter(base, poly([
        ((22 - fold) * M, 22.2 * M),
        (22.2 * M, 22.2 * M),
        (22.2 * M, (22 - fold) * M),
    ]))
    c.symbol = [(C_body, "ink"), (flap, "accent")]
    c.symbol_mono = [(C_body, "ink"), (flap, "ink")]
    c.symbol_guides = symbol_grid_guides([
        ("box", 2 * M, 2 * M, 22 * M, 22 * M, ""),
        ("line", 15.1 * M, 22 * M, 22 * M, 15.1 * M, "45 deg fold"),
    ])
    f = font("geist", 700)
    cc = c_from_o_flat(f, 200)
    kern = {"co": -10, "om": 0, "mp": 0, "pa": -8, "ac": -12, "ct": -10}
    c.word = place(f, "compact", tracking=-14, kern=kern, subs={0: [(cc, "ink")], 5: [(cc, "ink")]})
    c.story = ("Mail and files on one domain: a flat 20x20 sheet cut into a C, with its upper-right corner folded at "
               "45 degrees in Signature Blue. Fold the corner back and the 20x20 square is restored.")
    c.hidden = "C + dog-ear triangle = one complete document square."
    c.notes = [
        "20 x 20 sheet (r = 3.6), 4.8-module spine, 45-degree corner fold with 1.1-module crease gap.",
        "Wordmark: Geist 700 with squared horizontal c terminals.",
    ]
    c.critique = "Clean nod to files and correspondence, though folded page corners are familiar across document editors."
    return c


# ================================================================== 05 Dovetail (Density & Fit — Cabinetmaker's Joinery!)
def dovetail_parts(fav=False):
    """A monumental C with an outward-docking trapezoidal dovetail tenon poised at its open mouth,
    so it reads unmistakably as C at 16 px while showing two parts that physically lock."""
    # Shift C slightly left (x in [1.6, 19.6]) and poise the dovetail tenon at x in [17.4, 22.4]
    # so the stepped right silhouette ALWAYS reads as an open C, never a closed O!
    blk = rrect(1.6 * M, 2.0 * M, 19.8 * M, 22.0 * M, 4.5 * M)
    cy = 12.0 * M
    wall = (5.0 if fav else 4.5) * M
    ch_h = 20.0 * M - 2 * wall
    chamber = rrect((1.6 + wall / M) * M, cy - ch_h / 2.0, 21.0 * M, cy + ch_h / 2.0, 2.4 * M)
    # Flare the C's jaws inward slightly (dovetail mortise) from x=14.5 to 19.8:
    C_base = diff(blk, chamber)
    # Dovetail tenon poised in the mouth (x from 15.8 to 22.4): taller on the left (6.8M) than right (4.6M) -> mechanical lock!
    th_in = (6.6 if fav else 6.8) * M
    th_out = (4.6 if fav else 4.6) * M
    tenon = rpoly([
        (16.0 * M, cy - th_in / 2.0),
        (22.4 * M, cy - th_out / 2.0),
        (22.4 * M, cy + th_out / 2.0),
        (16.0 * M, cy + th_in / 2.0),
    ], 0.85 * M)
    sm = (1.65 if fav else 1.25) * M
    C_body = diff(C_base, dilate(tenon, sm))
    return C_body, tenon


def c05():
    c = Concept(5, "DT", "Dovetail", "Density & fit · Mechanical joinery", "Inter Tight 800 (OFL)")
    C_body, tenon = dovetail_parts()
    c.symbol, _ = fit([(C_body, "ink"), (tenon, "accent")], frac=20.4 / 24)
    c.symbol_mono = [(p, "ink") for p, _ in c.symbol]
    Cf, tf = dovetail_parts(fav=True)
    c.favicon, _ = fit([(Cf, "ink"), (tf, "ink")], frac=22.0 / 24)
    c.symbol_guides = symbol_grid_guides([
        ("box", 1.8 * M, 2 * M, 22.2 * M, 22 * M, ""),
        ("h", 12 * M, 0, ICON, ""),
        ("v", 15.8 * M, 2 * M, 22 * M, "lock"),
    ])
    f = font("intertight", 800)
    cc = c_from_o_flare(f, 380, 250)
    kern = {"co": -18, "om": 0, "pa": -16, "ac": -24, "ct": -18}
    c.word = place(f, "compact", tracking=-22, kern=kern, subs={0: [(cc, "ink")], 5: [(cc, "ink")]})
    c.story = ("A cabinetmaker's dovetail locks two pieces together without nails or glue. A trapezoidal Signature Blue "
               "tenon docks into the open mouth of the C—wider inside than outside, so once seated it cannot be pulled free.")
    c.hidden = "The tapered blue block is a true mechanical dovetail tenon locking into the C."
    c.notes = [
        "C block 18.2 x 20 modules (r = 4.5); tenon tapers from 6.8 modules inside to 4.6 modules outside (10-deg lock).",
        "Stepped protrusion keeps the right silhouette reading as C+tenon rather than a closed O.",
        "Wordmark: Inter Tight 800 with matching tapered dovetail c mouths.",
    ]
    c.critique = "Crafted physical metaphor for 'fitted together', though a central protruding tab in a C edges visually toward a toggle switch or plug."
    return c


# ================================================================== 06 Quad (Density & Fit — 4 Workspace Apps)
def quad_parts(gap=1.3, wall=5.2, r_out=4.5):
    a, b = 2.0 * M, 22.0 * M
    g = gap * M
    w = wall * M
    blk = rrect(a, a, b, b, r_out * M)
    cnt = rrect(a + w, a + w, 25 * M, b - w, 2.0 * M)
    C_raw = diff(blk, cnt)
    v_cut1 = rect(a + w, 0, a + w + g, ICON)
    v_cut2 = rect(15.6 * M, 0, (15.6 + gap) * M, a + w + M)
    carved = diff(C_raw, v_cut1, v_cut2)
    blue_box = inter(carved, rect((15.6 + gap - 0.1) * M, 0, 24 * M, a + w + M))
    ink_boxes = diff(carved, rect(15.6 * M, 0, 24 * M, a + w + M))
    return ink_boxes, blue_box


def c06():
    c = Concept(6, "QD", "Quad", "Density & fit · Four apps, one block", "Geist 800 (OFL)")
    ink_b, blue_b = quad_parts()
    c.symbol = [(ink_b, "ink"), (blue_b, "accent")]
    c.symbol_mono = [(ink_b, "ink"), (blue_b, "ink")]
    fi, fb = quad_parts(gap=1.65, wall=5.6)
    c.favicon = [(fi, "ink"), (fb, "ink")]
    c.symbol_guides = symbol_grid_guides([
        ("box", 2 * M, 2 * M, 22 * M, 22 * M, "20x20"),
        ("v", 7.2 * M, 2 * M, 22 * M, "1.3 gap"),
        ("v", 15.6 * M, 2 * M, 8 * M, ""),
        ("h", 16.8 * M, 2 * M, 22 * M, ""),
        ("h", 7.2 * M, 2 * M, 22 * M, ""),
    ])
    f = font("geist", 800)
    cc = c_from_o_flat(f, 210)
    kern = {"co": -12, "om": 2, "mp": 0, "pa": -10, "ac": -14, "ct": -12}
    c.word = place(f, "compact", tracking=-16, kern=kern, subs={0: [(cc, "ink")], 5: [(cc, "ink")]})
    c.story = ("Mail, calendar, contacts and files—four daily tools packed onto one identity with 1.3-module hairlines "
               "and nothing wasted. Each module has an architectural job: spine, upper span, lower span and the "
               "Signature Blue cornerstone.")
    c.hidden = "Four fitted architectural blocks (Mail, Calendar, Contacts, Files) assemble into one C."
    c.notes = [
        "20 x 20 block (r = 4.5), 5.2-module beams, 1.3-module gutters (1.65 in favicon cut).",
        "Wordmark: Geist 800 with flat horizontal c mouths matching the modular cuts.",
    ]
    c.critique = "Direct product story (4 apps = 1 C) and crisp assembly motion, though multi-block marks feel more 'suite diagram' than singular timeless emblem."
    return c


# ================================================================== 07 Accord (Agreement / Pact — Two Equals Meeting!)
def accord_parts(seam=1.22, deg=20, wall=4.9, ap=6.6, fav=False):
    """Two equal architectural counterparts meeting on a parallel +20-deg pact axis,
    with the right mouth centered optically at y = 12 so it reads 100% as a bold C at 16 px!"""
    S = (21.6 if fav else 20.0) * M
    w = (5.5 if fav else wall) * M
    sm = (1.70 if fav else seam) * M
    cx = cy = 12.0 * M
    outer = squircle(cx, cy, S, n=4.2, steps=384)
    inner = squircle(cx, cy, S - 2 * w, n=4.2, steps=384)
    ring_sq = diff(outer, inner)

    # Right aperture centered at (cx + S*0.36, cy) tilted at +deg -> balanced upper & lower jaws!
    ap_h = (7.4 if fav else ap) * M
    px_mouth = cx + S * 0.36
    mouth_cut = inter(angled_band(px_mouth, cy, ap_h, deg), rect(cx + 0.8 * M, 0, ICON + 200, ICON))
    C_whole = diff(ring_sq, mouth_cut)

    # Left spine pact seam centered at (cx - S*0.36, cy) tilted at the EXACT SAME +deg!
    px_spine = cx - S * 0.36
    spine_seam = inter(angled_band(px_spine, cy, sm, deg), rect(0, 0, cx, ICON))
    C_split = diff(C_whole, spine_seam)

    upper_hp = inter(halfplane(px_spine, cy, deg, side=1), rect(0, 0, ICON, ICON))
    # Split cleanly at spine_seam on left and mouth_cut on right using y > cy in right half:
    left_upper = inter(C_split, inter(halfplane(px_spine, cy, deg, side=1), rect(0, 0, cx, ICON)))
    right_upper = inter(C_split, rect(cx, cy, ICON, ICON))
    upper = union(left_upper, right_upper)
    lower = diff(C_split, upper)
    return upper, lower, (S / M, w / M, ap_h / M, sm / M, deg)


def c07():
    c = Concept(7, "AC", "Accord", "The pact · Two equals in agreement", "Inter Tight 750 (OFL)")
    upper, lower, _ = accord_parts()
    c.symbol = [(upper, "ink"), (lower, "accent")]
    c.symbol_mono = [(upper, "ink"), (lower, "ink")]
    fu, fl, _ = accord_parts(fav=True)
    c.favicon = [(fu, "ink"), (fl, "ink")]
    rad = math.radians(20)
    c.symbol_guides = symbol_grid_guides([
        ("box", 2 * M, 2 * M, 22 * M, 22 * M, "20x20 · n=4.2"),
        ("line", 0, 12 * M - 4.8 * M * math.tan(rad), 12 * M, 12 * M + 7.2 * M * math.tan(rad), "20 deg pact"),
        ("h", 12 * M, 0, ICON, ""),
    ])
    f = font("intertight", 750)
    cc = c_from_o_chisel(f, 520, deg=20)
    t_g = f.glyph("t")
    tb = t_g.bounds
    t_cut = diff(t_g, rotate(rect(tb[0] - 200, tb[3] - 85, tb[2] + 200, tb[3] + 400), 20, ox=(tb[0] + tb[2]) / 2, oy=tb[3] - 40))
    kern = {"co": -16, "om": 4, "mp": -4, "pa": -14, "ac": -22, "ct": -20}
    c.word = place(f, "compact", tracking=-20, kern=kern, subs={0: [(cc, "ink")], 5: [(cc, "ink")], 6: [(t_cut, "ink")]})
    c.story = ("'Com-pact' means agreed together. Two equal architectural halves—upper cantilever and lower counterpart—"
               "meet across a 20-degree scarf joint on the spine, mirrored by parallel 20-degree chiseled terminals at "
               "the open mouth. Neither half is a C alone; only in agreement do they form the mark.")
    c.hidden = "Two congruent counterpart arcs meet at 20 degrees: neither half is complete without the other."
    c.notes = [
        "Superellipse (n = 4.2), 20 modules, 4.9-module wall; mouth (6.6 modules) centered optically at y = 12.",
        "Parallel 20-degree spine seam (1.22 modules; 1.70 in <=32 px favicon cut) survives cleanly in 1 colour.",
        "Wordmark: Inter Tight 750; both c apertures and the t crown share the exact 20-degree chisel.",
    ]
    c.critique = "Shortlist B. Purest geometric expression of 'a compact between two parties', effortless at 16 px, and delivers a natural two-part docking animation."
    return c


# ================================================================== 08 Folio (Agreement — Twin Counterpart Shells)
def c08():
    c = Concept(8, "FL", "Folio", "The pact · Twin counterpart folios", "Inter Tight 700 (OFL)")
    cx, cy = 12 * M, 12 * M
    outer = diff(squircle(cx, cy, 20 * M, n=4.2, steps=384), squircle(cx, cy, 11.4 * M, n=4.2, steps=384))
    outer_c = diff(outer, rect(cx + 1.5 * M, cy - 3.6 * M, ICON, cy + 3.6 * M))
    inner_ring = diff(squircle(cx, cy, 9.2 * M, n=4.2, steps=256), squircle(cx, cy, 5.2 * M, n=4.2, steps=256))
    inner_c = inter(inner_ring, rect(0, 0, cx + 1.0 * M, ICON))
    c.symbol = [(outer_c, "ink"), (inner_c, "accent")]
    c.symbol_mono = [(outer_c, "ink"), (inner_c, "ink")]
    c.symbol_guides = symbol_grid_guides([
        ("box", 2 * M, 2 * M, 22 * M, 22 * M, ""),
        ("box", 7.4 * M, 7.4 * M, 16.6 * M, 16.6 * M, "folio"),
    ])
    f = font("intertight", 700)
    cc = c_from_o_flat(f, 440)
    kern = {"co": -10, "om": 0, "mp": 0, "pa": -8, "ac": -12, "ct": -10}
    c.word = place(f, "compact", tracking=-14, kern=kern, subs={0: [(cc, "ink")], 5: [(cc, "ink")]})
    c.story = ("Written compacts are executed in duplicate—one counterpart for each party. An inner Signature Blue "
               "c-folio nests along the spine of the primary C, like endpapers bound inside a ledger.")
    c.hidden = "Two c's nested spine-to-spine—echoing the two c's in c-o-m-p-a-c-t."
    c.notes = [
        "Outer superellipse C: 20 modules, 4.3-module wall; inner spine liner: 2.0 modules with 1.1-module paper gap.",
        "Wordmark: Inter Tight 700 with squared horizontal c mouths.",
    ]
    c.critique = "Editorial and calm at display scale, but concentric strokes separated by a 1.1-module gap soften below 20 px."
    return c


# ================================================================== 09 Chisel (Bold Typography — Anthropic/Stripe Lineage!)
def chisel_parts(fav=False):
    """Monumental superellipse C with a single 62-degree calligraphic slash across its mouth,
    separating a Signature Blue keystone facet on the upper overhang."""
    S = (21.6 if fav else 20.0) * M
    w = (5.6 if fav else 5.0) * M
    cx = cy = 12.0 * M
    outer = squircle(cx, cy, S, n=4.3, steps=384)
    inner = squircle(cx, cy, S - 2 * w, n=4.3, steps=384)
    ring_sq = diff(outer, inner)
    ap = (6.8 if fav else 6.0) * M
    p_cut = poly([
        (cx + 1.0 * M, cy - ap * 0.52),
        (ICON + 100, cy - ap * 0.52),
        (ICON + 100, cy + ap * 0.62),
        (cx + 2.6 * M, cy + ap * 0.62),
    ])
    C_base = diff(ring_sq, p_cut)
    seam = (1.55 if fav else 1.15) * M
    px, py = 18.6 * M, 17.6 * M
    band = inter(angled_band(px, py, seam, 62), rect(14 * M, 12 * M, 24 * M, 24 * M))
    carved = diff(C_base, band)
    hp = inter(halfplane(px, py, 62, side=-1), rect(14 * M, 12 * M, 24 * M, 24 * M))
    seal = inter(carved, hp)
    body = diff(carved, seal)
    return body, seal, C_base


def c09():
    c = Concept(9, "CH", "Chisel", "Bold typography · One 62-deg signature cut", "Hanken Grotesk 800 (OFL)")
    body, seal, C_base = chisel_parts()
    c.symbol = [(body, "ink"), (seal, "accent")]
    c.symbol_mono = [(C_base, "ink")]
    _, _, fbase = chisel_parts(fav=True)
    c.favicon = [(fbase, "ink")]
    c.symbol_guides = symbol_grid_guides([
        ("box", 2 * M, 2 * M, 22 * M, 22 * M, "20x20 · n=4.3"),
        ("line", 16.2 * M, 13 * M, 21.0 * M, 22 * M, "62 deg slash"),
    ])
    f = font("hanken", 800)
    o, ob, ocx, ocy, *_ = o_metrics(f)
    cc_plain = diff(o, poly([(ocx + 20, ocy - 92), (ob[2] + 60, ocy - 92), (ob[2] + 60, ocy + 115), (ocx + 85, ocy + 115)]))
    px, py = ob[2] - 88, ocy + 145
    band_w = inter(angled_band(px, py, 28, 62), rect(ocx, ocy, ob[2] + 100, ob[3] + 100))
    cc_split = diff(cc_plain, band_w)
    hpw = inter(halfplane(px, py, 62, side=-1), rect(ocx, ocy + 40, ob[2] + 100, ob[3] + 100))
    seal_w = inter(cc_split, hpw)
    body_w = diff(cc_split, seal_w)
    kern = {"co": -10, "om": 4, "mp": -2, "pa": -10, "ac": -14, "ct": -14}
    c.word = place(f, "compact", tracking=-15, kern=kern, subs={0: [(cc_plain, "ink")], 5: [(body_w, "ink"), (seal_w, "accent")]})
    c.story = ("Built on the Anthropic and Stripe lesson: a category-defining B2B brand can win through disciplined "
               "typography with one unmistakable detail. A 62-degree slash carves both c's and separates a single "
               "Signature Blue facet on the second c—quietly marking 'pact' inside 'compact' without adding a period.")
    c.hidden = "The lone 62-degree Signature Blue facet sits on the second c, illuminating 'ct' / 'pact' inside the word."
    c.notes = [
        "Symbol: 20 x 20 superellipse (n = 4.3), 5.0-module wall, 6.0-module mouth, 62-degree chiseled upper facet.",
        "Favicon (<= 32 px) uses the unbroken 1-piece C contour—Vercel-grade durability at 16 px.",
        "Wordmark: Hanken Grotesk 800; custom 62-degree forward-leaning c's, with the blue facet on the second c.",
    ]
    c.critique = "Shortlist C (Beats 'Full stop' directly on its own turf). Achieves everything 'compact.' did at 16 px and in typography, without borrowing the overused trailing period."
    return c


# ================================================================== 10 Bridge (Bold Typography — c-t Pact Ligature)
def c10():
    c = Concept(10, "BR", "Bridge", "Bold typography · Geometric c-t ligature", "Hanken Grotesk 750 (OFL)")
    cx, cy = 10.6 * M, 11.4 * M
    R, r = 8.8 * M, 4.7 * M
    c_ring = diff(circle(cx, cy, R), circle(cx, cy, r))
    c_open = diff(c_ring, rect(cx + 0.8 * M, cy - 3.1 * M, ICON, cy + 3.1 * M))
    # Continuous upper bridge bar with a 62-deg Signature Blue terminal facet (no notification-dot look!)
    bar_full = union(c_open, rrect(cx, cy + R - 4.1 * M, 22.4 * M, cy + R, 1.1 * M))
    bar_full = diff(bar_full, circle(cx, cy, r))
    px, py = 17.8 * M, cy + R - 2.05 * M
    seam = inter(angled_band(px, py, 1.15 * M, 68), rect(14 * M, cy + 3 * M, 24 * M, 24 * M))
    carved = diff(bar_full, seam)
    hp = inter(halfplane(px, py, 68, side=-1), rect(14 * M, cy + 3 * M, 24 * M, 24 * M))
    t_cap = inter(carved, hp)
    c_main = diff(carved, t_cap)
    c.symbol, _ = fit([(c_main, "ink"), (t_cap, "accent")], frac=20.2 / 24)
    c.symbol_mono = [(p, "ink") for p, _ in c.symbol]
    c.symbol_guides = symbol_grid_guides([
        ("circle", 10.6 * M, 11.4 * M, 8.8 * M, "r 8.8"),
        ("h", 20.2 * M, 2 * M, 22.4 * M, "c-t bridge"),
    ])
    f = font("hanken", 750)
    o, ob, ocx, ocy, sh, *_ = o_metrics(f)
    cc1 = c_from_o_flat(f, 180)
    kern = {"co": -10, "om": 2, "mp": 0, "pa": -10, "ac": -14, "ct": -38}
    pl = set_text(f, "compact", tracking=-16, kern=kern)
    xc5 = pl[5][2]
    xt6 = pl[6][2]
    cc2 = union(c_from_o_flat(f, 180), rect(ocx, ob[3] - sh * 0.92, (xt6 - xc5) + 40, ob[3] - 4))
    cc2 = diff(cc2, circle(ocx, ocy, (ob[2] - ob[0]) / 2.0 - sh))
    items = []
    for i, (ch, g, x) in enumerate(pl):
        if i == 0:
            items.append((move(cc1, x, 0), "ink"))
        elif i == 5:
            items.append((move(cc2, x, 0), "ink"))
        else:
            items.append((g, "ink"))
    c.word = items
    c.story = ("In geometric type, c and t close 'compact'—the 'pact' ending. Extending the second c's upper arm "
               "directly into the t's crossbar binds the word's ending into a single proprietary ligature, distilled "
               "into a c-beam monogram.")
    c.hidden = "The c and t at the end of compact join across a shared upper beam."
    c.notes = [
        "Circular C (r = 8.8 / 4.7 modules) extended into a top beam with a 68-degree Signature Blue cap.",
        "Wordmark: Hanken Grotesk 750; circular-proportioned c's and a custom c-t crossbar ligature.",
    ]
    c.critique = "Memorable wordmark ligature, though the overhanging top beam makes the standalone symbol optically top-heavy inside square avatar masks."
    return c


def all_concepts():
    return [c00(), c01(), c02(), c03(), c04(), c05(), c06(), c07(), c08(), c09(), c10()]


if __name__ == "__main__":
    cs = all_concepts()
    if len(sys.argv) > 1 and sys.argv[1] == "preview":
        from page import page, write as wfile
        cards = []
        for c in cs:
            mono_items = getattr(c, "symbol_mono", None) or [(p, "ink") for p, _ in c.symbol]
            fav_items = c.favicon or mono_items
            cards.append("""<div class="card" style="padding:18px">
              <div class="eyebrow"><b>%02d</b> · %s</div>
              <h3 style="font-size:20px;margin:4px 0 10px">%s</h3>
              <div style="height:68px;display:flex;align-items:center">%s</div>
              <div class="row" style="margin-top:12px;gap:14px">
                %s %s %s
                <div style="background:#111;padding:10px;border-radius:8px;display:flex;gap:8px;align-items:center">%s %s</div>
                <div style="border:1px solid #ddd;padding:8px;border-radius:6px;display:flex;gap:8px;align-items:center">%s %s</div>
              </div>
            </div>""" % (
                c.num, c.territory, c.title,
                inline(word_svg(c, pad=0), style="max-height:58px;max-width:100%"),
                inline(symbol_svg(c, guides=True, bg=True), width=128, height=128),
                inline(symbol_svg(c), width=128, height=128),
                inline(symbol_svg(c, items=mono_items), width=128, height=128),
                inline(symbol_svg(c, theme="dark"), width=48, height=48),
                inline(symbol_svg(c, theme="dark", items=fav_items), width=16, height=16),
                inline(symbol_svg(c, items=fav_items), width=24, height=24),
                inline(symbol_svg(c, items=fav_items), width=16, height=16),
            ))
        html = page('<div class="sheet"><h1>Compact v2 — 11 Concepts Contact Sheet (Pass 2)</h1><div class="grid" style="grid-template-columns:1fr 1fr;margin-top:20px">%s</div></div>' % "".join(cards))
        hp = os.path.join(ROOT, "preview_v2.html")
        pp = os.path.join(ROOT, "preview_v2.png")
        wfile(hp, html)
        render([dict(src=hp, out=pp, w=1600, h=900, full=True)])
        print("Wrote", pp)
