"""Compact: ten brandmark concepts (symbol + wordmark each).

Every wordmark is built from real OFL font outlines (fontTools) and changed
with skia-pathops boolean operations in the font's own units. Every symbol is
constructed on the 24-module grid (1 module = MOD = 41.67 u).

Run `python3 concepts.py preview` for a quick contact sheet.
"""
import math
import sys

from kit import *  # noqa

M = MOD


# ------------------------------------------------------------------ helpers
def o_metrics(f):
    o = f.glyph("o"); b = o.bounds
    cx, cy = (b[0] + b[2]) / 2, (b[1] + b[3]) / 2
    hs = slice_x(o, cy, step=1); vs = slice_y(o, cx, step=1)
    stem_h = hs[0][1] - hs[0][0]           # side (thick) stroke
    stem_v = vs[0][1] - vs[0][0]           # bottom (thin) stroke
    inner = (hs[0][1], vs[0][1], hs[1][0], vs[1][0])  # counter box
    return o, b, cx, cy, stem_h, stem_v, inner


def ring(cx, cy, R, r):
    return diff(circle(cx, cy, R), circle(cx, cy, r))


def wedge(cx, cy, ang0, ang1, R):
    """Pie wedge between two angles (degrees), radius R."""
    pts = [(cx, cy)]
    n = 48
    for i in range(n + 1):
        a = math.radians(ang0 + (ang1 - ang0) * i / n)
        pts.append((cx + R * math.cos(a), cy + R * math.sin(a)))
    return poly(pts)


def place(f, text, tracking=0, kern=None, subs=None):
    """Set text; subs maps index -> list of (path, fill) in glyph space."""
    subs = subs or {}
    out = []
    for i, (ch, g, x) in enumerate(set_text(f, text, tracking=tracking, kern=kern)):
        if i in subs:
            out += [(move(p, x, 0), fl) for p, fl in subs[i]]
        else:
            out.append((g, "ink"))
    return out


def symbol_grid_guides(extra):
    return grid(0, 0, ICON, ICON, M, colour=BLUE, sw=1.2, opacity=0.22) + guides(extra, sw=3, fs=24, colour=BLUE)


def word_guides(c, extra, fs=56, sw=6):
    w = Word(); w.items = c.word
    b = w.bounds()
    base = [("h", 0, b[0] - 60, b[2] + 60, "baseline")]
    return guides(base + extra, sw=sw, fs=fs, colour=BLUE)


# ------------------------------------------------------------------ 01 Keyhold
def keyhold_parts(R=4.0, r=5.0, cx=10.5, h=3.6, bit=(17.0, 19.5, 1.8), hole=1.6, sq=(2, 22)):
    a, b = sq
    outer = rrect(a * M, a * M, b * M, b * M, R * M)
    key = circle(cx * M, 12 * M, r * M)
    key = union(key, rect(cx * M, (12 - h / 2) * M, (b + 1) * M, (12 + h / 2) * M))
    if bit:
        key = union(key, rect(bit[0] * M, (12 - h / 2 - bit[2]) * M, bit[1] * M, (12 - h / 2 + 0.05) * M))
    if hole:
        key = diff(key, circle(cx * M, 12 * M, hole * M))
    return diff(outer, key), inter(key, outer)


def keyhole_c(f, slot_frac=0.40, shift=0):
    """The font's o with a parallel slot from the centre of the counter out to the right: a 'keyhole c'."""
    o, b, cx, cy, sh, sv, inner = o_metrics(f)
    ch = inner[3] - inner[1]
    h = ch * slot_frac
    return diff(o, rect(cx + shift, cy - h / 2, b[2] + 60, cy + h / 2)), h


def c01():
    c = Concept(1, "K", "Keyhold", "Ownership / negative space", "Inter Tight 700 (OFL)")
    C, key = keyhold_parts()
    c.symbol = [(C, "ink"), (key, "accent")]
    c.symbol_mono = [(C, "ink")]
    c.symbol_guides = symbol_grid_guides([
        ("box", 2 * M, 2 * M, 22 * M, 22 * M, ""), ("circle", 10.5 * M, 12 * M, 5 * M, "bow r5"),
        ("h", 12 * M, 0, ICON, ""), ("v", 10.5 * M, 0, ICON, ""),
    ])
    f = font("intertight", 700)
    kc, h = keyhole_c(f)
    kern = {"co": -10, "om": 10, "mp": -4, "pa": -14, "ac": -20, "ct": -24}
    c.word = place(f, "compact", tracking=-20, kern=kern, subs={0: [(kc, "ink")], 5: [(kc, "ink")]})
    xs = [x for _, _, x in set_text(f, "compact", tracking=-20, kern=kern)]
    o, b, cx, cy, *_ = o_metrics(f)
    c.word_guides = word_guides(c, [("h", 1132, -60, 8200, "x-height"), ("box", xs[0] + cx, cy - h / 2, xs[0] + b[2] + 40, cy + h / 2, "slot = key blade"),
                                    ("box", xs[5] + cx, cy - h / 2, xs[5] + b[2] + 40, cy + h / 2, "")])
    c.story = ("Own your company's communication, said as a shape. The symbol is a solid block that is also a C; the "
               "space cut out of it is a key, bow, blade and bit. Put the blue key back and the block is whole again, "
               "with nothing left over: compact, and a pact between two parts that only fit each other. The company is "
               "the block; it holds its own key.")
    c.hidden = "The counter and aperture of the C are a key. C + key = a solid block: you hold the key to your own company."
    c.notes = ["Block 20 x 20 modules, 4-module corner radius; bow r = 5 modules centred 1.5 modules left of centre so the walls read even.",
               "Blade 3.6 modules (the same 40% of the counter height used for the slot in the wordmark c's).",
               "Bit 2.5 x 1.8 modules; bow hole r = 1.6 modules. The favicon cut drops the hole and bit.",
               "Wordmark: Inter Tight 700; both c's are the o with a parallel 'blade' slot from the counter's centre out, so every c in the word is a keyhole."]
    c.critique = "Developed as shortlist A, where the wordmark moved to Hanken Grotesk 800 for more character and the key was re-proportioned. The clearest FedEx-style idea of the set, and the most on-message for 'own'. Risk: keys read as security (1Password, Keybase); the hole and bit make it explicit, so they must be tuned to feel like a C first and a key second."
    return c


# ------------------------------------------------------------------ 02 Keystone
def keystone_parts(cx, cy, R, r, half=22, seam=0.0, proj=0.0):
    """Ring split into a c and a keystone (voussoir): radial sides, straight (chord) faces.
    seam: gap in units between the stone and the c; proj: how far the stone stands proud of the ring."""
    t0, t1 = math.radians(-half), math.radians(half)
    Ro = R + proj
    # straight chords: outer face at Ro*cos(half) from centre, inner face hugs the inner circle
    stone = poly([(cx + r * 1.0 * math.cos(t0), cy + r * 1.0 * math.sin(t0)),
                  (cx + Ro * math.cos(t0) / math.cos(t0) , cy + Ro * math.tan(t0)),
                  (cx + Ro, cy + Ro * math.tan(t1)),
                  (cx + r * 1.0 * math.cos(t1), cy + r * 1.0 * math.sin(t1))])
    pass
    cut = wedge(cx, cy, -half, half, R * 2)
    c_ = diff(ring(cx, cy, R, r), cut)
    if seam:
        # pull the c's cut faces back by `seam` (parallel to the radial faces)
        c_ = diff(c_, dilate(cut, seam))
    return c_, stone


def c02():
    c = Concept(2, "S", "Keystone", "The pact / joining forms", "Inter Tight 650 (OFL)")
    C, ks = keystone_parts(11.4 * M, 12 * M, 9.4 * M, 5.2 * M, half=19, seam=0.45 * M, proj=0.0)
    c.symbol = [(C, "ink"), (ks, "accent")]
    c.symbol_guides = symbol_grid_guides([("circle", 12 * M, 12 * M, 10 * M, ""), ("circle", 12 * M, 12 * M, 5.6 * M, ""),
                                          ("line", 12 * M, 12 * M, 12 * M + 11 * M * math.cos(math.radians(30)), 12 * M + 11 * M * math.sin(math.radians(30)), "30°"),
                                          ("line", 12 * M, 12 * M, 12 * M + 11 * M * math.cos(math.radians(-30)), 12 * M + 11 * M * math.sin(math.radians(-30)), "")])
    f = font("intertight", 650)
    o, b, cx, cy, *_ = o_metrics(f)
    big = 2000
    cut = wedge(cx, cy, -30, 30, big)
    cutin = wedge(cx, cy, -24, 24, big)
    co = diff(o, cut)
    piece = inter(o, cutin)
    kern = {"co": -18, "om": 16, "pa": -12, "ac": -24, "ct": -16}
    c.word = place(f, "compact", tracking=-14, kern=kern, subs={0: [(co, "ink")], 1: [(co, "ink"), (piece, "accent")], 5: [(co, "ink")]})
    c.word_guides = word_guides(c, [("h", 1132, -60, 8000, "x-height")])
    c.story = ("An arch stands only when the last stone, the keystone, is set at its crown; until then it is two "
               "halves leaning on scaffolding. Compact's o is an arch closed by a blue keystone, and the c's either "
               "side of it are the same arch waiting for theirs. The customer is the keystone: the agreement is what "
               "makes the structure stand.")
    c.hidden = "Every c is the o minus its keystone. The blue wedge is cut on radial lines, exactly as a mason cuts a voussoir."
    c.notes = ["Ring r 10 / 5.6 modules; keystone spans 60°, radial cuts through the centre (true voussoir geometry).",
               "Seam: 5° each side in the symbol; in the wordmark the o's piece is cut at 48° inside the c's 60° aperture.",
               "Wordmark: Inter Tight 650; c = o minus the wedge, so all three round letters share one ring."]
    c.critique = "A rich story with a real construction, and a direct evolution of the earlier 'pact'. Risk: a ring with one coloured radial segment reads as a progress ring or a pie chart, which is exactly what it must not look like."
    return c


# ------------------------------------------------------------------ 03 Envelope
def c03():
    c = Concept(3, "E", "Folded envelope", "Envelope folded compactly", "Schibsted Grotesk 700 (OFL)")
    a, b = 2.5, 21.5
    outer = rrect(a * M, 4.5 * M, b * M, 19.5 * M, 2.2 * M)
    # the envelope's back: flap V from the right edge's corners to the centre
    flap = poly([(b * M + 10, 19.5 * M + 10), (11 * M, 12 * M), (b * M + 10, 4.5 * M - 10)])
    inner_line = diff(poly([(b * M + 10, 17.0 * M), (14.3 * M, 12 * M), (b * M + 10, 7.0 * M)]),
                      poly([(b * M + 10, 15.4 * M), (16.6 * M, 12 * M), (b * M + 10, 8.6 * M)]))
    C = diff(outer, flap)
    c.symbol, _ = fit([(C, "ink")], frac=0.80)
    c.symbol_guides = symbol_grid_guides([("line", b * M, 19.5 * M, 11 * M, 12 * M, ""), ("line", b * M, 4.5 * M, 11 * M, 12 * M, "")])
    f = font("schibsted", 700)
    o, ob, cx, cy, sh, sv, inner = o_metrics(f)
    k = (inner[3] - inner[1]) * 0.46
    notch = poly([(ob[2] + 80, cy + k + 80), (cx + 40, cy), (ob[2] + 80, cy - k - 80)])
    cc = diff(o, notch)
    kern = {"co": -6, "ac": -10, "ct": -10}
    c.word = place(f, "compact", tracking=-16, kern=kern, subs={0: [(cc, "ink")], 5: [(cc, "ink")]})
    c.word_guides = word_guides(c, [])
    c.story = ("Turn a sealed envelope over and you see two diagonal folds meeting in the middle. Cut that V into a "
               "block and it becomes a C; the blue chevron is the flap, folded flat. The whole envelope is folded into "
               "the first letter of the name: the message, made compact.")
    c.hidden = "The C's mouth is an envelope's back flap seen from behind; the c's in the wordmark carry the same V."
    c.notes = ["Block 19 x 15 modules (an envelope's 4:3-ish ratio), 2.2-module radius.",
               "Flap: V from the right corners to a point 1 module left of centre.",
               "Wordmark: Schibsted Grotesk 700; c = o with a V notch to the counter's centre."]
    c.critique = "Clear category signal, but envelopes are the most-used shape in mail (Gmail, Fastmail, Spark). The V-mouth reads as Pac-Man at small sizes. Least ownable."
    return c


# ------------------------------------------------------------------ 04 Common ground
def c04():
    c = Concept(4, "G", "Common ground", "Two c's / two parties", "Manrope 750 (OFL)")
    R, r, d = 7.2 * M, 4.0 * M, 3.0 * M
    def cring(cx, flip):
        rg = ring(cx, 12 * M, R, r)
        cut = rect(cx, 12 * M - 1.9 * M, cx + 2 * R, 12 * M + 1.9 * M)
        if flip:
            cut = rect(cx - 2 * R, 12 * M - 1.9 * M, cx, 12 * M + 1.9 * M)
        return diff(rg, cut)
    A = cring(12 * M - d, False); B = cring(12 * M + d, True)
    lens = inter(A, B)
    c.symbol = [(diff(A, lens), "ink"), (diff(B, lens), "ink"), (lens, "accent")]
    c.symbol_guides = symbol_grid_guides([("circle", 12 * M - d, 12 * M, R, ""), ("circle", 12 * M + d, 12 * M, R, "")])
    f = font("manrope", 750)
    o, ob, cx, cy, *_ = o_metrics(f)
    pl = set_text(f, "compact", tracking=-10, kern={"co": -170, "ac": -12})
    items = []
    gc = pl[0][1]; go = pl[1][1]
    ov = inter(gc, go)
    for i, (ch, g, x) in enumerate(pl):
        if i in (0, 1):
            items.append((diff(g, ov), "ink"))
        else:
            items.append((g, "ink"))
    items.append((ov, "accent"))
    c.word = items
    c.word_guides = word_guides(c, [])
    c.story = ("The two c's of Compact are the two parties of any agreement. Facing each other, they overlap, and the "
               "overlap is the only part drawn in blue: the common ground. In the wordmark the c and o overlap the same "
               "way, so the word opens on the idea.")
    c.hidden = "The blue lens is the intersection: where your interests and ours are the same thing."
    c.notes = ["Two rings r 7.2 / 4 modules, centres 6 modules apart, apertures 3.8 modules tall facing each other.",
               "Wordmark: Manrope 750, c-o kerned -170 u so they overlap; the intersection is coloured."]
    c.critique = "Honest verdict: this is the Mastercard idea (two circles, coloured intersection) and too close to Chanel's mirrored C's. Explored to rule it out."
    return c


# ------------------------------------------------------------------ 05 Block
def c05():
    c = Concept(5, "B", "Nine-block", "The compact square / density", "Sora 700 (OFL)")
    s, g = 5.6, 0.9
    x0 = 12 - (3 * s + 2 * g) / 2 - (s + g) / 2
    cells = []
    for j in range(3):
        for i in range(3):
            x = x0 + i * (s + g); y = 12 - (3 * s + 2 * g) / 2 + j * (s + g)
            if (i, j) == (2, 1):
                continue
            cells.append(rrect(x * M, y * M, (x + s) * M, (y + s) * M, 0.9 * M))
    xm = x0 + 3 * (s + g); ym = 12 - s / 2
    sent = rrect(xm * M, ym * M, (xm + s) * M, (ym + s) * M, 0.9 * M)
    c.symbol, _ = fit([(union(*cells), "ink"), (sent, "accent")], frac=0.86)
    c.symbol_guides = symbol_grid_guides([])
    f = font("sora", 700)
    t = f.glyph("t"); tb = t.bounds
    pl = set_text(f, "compact", tracking=-8, kern={"ct": -6})
    # t: crossbar right arm detached as a square module
    xs = slice_x(t, 440, step=1)
    items = []
    for i, (ch, g, x) in enumerate(pl):
        if ch == "t":
            arm_x0 = xs[-1][1] - 100
            arm = inter(g, rect(x + arm_x0, 300, x + 2000, 600))
            body = diff(g, rect(x + arm_x0 - 26, 300, x + 2000, 600))
            items += [(body, "ink"), (move(arm, 26, 0), "accent")]
        else:
            items.append((g, "ink"))
    c.word = items
    c.word_guides = word_guides(c, [])
    c.story = ("Compact means dense: everything a company needs to say, kept in one block. Nine cells, eight held; "
               "the ninth is the message, just leaving. In the wordmark the same module is the tip of the t's crossbar, "
               "set free.")
    c.hidden = "The eight cells draw a C; the ninth, leaving, is the email in flight."
    c.notes = ["3 x 3 cells of 5.6 modules with 0.9-module gutters and 0.9-module radii.",
               "Wordmark: Sora 700, the t's right crossbar arm cut and nudged 26 u out, in blue."]
    c.critique = "Systematic and good for motion (cells assemble), but pixel-grid C's are common (Coinbase-era fintech, many dev tools). Low on meaning beyond density."
    return c


# ------------------------------------------------------------------ 06 Voice
def c06():
    c = Concept(6, "V", "Voice inside", "Communication held by the company", "Instrument Sans 650 (OFL)")
    R = 10 * M; r = 5.4 * M; cx = 12 * M; cy = 12 * M
    bubble = union(circle(cx, cy, r), poly([(cx - r * 0.95, cy - r * 0.35), (cx - r * 1.12, cy - r * 1.22), (cx - r * 0.25, cy - r * 0.95)]))
    C = diff(circle(cx, cy, R), bubble)
    C = diff(C, rect(cx, cy - 1.9 * M, cx + R + 10, cy + 1.9 * M))
    c.symbol = [(C, "ink")]
    c.symbol_guides = symbol_grid_guides([("circle", cx, cy, R, ""), ("circle", cx, cy, r, "")])
    f = font("instrumentsans", 650)
    o, ob, ocx, ocy, sh, sv, inner = o_metrics(f)
    rr = (inner[2] - inner[0]) / 2
    ob_ = union(ellipse(ocx, ocy, rr, (inner[3] - inner[1]) / 2),
                poly([(ocx - rr * 0.92, ocy - rr * 0.3), (ocx - rr * 1.2, ocy - rr * 1.25), (ocx - rr * 0.2, ocy - rr * 0.92)]))
    oo = diff(union(o, ellipse(ocx, ocy, rr + 2, (inner[3] - inner[1]) / 2 + 2)), ob_)
    c.word = place(f, "compact", tracking=-6, kern={"ac": -8}, subs={1: [(oo, "ink")]})
    c.word_guides = word_guides(c, [])
    c.story = ("The company is the C; what it says lives inside it. The counter of the C is a speech bubble, so the "
               "letter literally holds the conversation, and the o in the wordmark carries the same tail. Your "
               "communication, inside your own walls.")
    c.hidden = "The C's counter is a speech bubble; the bubble's tail points back into the company, not out to a platform."
    c.notes = ["Ring r 10 / 5.4 modules; tail 25° from vertical, inside the bowl at 7 o'clock.",
               "Wordmark: Instrument Sans 650; the o's counter is redrawn with the same tail."]
    c.critique = "Readable, but speech bubbles belong to chat apps (Intercom, Messenger, iMessage). Tail disappears at 16 px."
    return c


# ------------------------------------------------------------------ 07 Full stop
def c07():
    c = Concept(7, "F", "Full stop", "Typographic: one signature detail", "Hanken Grotesk 800 (OFL)")
    S, st, n = 18 * M, 4.4 * M, 4.2
    cx, cy = 10.5 * M, 12.6 * M
    outer = squircle(cx, cy, S, n=n)
    inner = squircle(cx, cy, S - 2 * st, n=n)
    rg = diff(outer, inner)
    gap = rect(cx + S / 2 - st - 0.6 * M, cy - st / 2, cx + S / 2 + 10, cy + st / 2)
    C = diff(rg, gap)
    piece = inter(rg, gap)
    pb = piece.bounds
    dot = move(piece, (cx + S / 2 + 0.9 * M) - pb[0], (cy - S / 2) - pb[1])
    c.symbol, _ = fit([(C, "ink"), (dot, "accent")], frac=0.80)
    c.symbol_guides = symbol_grid_guides([])
    f = font("hanken", 800)
    o, ob, ocx, ocy, sh, sv, inner = o_metrics(f)
    cc = diff(o, rect(ocx, ocy - 85, ob[2] + 40, ocy + 85))
    pl = set_text(f, "compact", tracking=-12, kern={"co": -8, "ac": -14, "ct": -10})
    items = []
    for i, (ch, g, x) in enumerate(pl):
        items.append((move(cc, x, 0), "ink") if ch == "c" else (g, "ink"))
    xe = pl[-1][2] + f.adv("t") + 20
    items.append((rect(xe, 0, xe + sh, sh), "accent"))
    c.word = items
    c.word_guides = word_guides(c, [])
    c.story = ("A pact ends with a full stop: agreed, done, no further negotiation. 'compact.' is the name as a "
               "complete sentence. In the symbol the full stop is the very piece cut out of the c's wall to open it, "
               "moved down to the baseline: c + . = o. Nothing added, nothing wasted.")
    c.hidden = "The blue full stop is the c's missing piece. Put it back and the c closes into an o."
    c.notes = ["Superellipse ring (n = 4.2) 18 modules wide with a 4.4-module wall; the gap is one wall-thickness tall, so the removed piece is a square.",
               "Wordmark: Hanken Grotesk 800 with horizontally cut c's and a square stop the width of the o's stem."]
    c.critique = "Developed as shortlist B (wordmark moved to Schibsted Grotesk 800). Confident and very 'Silicon Valley', but name-plus-period is a known move (several fintech and AI brands). The area story is invisible."
    return c


# ------------------------------------------------------------------ 08 Co.
def c08():
    c = Concept(8, "N", "Co., nested", "The o as an owned space", "Familjen Grotesk 650 (OFL)")
    cx = 12 * M; cy = 12 * M; R = 10 * M; r = 6.2 * M
    C = diff(ring(cx, cy, R, r), rect(cx + 2.2 * M, cy - 2.6 * M, cx + R + 10, cy + 2.6 * M))
    o = ring(cx + 0.6 * M, cy, 3.9 * M, 1.7 * M)
    c.symbol = [(C, "ink"), (o, "accent")]
    c.symbol_guides = symbol_grid_guides([("circle", cx, cy, R, ""), ("circle", cx + 0.6 * M, cy, 3.9 * M, "")])
    f = font("familjen", 650)
    pl = set_text(f, "compact", tracking=-8, kern={"co": -150, "ac": -10})
    gc = pl[0][1]; go = pl[1][1]
    gc2 = diff(gc, dilate(go, 26))
    items = [(gc2, "ink"), (go, "ink")] + [(g, "ink") for _, g, _ in pl[2:]]
    c.word = items
    c.word_guides = word_guides(c, [])
    c.story = ("'Co.' is how the world abbreviates company. Here the o sits inside the c: the company holds what is "
               "its own, and the two letters take the room of one. In the wordmark the o is tucked into the c's mouth "
               "with a single clean seam.")
    c.hidden = "c + o = Co. = company; one letter held inside the other."
    c.notes = ["c ring r 10 / 6.2 modules, aperture 5.2 modules; o ring r 3.9 / 1.7, nudged 0.6 module right of centre.",
               "Wordmark: Familjen Grotesk 650, c-o kerned -150 u with a 26 u seam cut around the o."]
    c.critique = "Developed as shortlist C (wordmark moved to Inter Tight 700 for a cleaner tuck). Charming and literal; reads close to the copyright sign, which is good for 'own' but legally and visually generic."
    return c


# ------------------------------------------------------------------ 09 Interlock
def interlock_parts(u=4.0, g=0.55, rad=1.1, cx=12, cy=12):
    """Two congruent C's (180 deg rotation) that hook into each other and fill a square.
    Grid: 4 rows x 5 cols of u modules, rows alternate between the two pieces."""
    W, H = 5 * u, 4 * u
    x0, y0 = cx - W / 2, cy - H / 2
    def R(a, b, c_, d):
        return rect((x0 + a * u) * M, (y0 + b * u) * M, (x0 + c_ * u) * M, (y0 + d * u) * M)
    A = union(R(0, 0, 4, 1), R(0, 0, 1, 3), R(0, 2, 4, 3))           # C opening right (rows 0 and 2)
    B = union(R(1, 1, 5, 2), R(4, 1, 5, 4), R(1, 3, 5, 4))           # C opening left (rows 1 and 3)
    seam = g * M
    A = diff(A, dilate(B, seam))
    block = rrect(x0 * M, y0 * M, (x0 + W) * M, (y0 + H) * M, rad * u * M * 0.5)
    return inter(A, block), inter(B, block)


def c09():
    c = Concept(9, "I", "Interlock", "Joinery: two c's hooked together", "Inter Tight 750 (OFL)")
    A, B = interlock_parts()
    c.symbol, _ = fit([(A, "ink"), (B, "accent")], frac=0.80)
    c.symbol_guides = symbol_grid_guides([])
    f = font("intertight", 750)
    c.word = place(f, "compact", tracking=-22, kern={"ac": -20, "ct": -18})
    c.word_guides = word_guides(c, [])
    c.story = ("Two identical c's, one turned half a circle, hooked into each other so tightly they make one solid "
               "block. Neither can be pulled away without the other. It is a box joint, the carpenter's way of making "
               "two boards one: equal parties, fitted, nothing wasted.")
    c.hidden = "The two pieces are the same shape: a pact between equals. Together they are a perfect block with no gaps but the seam."
    c.notes = ["5 x 4 grid of 4-module cells; piece B is piece A rotated 180°.",
               "Seam 0.55 module; outer corners rounded 2.2 modules."]
    c.critique = "Strong for 'pact' and motion, but the striped block reads as a zipper or a maze more than as two C's."
    return c


# ------------------------------------------------------------------ 10 Tangent
def tangent_set(f, text, touch=6):
    """Kern every pair so neighbouring outlines just touch (overlap by `touch` u)."""
    out = []
    for ch in text:
        g = f.glyph(ch)
        if not out:
            out.append((ch, g, 0)); continue
        pch, pg, px = out[-1]
        lo, hi = px - 600, px + f.adv(pch) + 400
        for _ in range(40):
            mid = (lo + hi) / 2
            if list(inter(pg, move(g, mid, 0)).segments):
                lo = mid
            else:
                hi = mid
        xx = hi - touch
        out.append((ch, move(g, xx, 0), xx))
    return [(ch, g, x) for ch, g, x in out]


def c10():
    c = Concept(10, "T", "Tangent", "Wordmark only: one continuous piece", "Sora 650 (OFL)")
    f = font("sora", 650)
    pl = tangent_set(f, "compact", touch=5)
    word = union(*[g for _, g, _ in pl])
    c.word = [(word, "ink")]
    co = union(pl[0][1], pl[1][1])
    c.symbol, _ = fit([(co, "ink")], frac=0.80)
    c.symbol_guides = symbol_grid_guides([])
    c.word_guides = word_guides(c, [])
    c.story = ("Each letter of compact is set so it just touches the next, at a single point. Nothing overlaps and "
               "no space is wasted: seven letters become one continuous shape, the way a company's mail, files and "
               "calendar become one workspace.")
    c.hidden = "The whole name is one connected outline; you could cut it out of paper in one piece."
    c.notes = ["Sora 650; each pair kerned by bisection until the outlines touch, then 5 u further so they join.",
               "Symbol: the c-o pair, tangent."]
    c.critique = "A pure typographic idea that is ownable as a wordmark, but touching letters clog at 16 px and the symbol ('co') is weak alone."
    return c


CONCEPTS = [c01, c02, c03, c04, c05, c06, c07, c08, c09, c10]


def build():
    return [f() for f in CONCEPTS]


def preview(cs, out):
    h = ['<body style="margin:0;background:#FAF9F6;padding:20px;font:12px monospace">']
    for c in cs:
        wsv = inline(word_svg(c), style="height:110px;max-width:600px")
        h.append('<div style="display:flex;gap:18px;align-items:center;margin-bottom:16px">'
                 '<div style="width:40px">%02d %s</div><div style="width:620px">%s</div>' % (c.num, c.title, wsv))
        h.append(inline(symbol_svg(c, guides=True, bg=True), width=150, height=150))
        h.append(inline(tile_svg(c.symbol, accent=BLUE_DARK), width=110, height=110))
        h.append(inline(tile_svg(c.symbol, accent=BLUE_DARK), width=32, height=32))
        h.append(inline(symbol_svg(c), width=16, height=16))
        h.append("</div>")
    open("/tmp/cb/preview.html", "w").write("\n".join(h))
    render([{"src": "/tmp/cb/preview.html", "out": out, "w": 1150, "h": 400, "full": True}])


if __name__ == "__main__":
    cs = build()
    if "preview" in sys.argv:
        preview(cs, "/tmp/cb/preview.png")
