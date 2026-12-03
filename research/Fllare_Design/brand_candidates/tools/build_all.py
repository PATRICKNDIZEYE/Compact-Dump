"""Build every deliverable: concept SVG/PNG, finished marks, icons, small-size tests, mockups.

    python3 build_all.py            # everything
    python3 build_all.py dernby     # one name

Fonts: /tmp/brand_fonts (see ../FONTS.md for sources and licences).
"""
import json
import os
import re
import sys

from PIL import Image

import make_compact
import make_dernby
import make_traycom
from common import *  # noqa

NAMES = {
    "dernby": dict(mod=make_dernby, final="D1", display="Dernby", domain="dernby.com", also="dernby.app",
                   say="DERN-bee", person="Amara Okafor", role="Head of Finance"),
    "traycom": dict(mod=make_traycom, final="T2", display="Traycom", domain="traycom.com", also="traycom.app",
                    say="TRAY-kom", person="Lena Fischer", role="Operations Lead"),
    "compact": dict(mod=make_compact, final="C1", display="Compact", domain="compact.app", also="(compact.com is taken)",
                    say="KOM-pakt", person="Daniel Moreau", role="Managing Partner"),
}

TILE = {
    "dark": dict(tile=INK, fg=PAPER, accent=ACCENT_DARK),
    "light": dict(tile=PAPER, fg=INK, accent=ACCENT, stroke="#E2DFD8"),
    "accent": dict(tile=ACCENT, fg=PAPER, accent=ACCENT_DARK),
}
WORD_THEMES = {
    "light": {"ink": INK, "accent": ACCENT},
    "dark": {"ink": PAPER, "accent": ACCENT_DARK},
    "accent": {"ink": ACCENT, "accent": ACCENT},
    "mono_black": {"ink": "#000000", "accent": "#000000"},
    "mono_white": {"ink": "#FFFFFF", "accent": "#FFFFFF"},
}


def vb_size(s):
    m = re.search(r'viewBox="([-\d.]+) ([-\d.]+) ([-\d.]+) ([-\d.]+)"', s)
    return float(m.group(3)), float(m.group(4))


def wsvg(c, cols, pad_frac=0.0, guides_on=False):
    box = c.word_box()
    pad = (box[3] - box[1]) * pad_frac
    if guides_on and c.word_guides:  # widen the canvas to the guide lines so labels are never cropped
        xs = [float(v) for v in re.findall(r'x[12]?="([-\d.]+)"', c.word_guides)]
        box = (min(box[0], min(xs)) , box[1], max(box[2], max(xs)), box[3])
    return svg(c.word, cols, pad=pad, box=box, extra=c.word_guides if guides_on else "")


def ssvg(items, cols, extra=""):
    return svg(items, cols, pad=0, box=(0, 0, ICON, ICON), extra=extra)


def tile_svg(items, kind):
    t = TILE[kind]
    return icon_svg(items, tile=t["tile"], fg=t["fg"], accent=t["accent"], stroke=t.get("stroke"))


def build_name(key):
    cfg = NAMES[key]
    base = os.path.join(ROOT, key)
    concepts = [f() for f in cfg["mod"].CONCEPTS]
    jobs = []
    meta = {"key": key, **{k: v for k, v in cfg.items() if k != "mod"}, "concepts": []}

    # ---- concepts
    for c in concepts:
        d = os.path.join(base, "concepts")
        files = {
            "wordmark": wsvg(c, WORD_THEMES["light"]),
            "wordmark_construction": wsvg(c, WORD_THEMES["light"], pad_frac=0.25, guides_on=True),
            "symbol": ssvg(c.symbol, WORD_THEMES["light"]),
            "symbol_construction": ssvg(c.symbol, WORD_THEMES["light"], extra=c.symbol_guides),
            "icon_dark": tile_svg(c.symbol, "dark"),
        }
        for k, s in files.items():
            p = os.path.join(d, "%s_%s.svg" % (c.id, k))
            write(p, s)
            w, h = vb_size(s)
            W = 1600 if k.startswith("wordmark") else 1024
            jobs.append({"src": p, "out": os.path.join(d, "png", "%s_%s.png" % (c.id, k)), "w": W, "h": int(round(W * h / w)),
                         "bg": PAPER if "construction" in k else "transparent"})
        rec = concept_record(c)
        rec["svg"] = {k: s for k, s in files.items()}
        meta["concepts"].append(rec)

    # ---- finished mark
    c = [x for x in concepts if x.id == cfg["final"]][0]
    fin = os.path.join(base, "final")
    fav = c.favicon or c.symbol
    out = {}
    for th, cols in WORD_THEMES.items():
        out["wordmark_%s" % th] = wsvg(c, cols)
        out["symbol_%s" % th] = ssvg(c.symbol, cols)
    for kind in TILE:
        out["icon_%s" % kind] = tile_svg(c.symbol, kind)
    out["favicon"] = tile_svg(fav, "dark")
    out["favicon_light"] = tile_svg(fav, "light")
    out["wordmark_construction"] = wsvg(c, WORD_THEMES["light"], pad_frac=0.25, guides_on=True)
    out["symbol_construction"] = ssvg(c.symbol, WORD_THEMES["light"], extra=c.symbol_guides)
    for k, s in out.items():
        write(os.path.join(fin, "svg", "%s_%s.svg" % (key, k)), s)
    png = os.path.join(fin, "png")
    for th in ("light", "dark", "accent", "mono_black", "mono_white"):
        s = out["wordmark_%s" % th]; w, h = vb_size(s)
        jobs.append({"src": os.path.join(fin, "svg", "%s_wordmark_%s.svg" % (key, th)), "out": os.path.join(png, "%s_wordmark_%s_1600.png" % (key, th)),
                     "w": 1600, "h": int(round(1600 * h / w))})
    for kind in TILE:
        for size in (1024, 512, 180):
            jobs.append({"src": os.path.join(fin, "svg", "%s_icon_%s.svg" % (key, kind)), "out": os.path.join(png, "%s_icon_%s_%d.png" % (key, kind, size)), "w": size, "h": size})
    for size in (16, 24, 32, 48):
        jobs.append({"src": os.path.join(fin, "svg", "%s_favicon.svg" % key), "out": os.path.join(png, "%s_favicon_%d.png" % (key, size)), "w": size, "h": size})
        jobs.append({"src": os.path.join(fin, "svg", "%s_favicon_light.svg" % key), "out": os.path.join(png, "%s_favicon_light_%d.png" % (key, size)), "w": size, "h": size})
    for th in ("light", "dark"):
        jobs.append({"src": os.path.join(fin, "svg", "%s_symbol_%s.svg" % (key, th)), "out": os.path.join(png, "%s_symbol_%s_1024.png" % (key, th)), "w": 1024, "h": 1024})
    meta["final_svg"] = out
    meta["final_record"] = concept_record(c)

    # ---- small-size test page (real pixels, rendered at 1x)
    st = small_test_html(key, cfg, out)
    stp = os.path.join(fin, "small_size_test.html"); write(stp, st)
    jobs.append({"src": stp, "out": os.path.join(fin, "%s_small_size_test.png" % key), "w": 720, "h": 300, "full": True, "scale": 1})

    # ---- mockups
    mk = os.path.join(base, "mockups")
    for name, (html, w, h) in mockups(key, cfg, out).items():
        p = os.path.join(mk, "html", "%s_%s.html" % (key, name)); write(p, html)
        jobs.append({"src": p, "out": os.path.join(mk, "%s_%s.png" % (key, name)), "w": w, "h": h, "scale": 2})

    render(jobs)
    # favicon.ico
    ims = [Image.open(os.path.join(png, "%s_favicon_%d.png" % (key, s))) for s in (16, 32, 48)]
    ims[2].save(os.path.join(png, "%s_favicon.ico" % key), sizes=[(16, 16), (32, 32), (48, 48)])
    with open(os.path.join(base, "%s_meta.json" % key), "w") as fh:
        json.dump({k: v for k, v in meta.items() if k != "final_svg"}, fh, indent=1)
    return meta


# ------------------------------------------------------------------ html helpers
FONT_CSS = """
@font-face{font-family:'Geist';src:url('%(f)s/Geist-Variable.ttf') format('truetype');font-weight:100 900}
@font-face{font-family:'Inter Tight';src:url('%(f)s/InterTight-Variable.ttf') format('truetype');font-weight:100 900}
@font-face{font-family:'Geist Mono';src:url('%(f)s/GeistMono-Variable.ttf') format('truetype');font-weight:100 900}
"""


def fonts_css(depth):
    return FONT_CSS % {"f": "../" * depth + "assets/fonts"}


def inline(s, **attrs):
    a = " ".join('%s="%s"' % (k.replace("_", "-"), v) for k, v in attrs.items())
    return s.replace("<svg ", "<svg %s " % a, 1)


def small_test_html(key, cfg, out):
    fav, favl, word, wordd = out["favicon"], out["favicon_light"], out["wordmark_light"], out["wordmark_dark"]
    cells = []
    for s in (16, 24, 32):
        cells.append('<div class="c"><div class="row">%s%s</div><span>%d px</span></div>' % (inline(fav, width=s, height=s), inline(favl, width=s, height=s), s))
    words = []
    for h in (12, 16, 24):
        words.append('<div class="w" style="height:%dpx">%s</div>' % (h, inline(word, height=h)))
    wordsd = "".join('<div class="w" style="height:%dpx">%s</div>' % (h, inline(wordd, height=h)) for h in (12, 16, 24))
    return """<!doctype html><html><head><meta charset="utf-8"><style>%s
body{margin:0;background:#FAF9F6;font-family:'Geist Mono',monospace;font-size:11px;color:#6B6960}
.wrap{display:flex;gap:28px;padding:24px;align-items:flex-start}
.c{display:flex;flex-direction:column;gap:8px;align-items:flex-start}.row{display:flex;gap:10px;align-items:center}
.ws{display:flex;flex-direction:column;gap:12px;padding:12px}.w{display:flex;align-items:center}
.dk{background:#111;border-radius:8px}
</style></head><body><div class="wrap">%s<div class="ws">%s</div><div class="ws dk">%s</div></div></body></html>""" % (fonts_css(2), "".join(cells), "".join(words), wordsd)


def mockups(key, cfg, out):
    D, W = cfg["display"], out["wordmark_light"]
    Wd = out["wordmark_dark"]
    fav = out["favicon"]
    icon_d = out["icon_dark"]
    css = fonts_css(3) + """
*{box-sizing:border-box}body{margin:0;font-family:'Geist',sans-serif;color:#111;background:#FAF9F6;-webkit-font-smoothing:antialiased}
.mono{font-family:'Geist Mono',monospace}
.btn{height:40px;border-radius:8px;display:flex;align-items:center;justify-content:center;font-weight:500;font-size:14px}
.field{height:40px;border:1px solid #DDD9D0;border-radius:8px;background:#fff;display:flex;align-items:center;padding:0 12px;font-size:14px;color:#8A877E}
"""
    m = {}
    # 1. sign-in header
    m["signin"] = ("""<!doctype html><html><head><meta charset="utf-8"><style>%s</style></head><body>
<div style="width:1200px;height:760px;display:flex;flex-direction:column">
 <div style="height:72px;display:flex;align-items:center;justify-content:space-between;padding:0 40px;border-bottom:1px solid #E7E4DC">
   <div style="height:26px;display:flex">%s</div>
   <div style="font-size:14px;color:#5E5B53">New here? <span style="color:#0007CB;font-weight:500">Create a workspace</span></div></div>
 <div style="flex:1;display:flex;align-items:center;justify-content:center">
  <div style="width:380px">
   <div style="height:44px;width:44px;margin-bottom:28px">%s</div>
   <div style="font-family:'Inter Tight';font-weight:650;font-size:30px;letter-spacing:-0.02em">Sign in to %s</div>
   <div style="font-size:15px;color:#5E5B53;margin:8px 0 28px">Use your work email. We will find your workspace.</div>
   <div class="field">you@company.com</div>
   <div class="btn" style="background:#111;color:#FAF9F6;margin-top:12px">Continue</div>
   <div style="display:flex;align-items:center;gap:12px;margin:22px 0;color:#8A877E;font-size:12px"><div style="flex:1;height:1px;background:#E7E4DC"></div>or<div style="flex:1;height:1px;background:#E7E4DC"></div></div>
   <div class="btn" style="border:1px solid #DDD9D0;background:#fff">Continue with Google</div>
   <div class="btn" style="border:1px solid #DDD9D0;background:#fff;margin-top:10px">Continue with Microsoft</div>
  </div></div></div></body></html>""" % (css, inline(W, height=26), inline(icon_d, width=44, height=44), D), 1200, 760)

    # 2. inbox top-left lockup
    rows = [("Priya Raman", "Q3 board pack, final", "Attached the deck with the revised forecast.", "09:41", True),
            ("Lena Fischer", "Contract renewal", "Legal signed off this morning, ready for you.", "09:12", True),
            ("Jonas Berg", "Offsite venue", "Two options below, both hold 40 people.", "Yesterday", False),
            ("Billing", "Invoice INV-2048 paid", "Thank you. A receipt is attached.", "Yesterday", False),
            ("Sofia Lind", "Hiring plan", "Can we move the review to Thursday?", "Mon", False),
            ("Marco Rossi", "Supplier onboarding", "Shared the checklist in Files.", "Mon", False)]
    rh = "".join("""<div style="display:grid;grid-template-columns:170px 1fr 80px;gap:16px;padding:14px 20px;border-bottom:1px solid #EEEBE4;font-size:14px;%s">
      <div style="font-weight:%s">%s</div><div style="white-space:nowrap;overflow:hidden;text-overflow:ellipsis"><span style="font-weight:%s">%s</span><span style="color:#8A877E"> · %s</span></div>
      <div class="mono" style="font-size:12px;color:#8A877E;text-align:right">%s</div></div>""" % ("background:#fff" if u else "", 600 if u else 400, n, 600 if u else 400, s, p, t) for n, s, p, t, u in rows)
    nav = "".join('<div style="display:flex;justify-content:space-between;padding:8px 12px;border-radius:6px;font-size:14px;%s"><span>%s</span><span class="mono" style="font-size:12px;color:#8A877E">%s</span></div>' % (("background:#EFEDE7;font-weight:500" if i == 0 else ""), a, b) for i, (a, b) in enumerate([("Inbox", "12"), ("Starred", ""), ("Drafts", "2"), ("Sent", ""), ("Calendar", ""), ("Files", ""), ("Contacts", "")]))
    m["inbox"] = ("""<!doctype html><html><head><meta charset="utf-8"><style>%s</style></head><body>
<div style="width:1200px;height:640px;display:flex;border:1px solid #E7E4DC">
 <div style="width:250px;border-right:1px solid #E7E4DC;padding:20px 14px;display:flex;flex-direction:column;gap:4px">
  <div style="display:flex;align-items:center;gap:10px;padding:2px 10px 22px"><div style="height:20px;display:flex">%s</div></div>
  <div class="btn" style="background:#111;color:#FAF9F6;margin:0 0 14px">Compose</div>%s
  <div style="margin-top:auto;font-size:12px;color:#8A877E;padding:8px 12px" class="mono">acme.co · 24 people</div></div>
 <div style="flex:1;display:flex;flex-direction:column">
  <div style="height:60px;display:flex;align-items:center;padding:0 20px;border-bottom:1px solid #E7E4DC;justify-content:space-between">
   <div style="font-family:'Inter Tight';font-weight:650;font-size:20px;letter-spacing:-0.01em">Inbox</div>
   <div class="field" style="width:320px;height:34px">Search mail</div></div>%s</div></div></body></html>""" % (css, inline(W, height=20), nav, rh), 1200, 640)

    # 3. browser tab favicon + address bar
    m["browser"] = ("""<!doctype html><html><head><meta charset="utf-8"><style>%s</style></head><body style="background:#fff">
<div style="width:1200px;height:150px;background:#E9E7E1">
 <div style="height:46px;display:flex;align-items:flex-end;padding:0 12px;gap:2px">
  <div style="width:260px;height:38px;background:#FAF9F6;border-radius:10px 10px 0 0;display:flex;align-items:center;gap:10px;padding:0 14px;font-size:13px">%s<span>Inbox (12) · %s</span><span style="margin-left:auto;color:#8A877E">×</span></div>
  <div style="width:220px;height:38px;display:flex;align-items:center;gap:10px;padding:0 14px;font-size:13px;color:#5E5B53">%s<span>Calendar · %s</span></div>
  <div style="width:220px;height:38px;display:flex;align-items:center;gap:10px;padding:0 14px;font-size:13px;color:#5E5B53"><span style="width:16px;height:16px;border-radius:4px;background:#CFCBC2;display:inline-block"></span><span>Docs</span></div></div>
 <div style="height:56px;background:#FAF9F6;display:flex;align-items:center;padding:0 16px;gap:14px;border-bottom:1px solid #E2DFD8">
  <span style="color:#8A877E;font-size:16px">&larr; &rarr; &#8635;</span>
  <div style="flex:1;height:36px;border-radius:18px;background:#EFEDE7;display:flex;align-items:center;padding:0 16px;gap:10px;font-size:15px">
   <svg width="12" height="14" viewBox="0 0 12 14"><rect x="1" y="6" width="10" height="7" rx="1.5" fill="#5E5B53"/><path d="M3 6V4a3 3 0 016 0v2" stroke="#5E5B53" stroke-width="1.6" fill="none"/></svg>
   <span><b style="font-weight:600">%s</b><span style="color:#8A877E">/mail/inbox</span></span></div></div>
 <div style="height:48px;background:#FAF9F6"></div></div></body></html>""" % (css, inline(fav, width=16, height=16), D, inline(fav, width=16, height=16), D, cfg["domain"]), 1200, 150)

    # 4. email signature footer
    person = cfg["person"]; email = person.split()[0].lower() + "@acme.co"
    m["signature"] = ("""<!doctype html><html><head><meta charset="utf-8"><style>%s</style></head><body style="background:#fff">
<div style="width:900px;height:360px;padding:40px 48px;font-size:15px;line-height:1.6;color:#1E1D1A">
 <div>Hi Jonas,</div><div style="margin-top:10px">Thanks, the revised numbers look right. See you Thursday at 10.</div>
 <div style="margin-top:22px;font-weight:600">%s</div><div style="color:#5E5B53">%s · Acme Co · <span class="mono" style="font-size:13px">%s</span></div>
 <div style="margin-top:28px;padding-top:16px;border-top:1px solid #EEEBE4;display:flex;align-items:center;gap:7px;color:#8A877E;font-size:12px">Sent with <span style="height:13px;display:inline-flex;align-items:center;position:relative;top:1px">%s</span></div></div></body></html>""" % (css, person, cfg["role"], email, inline(W, height=13)), 900, 360)

    # 5. business cards (front on ink, back on paper)
    m["card"] = ("""<!doctype html><html><head><meta charset="utf-8"><style>%s</style></head><body style="background:#E9E7E1">
<div style="width:1200px;height:520px;display:flex;align-items:center;justify-content:center;gap:48px">
 <div style="width:510px;height:300px;background:#111;border-radius:14px;display:flex;align-items:center;justify-content:center">
  <div style="height:54px;display:flex">%s</div></div>
 <div style="width:510px;height:300px;background:#FAF9F6;border-radius:14px;padding:34px 36px;display:flex;flex-direction:column">
  <div style="display:flex;justify-content:space-between;align-items:flex-start"><div><div style="font-family:'Inter Tight';font-weight:650;font-size:22px;letter-spacing:-0.01em">%s</div><div style="color:#5E5B53;font-size:14px;margin-top:4px">%s</div></div>
  <div style="width:40px;height:40px">%s</div></div>
  <div style="margin-top:auto;font-size:14px;line-height:1.7" class="mono"><div>%s</div><div style="color:#5E5B53">Business email &amp; workspace</div><div style="color:#0007CB">%s</div></div></div></div></body></html>""" % (
        css, inline(Wd, height=54), person, cfg["role"], inline(out["symbol_light"], width=40, height=40), person.split()[0].lower() + "@" + cfg["domain"], cfg["domain"]), 1200, 520)
    return m


if __name__ == "__main__":
    keys = [a for a in sys.argv[1:] if a in NAMES] or list(NAMES)
    for k in keys:
        build_name(k)
        print("built", k)
