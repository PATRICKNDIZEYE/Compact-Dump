"""Flat application mockups.

Recommended mark (A Keyhold): the full set, each its own PNG in applications/.
Marks B and C: a quick comparison sheet (hero, tab, avatar, home screen) so the
three can be judged in use, not only on a grid.
"""
import os

from kit import *  # noqa
from marks import build_marks, Keyhold
from develop import icon_svg, keyhold_field_art, mdir
from page import page, write as wfile, FONTS

APP = os.path.join(ROOT, "applications")

EXTRA = """
@font-face{font-family:Hanken;src:url('%s/HankenGrotesk-Variable.ttf');font-weight:100 900}
.disp{font-family:Hanken,Geist,sans-serif;letter-spacing:-.035em;font-weight:750}
.frame{border:1px solid #DDD9D0;border-radius:14px;overflow:hidden;background:#fff}
.chrome{height:44px;background:#EFECE6;border-bottom:1px solid #DDD9D0;display:flex;align-items:center;gap:10px;padding:0 14px}
.dot3 i{display:inline-block;width:11px;height:11px;border-radius:50%%;background:#D6D2C9;margin-right:6px}
.url{flex:1;height:28px;border-radius:8px;background:#fff;border:1px solid #DDD9D0;display:flex;align-items:center;padding:0 12px;font-size:13px;color:#4A4843;gap:8px}
.btn{display:inline-flex;align-items:center;justify-content:center;height:44px;padding:0 20px;border-radius:10px;font-weight:550;font-size:15px}
.btn.pri{background:#111;color:#FAF9F6}.btn.sec{border:1px solid #D9D5CC;color:#111;background:#fff}
.btn.blue{background:%s;color:#fff}
.input{height:44px;border:1px solid #D9D5CC;border-radius:10px;background:#fff;display:flex;align-items:center;padding:0 14px;color:#8A877F;font-size:15px}
""" % (FONTS, BLUE)


def S(svgtext, **kw):
    return inline(svgtext, **kw)


class Kit:
    """SVG snippets for one mark."""

    def __init__(self, m):
        self.m = m
        self.primary = m.symbol_mono if isinstance(m, Keyhold) else m.symbol

    def lockup(self, theme="light", h=28, small=False, colour_symbol=False):
        sym = self.m.favicon if small else (self.m.symbol if colour_symbol else self.primary)
        items, _ = self.m.lockup("horizontal", sym=sym)
        return S(svg(items, THEMES[theme], pad=0), height=h)

    def word(self, theme="light", h=28):
        wb = Word(); wb.items = self.m.word
        return S(svg(self.m.word, THEMES[theme], pad=0, box=wb.bounds()), height=h)

    def symbol(self, theme="light", px=32, mono=True, fav=False):
        items = self.m.favicon if fav else (self.primary if mono else self.m.symbol)
        return S(svg(items, THEMES[theme], pad=0, box=(0, 0, ICON, ICON)), width=px, height=px)

    def icon(self, scheme="blue", px=64, shape="ios"):
        s = icon_svg(self.m, shape, scheme)
        if shape == "ios":
            sq = squircle(ICON / 2, ICON / 2, ICON, n=5.0)
            s = s.replace("<svg ", "<svg ", 1)
            clip = '<clipPath id="sq%d"><path transform="scale(1 -1)" d="%s"/></clipPath>' % (px, path_d(sq))
            s = s.replace('<g transform="scale(1 -1)">', '<defs>%s</defs><g clip-path="url(#sq%d)"><g transform="scale(1 -1)">' % (clip, px), 1)
            s = s.replace("</svg>", "</g></svg>")
        return S(s, width=px, height=px)

    def avatar(self, px=200):
        """Circle avatar: for Keyhold the key runs to the circle's edge."""
        m = self.m
        field = circle(ICON / 2, ICON / 2, ICON / 2)
        if isinstance(m, Keyhold):
            its = keyhold_field_art(m, field, ICON * 0.94)
            return S(svg(its, {"ink": BLUE, "accent": PAPER}, pad=0, box=(0, 0, ICON, ICON)), width=px, height=px)
        its = [(field, "tile")] + [(scale(p, 0.62, ox=ICON / 2, oy=ICON / 2), f) for p, f in m.symbol]
        return S(svg(its, {"tile": INK, "ink": PAPER, "accent": BLUE_DARK}, pad=0, box=(0, 0, ICON, ICON)), width=px, height=px)


# ------------------------------------------------------------------ mockups
def hero(k, w=1600):
    return """<div style="padding:40px;width:%dpx"><div class="frame">
<div class="chrome"><span class="dot3"><i></i><i></i><i></i></span><div class="url">%s compact.so</div></div>
<div style="background:%s;padding:28px 56px 0">
 <div class="row" style="justify-content:space-between">%s<div class="row" style="gap:28px;font-size:14px;color:#4A4843">
 <span>Product</span><span>Pricing</span><span>Security</span><span>Customers</span><span style="color:#111">Sign in</span><span class="btn pri" style="height:36px;font-size:14px">Get started</span></div></div>
 <div style="display:grid;grid-template-columns:1.25fr 1fr;gap:40px;align-items:center;padding:96px 0 90px">
  <div><div class="eyebrow"><b>The independent workspace</b></div>
   <div class="disp" style="font-size:84px;line-height:.98;margin:18px 0 22px">Own your company's communication.</div>
   <p style="font-size:19px;color:#4A4843;max-width:560px">Email, calendar and files on your own domain. One workspace, built so your company holds the key, not a platform.</p>
   <div class="row" style="margin-top:30px"><span class="btn pri">Start with your domain</span><span class="btn sec">Talk to us</span></div></div>
  <div style="display:flex;justify-content:center">%s</div>
 </div>
</div></div></div>""" % (w, k.symbol(px=14, fav=True), PAPER, k.lockup(h=30), k.icon("blue", 380) if isinstance(k.m, Keyhold) else S(svg(k.m.symbol, THEMES["light"], pad=0, box=(0, 0, ICON, ICON)), width=360, height=360))


def product(k, w=1600):
    rows = [("Mara Okafor", "Q3 board pack, final", "Attached the last version with the revised forecast", "09:41"),
            ("Legal", "Signed: supplier agreement", "Countersigned copy for your records", "09:12"),
            ("Jun Park", "Offsite logistics", "Rooms are booked, here is the plan for day one", "Yesterday"),
            ("Billing", "Invoice 0142 paid", "Thanks, payment received", "Yesterday"),
            ("Sofia Reyes", "Domain verified", "acme.com is now live on Compact", "Mon")]
    r = "".join('<div style="display:grid;grid-template-columns:180px 1fr 80px;gap:16px;padding:14px 22px;border-bottom:1px solid #EEEBE5;font-size:14px">'
                '<b style="font-weight:600">%s</b><span><b style="font-weight:550">%s</b> <span class="muted">%s</span></span><span class="muted" style="text-align:right">%s</span></div>' % x for x in rows)
    nav = "".join('<div style="padding:7px 10px;border-radius:8px;%s">%s</div>' % ("background:#ECE9E2;font-weight:550" if i == 0 else "color:#4A4843", t)
                  for i, t in enumerate(["Inbox", "Sent", "Drafts", "Calendar", "Files", "Contacts"]))
    return """<div style="padding:40px;width:%dpx"><div class="frame" style="display:grid;grid-template-columns:250px 1fr;height:560px">
<div style="background:#F4F2ED;border-right:1px solid #E4E1DA;padding:18px 14px;font-size:14px">
 <div class="row" style="justify-content:space-between;padding:4px 8px 18px">%s<span class="mono muted">acme.com</span></div>%s</div>
<div><div class="row" style="height:58px;border-bottom:1px solid #EEEBE5;padding:0 22px;justify-content:space-between"><b>Inbox</b><div class="input" style="height:34px;width:320px;font-size:13px">Search mail</div></div>%s</div>
</div><div class="cap" style="margin-top:10px">product: the lockup in the top-left corner at 22 px, with the workspace's own domain beside it</div></div>""" % (w, k.lockup(h=22), nav, r)


def signin(k, w=1600):
    return """<div style="padding:40px;width:%dpx"><div class="frame" style="height:640px;display:grid;grid-template-columns:1fr 1fr">
<div style="padding:44px 64px;display:flex;flex-direction:column;justify-content:space-between;align-items:flex-start">%s
 <div style="width:380px"><div class="disp" style="font-size:34px;margin-bottom:8px">Sign in to Compact</div><p class="muted" style="margin-bottom:24px">Use your work email.</p>
 <div class="input">you@yourcompany.com</div><div class="btn pri" style="width:100%%;margin-top:12px">Continue</div>
 <div class="btn sec" style="width:100%%;margin-top:10px">Continue with SSO</div></div>
 <div class="mono muted">compact.so · Terms · Privacy</div></div>
<div style="background:%s;display:flex;align-items:center;justify-content:center;position:relative">%s</div>
</div></div>""" % (w, k.lockup(h=26), INK,
                   k.icon("blue", 280)
                   if isinstance(k.m, Keyhold) else S(svg(k.m.symbol, THEMES["dark"], pad=0, box=(0, 0, ICON, ICON)), width=300, height=300))


def tabs(k, w=1600):
    tab = lambda t, on: ('<div style="height:36px;min-width:230px;padding:0 14px;display:flex;align-items:center;gap:9px;border-radius:9px 9px 0 0;%s;font-size:13px">%s<span>%s</span></div>'
                         % ("background:#fff" if on else "color:#55534E", k.symbol(px=16, fav=True), t))
    dtab = lambda t, on: ('<div style="height:36px;min-width:230px;padding:0 14px;display:flex;align-items:center;gap:9px;border-radius:9px 9px 0 0;%s;font-size:13px;color:#E8E6E1">%s<span>%s</span></div>'
                          % ("background:#2A2A2A" if on else "color:#999", k.symbol(theme="dark", px=16, fav=True), t))
    return """<div style="padding:40px;width:%dpx">
<div class="frame"><div style="background:#E6E3DC;padding:8px 10px 0;display:flex;gap:4px">%s%s<div style="height:36px;min-width:200px;padding:0 14px;display:flex;align-items:center;font-size:13px;color:#55534E">Docs · Linear</div></div>
<div style="padding:10px 14px;display:flex;gap:10px;border-bottom:1px solid #EEE"><div class="url">compact.so/mail/inbox</div></div><div style="height:60px"></div></div>
<div class="frame" style="margin-top:18px;background:#1C1C1C;border-color:#333"><div style="background:#111;padding:8px 10px 0;display:flex;gap:4px">%s%s</div><div style="height:50px;background:#2A2A2A"></div></div>
<div class="cap" style="margin-top:10px">browser tabs, light and dark, favicon cut at 16 px</div></div>""" % (
        w, tab("Inbox (12) · Compact", True), tab("Calendar · Compact", False), dtab("Inbox (12) · Compact", True), dtab("Files · Compact", False))


def signature(k, w=1600):
    return """<div style="padding:40px;width:%dpx"><div class="frame" style="padding:40px 48px;font-size:15px;line-height:1.6">
<div class="muted" style="font-size:13px;margin-bottom:18px">To: Daniel Moreau &nbsp; · &nbsp; Subject: Revised numbers</div>
<p>Hi Daniel,</p><p style="margin-top:10px">The revised numbers look right. Let's sign on Thursday at 10.</p>
<div style="margin-top:22px;border-left:2px solid #E4E1DA;padding-left:14px"><b>Mara Okafor</b><br><span class="muted">Managing Partner, Acme</span><br><span class="muted">mara@acme.com</span></div>
<div style="margin-top:30px;padding-top:16px;border-top:1px solid #EEEBE5;display:flex;align-items:center;gap:8px;font-size:12px;color:#6B6862">%s<span>Sent with</span>%s</div>
</div></div>""" % (w, k.symbol(px=14, fav=True), k.word(h=12))


def card(k, w=1600):
    front = S(svg(keyhold_field_art(k.m, rect(0, 0, ICON, ICON * 0.6), ICON * 0.6, centre=(ICON * 0.3, ICON * 0.3)), {"ink": BLUE, "accent": PAPER}, pad=0, box=(0, 0, ICON, ICON * 0.6)), width=560, height=336) \
        if isinstance(k.m, Keyhold) else '<div style="width:560px;height:336px;background:%s;display:flex;align-items:center;justify-content:center">%s</div>' % (INK, k.word("dark", 60))
    return """<div style="padding:40px;width:%dpx;display:flex;gap:28px;background:#E9E6DF">
<div style="border-radius:8px;overflow:hidden">%s</div>
<div style="width:560px;height:336px;background:#fff;border-radius:8px;padding:38px 40px;display:flex;flex-direction:column;justify-content:space-between;align-items:flex-start">%s
<div><b style="font-size:18px">Mara Okafor</b><div class="muted">Managing Partner</div><div class="mono" style="margin-top:14px;color:#33312D">mara@acme.com<br>+00 000 000 000<br>acme.com</div></div>
<div class="mono muted" style="font-size:10px">Mail by compact.so</div></div>
<div style="flex:1;align-self:flex-end" class="cap">business card, 85 x 55 mm: the card itself is the C; the key runs out through its right edge</div></div>""" % (w, front, k.lockup(h=24))


def deck(k, w=1600):
    return """<div style="padding:40px;width:%dpx"><div style="width:1280px;height:720px;background:%s;border:1px solid #DDD9D0;border-radius:6px;padding:64px 72px;display:flex;flex-direction:column;justify-content:space-between;align-items:flex-start;position:relative;overflow:hidden">
%s
<div><div class="disp" style="font-size:96px;line-height:.95;max-width:820px">The independent workspace.</div>
<p style="font-size:22px;color:#4A4843;margin-top:20px">Own your company's communication.</p></div>
<span class="mono muted">Investor presentation · December 2026 · compact.so</span>
<div style="position:absolute;right:-120px;bottom:-120px">%s</div>
</div><div class="cap" style="margin-top:10px">investor deck cover, 16:9</div></div>""" % (
        w, PAPER, k.lockup(h=30), k.symbol(px=520) if isinstance(k.m, Keyhold) else S(svg(k.m.symbol, THEMES["light"], pad=0, box=(0, 0, ICON, ICON)), width=520, height=520))


def social(k, w=1600):
    banner_art = ""
    return """<div style="padding:40px;width:%dpx"><div class="frame" style="width:1000px">
<div style="height:250px;background:%s;display:flex;align-items:center;padding:0 60px"><div class="disp" style="color:#fff;font-size:54px;line-height:1">Your company<br>holds the key.</div></div>
<div style="padding:0 30px 26px;position:relative"><div style="margin-top:-70px;border:5px solid #fff;border-radius:50%%;width:150px;height:150px;overflow:hidden">%s</div>
<div style="font-size:22px;font-weight:700;margin-top:10px">Compact</div><div class="muted">@compact · The independent workspace. compact.so</div></div></div>
<div class="row" style="margin-top:20px;gap:24px">%s%s%s%s<span class="cap">avatars at 200, 96, 48, 32 px (X, LinkedIn, Slack, GitHub)</span></div></div>""" % (
        w, BLUE if isinstance(k.m, Keyhold) else INK, k.avatar(140), k.avatar(200), k.avatar(96), k.avatar(48), k.avatar(32))


def billboard(k, w=1600):
    art = S(svg(keyhold_field_art(k.m, rect(0, 0, ICON, ICON), ICON * 1.25, centre=(ICON * 0.55, ICON * 0.5)), {"ink": INK, "accent": BLUE}, pad=0, box=(0, 0, ICON, ICON)), width=620, height=620) \
        if isinstance(k.m, Keyhold) else ""
    return """<div style="padding:40px;width:%dpx;background:#D9D6CF">
<div style="margin:30px auto 0;width:1440px;height:620px;background:%s;display:grid;grid-template-columns:820px 620px;overflow:hidden;border:10px solid #2B2B2B">
<div style="padding:60px 70px;display:flex;flex-direction:column;justify-content:space-between"><div class="disp" style="font-size:96px;line-height:.95;color:#fff">Your company holds the key.</div>%s</div>%s</div>
<div style="width:22px;height:120px;background:#2B2B2B;margin:0 auto"></div>
<div class="cap" style="text-align:center">48-sheet billboard (6 x 3 m): the C cropped off the right edge at 1.25x, the key in Signature Blue</div></div>""" % (
        w, INK, k.lockup("mono_white", h=52), art)


def quick_sheet(k):
    """B and C in use: hero crop, tab, avatar, home screen."""
    m = k.m
    home = "".join('<div style="text-align:center">%s<div style="font-size:11px;color:#fff;margin-top:6px">%s</div></div>' % (ic, nm)
                   for ic, nm in [(k.icon("ink", 76), "Compact"), (S(svg([(squircle(500, 500, 1000), "t")], {"t": "#3B3B3B"}, box=(0, 0, 1000, 1000)), width=76, height=76), "Notes"),
                                  (S(svg([(squircle(500, 500, 1000), "t")], {"t": "#5A5A5A"}, box=(0, 0, 1000, 1000)), width=76, height=76), "Maps"),
                                  (k.icon("blue", 76), "Compact (alt)")])
    return """<div class="sheet">
<div class="eyebrow"><b>%s · %s</b> &nbsp; in use</div><h2>Quick application check</h2>
<div class="grid" style="grid-template-columns:1.4fr 1fr;margin-top:18px">
<div class="card" style="background:%s"><div class="row" style="justify-content:space-between">%s<span class="btn pri" style="height:34px;font-size:13px">Get started</span></div>
<div class="disp" style="font-size:62px;line-height:1;margin:60px 0 14px">Own your company's communication.</div><p class="muted">The independent workspace.</p></div>
<div class="grid" style="gap:16px">
<div class="card stone"><div class="row" style="gap:6px"><div style="background:#fff;border-radius:8px 8px 0 0;padding:8px 12px;display:flex;gap:8px;align-items:center;font-size:13px">%s Inbox (12) · Compact</div><div style="background:#111;color:#ddd;border-radius:8px 8px 0 0;padding:8px 12px;display:flex;gap:8px;align-items:center;font-size:13px">%s Inbox · Compact</div></div><div class="cap">tabs at 16 px</div></div>
<div class="card"><div class="row" style="gap:18px">%s%s%s<span class="cap">avatars</span></div></div>
<div class="card" style="background:#2C3A4A"><div class="row" style="gap:26px">%s</div><div class="cap" style="color:#B9C3CF">home screen</div></div>
</div></div></div>""" % (m.letter, m.name, PAPER, k.word(h=26) if m.key == "fullstop" else k.lockup(h=26), k.symbol(px=16, fav=True), k.symbol("dark", px=16, fav=True), k.avatar(110), k.avatar(56), k.avatar(32), home)


FULL = [("hero", hero, "Landing hero at compact.so"), ("product", product, "Product: top-left lockup"), ("signin", signin, "Sign-in"),
        ("tabs", tabs, "Browser tabs"), ("signature", signature, "Email signature: Sent with Compact"), ("card", card, "Business card"),
        ("deck", deck, "Investor deck cover"), ("social", social, "X / LinkedIn avatar and header"), ("billboard", billboard, "Billboard")]


def build():
    ms = build_marks()
    jobs = []
    rec = ms[0]
    k = Kit(rec)
    for key, fn, title in FULL:
        p = os.path.join(APP, "html", "%s_%s.html" % (rec.key, key))
        wfile(p, page(fn(k), extra_css=EXTRA, title=title))
        jobs.append(dict(src=p, out=os.path.join(APP, "%s_%s.png" % (rec.key, key)), w=1600, h=600, full=True))
    for m in ms[1:]:
        k2 = Kit(m)
        p = os.path.join(APP, "html", "%s_quick.html" % m.key)
        wfile(p, page(quick_sheet(k2), extra_css=EXTRA))
        jobs.append(dict(src=p, out=os.path.join(APP, "%s_quick.png" % m.key), w=1600, h=600, full=True))
    k1 = Kit(rec)
    p = os.path.join(APP, "html", "%s_quick.html" % rec.key)
    wfile(p, page(quick_sheet(k1), extra_css=EXTRA))
    jobs.append(dict(src=p, out=os.path.join(APP, "%s_quick.png" % rec.key), w=1600, h=600, full=True))
    render(jobs)


if __name__ == "__main__":
    build()
