"""Build BOARD.html (all pages) + board_<name>.png and board_comparison.png.

    python3 board.py      (run build_all.py first)
"""
import html
import os

import make_compact
import make_dernby
import make_traycom
from build_all import NAMES, fonts_css, inline
from common import ROOT, render

MODS = {"dernby": make_dernby, "traycom": make_traycom, "compact": make_compact}

WORD = {
    "dernby": [
        ("Sound", "DERN-bee: two syllables, hard D, soft ending. Sounds like a real place, so it feels as if it has always existed."),
        ("Meaning", "The ending -by is Old Norse for 'settlement' (Derby, Whitby). Dernby reads as a place where your work lives: settled, trusted, unhurried."),
        ("Letters", "A big cap D (one flat side, one round side), the d/b mirror pair in lowercase, and a dangerous 'rn' pair that can collapse into 'm'."),
    ],
    "traycom": [
        ("Sound", "TRAY-kom: two clear syllables, impossible to mishear. Written as TRAYCOM it shouts; as Traycom it talks."),
        ("Meaning", "The in-tray is the original inbox. '-com' is communication, and .com. The risk: '-com' also reads telecom or hardware."),
        ("Letters", "A T whose crossbar can hold something, an A and a Y that point opposite ways, and an o that from above is a tray."),
    ],
    "compact": [
        ("Sound", "KOM-pakt: a real word in English, French and Romance languages (compacto, kompakt). The stress moves between languages, but the spelling never fails."),
        ("Meaning", "Two meanings: small and efficient, and an agreement between parties (com = together, pact = agreement). The second is the brand."),
        ("Letters", "The c and o sit side by side: a c is an o with one piece missing. There is also a classic c-t pair and an m-p pair that can share a stem."),
    ],
}

SCORES = [
    # criterion, dernby, traycom, compact, note
    ("Memorability", 7, 6, 8, "Compact is a known word. Dernby is distinctive once heard. Traycom sounds like many B2B firms."),
    ("Spelling clarity (heard, then typed)", 6, 8, 9, "Dernby can be typed 'Derby' (derby.com belongs to someone else), 'Durnby' or 'Dernbee'. Traycom can come out as 'Traycomm'."),
    ("Global pronunciation", 7, 8, 8, "All three are easy to say. The r in Dernby varies by accent, but it stays recognisable."),
    ("Premium, serious feel", 8, 5, 6, "Traycom reads telecom or hardware. Compact suggests 'small', not premium."),
    ("Fit for email and workspace", 7, 7, 6, "Dernby only fits through its story (letterbox). Traycom fits directly (in-tray). Compact fits as 'pact' = trust."),
    ("Mark strength", 9, 7, 8, "The letterbox D is iconic at every size. The tray T is clear. The pact o is clever but weakens below 16 px."),
    ("Domain quality", 9, 9, 5, "dernby.com and dernby.app are both free. traycom.com and traycom.app are both free. Only compact.app is free; compact.com is taken."),
    ("Risk (10 = lowest)", 7, 5, 2, "Dernby: Derby autocorrect, 'dern' = darn. Traycom: Tray.ai, a radio Traycom, Traycom Global LLC. Compact: descriptive, crowded trademark classes, search unwinnable."),
]


def esc(s):
    return html.escape(s)


def rd(p):
    with open(p) as fh:
        return fh.read()


CSS = """
*{box-sizing:border-box}html,body{margin:0}
body{background:#ECEAE4;font-family:'Geist',sans-serif;color:#111;-webkit-font-smoothing:antialiased;font-size:15px;line-height:1.55}
.page{width:1440px;padding:40px 40px 56px;margin:0 auto}
.panel{background:#FAF9F6;border:1px solid #DEDBD3;border-radius:16px;padding:36px 40px;margin-bottom:20px}
.ink{background:#111;color:#FAF9F6;border-color:#111}
.eyebrow{font-family:'Geist Mono',monospace;font-size:12px;letter-spacing:.06em;text-transform:uppercase;color:#0007CB;margin-bottom:10px}
.ink .eyebrow{color:#8C91FF}
h1{font-family:'Inter Tight';font-weight:700;font-size:44px;letter-spacing:-.025em;line-height:1.05;margin:0 0 10px}
h2{font-family:'Inter Tight';font-weight:650;font-size:28px;letter-spacing:-.02em;margin:0 0 20px;line-height:1.15}
h3{font-family:'Inter Tight';font-weight:650;font-size:18px;letter-spacing:-.01em;margin:0 0 6px}
p{margin:0 0 10px}.muted{color:#5E5B53}.ink .muted{color:#B9B6AE}
.mono{font-family:'Geist Mono',monospace;font-size:12.5px}
.grid3{display:grid;grid-template-columns:repeat(3,1fr);gap:16px}
.card{background:#fff;border:1px solid #E5E2DA;border-radius:12px;padding:20px 22px}
.concept{display:grid;grid-template-columns:520px 1fr;gap:28px;padding:28px 0;border-top:1px solid #E5E2DA}
.concept:first-of-type{border-top:0}
.box{background:#fff;border:1px solid #E5E2DA;border-radius:12px;display:flex;align-items:center;justify-content:center}
.tag{display:inline-block;font-family:'Geist Mono',monospace;font-size:11px;padding:3px 8px;border-radius:999px;border:1px solid #CFCBC2;color:#5E5B53;margin-right:6px}
.tag.on{background:#0007CB;border-color:#0007CB;color:#fff}
ul{margin:6px 0 0;padding-left:18px}li{margin:3px 0}
.shot{width:100%;display:block;border-radius:10px;border:1px solid #E0DDD5}
table{border-collapse:collapse;width:100%}td,th{padding:12px 14px;border-bottom:1px solid #E5E2DA;text-align:left;vertical-align:top}
th{font-family:'Geist Mono',monospace;font-size:12px;font-weight:500;color:#5E5B53;text-transform:uppercase;letter-spacing:.04em}
.score{font-family:'Inter Tight';font-weight:650;font-size:20px}
.bar{height:6px;border-radius:3px;background:#E5E2DA;margin-top:6px;overflow:hidden}.bar i{display:block;height:100%;background:#111}
.best .bar i{background:#0007CB}
.px{image-rendering:pixelated}
"""


def name_page(key, base):
    cfg = NAMES[key]
    d = os.path.join(ROOT, key)
    fsvg = lambda n: rd(os.path.join(d, "final", "svg", "%s_%s.svg" % (key, n)))
    concepts = [f() for f in MODS[key].CONCEPTS]
    fin = cfg["final"]
    c = [x for x in concepts if x.id == fin][0]
    rel = lambda p: "%s%s/%s" % (base, key, p)
    o = []
    # header
    o.append("""<div class="panel ink" style="padding:56px 56px 48px"><div class="eyebrow">Brand candidate · %s · %s</div>
      <div style="height:120px;display:flex;align-items:center;margin:26px 0 30px">%s</div>
      <div style="display:flex;gap:48px;align-items:flex-end;justify-content:space-between">
       <p style="font-size:19px;max-width:820px;line-height:1.5;margin:0">%s</p>
       <div class="mono" style="color:#B9B6AE;text-align:right;line-height:1.8">%s<br>%s<br>say it: %s</div></div></div>""" % (
        esc(cfg["display"]), esc(cfg["domain"]), inline(fsvg("wordmark_dark"), height=120), esc(c.hidden), esc(cfg["domain"]), esc(cfg["also"]), esc(cfg["say"])))
    # word
    o.append('<div class="panel"><div class="eyebrow">01 · What the word gives us</div><h2>Start from the word, not from a shape</h2><div class="grid3">%s</div></div>' % "".join(
        '<div class="card"><h3>%s</h3><p class="muted" style="margin:0">%s</p></div>' % (esc(a), esc(b)) for a, b in WORD[key]))
    # concepts
    rows = []
    for x in concepts:
        cs = lambda n: rd(os.path.join(d, "concepts", "%s_%s.svg" % (x.id, n)))
        chosen = x.id == fin
        rows.append("""<div class="concept"><div style="display:grid;grid-template-columns:1fr 1fr;gap:12px;align-content:start">
          <div class="box" style="grid-column:1/3;height:150px;padding:20px 28px">%s</div>
          <div class="box" style="height:190px;padding:6px">%s</div>
          <div style="display:grid;grid-template-rows:1fr;gap:12px"><div class="box" style="height:190px;background:#ECEAE4">%s</div></div></div>
          <div><div style="margin-bottom:10px"><span class="tag %s">%s</span><span class="tag">%s</span></div>
           <h3 style="font-size:22px">%s · %s</h3><p>%s</p>
           <p><b>Hidden meaning.</b> %s</p>
           <div class="mono muted" style="margin-top:12px">CONSTRUCTION</div><ul class="muted" style="font-size:13.5px">%s</ul>
           <p style="margin-top:12px"><b>Honest verdict.</b> <span class="muted">%s</span></p></div></div>""" % (
            inline(cs("wordmark"), style="max-width:100%;max-height:110px"),
            inline(cs("symbol_construction"), width=178, height=178),
            inline(cs("icon_dark"), width=120, height=120),
            "on" if chosen else "", "CHOSEN" if chosen else "EXPLORED", esc(x.font_note), esc(x.id), esc(x.title), esc(x.story), esc(x.hidden),
            "".join("<li>%s</li>" % esc(n) for n in x.notes), esc(x.critique)))
    o.append('<div class="panel"><div class="eyebrow">02 · Three concepts</div><h2>Three ideas, each built from real font outlines</h2>%s</div>' % "".join(rows))
    # chosen mark
    o.append("""<div class="panel"><div class="eyebrow">03 · The chosen mark</div><h2>%s · %s</h2><p style="font-size:17px;max-width:1100px;margin-bottom:22px">%s</p>
      <div style="display:grid;grid-template-columns:1fr 1fr;gap:16px">
       <div class="box" style="height:240px;background:#FAF9F6;padding:40px">%s</div>
       <div class="box" style="height:240px;background:#111;border-color:#111;padding:40px">%s</div>
       <div class="box" style="height:200px;padding:36px">%s</div>
       <div class="box" style="height:200px;background:#0007CB;border-color:#0007CB;padding:36px">%s</div></div>
      <div style="margin-top:16px" class="box"><div style="padding:16px;width:100%%">%s</div></div>
      <div style="display:grid;grid-template-columns:300px 1fr;gap:28px;margin-top:16px;align-items:start">
       <div class="box" style="padding:10px">%s</div>
       <div><h3>How it is built</h3><ul class="muted">%s</ul>
        <h3 style="margin-top:18px">Rules</h3><ul class="muted"><li>Never retype the name in a font: only the SVG files carry the custom letters.</li>
        <li>Ink on paper or paper on ink first. The accent colour is optional, never a gradient, never a shadow.</li>
        <li>Clear space: the height of the x-height on every side. Minimum wordmark height: 12 px on screen.</li>
        <li>The favicon uses its own cut, drawn for 16 px; never shrink the full symbol below 24 px.</li></ul></div></div></div>""" % (
        esc(c.id), esc(c.title), esc(c.story),
        inline(fsvg("wordmark_light"), style="max-width:100%;max-height:120px"),
        inline(fsvg("wordmark_dark"), style="max-width:100%;max-height:120px"),
        inline(fsvg("wordmark_mono_black"), style="max-width:100%;max-height:90px"),
        inline(fsvg("wordmark_mono_white"), style="max-width:100%;max-height:90px"),
        inline(fsvg("wordmark_construction"), style="width:100%;height:auto"),
        inline(fsvg("symbol_construction"), width=278, height=278),
        "".join("<li>%s</li>" % esc(n) for n in c.notes)))
    # icons + small sizes
    ic = "".join('<div style="text-align:center">%s<div class="mono muted" style="margin-top:8px">%s</div></div>' % (inline(fsvg("icon_%s" % k), width=150, height=150), k) for k in ("dark", "light", "accent"))
    px = "".join("""<div style="text-align:center"><div style="display:flex;gap:10px;align-items:flex-end;justify-content:center">
        <img src="%s" width="%d" height="%d"><img class="px" src="%s" width="%d" height="%d"></div><div class="mono muted" style="margin-top:6px">%d px · actual + 4x</div></div>""" % (
        rel("final/png/%s_favicon_%d.png" % (key, s)), s, s, rel("final/png/%s_favicon_%d.png" % (key, s)), s * 4, s * 4, s) for s in (16, 24, 32))
    o.append("""<div class="panel"><div class="eyebrow">04 · App icon and small sizes</div><h2>From 1024 px down to 16 px</h2>
      <div style="display:flex;gap:28px;align-items:flex-end;flex-wrap:wrap">%s<div style="width:1px;height:150px;background:#E5E2DA;margin:0 10px"></div>%s</div>
      <p class="muted" style="margin-top:18px">The small sizes are real pixels: the favicon SVGs rasterised at 16, 24 and 32 px, then shown actual size and magnified 4x without smoothing.</p>
      <img src="%s" style="margin-top:6px;border:1px solid #E5E2DA;border-radius:10px;width:720px"></div>""" % (ic, px, rel("final/%s_small_size_test.png" % key)))
    # mockups
    mk = lambda n: rel("mockups/%s_%s.png" % (key, n))
    o.append("""<div class="panel"><div class="eyebrow">05 · In use</div><h2>Where people will meet it</h2>
      <img class="shot" src="%s"><div style="height:16px"></div>
      <div style="display:grid;grid-template-columns:1fr 1fr;gap:16px"><img class="shot" src="%s"><img class="shot" src="%s"></div><div style="height:16px"></div>
      <div style="display:grid;grid-template-columns:1fr 1fr;gap:16px"><img class="shot" src="%s"><img class="shot" src="%s"></div>
      <p class="mono muted" style="margin-top:12px">Browser tab and address bar · sign-in · inbox · 'Sent with' footer · business card</p></div>""" % (
        mk("browser"), mk("signin"), mk("inbox"), mk("signature"), mk("card")))
    return '<section class="page" id="%s">%s</section>' % (key, "".join(o))


def comparison_page(base):
    keys = ["dernby", "traycom", "compact"]
    fsvg = lambda k, n: rd(os.path.join(ROOT, k, "final", "svg", "%s_%s.svg" % (k, n)))
    heads = "".join("""<div class="card" style="padding:26px"><div style="height:64px;display:flex;align-items:center">%s</div>
       <div style="display:flex;gap:14px;align-items:center;margin-top:18px">%s<div class="mono muted">%s<br>%s · %s</div></div></div>""" % (
        inline(fsvg(k, "wordmark_light"), style="max-height:56px;max-width:100%"), inline(fsvg(k, "icon_dark"), width=64, height=64),
        esc(NAMES[k]["domain"]), NAMES[k]["final"], esc(MODS[k] and [x for x in [f() for f in MODS[k].CONCEPTS] if x.id == NAMES[k]["final"]][0].title)) for k in keys)
    tot = [0, 0, 0]
    rows = []
    for crit, a, b, cc, note in SCORES:
        vals = [a, b, cc]
        for i, v in enumerate(vals):
            tot[i] += v
        m = max(vals)
        cells = "".join('<td class="%s"><span class="score">%d</span><div class="bar"><i style="width:%d%%"></i></div></td>' % ("best" if v == m else "", v, v * 10) for v in vals)
        rows.append("<tr><td><b>%s</b><div class=\"muted\" style=\"font-size:13px;margin-top:4px\">%s</div></td>%s</tr>" % (esc(crit), esc(note), cells))
    m = max(tot)
    rows.append('<tr><td><b>Total (out of 80)</b></td>%s</tr>' % "".join('<td class="%s"><span class="score" style="font-size:28px">%d</span></td>' % ("best" if t == m else "", t) for t in tot))
    risks = {
        "dernby": ["Search autocorrects it to Derby (the city, the horse race, the Apache database).", "'Dern' is dialect for 'darn'. It is mild, and most of the world will never notice.", "Must be spelled out at first ('D-E-R-N-B-Y'). Mistyped as derby.com, it goes to someone else's domain: a milder version of the Fllare problem.", "No existing company, product or place called Dernby was found (pre-screen only)."],
        "traycom": ["Reads telecom or hardware ('-com', plus caps). It works against 'calm, premium'.", "Tray.ai (formerly Tray.io) is a well-funded SaaS with 'tray' in its name.", "Existing Traycom companies: a radio-equipment Traycom (Mexico) and Traycom Global LLC (Florida).", "Both .com and .app are free, which is rare."],
        "compact": ["A dictionary word: weak trademark and pending COMPACT filings in software classes.", "Search is unwinnable (compact disc, compact car, UN Global Compact). Midnight's 'Compact' language exists.", "compact.com is taken, so mail and traffic will leak to the .com, the Fllare problem again.", "The strongest story (pact = trust) and the clearest spelling, but it cannot be owned."],
    }
    rk = "".join('<div class="card"><h3>%s</h3><ul class="muted" style="font-size:14px">%s</ul></div>' % (esc(NAMES[k]["display"]), "".join("<li>%s</li>" % esc(r) for r in risks[k])) for k in keys)
    return """<section class="page" id="comparison">
     <div class="panel ink" style="padding:48px 56px"><div class="eyebrow">Comparison · %s</div><h1>Three names, side by side</h1>
      <p class="muted" style="font-size:18px;max-width:900px">Each name has its strongest mark. The scores rate the name and the mark together. A score is a judgement, not a measurement, so every number comes with its reason.</p></div>
     <div class="panel"><div class="grid3">%s</div></div>
     <div class="panel"><div class="eyebrow">Scores · 1 to 10</div>
      <table><tr><th style="width:46%%">Criterion</th><th>Dernby</th><th>Traycom</th><th>Compact</th></tr>%s</table></div>
     <div class="panel"><div class="eyebrow">Risks</div><div class="grid3">%s</div></div>
     <div class="panel ink"><div class="eyebrow">Recommendation</div><h2 style="color:#FAF9F6">Dernby, with the Letterbox D</h2>
      <p style="font-size:17px;max-width:1080px">Dernby is the only candidate you can own outright: both dernby.com and dernby.app are free, there is no conflicting company or product, and the name has no meaning to fight. It sounds serious and settled, like a place that has always been there. It also carries the strongest mark of the three, a solid D with one letterbox slot, which works from a billboard down to a 16 px tab.</p>
      <p style="font-size:17px;max-width:1080px" class="muted">Its cost is spelling, and it is the same kind of failure as Fllare, only milder. Heard once, some people will type derby.com, which belongs to someone else. It is milder because the n in Dernby is spoken, not doubled or silent, so most people who hear it say the n and type it. Test this before committing. Spell the name out in onboarding and let the mark teach the D. Compact has the better story and the easiest spelling, but the .com is taken and the word cannot be protected or found in search. Traycom is clear and both domains are free, but it sounds like a telecom supplier, and Tray.ai sits in the same software space.</p>
      <p class="mono" style="color:#8C91FF;margin-top:14px">Before committing: a professional trademark clearance search (USPTO, EUIPO, WIPO) in classes 9, 38 and 42, and a spoken test with 10 people across 3 languages ("hear it, type it").</p></div>
    </section>""" % ("2 Dec 2026", heads, "".join(rows), rk)


def doc(body, base):
    return '<!doctype html><html><head><meta charset="utf-8"><title>Brand candidates · board</title><style>%s%s</style></head><body>%s</body></html>' % (
        fonts_css(0 if base == "" else 1), CSS, body)


def main():
    pages = {k: name_page(k, "") for k in NAMES}
    comp = comparison_page("")
    nav = '<div class="page" style="padding-bottom:0"><div class="panel"><div class="eyebrow">Board · 2 Dec 2026</div><h1>Brand marks for Dernby, Traycom and Compact</h1><p class="muted">One page per name: concepts, then the chosen mark, then mockups. The final page compares the three names. All marks are flat SVG paths built from Inter Tight and Newsreader outlines (SIL OFL).</p><p class="mono"><a href="#dernby">Dernby</a> · <a href="#traycom">Traycom</a> · <a href="#compact">Compact</a> · <a href="#comparison">Comparison</a></p></div></div>'
    full = doc(nav + "".join(pages[k] for k in NAMES) + comp, "")
    with open(os.path.join(ROOT, "BOARD.html"), "w") as fh:
        fh.write(full)
    # one html per page for the PNG exports
    pd = os.path.join(ROOT, "board_pages")
    os.makedirs(pd, exist_ok=True)
    jobs = []
    for k in NAMES:
        p = os.path.join(pd, "board_%s.html" % k)
        with open(p, "w") as fh:
            fh.write(doc(name_page(k, "../"), "../"))
        jobs.append({"src": p, "out": os.path.join(ROOT, "board_%s.png" % k), "w": 1440, "h": 900, "full": True, "scale": 1.5})
    p = os.path.join(pd, "board_comparison.html")
    with open(p, "w") as fh:
        fh.write(doc(comparison_page("../"), "../"))
    jobs.append({"src": p, "out": os.path.join(ROOT, "board_comparison.png"), "w": 1440, "h": 900, "full": True, "scale": 1.5})
    render(jobs)


if __name__ == "__main__":
    main()
