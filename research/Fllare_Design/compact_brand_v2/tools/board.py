"""Presentation board for Compact v2:
  01_research -> 02_strategy -> 03_concepts (00 baseline + 10 new) ->
  04_shortlist_A_dispatch -> 05_shortlist_B_accord -> 06_shortlist_C_chisel ->
  07_applications -> 08_recommendation -> 09_site_audit

Writes concepts/ (outlined SVG + PNG for all 11), board_pages/*.html,
board_01..09_*.png, and a unified BOARD.html.
"""
import os

import concepts as C11
from kit import *  # noqa
from marks import build_marks
from page import page, write as wfile

BP = os.path.join(ROOT, "board_pages")
CD = os.path.join(ROOT, "concepts")
VERMILION = "#C82808"

# Scored 1-5 on: idea, ownability, 16 px legibility, category fit, motion (out of 25)
SCORES = {
    0:  (4, 3, 5, 3, 4),  # 19/25 — Full stop (Baseline)
    1:  (4, 4, 4, 4, 4),  # 20/25 — Dialogue
    2:  (3, 3, 3, 4, 3),  # 16/25 — Thread
    3:  (5, 5, 5, 5, 4),  # 24/25 — Dispatch (Shortlist A · Recommended)
    4:  (3, 2, 4, 3, 3),  # 15/25 — Postmark
    5:  (4, 4, 3, 4, 4),  # 19/25 — Dovetail
    6:  (3, 3, 4, 4, 4),  # 18/25 — Quad
    7:  (5, 4, 4, 4, 5),  # 22/25 — Accord (Shortlist B)
    8:  (3, 3, 2, 4, 3),  # 15/25 — Folio
    9:  (4, 4, 5, 4, 4),  # 21/25 — Chisel (Shortlist C)
    10: (4, 4, 3, 3, 3),  # 17/25 — Bridge
}
SHORT = {3: "A · Recommended", 7: "B", 9: "C"}

LESSONS = [
    ("stripe_home", "Stripe", "Wordmark-first; disciplined colour does the rest."),
    ("linear_brand", "Linear", "Three assets (wordmark, symbol, chip), each with one job."),
    ("vercel_geist_brands", "Vercel", "Simplest closed shape wins at 16 px; logo redrawn with Geist."),
    ("notion_home", "Notion", "Lived on .so for years; strong secondary visual system."),
    ("figma_brand", "Figma", "Motion vocabulary comes from what the product actually does."),
    ("raycast_press", "Raycast", "App icon as a product object; one owned accent hex."),
    ("ramp_home", "Ramp", "Editorial scale + one high-conviction colour."),
    ("mercury_home", "Mercury", "Enterprise gravity through restraint and typography."),
    ("anthropic_home", "Anthropic", "One surgical typographic cut applied with discipline."),
    ("openai_brand", "OpenAI", "Wordmark-led; circular geometry redrawn for small sizes."),
    ("framer_home", "Framer", "Monochrome mark; brand blue reserved for interactive system."),
    ("supabase_brand_assets", "Supabase", "Symbol + wordmark locked with strict background rules."),
    ("resend_brand", "Resend", "Email peer: matched all letters to its R. Avoid that space."),
    ("cursor_brand", "Cursor", "Optical sizing and subtle corner fillets beat raw geometry."),
    ("perplexity_home", "Perplexity", "Dual-reading line geometry that tiles into pattern."),
    ("arc_home", "Arc", "Gradient-dependent novelty ages fast; flat endures."),
    ("compact_com", "compact.com", "Privately held since 1993: our #1 typo-mail risk to design around."),
    ("figma_home", "FedEx / Mastercard", "Hidden arrow in 1 colour (FedEx); earn symbol-only recognition."),
]


def score_bar(sc):
    names = ["idea", "ownable", "16 px", "category", "motion"]
    cells = "".join(
        '<div style="display:flex;justify-content:space-between;gap:8px"><span>%s</span><span>%s</span></div>' % (
            n,
            "".join('<i style="display:inline-block;width:9px;height:9px;margin-left:2px;border-radius:2px;background:%s"></i>' % (BLUE if i < v else "#E1DED7") for i in range(5)),
        )
        for n, v in zip(names, sc)
    )
    return '<div class="mono" style="font-size:11px;color:#55534E;display:grid;gap:3px;width:154px">%s<div style="border-top:1px solid #E4E1DA;padding-top:3px;display:flex;justify-content:space-between"><b>total</b><b>%d / 25</b></div></div>' % (cells, sum(sc))


def export_concepts(cs):
    jobs = []
    for c in cs:
        slug = c.title.lower().replace(" (baseline)", "").replace(" ", "_").replace(",", "").replace(".", "")
        base = os.path.join(CD, "%02d_%s" % (c.num, slug))
        wfile(base + "_wordmark.svg", word_svg(c, pad=0))
        wfile(base + "_symbol.svg", symbol_svg(c))
        wfile(base + "_symbol_construction.svg", symbol_svg(c, guides=True, bg=True))
        wfile(base + "_icon.svg", tile_svg(c.symbol, accent=BLUE_DARK))
        for n, w, h in (("_wordmark", 1600, 420), ("_symbol", 800, 800), ("_icon", 512, 512)):
            jobs.append(dict(src=base + n + ".svg", out=os.path.join(CD, "png", os.path.basename(base) + n + ".png"), w=w, h=h))
    render(jobs)


def p_research():
    th = "".join(
        '<div><img src="../research/%s.png" style="width:100%%;border:1px solid #E4E1DA;border-radius:8px;display:block">'
        '<div style="margin-top:6px;font-size:12.5px"><b>%s</b> <span class="muted">%s</span></div></div>' % (f, n, l)
        for f, n, l in LESSONS
    )
    pr = [
        ("Communication, never cyber", "Round 1's Keyhold read as a password manager. Compact is daily communication: mail, calendar, people and files."),
        ("Meaning survives one colour", "FedEx's arrow is pure negative space: it works embossed, in black, at any scale, without explanation."),
        ("Dedicated <=32 px optical cut", "Never merely scale down. Open counters and seams specifically for 16 px browser tabs."),
        ("Optical over geometric", "Vertical stems look heavier than horizontal beams of equal width; publish the optical corrections."),
        ("Alter one or two glyphs", "Anthropic's slash, OpenAI's O: surgical restraint beats over-styling every letter."),
        ("No keyhole silhouettes", "A circular counter stepping into a narrow slot always triggers a 1Password keyhole read. Forbidden."),
        ("Symbol as motion + motif", "One geometric move drives `BRAND.motion`, section markers and duotone halftone set-pieces."),
        ("Own one ink-blue value", "Signature Blue #0007CB (10.5:1 on paper; #8C91FF on dark) stands apart from Stripe and Linear."),
        ("Flat by conviction", "Zero drop shadows, glows or CSS gradients. Depth comes from line, scale and two-ink halftone."),
        ("Distinctive figurative mark", "Because 'COMPACT' is crowded on trademark registers and compact.com is held, the symbol carries primary legal distinctiveness."),
    ]
    p = "".join('<div class="card stone" style="padding:15px"><div class="mono" style="color:%s">%02d</div><h3 style="margin-top:4px;font-size:16px">%s</h3><p class="muted" style="font-size:13px">%s</p></div>' % (BLUE, i + 1, a, b) for i, (a, b) in enumerate(pr))
    return """<div class="sheet">
<div class="eyebrow"><b>Compact v2 · Brand Identity &amp; Site System</b> &nbsp; 5 December 2026 &middot; runcompact.com</div>
<h1 style="font-size:60px">Own your company's communication.</h1>
<p style="font-size:18.5px;max-width:1080px">Round 2 identity exploration and marketing-site visual audit for <b>Compact</b> (runcompact.com). Rebuilt from the founder's hard rules: zero security/key cliches, real OFL font outlines (<span class="mono">fontTools + skia-pathops</span>), published 24-module construction grids, flat geometry, and category-defining ambition.</p>
<hr><div class="eyebrow"><b>01</b> &nbsp; research foundation</div><h2>Nineteen benchmarks studied (`RESEARCH.md`)</h2>
<div class="grid" style="grid-template-columns:repeat(6,1fr);margin-top:18px">%s</div>
<h2 style="margin-top:36px">Ten governing lessons for Round 2</h2>
<div class="grid" style="grid-template-columns:repeat(5,1fr);margin-top:14px">%s</div>
</div>""" % (th, p)


def p_strategy():
    sw = [
        ("Paper", PAPER, INK, "#FAF9F6 · primary ground · 17.9:1 with Ink"),
        ("Ink", INK, PAPER, "#111111 · primary type, wordmark & monochrome mark"),
        ("Signature Blue (Locked #1)", BLUE, "#FFFFFF", "#0007CB · 10.5:1 on Paper · wet-ink contract blue"),
        ("Signature Blue, Dark", BLUE_DARK, INK, "#8C91FF · 6.8:1 on Ink (replaces #0007CB on dark)"),
        ("Challenger: Sealing Wax", VERMILION, "#FFFFFF", "#C82808 · 6.1:1 on Paper · tested & compared below"),
    ]
    sws = "".join('<div style="background:%s;color:%s;border:1px solid #E4E1DA;border-radius:12px;height:148px;padding:16px;display:flex;flex-direction:column;justify-content:space-between"><b>%s</b><span class="mono" style="font-size:11px">%s</span></div>' % (b, t, n, d) for n, b, t, d in sw)
    terr = [
        ("A · Conversation", "Two parties meeting, statement and reply, quoted email threads (`01 Dialogue`, `02 Thread`)."),
        ("B · Delivery", "Messages arriving and dispatched, outbound vectors in negative space (`03 Dispatch`, `04 Postmark`)."),
        ("C · Density &amp; fit", "Four tools fitting together with zero wasted space (`05 Dovetail`, `06 Quad`)."),
        ("D · Agreement (pact)", "Latin *compactum*: two equal counterparts locking on one seam (`07 Accord`, `08 Folio`)."),
        ("E · Bold typography", "Wordmark-led restraint with one surgical cut (`09 Chisel`, `10 Bridge` vs `00 Full stop`)."),
    ]
    tc = "".join('<div class="card"><div class="mono" style="color:%s;margin-bottom:4px">TERRITORY</div><h3 style="font-size:17px">%s</h3><p class="muted" style="font-size:13.5px">%s</p></div>' % (BLUE, a, b) for a, b in terr)
    return """<div class="sheet">
<div class="eyebrow"><b>02</b> &nbsp; strategy, territories &amp; colour argument</div><h2>From "security key" to communication &amp; pact</h2>
<p style="max-width:1100px">Round 1's <i>Keyhold</i> translated ownership into a literal key—pushing Compact into 1Password/cyber territory. Round 2 anchors the mark in what companies actually do all day inside Compact: <b>correspond, send, agree and ship work together</b>.</p>
<div class="card inkbg" style="margin-top:18px;padding:34px 40px">
 <div class="eyebrow" style="color:#8C91FF">the brand idea in one sentence</div>
 <div style="font-size:34px;line-height:1.18;letter-spacing:-.025em;font-weight:560;margin-top:10px;max-width:1320px">Compact brings a company's communication under its own roof—two sides meeting in agreement, every part fitting together with nothing wasted.</div>
</div>
<h2 style="margin-top:32px">Five exploration territories (10 new concepts + Round 1 baseline)</h2>
<div class="grid" style="grid-template-columns:repeat(5,1fr);margin-top:12px">%s</div>
<h2 style="margin-top:32px">Colour argument: why Signature Blue (#0007CB) beats Sealing Wax (#C82808)</h2>
<p style="max-width:1180px">We tested an editorial challenger—<b>Sealing Wax Vermilion (#C82808)</b>, evoking red wax on a signed charter—against <b>Signature Blue (#0007CB)</b>. While Vermilion looks striking on posters, inside a daily mail and admin workspace a red-orange brand colour collides directly with bounce errors, destructive actions, SLA warnings and unread badges. <b>Signature Blue (#0007CB)</b> carries the exact story of wet blue ink on an original signed agreement, hits <b>10.5:1 AAA contrast</b> on Paper, and sits unmistakably deeper than Stripe (#635BFF), Linear (#5E6AD2) and Google (#1A73E8).</p>
<div class="grid" style="grid-template-columns:repeat(5,1fr);margin-top:14px">%s</div>
<h2 style="margin-top:32px">Domain &amp; trademark guardrails</h2>
<p style="max-width:1220px"><b>1. Active .com domain (<span class="mono">runcompact.com</span>)</b> paired with defensive domains (<span class="mono">getcompact.com</span>, <span class="mono">compactmail.com</span>, <span class="mono">compact.app</span>) to hedge <span class="mono">@compact.com</span> mistyped mail and remove country-code TLD risk. &nbsp; <b>2. Pair with descriptors</b> ("Compact Workspace", "Compact Mail") on first/legal mention. &nbsp; <b>3. Zero adjective use:</b> never use the word as a lowercase adjective in our own UI or marketing copy.</p>
</div>""" % (tc, sws)


def p_concepts(cs):
    cards = []
    for c in cs:
        sc = SCORES[c.num]
        if c.num == 0:
            tag = '<span class="tag" style="background:#EEECE6;border-color:#CFCBC2">baseline · 19/25</span>'
        elif c.num in SHORT:
            tag = '<span class="tag on">shortlist %s</span>' % SHORT[c.num]
        else:
            tag = '<span class="tag">explored</span>'
        mono_items = getattr(c, "symbol_mono", None) or [(p, "ink") for p, _ in c.symbol]
        fav_items = c.favicon or mono_items
        cards.append("""<div class="card" style="padding:20px"><div class="row" style="justify-content:space-between"><div class="eyebrow"><b>%02d</b> &nbsp; %s</div>%s</div>
<h3 style="font-size:22px;margin:6px 0 12px">%s</h3>
<div style="display:grid;grid-template-columns:1fr 154px;gap:14px;align-items:center"><div style="height:76px;display:flex;align-items:center">%s</div>%s</div>
<div class="row" style="margin:12px 0;gap:12px">%s%s%s<div style="border:1px solid #E4E1DA;border-radius:6px;padding:8px;display:flex;gap:8px;align-items:center">%s%s</div></div>
<p style="font-size:13.5px">%s</p><p style="font-size:13.5px;margin-top:6px"><b>Hidden meaning.</b> %s</p>
<ul style="font-size:12.5px;margin-top:6px">%s</ul><p class="muted" style="font-size:13px;margin-top:6px"><b>Verdict.</b> %s</p>
<div class="cap">%s</div></div>""" % (
            c.num, c.territory, tag, c.title,
            inline(word_svg(c, pad=0), style="max-height:64px;max-width:100%"), score_bar(sc),
            inline(symbol_svg(c, guides=True, bg=True), width=138, height=138),
            inline(symbol_svg(c, items=mono_items), width=138, height=138),
            inline(tile_svg(c.symbol, accent=BLUE_DARK), width=92, height=92),
            inline(symbol_svg(c, items=fav_items), width=24, height=24),
            inline(symbol_svg(c, items=fav_items), width=16, height=16),
            c.story, c.hidden, "".join("<li>%s</li>" % n for n in c.notes), c.critique, c.font_note))
    return """<div class="sheet">
<div class="eyebrow"><b>03</b> &nbsp; exploration</div><h2>Baseline (`00 Full stop`) + ten new concepts</h2>
<p class="muted" style="max-width:1180px">Every concept pairs a 24-module symbol with a custom wordmark boolean-cut from real OFL font outlines. Scored 1–5 on idea, ownability, 16 px legibility, category fit and motion. Three marks beat the 19/25 Round 1 baseline: <b>03 Dispatch (24/25)</b>, <b>07 Accord (22/25)</b> and <b>09 Chisel (21/25)</b>.</p>
<div class="grid" style="grid-template-columns:1fr 1fr;margin-top:18px">%s</div></div>""" % "".join(cards)


def p_shortlist(m, story, why):
    d = "../shortlist/%s_%s/sheets/" % (m.letter, m.key)
    imgs = lambda n: '<img src="%s%s.png" style="width:100%%;display:block;border:1px solid #E4E1DA;border-radius:12px;margin-top:14px">' % (d, n)
    lk = "../shortlist/%s_%s/svg/lockup_horizontal_%s.svg" % (m.letter, m.key, "light" if m.mono_primary else "colour_light")
    return """<div class="sheet">
<div class="eyebrow"><b>04 &middot; %s</b> &nbsp; developed finalist</div><h2>%s &middot; %s</h2>
<div class="grid" style="grid-template-columns:1.1fr 1fr;align-items:center;margin-top:10px">
 <div><p style="font-size:17px">%s</p><p class="muted" style="margin-top:10px">%s</p></div>
 <div class="card" style="padding:30px"><img src="%s" style="width:100%%"></div>
</div>
%s%s%s%s%s%s</div>""" % (
        m.letter, m.letter, m.name, story, why, lk,
        imgs("construction"), imgs("lockups"), imgs("small_sizes"), imgs("app_icons"), imgs("colour"), imgs("motion"))


def p_apps():
    full = ["hero", "product", "signin", "tabs", "signature", "card", "deck", "social", "billboard"]
    im = "".join('<img src="../applications/dispatch_%s.png" style="width:100%%;display:block;border:1px solid #E4E1DA;border-radius:12px;margin-top:14px">' % n for n in full)
    q = "".join('<img src="../applications/%s_quick.png" style="width:100%%;display:block;border:1px solid #E4E1DA;border-radius:12px;margin-top:14px">' % n for n in ("dispatch", "accord", "chisel"))
    return """<div class="sheet">
<div class="eyebrow"><b>05</b> &nbsp; real-world applications</div><h2>In use: A &middot; Dispatch across all 9 touchpoints</h2>
<p class="muted" style="max-width:1180px">Flat, honest mockups with zero fake links or metrics: runcompact.com duotone-halftone hero, running product top-left lockup, sign-in, 16 px browser tabs, "Sent with Compact" email footer, 85x55 mm business card, 16:9 investor deck cover, X/LinkedIn profile, and 48-sheet billboard.</p>
%s<h2 style="margin-top:40px">All three finalists side by side</h2><p class="muted">Identical context test (hero, 16 px tabs, circular avatars, iOS dock) for Dispatch, Accord and Chisel.</p>%s</div>""" % (im, q)


def p_reco():
    rows = [
        ("Core idea &amp; hidden meaning", "<b>FedEx-style forward arrow (`->`) in negative space; C + arrow = solid 20x20 block</b>", "Two equal counterparts meet on a 20-deg pact seam", "62-deg calligraphic slash illuminating 'ct' ('pact')", "Cut wall piece drops to become the period (`c + . = o`)"),
        ("Survives in 1 colour?", "<b>Yes — 100% negative space, single unbroken contour</b>", "Yes — 20-deg negative-space seam", "Symbol becomes plain C; wordmark relies on blue facet", "Yes, as `C.`"),
        ("16 px browser tab", "<b>5 / 5 — single contour, 5.9-mod open mouth</b>", "4 / 5 — widened 1.7-mod seam stays clear", "5 / 5 — unbroken 1-piece C", "5 / 5 — crisp C + square"),
        ("Category &amp; ownability", "<b>5 / 5 — directly says communication, dispatch &amp; fit; zero security cliches</b>", "4 / 5 — strong 'agreement' story, more abstract", "4 / 5 — Stripe/Anthropic-tier restraint", "3 / 5 — `name.` period is overused in tech"),
        ("OS app-icon masks", "<b>Tile IS the C; arrow breaches any mask edge</b>", "Two-part emblem on tile", "Emblem on tile", "C. on tile"),
        ("Product motion (`BRAND.motion`)", "<b>'Send through': blue shoots forward along the arrow</b>", "'Counterpart lock': halves slide together on 20 deg", "'Sign off': blue facet strikes down 62 deg", "'Sign off': square drops"),
        ("Total score", "<b>24 / 25 (Recommended #1)</b>", "22 / 25", "21 / 25", "19 / 25 (Baseline)"),
    ]
    tr = "".join("<tr style='border-bottom:1px solid #E8E5DD'><td class='mono' style='color:#6B6862;padding:11px 10px'>%s</td><td style='padding:11px 10px;background:#F5F6FF'>%s</td><td style='padding:11px 10px'>%s</td><td style='padding:11px 10px'>%s</td><td style='padding:11px 10px;color:#6B6862'>%s</td></tr>" % r for r in rows)
    return """<div class="sheet">
<div class="eyebrow"><b>06</b> &nbsp; recommendation &amp; pre-lock gates</div><h2>Recommend A &middot; Dispatch</h2>
<div class="grid" style="grid-template-columns:1.15fr 1fr;align-items:center;margin-top:16px">
 <div class="card" style="padding:44px"><img src="../shortlist/A_dispatch/svg/lockup_horizontal_light.svg" style="width:100%%"></div>
 <div class="card stone" style="display:flex;justify-content:center;align-items:center;gap:36px;height:100%%;padding:28px">
  <img src="../shortlist/A_dispatch/png/icon_ios_blue_512.png" style="width:184px;border-radius:22.4%%">
  <img src="../shortlist/A_dispatch/svg/symbol_light.svg" style="width:164px">
 </div>
</div>
<p style="font-size:17px;margin-top:22px;max-width:1320px"><b>Dispatch</b> solves every constraint of the brief in one single contour. At 0.1 seconds it is an unmistakable, architectural <b>C</b>; at 0.5 seconds its counter and 23.8-degree converging jaws snap into a <b>forward dispatch arrow (`->`)</b>—putting Compact in the lineage of the FedEx arrow without a single security key, lock or envelope flap. Put the Signature Blue arrow back into the C and the 20x20 block is whole again, with nothing wasted. It is immune to OS icon masks, indestructible at 16 px, and gives both the product (`BRAND.motion`) and `runcompact.com` (halftone horizon + directional markers) a native visual signature.</p>
<table style="width:100%%;margin-top:22px;border-collapse:collapse;font-size:13.5px">
 <tr style="border-bottom:2px solid #111;text-align:left"><th style="padding:10px">Criterion</th><th style="padding:10px;background:#F5F6FF">A &middot; Dispatch (Rec.)</th><th style="padding:10px">B &middot; Accord</th><th style="padding:10px">C &middot; Chisel</th><th style="padding:10px;color:#6B6862">00 &middot; Full stop</th></tr>
 %s
</table>
<div class="grid" style="grid-template-columns:1fr 1fr;margin-top:26px;gap:18px">
 <div class="card">
  <div class="mono" style="color:%s;margin-bottom:6px">REQUIRED GATE 1 &middot; 5-SECOND RECOGNITION TEST</div>
  <h3>Protocol before final lock</h3>
  <p style="font-size:13.5px;margin-top:6px">Show the monochrome symbol on Paper at 64 px and 16 px to 10–15 target buyers for <b>5.0 seconds</b>, hide it, and ask two unprompted questions:</p>
  <ul style="font-size:13px;margin-top:8px">
   <li><b>Q1:</b> "What letter did you see?" &rarr; <b>Pass target: &ge; 90%% answer "C" immediately.</b></li>
   <li><b>Q2:</b> "What action or object did it suggest?" &rarr; <b>Pass target: forward / send / arrow / dispatch; 0%% lock, key or shield.</b></li>
   <li>Also verify alongside Gmail, Fastmail, Superhuman, Proton, Resend and Linear icons in a crowded browser tab strip.</li>
  </ul>
 </div>
 <div class="card">
  <div class="mono" style="color:%s;margin-bottom:6px">REQUIRED GATE 2 &middot; TRADEMARK &amp; DOMAIN CLEARANCE</div>
  <h3>Legal clearance required before public launch</h3>
  <ul style="font-size:13px;margin-top:6px">
   <li><b>Domain:</b> Active on <span class="mono">runcompact.com</span> (<span class="mono">app.runcompact.com</span>); add defensive domains (<span class="mono">getcompact.com</span>, <span class="mono">compactmail.com</span>, <span class="mono">compact.app</span>) as available.</li>
   <li><b>Trademark search &amp; filing:</b> Commission formal counsel clearance across <b>USPTO, EUIPO and WIPO (Madrid)</b> in <b>Nice Classes 9</b> (workspace client software), <b>38</b> (electronic mail &amp; messaging transmission) and <b>42</b> (SaaS workspace, custom-domain hosting &amp; AI support assistant).</li>
   <li><b>Figurative search:</b> Include Vienna Classification search (24.15 arrows + 27.05 letter C) so the figurative symbol carries primary registrability alongside "Compact Workspace".</li>
  </ul>
 </div>
</div>
</div>""" % (tr, BLUE, BLUE)


def p_site_audit():
    bugs = [
        ("Hardcoded Dernby leftovers in `/brand`", "`src/pages/brand.astro` still renders `&lt;h1&gt;A front door, with a letterbox.&lt;/h1&gt;`, `&lt;Letterbox /&gt;`, and claims the wordmark is set in Inter Tight."),
        ("Off-brief tone regression in `/manifesto`", "Section 06 is titled 'Calm is a design decision' ('quiet, fast and exact')—directly contradicting the founder's rule against reading as a 'calm little email app'."),
        ("Variant A pill wallpaper fights the H1", "On dark heroes (`Home`, `Manifesto`, `Developers`), repeating horizontal letterbox slots read like highway lane dashes behind display type."),
        ("Variant B halftone is mis-proportioned", "`Halftone.astro` climbs only 576 px up a ~1,600 px hero, leaving the first 1440x900 viewport a flat blue wall with no dot-ramp horizon or anchored symbol."),
        ("18 sub-pages look stamped from one JSON mould", "`ContentPage.astro` repeats the exact 7-band skeleton on every Product, Solution and Security sub-page, floating white screenshots naked on white `#FAF9F6` paper."),
        ("Prose walls on `/security` &amp; `/developers`", "21 consecutive checkmark text cells on `/security` and plain README tables on `/developers` lack schematics, RFC spec chips and visual pacing."),
    ]
    moves = [
        ("Single-source mark swap (`brand.ts`)", "Drop the approved v2 paths into `apps/site/src/brand.ts`, `apps/web/src/brand/brand.ts` (`BRAND.motion`) and `fllare-admin` `Logo.tsx`; regenerate all OG cards, favicons and manifest."),
        ("True `@kail_designs` duotone halftone hero", "Orthogonal 2-ink dot-radius ramp on Home hero &amp; Closing band anchored by the cropped Compact symbol at bottom-right; upper-left 68% stays clean for 124 px display type."),
        ("Architectural page rails &amp; matted UI stages", "Full-height `#DEDBD6` container column hairlines (Warp/Dub/Browserbase) + recessed `#F1EEE9` / `#18181A` stages with `[ FIG. 01 ]` captions and protocol spec strips under every UI shot."),
        ("Three bespoke sub-page choreographies", "Split `ContentPage.astro` into distinct `product`, `solution` and `security` layouts + add a Zero-Downtime MX Cutover schematic on `/switch` and an Encryption Path diagram on `/security`."),
    ]
    bc = "".join('<div class="card" style="border-left:3px solid %s"><h3 style="font-size:16px">%s</h3><p class="muted" style="font-size:13px;margin-top:4px">%s</p></div>' % (VERMILION, a, b) for a, b in bugs)
    mc = "".join('<div class="card stone" style="border-left:3px solid %s"><h3 style="font-size:16px">%s</h3><p class="muted" style="font-size:13px;margin-top:4px">%s</p></div>' % (BLUE, a, b) for a, b in moves)
    return """<div class="sheet">
<div class="eyebrow"><b>07</b> &nbsp; marketing site visual audit (`Fllare_Design/landing/SITE_AUDIT.md`)</div>
<h2>Honest audit of the 109-page site &amp; Gate 4 rollout plan</h2>
<p style="max-width:1200px">Audited every page archetype in <span class="mono">compact-release/apps/site</span> against Linear, Vercel, Raycast, Cursor, Resend, Supabase, Clerk, PostHog, Ramp, Mercury, Anthropic, Attio, Granola and Warp. The content architecture and honesty are category-grade; below is what still looks template-like and how we fix it immediately once you pick the winning mark.</p>
<h3 style="margin-top:24px">Six template &amp; regression issues caught in audit</h3>
<div class="grid" style="grid-template-columns:1fr 1fr;margin-top:10px">%s</div>
<h3 style="margin-top:28px">Four structural upgrades ready for Gate 4 (Hero &amp; Flagship Screens first)</h3>
<div class="grid" style="grid-template-columns:1fr 1fr;margin-top:10px">%s</div>
<div class="card inkbg" style="margin-top:22px;padding:24px 30px;display:flex;justify-content:space-between;align-items:center">
 <div><div class="mono" style="color:#8C91FF">NEXT APPROVAL GATE</div><div style="font-size:20px;font-weight:560;margin-top:4px">Pick A (Dispatch), B (Accord) or C (Chisel) &rarr; we prototype Home, Mega-menu, `/product/mail`, `/security` and `/switch` at 1440 &amp; 390 (light &amp; dark) before 109-page rollout.</div></div>
</div>
</div>""" % (bc, mc)


STORIES = {
    "dispatch": (
        "The C is a 20x20 continuous-corner block; the negative space carved through its counter and converging 23.8-degree jaws is an outbound forward arrow (`->`). Put the Signature Blue arrow back and the block is whole again, with nothing wasted.",
        "Why Recommended #1 (24/25): Genuine FedEx-grade negative-space discovery directly about sending and correspondence, zero security/key cliches, mask-proof as an OS app icon, and crystal clear at 16 px.",
    ),
    "accord": (
        "Two equal architectural counterparts—upper cantilever and lower jaw—meet across a 20-degree pact seam on the spine, mirrored by parallel 20-degree chiseled terminals on the open mouth.",
        "Why Shortlisted B (22/25): Purest geometric translation of 'com-pact' (two equals in agreement), timeless institutional authority, and effortless 1-axis docking motion.",
    ),
    "chisel": (
        "Inspired by Anthropic and Stripe: a bold geometric C and custom Hanken Grotesk wordmark united by a single 62-degree calligraphic slash that illuminates 'ct' ('pact') in Signature Blue.",
        "Why Shortlisted C (21/25): Directly outclasses Round 1's 'Full stop' (`compact.`)—delivering 5/5 16 px durability and typographic swagger without borrowing a cliché trailing period.",
    ),
}


def build():
    cs = C11.all_concepts()
    export_concepts(cs)
    ms = build_marks()
    pages = [
        ("01_research", p_research()),
        ("02_strategy", p_strategy()),
        ("03_concepts", p_concepts(cs)),
    ]
    for i, m in enumerate(ms):
        st, why = STORIES[m.key]
        pages.append(("%02d_shortlist_%s_%s" % (4 + i, m.letter, m.key), p_shortlist(m, st, why)))
    pages += [
        ("07_applications", p_apps()),
        ("08_recommendation", p_reco()),
        ("09_site_audit", p_site_audit()),
    ]
    jobs = []
    for name, body in pages:
        p = os.path.join(BP, name + ".html")
        wfile(p, page(body, title="Compact v2 · " + name))
        jobs.append(dict(src=p, out=os.path.join(ROOT, "board_%s.png" % name), w=1600, h=900, full=True))

    nav = " &middot; ".join('<a href="#%s" style="color:#111;text-decoration:none">%s</a>' % (n, n.replace("_", " ")) for n, _ in pages)
    allb = "".join('<section id="%s">%s</section><hr style="margin:0">' % (n, b) for n, b in pages)
    allb = allb.replace('src="../', 'src="')
    wfile(
        os.path.join(ROOT, "BOARD.html"),
        page('<div class="sheet mono" style="padding-bottom:0;font-size:12px">%s</div>%s' % (nav, allb), title="Compact v2 — Brand Mark & Site Audit Board")
        .replace("url('file://%s/assets/fonts" % ROOT, "url('assets/fonts"),
    )
    render(jobs)
    print("Built all 9 board pages + BOARD.html.")


if __name__ == "__main__":
    build()
