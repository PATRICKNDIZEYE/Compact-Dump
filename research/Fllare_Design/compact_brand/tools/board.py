"""Presentation board: research -> strategy -> 10 concepts -> 3 developed -> applications -> recommendation.

Writes concepts/ (SVG + PNG for all ten), board_pages/*.html, board_0N_*.png and BOARD.html.
"""
import os

from kit import *  # noqa
import concepts as C10
from marks import build_marks
from page import page, write as wfile, CSS

BP = os.path.join(ROOT, "board_pages")
CD = os.path.join(ROOT, "concepts")

SCORES = {  # idea, ownable, 16 px, category fit, motion  (1-5)
    1: (5, 4, 4, 5, 5), 2: (4, 3, 3, 3, 4), 3: (2, 1, 3, 4, 3), 4: (3, 1, 3, 3, 3), 5: (2, 2, 4, 2, 5),
    6: (3, 2, 2, 4, 3), 7: (4, 3, 5, 3, 4), 8: (4, 3, 3, 4, 3), 9: (3, 3, 3, 2, 4), 10: (3, 4, 1, 2, 2)}
SHORT = {1: "A", 7: "B", 8: "C"}

LESSONS = [
    ("stripe_home", "Stripe", "Wordmark-first; disciplined colour does the rest."),
    ("linear_brand", "Linear", "Three assets, each with a stated job."),
    ("vercel_geist_brands", "Vercel", "Simplest closed shape wins at 16 px; logo redrawn with its typeface."),
    ("notion_home", "Notion", "A modest symbol carried by a strong secondary language."),
    ("figma_brand", "Figma", "Motion vocabulary taken from what the product does."),
    ("raycast_press", "Raycast", "The icon is a product metaphor (a keycap); one owned red."),
    ("ramp_home", "Ramp", "One highlight colour plus scale did more than the mark."),
    ("mercury_home", "Mercury", "Premium from restraint, type and photography."),
    ("anthropic_home", "Anthropic", "One altered glyph, applied everywhere, is enough."),
    ("openai_brand", "OpenAI", "Explicit hierarchy rules; geometry redrawn for scale."),
    ("framer_home", "Framer", "Symbol as a product action (the pointer/frame)."),
    ("supabase_brand_assets", "Supabase", "One owned green and a single-idea symbol."),
    ("resend_brand", "Resend", "Email peer: letters matched to its symbol. Avoid that territory."),
    ("cursor_brand", "Cursor", "Optical sizing; the mark built into its typeface."),
    ("perplexity_home", "Perplexity", "Geometric construction that holds at icon size."),
    ("arc_home", "Arc", "Brands built on novelty and gradients die with the product."),
    ("compact_com", "compact.com", "Held privately since 1993. Our name's nearest risk."),
    ("figma_home", "Figma", "System over logo: 'languages, not systems'."),
]


def score_bar(sc):
    names = ["idea", "ownable", "16 px", "category", "motion"]
    cells = "".join('<div style="display:flex;justify-content:space-between;gap:8px"><span>%s</span><span>%s</span></div>' % (n, "".join(
        '<i style="display:inline-block;width:9px;height:9px;margin-left:2px;border-radius:2px;background:%s"></i>' % (BLUE if i < v else "#E1DED7") for i in range(5)))
        for n, v in zip(names, sc))
    return '<div class="mono" style="font-size:11px;color:#55534E;display:grid;gap:3px;width:150px">%s<div style="border-top:1px solid #E4E1DA;padding-top:3px;display:flex;justify-content:space-between"><b>total</b><b>%d / 25</b></div></div>' % (cells, sum(sc))


def export_concepts(cs):
    jobs = []
    for c in cs:
        base = os.path.join(CD, "%02d_%s" % (c.num, c.title.lower().replace(" ", "_").replace(",", "").replace(".", "")))
        wfile(base + "_wordmark.svg", word_svg(c, pad=0))
        wfile(base + "_symbol.svg", symbol_svg(c))
        wfile(base + "_symbol_construction.svg", symbol_svg(c, guides=True, bg=True))
        wfile(base + "_icon.svg", tile_svg(c.symbol, accent=BLUE_DARK))
        for n, w, h in (("_wordmark", 1600, 420), ("_symbol", 800, 800), ("_icon", 512, 512)):
            jobs.append(dict(src=base + n + ".svg", out=os.path.join(CD, "png", os.path.basename(base) + n + ".png"), w=w, h=h))
    render(jobs)


# ------------------------------------------------------------------ pages
def p_research():
    th = "".join('<div><img src="../research/%s.png" style="width:100%%;border:1px solid #E4E1DA;border-radius:8px;display:block"><div style="margin-top:6px;font-size:13px"><b>%s</b> <span class="muted">%s</span></div></div>' % (f, n, l)
                 for f, n, l in LESSONS)
    pr = [("One idea, one sentence", "Every strong case reduces to one line: belong anywhere, connection, the slash is code."),
          ("Meaning survives one colour", "FedEx's arrow is negative space: it works embossed, in black, at any size."),
          ("Hold at 16 px", "Draw the favicon by hand. Vercel's triangle and Cursor's optical sizing."),
          ("Optical before geometric", "Publish the corrections; build the mark from the type."),
          ("Customise one or two letters", "Anthropic's slash, Mastercard's lowercase, OpenAI's O."),
          ("Write the hierarchy down", "Wordmark, symbol, chip icon, each with one job (Linear, OpenAI)."),
          ("The symbol is a motion primitive", "Its own move opens the app, sends mail, loads content (Figma)."),
          ("Own one colour value", "Raycast #FF6363, Supabase #3ECF8E. Test it on light, dark and mid-tone."),
          ("System over logo", "Notion's illustration, Vercel's Geist, Ramp's scale and highlight."),
          ("Pressure-test lookalikes", "The Bélo backlash was avoidable. Check rotations, crops and the category.")]
    p = "".join('<div class="card stone" style="padding:16px"><div class="mono" style="color:%s">%02d</div><h3 style="margin-top:4px">%s</h3><p class="muted" style="font-size:13.5px">%s</p></div>' % (BLUE, i + 1, a, b) for i, (a, b) in enumerate(pr))
    return """<div class="sheet">
<div class="eyebrow"><b>Compact · brandmark</b> &nbsp; 3 December 2026 · compact.so</div>
<h1 style="font-size:64px">Compact brandmark</h1>
<p style="font-size:19px">Research, strategy, ten concepts, three developed systems, applications and a recommendation. Every mark is built from real font outlines or on a 24-module grid by the scripts in <span class="mono">tools/</span>.</p>
<hr><div class="eyebrow"><b>01</b> &nbsp; research</div><h2>What makes the marks we stand next to ownable</h2>
<p class="muted">Nineteen brands studied, sources and the full notes in RESEARCH.md. Screens captured 3 December 2026.</p>
<div class="grid" style="grid-template-columns:repeat(6,1fr);margin-top:20px">%s</div>
<h2 style="margin-top:40px">Ten principles we took from it</h2>
<div class="grid" style="grid-template-columns:repeat(5,1fr);margin-top:14px">%s</div>
</div>""" % (th, p)


def p_strategy():
    sw = [("Paper", PAPER, "#111", "background · 17.9:1 with ink"), ("Ink", INK, "#FAF9F6", "type and the mark"),
          ("Signature Blue", BLUE, "#fff", "#0007CB · 10.5:1 on paper · 11.1:1 white on it"), ("Signature Blue, dark", BLUE_DARK, "#111", "#8C91FF · 6.8:1 on ink (use instead of #0007CB on dark: 1.7:1)")]
    sws = "".join('<div style="background:%s;color:%s;border:1px solid #E4E1DA;border-radius:12px;height:150px;padding:16px;display:flex;flex-direction:column;justify-content:space-between"><b>%s</b><span class="mono" style="font-size:11px">%s</span></div>' % (b, t, n, d) for n, b, t, d in sw)
    pr = [("Hidden in plain sight", "The idea lives in negative space or inside a letter, never next to it, and it survives in one colour."),
          ("Built, not drawn", "Every shape sits on the 24-module grid or comes from real font outlines. The numbers are published."),
          ("Nothing wasted", "Every part does a job. If a piece can be removed, it is. That is what compact means."),
          ("Two parts that fit", "The pact: forms that complete each other exactly. C + key = block, c + . = o, c holds o."),
          ("Small first", "It must hold at 16 px, with its own cut. Big is easy."),
          ("Flat, ink and paper, one blue", "No gradients, glows or shadows. Signature Blue is the only colour, used for the moment of agreement.")]
    p = "".join('<div class="card" style="padding:18px"><div class="mono" style="color:%s">P%d</div><h3 style="margin-top:4px">%s</h3><p class="muted" style="font-size:14px">%s</p></div>' % (BLUE, i + 1, a, b) for i, (a, b) in enumerate(pr))
    return """<div class="sheet">
<div class="eyebrow"><b>02</b> &nbsp; strategy</div><h2>What "Compact" means, and can mean</h2>
<div class="grid" style="grid-template-columns:repeat(3,1fr);margin-top:16px">
<div class="card"><h3>com + pact</h3><p class="muted" style="font-size:14px">Latin <i>compactum</i>, "agreed together". A compact is an agreement between parties: the Mayflower Compact, the UN Global Compact. For a company: an agreement that its communication is its own.</p></div>
<div class="card"><h3>compact</h3><p class="muted" style="font-size:14px">Dense, efficient, nothing wasted; things packed so they fit. Mail, calendar and files in one tight workspace, instead of a suite spread over a platform.</p></div>
<div class="card"><h3>c o m p a c t</h3><p class="muted" style="font-size:14px">Two c's (the parties), an o beside the first (a c, completed), a round-stem rhythm (c o | m p | a c t), and "pact" sitting inside the word. A c is an o with a piece missing: the material for every concept.</p></div>
</div>
<div class="card inkbg" style="margin-top:16px;padding:34px 40px"><div class="eyebrow" style="color:#9A978F">the brand idea in one sentence</div>
<div style="font-size:34px;line-height:1.2;letter-spacing:-.02em;font-weight:550;margin-top:10px;max-width:1300px">Compact puts a company's communication back in its own hands: one tight workspace, nothing wasted, and the keys held by the company, not the platform.</div></div>
<h2 style="margin-top:36px">Design principles</h2>
<div class="grid" style="grid-template-columns:repeat(3,1fr);margin-top:12px">%s</div>
<h2 style="margin-top:36px">Colour: keep the blue, name it</h2>
<p>We considered a warmer or brighter brand colour and kept <b>#0007CB</b>. Contracts have long been signed in blue ink, so the original can be told from a copy at a glance. A deep, almost ultramarine blue is the colour of a signature, which makes it the colour of a pact. It is also clearly not Stripe's blurple (#635BFF), Linear's indigo (#5E6AD2) or Resend's black. We call it <b>Signature Blue</b>. It is used for one thing only: the moment of agreement (the key in the lock, the stop at the end, the o held). On dark it becomes #8C91FF, because #0007CB on ink is only 1.7:1.</p>
<div class="grid" style="grid-template-columns:repeat(4,1fr);margin-top:14px">%s</div>
<h2 style="margin-top:36px">Naming risks, and how the identity manages them</h2>
<p><b>compact.com</b> has been privately held since 1993 and is not for sale, which matters more for an email company than most: some mail meant for <span class="mono">@compact.so</span> addresses will be typed as <span class="mono">@compact.com</span>. <b>compact.so was not registered</b> when we checked on 3 December 2026; register it now, with defensive domains (compact.app, compacthq.com, getcompact.com). "Compact" is a common word, and the register is crowded with COMPACT filings, including software classes (a 2024 class 38/42 filing in blockchain, and Midnight's "Compact" contract language), so the word alone will be weak to protect. <b>.so</b> is Somalia's country domain, run by a national regulator since 2018. Notion lived on .so for years before buying the .com. <b>Mitigation:</b> lead with a distinctive, registrable design mark (the symbol), not the word; always pair the name with a descriptor in legal and first-mention use ("Compact Workspace", "Compact Mail"); never use "compact" as an adjective in our own copy; keep one consistent wordmark so the custom letterforms become the recognisable asset; and file the symbol as a figurative mark in classes 9, 38 and 42 after professional clearance.</p>
</div>""" % (p, sws)


def p_concepts(cs):
    cards = []
    for c in cs:
        sc = SCORES[c.num]
        tag = '<span class="tag on">shortlist %s</span>' % SHORT[c.num] if c.num in SHORT else '<span class="tag">explored</span>'
        cards.append("""<div class="card" style="padding:20px"><div class="row" style="justify-content:space-between"><div class="eyebrow"><b>%02d</b> &nbsp; %s</div>%s</div>
<h3 style="font-size:22px;margin:6px 0 12px">%s</h3>
<div style="display:grid;grid-template-columns:1fr 150px;gap:14px;align-items:center"><div style="height:80px;display:flex;align-items:center">%s</div>%s</div>
<div class="row" style="margin:12px 0;gap:12px">%s%s%s%s</div>
<p style="font-size:13.5px">%s</p><p style="font-size:13.5px;margin-top:6px"><b>Hidden meaning.</b> %s</p>
<ul style="font-size:12.5px;margin-top:6px">%s</ul><p class="muted" style="font-size:13px;margin-top:6px"><b>Verdict.</b> %s</p>
<div class="cap">%s</div></div>""" % (c.num, c.territory, tag, c.title, inline(word_svg(c, pad=0), style="max-height:70px;max-width:100%"), score_bar(sc),
                       inline(symbol_svg(c, guides=True, bg=True), width=150, height=150), inline(symbol_svg(c, items=getattr(c, "symbol_mono", None) or [(p, "ink") for p, _ in c.symbol]), width=150, height=150),
                       inline(tile_svg(c.symbol, accent=BLUE_DARK), width=96, height=96), inline(symbol_svg(c), width=20, height=20),
                       c.story, c.hidden, "".join("<li>%s</li>" % n for n in c.notes), c.critique, c.font_note))
    return """<div class="sheet">
<div class="eyebrow"><b>03</b> &nbsp; exploration</div><h2>Ten concepts, ten territories</h2>
<p class="muted">Each concept is a symbol and a wordmark, built from real OFL font outlines (fontTools + skia-pathops) or on the 24-module grid. Scored 1 to 5 on idea, ownability, 16 px, category fit and motion. The shortlist is the top three by score, except Keystone (17), which lost the tie with Co. because a ring with one coloured segment reads as a progress indicator.</p>
<div class="grid" style="grid-template-columns:1fr 1fr;margin-top:18px">%s</div></div>""" % "".join(cards)


def p_shortlist(m, story, why):
    d = "../shortlist/%s_%s/sheets/" % (m.letter, m.key)
    imgs = lambda n: '<img src="%s%s.png" style="width:100%%;display:block;border:1px solid #E4E1DA;border-radius:12px;margin-top:14px">' % (d, n)
    lk = "../shortlist/%s_%s/svg/lockup_horizontal_light.svg" % (m.letter, m.key)
    return """<div class="sheet">
<div class="eyebrow"><b>04 · %s</b> &nbsp; developed</div><h2>%s %s</h2>
<div class="grid" style="grid-template-columns:1.1fr 1fr;align-items:center;margin-top:10px"><div><p style="font-size:17px">%s</p><p class="muted" style="margin-top:10px">%s</p></div>
<div class="card" style="padding:30px"><img src="%s" style="width:100%%"></div></div>
%s%s%s%s%s%s</div>""" % (m.letter, m.letter, m.name, story, why, lk,
                        imgs("construction"), imgs("lockups"), imgs("small_sizes"), imgs("app_icons"), imgs("colour"), imgs("motion"))


def p_apps():
    full = ["hero", "product", "signin", "tabs", "signature", "card", "deck", "social", "billboard"]
    im = "".join('<img src="../applications/keyhold_%s.png" style="width:100%%;display:block;border:1px solid #E4E1DA;border-radius:12px;margin-top:14px">' % n for n in full)
    q = "".join('<img src="../applications/%s_quick.png" style="width:100%%;display:block;border:1px solid #E4E1DA;border-radius:12px;margin-top:14px">' % n for n in ("keyhold", "fullstop", "conested"))
    return """<div class="sheet">
<div class="eyebrow"><b>05</b> &nbsp; applications</div><h2>In use: A Keyhold, full set</h2>
<p class="muted">Flat, honest mockups: landing hero at compact.so, product top-left lockup, sign-in, browser tabs, the "Sent with Compact" footer, business card, investor deck cover, X/LinkedIn avatar and header, and a 48-sheet billboard.</p>
%s<h2 style="margin-top:40px">All three side by side</h2><p class="muted">The same quick check (hero, tabs, avatars, home screen) for each shortlisted mark.</p>%s</div>""" % (im, q)


def p_reco():
    rows = [("Hidden meaning", "A key in negative space; survives one colour", "The stop is the c's missing piece; invisible until told", "Co. and ©; obvious, not hidden"),
            ("Says the category", "Own, keys, independent: the headline itself", "Agreement, finality; less about ownership", "Company; ownership by echo of ©"),
            ("16 px", "Favicon cut reads as a C; strong", "Best: two simple shapes", "Closes up; needs a solid-dot cut"),
            ("Ownable / lookalikes", "Keys are used by password managers (1Password's keyhole); the block-C form is ours", "Name + period is a known move", "Close to ©, targets and radio buttons"),
            ("App icon", "The icon is the C: the key runs out of any mask", "C. on a tile", "C on a tile"),
            ("Motion", "Key in: one move, many product uses", "Sign off: good for 'sent'", "Hold: pleasant, less useful"),
            ("Score", "23 / 25", "19 / 25", "17 / 25")]
    tr = "".join("<tr><td class='mono' style='color:#6B6862'>%s</td><td><b>%s</b></td><td>%s</td><td>%s</td></tr>" % r for r in rows)
    return """<div class="sheet">
<div class="eyebrow"><b>06</b> &nbsp; recommendation</div><h2>Recommend A, Keyhold</h2>
<div class="grid" style="grid-template-columns:1fr 1fr;align-items:center;margin-top:16px">
<div class="card" style="padding:44px"><img src="../shortlist/A_keyhold/svg/lockup_horizontal_light.svg" style="width:100%%"></div>
<div class="card stone" style="display:flex;justify-content:center;align-items:center;gap:40px;height:100%%"><img src="../shortlist/A_keyhold/png/icon_ios_blue_512.png" style="width:200px;border-radius:22.4%%"><img src="../shortlist/A_keyhold/svg/symbol_mono_on_paper.svg" style="width:170px"></div></div>
<p style="font-size:17px;margin-top:22px;max-width:1300px">Keyhold is the only mark that says the headline, <i>own your company's communication</i>, without a word. It does it FedEx-style: the C is a solid block, and the space cut out of it is a key. Put the key back and the block is whole, which makes it compact and a pact between two parts that only fit each other. It works in one colour, holds at 16 px with its own cut, becomes the app icon with no tile (the icon is the C), and gives the product one motion, "key in", for launch, sign-in, sent and loading. The wordmark carries the same idea quietly: both c's are keyholes.</p>
<table style="width:100%%;margin-top:22px;border-collapse:collapse;font-size:14px" cellpadding="10">
<tr style="border-bottom:1px solid #D9D5CC;text-align:left"><th></th><th>A Keyhold</th><th>B Full stop</th><th>C Co.</th></tr>%s</table>
<h3 style="margin-top:26px">Before we lock it</h3>
<ul><li>Register compact.so today (not registered on 3 Dec 2026) and the defensive domains.</li>
<li>Professional trademark clearance for the symbol as a figurative mark (USPTO, EUIPO, WIPO; classes 9, 38, 42), and a lookalike search against password-manager and lock icons.</li>
<li>Test at 16 px in real browser tabs and on three Android launchers. Run a five-second test: "what letter, what object?" Target: C first, key second.</li>
<li>B's square full stop can be borrowed into system A as a punctuation device (bullets, the send indicator) without weakening A's idea.</li></ul>
</div>""" % tr


STORIES = {
    "keyhold": ("The C is a solid block; the space cut out of it is a key, with bow, blade and bit. Put the blue key back and the block is whole again, with nothing left over. The company is the block, and it holds its own key.",
                "Why shortlisted: the clearest FedEx-style idea, and it is the headline itself. Watch: it must read as a C first and a key second, so the hole and bit are tuned, and dropped below 33 px."),
    "fullstop": ("A pact ends with a full stop. The square stop is the very piece cut out of the c's wall to open it, moved to the baseline: c + . = o. The name becomes a finished sentence, compact.",
                 "Why shortlisted: the most confident typographic option and the best at 16 px. Watch: name-plus-period is a known move, and the area story is invisible until told."),
    "conested": ("'Co.' is how the world writes 'company'. Here the o sits inside the c: the company holds what is its own. In the wordmark, the o is tucked into the c's mouth.",
                 "Why shortlisted: a direct line to 'company' and to ownership (it echoes ©). Watch: it is close to the copyright sign and to target or radio-button icons."),
}


def build():
    cs = C10.build()
    export_concepts(cs)
    ms = build_marks()
    pages = [("01_research", p_research()), ("02_strategy", p_strategy()), ("03_concepts", p_concepts(cs))]
    for i, m in enumerate(ms):
        st, why = STORIES[m.key]
        pages.append(("%02d_shortlist_%s_%s" % (4 + i, m.letter, m.key), p_shortlist(m, st, why)))
    pages += [("07_applications", p_apps()), ("08_recommendation", p_reco())]
    jobs = []
    for name, body in pages:
        p = os.path.join(BP, name + ".html")
        wfile(p, page(body, title="Compact · " + name))
        jobs.append(dict(src=p, out=os.path.join(ROOT, "board_%s.png" % name), w=1600, h=900, full=True))
    # one long BOARD.html (relative paths resolved from board_pages/)
    nav = " · ".join('<a href="#%s" style="color:#111">%s</a>' % (n, n[3:].replace("_", " ")) for n, _ in pages)
    allb = "".join('<section id="%s">%s</section><hr style="margin:0">' % (n, b) for n, b in pages)
    allb = allb.replace('src="../', 'src="')
    wfile(os.path.join(ROOT, "BOARD.html"), page('<div class="sheet mono" style="padding-bottom:0">%s</div>%s' % (nav, allb), title="Compact brandmark")
          .replace("url('file://%s/assets/fonts" % ROOT, "url('assets/fonts"))
    render(jobs)


if __name__ == "__main__":
    build()
