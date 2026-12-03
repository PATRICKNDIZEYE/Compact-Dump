# Temporary Compact marks: the wordmark "compact" in Hanken Grotesk 800 (plain c's, same tracking and kerning as
# the brand build) and a neutral icon (a solid rounded square with the wordmark's lowercase c knocked out).
import sys, os
sys.path.insert(0, sys.argv[1])  # compact_brand/tools
from brandlib import font, set_text, path_d, rrect, diff, union, move
import pathops
OUT = sys.argv[2]
f = font("hanken", 800)
pl = set_text(f, "compact", tracking=-14, kern={"co": -6, "om": 4, "mp": -2, "pa": -10, "ac": -14, "ct": -12})
word = union(*[g for _, g, _ in pl])
b = word.bounds  # (x0, y0, x1, y1) y-up
x0, y0, x1, y1 = b
pad = 0
vb = f"{x0:.1f} {-y1:.1f} {x1-x0:.1f} {y1-y0:.1f}"
d = path_d(word)
def svg(vbox, body): return f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="{vbox}">\n<g transform="scale(1 -1)">\n{body}\n</g>\n</svg>\n'
for name, col in [("wordmark_light", "#111111"), ("wordmark_dark", "#FAF9F6"), ("wordmark_blue", "#0007CB"), ("wordmark_mono_white", "#FFFFFF")]:
    open(os.path.join(OUT, name + ".svg"), "w").write(svg(vb, f'<path d="{d}" fill="{col}"/>'))
# the c, centred optically in a 1000 box
c = f.glyph("c"); cx0, cy0, cx1, cy1 = c.bounds
M = 1000 / 24
def tile_with_c(tile, scale_h):
    s = scale_h / (cy1 - cy0)
    cc = pathops.Path()
    pen = cc.getPen()
    from fontTools.pens.transformPen import TransformPen
    c.draw(TransformPen(pen, (s, 0, 0, s, 500 - (cx0 + cx1) / 2 * s + 12, 500 - (cy0 + cy1) / 2 * s)))
    return diff(tile, cc), cc
rounded, c1 = tile_with_c(rrect(1 * M, 1 * M, 23 * M, 23 * M, 4.6 * M), 560)
square, c2 = tile_with_c(rrect(0, 0, 1000, 1000, 0.01), 520)
macos, c3 = tile_with_c(rrect(100, 100, 900, 900, 180), 420)
vb1 = "0 -1000 1000 1000"
rd = path_d(rounded)
open(os.path.join(OUT, "favicon.svg"), "w").write(svg(vb1, f'<style>path{{fill:#111111}}@media (prefers-color-scheme: dark){{path{{fill:#FAF9F6}}}}</style><path d="{rd}" fill="#111111"/>').replace('<g transform', '<g transform', 1))
open(os.path.join(OUT, "mark_light.svg"), "w").write(svg(vb1, f'<path d="{rd}" fill="#111111"/>'))
open(os.path.join(OUT, "mark_dark.svg"), "w").write(svg(vb1, f'<path d="{rd}" fill="#FAF9F6"/>'))
open(os.path.join(OUT, "icon_any.svg"), "w").write(svg(vb1, f'<path d="{path_d(rrect(100,100,900,900,180))}" fill="#0007CB"/><path d="{path_d(c3)}" fill="#FAF9F6"/>'))
open(os.path.join(OUT, "icon_maskable.svg"), "w").write(svg(vb1, f'<path d="M0 0H1000V1000H0Z" fill="#0007CB"/><path d="{path_d(c2)}" fill="#FAF9F6"/>'))
print(vb)
import json
json.dump({"wordmark": {"viewBox": vb, "paths": [d]}, "symbol": {"viewBox": vb1, "paths": [rd]},
           "favicon": {"viewBox": vb1, "tile": path_d(rrect(1 * M, 1 * M, 23 * M, 23 * M, 4.6 * M)), "symbol": path_d(c1)}},
          open(os.path.join(OUT, "site_brand.json"), "w"))
