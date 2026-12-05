"""Flat, honest brand application mockups for Compact v2.

Zero fake links (no 'Pricing' or 'Customers' nav items), zero location references,
zero gradients/shadows/glows. Includes a true mathematical 2-ink duotone halftone
hero preview (orthogonal dot-size ramp + architectural mark at the horizon edge).
"""
import math
import os

from develop import dispatch_field_art, icon_svg, mdir
from kit import *  # noqa
from marks import Accord, Chisel, Dispatch, build_marks
from page import FONTS, page, write as wfile

APP = os.path.join(ROOT, "applications")

EXTRA = """
@font-face{font-family:Hanken;src:url('%s/HankenGrotesk-Variable.ttf');font-weight:100 900}
.disp{font-family:Hanken,Geist,sans-serif;letter-spacing:-.04em;font-weight:760}
.frame{border:1px solid #DDD9D0;border-radius:14px;overflow:hidden;background:#fff}
.chrome{height:42px;background:#EFECE6;border-bottom:1px solid #DDD9D0;display:flex;align-items:center;gap:10px;padding:0 14px}
.dot3 i{display:inline-block;width:10px;height:10px;border-radius:50%%;background:#D6D2C9;margin-right:5px}
.url{flex:1;height:26px;border-radius:7px;background:#fff;border:1px solid #DDD9D0;display:flex;align-items:center;padding:0 12px;font-size:12.5px;color:#4A4843;gap:8px;font-family:'Geist Mono',monospace}
.btn{display:inline-flex;align-items:center;justify-content:center;height:42px;padding:0 18px;border-radius:8px;font-weight:550;font-size:14px;gap:8px}
.btn.pri{background:#111;color:#FAF9F6}.btn.sec{border:1px solid #D9D5CC;color:#111;background:#fff}
.btn.blue{background:%s;color:#fff}.btn.ghost-w{border:1px solid rgba(250,249,246,.32);color:#FAF9F6}
.btn.paper{background:#FAF9F6;color:%s;font-weight:600}
.input{height:44px;border:1px solid #D9D5CC;border-radius:8px;background:#fff;display:flex;align-items:center;padding:0 14px;color:#8A877F;font-size:14.5px}
""" % (FONTS, BLUE, BLUE)


def S(svgtext, **kw):
    return inline(svgtext, **kw)


def halftone_hero_svg(m, w=1488, h=540):
    """Two-ink flat duotone halftone field inspired by @kail_designs:
    Signature Blue sky (#0007CB) with an orthogonal grid of solid Paper (#FAF9F6) dots
    that grow smoothly toward the bottom horizon, framing an architectural crop of the
    Compact symbol anchored bottom-right while keeping top-left 68% clear for copy."""
    pitch = 10
    cols = w // pitch + 1
    rows = h // pitch + 1
    circles = []
    for r_i in range(rows):
        y = r_i * pitch + pitch / 2.0
        vy = max(0.0, (y / h - 0.28) / 0.72)
        for c_i in range(cols):
            x = c_i * pitch + pitch / 2.0
            # Mask away from the left copy & CTA column by dot radius (Maritime + @kail_designs rule)
            vx = max(0.0, (x / w - 0.42) / 0.58)
            # Subtle very-bottom horizon baseline across the left below the buttons (y > 91%)
            v_floor = max(0.0, (y / h - 0.91) / 0.09) * 0.45
            t = max(vy * (vx ** 0.85), v_floor)
            if t <= 0.05:
                continue
            rad = min(pitch * 0.45, (t ** 1.45) * pitch * 0.48)
            if rad >= 0.55:
                circles.append('<circle cx="%.1f" cy="%.1f" r="%.2f"/>' % (x, y, rad))

    # Architectural symbol anchored bottom-right (cropped cleanly by frame)
    sym_size = 340
    sx, sy = w - sym_size - 56, h - sym_size + 44
    sym_paths = "".join('<path d="%s" fill="%s"/>' % (path_d(p), PAPER if f == "ink" else "#8C91FF")
                        for p, f in (m.symbol_mono if isinstance(m, Dispatch) else m.symbol))
    mark_g = '<g transform="translate(%d,%d) scale(%.4f) scale(1,-1) translate(0,-1000)">%s</g>' % (
        sx, sy, sym_size / 1000.0, sym_paths
    )
    return ('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 %d %d" style="position:absolute;inset:0;width:100%%;height:100%%">'
            '<rect width="%d" height="%d" fill="%s"/>'
            '<g fill="%s">%s</g>%s</svg>') % (w, h, w, h, BLUE, PAPER, "".join(circles), mark_g)


class Kit:
    def __init__(self, m):
        self.m = m
        self.primary = m.primary_symbol

    def lockup(self, theme="light", h=28, small=False, colour_symbol=False):
        sym = self.m.favicon if small else (self.m.symbol if colour_symbol else self.primary)
        items, _ = self.m.lockup("horizontal", sym=sym)
        return S(svg(items, THEMES[theme], pad=0), height=h)

    def word(self, theme="light", h=28):
        wb = Word()
        wb.items = self.m.word
        return S(svg(self.m.word, THEMES[theme], pad=0, box=wb.bounds()), height=h)

    def symbol(self, theme="light", px=32, mono=True, fav=False):
        items = self.m.favicon if fav else (self.primary if mono else self.m.symbol)
        return S(svg(items, THEMES[theme], pad=0, box=(0, 0, ICON, ICON)), width=px, height=px)

    def icon(self, scheme="blue", px=64, shape="ios"):
        s = icon_svg(self.m, shape, scheme)
        if shape == "ios":
            sq = squircle(ICON / 2, ICON / 2, ICON, n=5.0)
            clip = '<clipPath id="sq%d"><path transform="scale(1 -1)" d="%s"/></clipPath>' % (px, path_d(sq))
            s = s.replace('<g transform="scale(1 -1)">', '<defs>%s</defs><g clip-path="url(#sq%d)"><g transform="scale(1 -1)">' % (clip, px), 1)
            s = s.replace("</svg>", "</g></svg>")
        return S(s, width=px, height=px)

    def avatar(self, px=200):
        m = self.m
        field = circle(ICON / 2, ICON / 2, ICON / 2)
        if isinstance(m, Dispatch):
            its = dispatch_field_art(m, field, ICON * 0.94)
            return S(svg(its, {"ink": BLUE, "accent": PAPER}, pad=0, box=(0, 0, ICON, ICON)), width=px, height=px)
        its = [(field, "tile")] + [(scale(p, 0.62, ox=ICON / 2, oy=ICON / 2), f) for p, f in m.symbol]
        return S(svg(its, {"tile": INK, "ink": PAPER, "accent": BLUE_DARK}, pad=0, box=(0, 0, ICON, ICON)), width=px, height=px)


# ------------------------------------------------------------------ 9 applications
def hero(k, w=1600):
    ht = halftone_hero_svg(k.m, w=1520, h=560)
    return """<div style="padding:40px;width:%dpx"><div class="frame">
<div class="chrome"><span class="dot3"><i></i><i></i><i></i></span><div class="url">%s https://runcompact.com</div></div>
<div style="position:relative;height:560px;overflow:hidden;color:#FAF9F6">
 %s
 <div style="position:relative;z-index:2;padding:24px 56px;display:flex;flex-direction:column;justify-content:space-between;height:100%%">
  <div class="row" style="justify-content:space-between;border-bottom:1px solid rgba(250,249,246,.18);padding-bottom:18px">
   %s
   <div class="row" style="gap:24px;font-size:13.5px;color:rgba(250,249,246,.86)">
    <span>Product</span><span>Solutions</span><span>Security</span><span>Resources</span><span>Company</span><span>Changelog</span>
    <span style="margin-left:12px;color:#fff">Sign in</span><span class="btn paper" style="height:34px;font-size:13px">Get early access &rarr;</span>
   </div>
  </div>
  <div style="padding:36px 0 32px;max-width:860px">
   <div class="mono" style="font-size:11.5px;letter-spacing:.1em;text-transform:uppercase;color:rgba(250,249,246,.82)">&#9632; &nbsp; The independent workspace</div>
   <div class="disp" style="font-size:84px;line-height:.94;margin:16px 0 20px;color:#FAF9F6">Own your company's<br>communication.</div>
   <p style="font-size:18px;line-height:1.5;color:rgba(250,249,246,.88);max-width:560px">Email, calendar, contacts and files on your own domain. Built on open standards, run independently of Google and Microsoft, and designed so you could leave tomorrow. That's why companies stay.</p>
   <div class="row" style="margin-top:26px;gap:10px"><span class="btn paper">Get early access &rarr;</span><span class="btn ghost-w">Read why</span></div>
  </div>
 </div>
</div></div>
<div class="cap" style="margin-top:10px">01 · runcompact.com hero — flat two-ink duotone halftone (solid Paper dots on Signature Blue, anchored by the Compact symbol; zero gradients, zero fake nav items)</div></div>""" % (
        w, k.symbol(px=14, fav=True), ht, k.lockup("mono_white", h=26))


def product(k, w=1600):
    rows = [
        ("Priya Natarajan", "Q1 budget: final numbers before Thursday", "Attached the revised forecast and headcount sheet", "09:41"),
        ("Legal · Meridian", "Countersigned: supplier compact", "Executed PDF saved to Files -> Contracts", "09:12"),
        ("Jun Park", "Engineering offsite schedule", "Calendar invitations sent over standard iMIP", "Yesterday"),
        ("Domain check", "meridian.example verified", "DKIM, SPF, DMARC and MTA-STS active at nameservers", "Yesterday"),
        ("Elena Marsh", "Shared inbox: support@meridian.example", "Assigned thread #142 with internal note", "Mon"),
    ]
    r = "".join('<div style="display:grid;grid-template-columns:190px 1fr 84px;gap:16px;padding:13px 22px;border-bottom:1px solid #EEEBE5;font-size:13.5px">'
                '<b style="font-weight:600">%s</b><span><b style="font-weight:550">%s</b> &middot; <span class="muted">%s</span></span><span class="mono muted" style="text-align:right;font-size:11.5px">%s</span></div>' % x for x in rows)
    nav = "".join('<div style="padding:7px 10px;border-radius:7px;display:flex;justify-content:space-between;%s"><span>%s</span><span class="mono muted" style="font-size:11px">%s</span></div>' % (
        "background:#E8E5DD;font-weight:600" if i == 0 else "color:#4A4843", t, ct)
        for i, (t, ct) in enumerate([("Inbox", "12"), ("Snoozed", "3"), ("Sent", ""), ("Calendar", ""), ("Contacts", ""), ("Files", "")]))
    lanes = "".join('<span style="padding:6px 12px;border-bottom:2px solid %s;font-size:12.5px;font-weight:%s;color:%s">%s</span>' % (
        BLUE if i == 0 else "transparent", "600" if i == 0 else "450", INK if i == 0 else "#6B6862", nm)
        for i, nm in enumerate(["Important", "Calendar", "Team", "Newsletters", "Notifications"]))
    return """<div style="padding:40px;width:%dpx"><div class="frame" style="display:grid;grid-template-columns:256px 1fr;height:520px">
<div style="background:#F3F0EA;border-right:1px solid #E2DFD7;padding:18px 14px;font-size:13.5px;display:flex;flex-direction:column;gap:4px">
 <div class="row" style="justify-content:space-between;padding:2px 8px 16px">%s<span class="mono muted" style="font-size:11px">meridian.example</span></div>%s</div>
<div>
 <div class="row" style="height:54px;border-bottom:1px solid #EEEBE5;padding:0 22px;justify-content:space-between"><b>Compact Mail</b><div class="input" style="height:32px;width:320px;font-size:12.5px;justify-content:space-between"><span>Search mail, contacts, files...</span><span class="mono" style="font-size:11px">&#8984;K</span></div></div>
 <div class="row" style="padding:0 16px;border-bottom:1px solid #EEEBE5;gap:6px">%s</div>
 %s
</div></div><div class="cap" style="margin-top:10px">02 · Product web app — top-left lockup at 22 px paired with the customer's own domain (`meridian.example`)</div></div>""" % (
        w, k.lockup(h=22), nav, lanes, r)


def signin(k, w=1600):
    return """<div style="padding:40px;width:%dpx"><div class="frame" style="height:600px;display:grid;grid-template-columns:1fr 1fr">
<div style="padding:44px 64px;display:flex;flex-direction:column;justify-content:space-between;align-items:flex-start;background:%s">%s
 <div style="width:380px"><div class="disp" style="font-size:34px;margin-bottom:8px">Sign in to Compact</div><p class="muted" style="margin-bottom:24px">Enter your work address on your company's domain.</p>
 <div class="input">you@yourcompany.com</div><div class="btn blue" style="width:100%%;margin-top:12px">Continue</div>
 <div class="btn sec" style="width:100%%;margin-top:10px">Continue with Single Sign-On</div></div>
 <div class="mono muted" style="font-size:11px">app.runcompact.com &middot; Open standards &middot; Privacy</div></div>
<div style="background:%s;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:24px;position:relative;border-left:1px solid #222">%s
 <div class="mono" style="color:#8C91FF;font-size:11.5px;letter-spacing:.08em">THE INDEPENDENT WORKSPACE</div></div>
</div><div class="cap" style="margin-top:10px">03 · Sign-in page (`app.runcompact.com`) — lockup top-left, Signature Blue action, symbol stage on Ink</div></div>""" % (
        w, PAPER, k.lockup(h=26), INK,
        k.icon("blue", 250) if isinstance(k.m, Dispatch) else S(svg(k.m.symbol, THEMES["dark"], pad=0, box=(0, 0, ICON, ICON)), width=260, height=260))


def tabs(k, w=1600):
    tab = lambda t, on: ('<div style="height:36px;min-width:240px;padding:0 14px;display:flex;align-items:center;gap:9px;border-radius:9px 9px 0 0;%s;font-size:13px">%s<span>%s</span></div>'
                         % ("background:#fff;border:1px solid #DDD9D0;border-bottom:0" if on else "color:#55534E", k.symbol(px=16, fav=True), t))
    dtab = lambda t, on: ('<div style="height:36px;min-width:240px;padding:0 14px;display:flex;align-items:center;gap:9px;border-radius:9px 9px 0 0;%s;font-size:13px;color:#E8E6E1">%s<span>%s</span></div>'
                          % ("background:#262626" if on else "color:#999", k.symbol(theme="dark", px=16, fav=True), t))
    return """<div style="padding:40px;width:%dpx">
<div class="frame"><div style="background:#E6E3DC;padding:8px 10px 0;display:flex;gap:4px">%s%s<div style="height:36px;min-width:200px;padding:0 14px;display:flex;align-items:center;font-size:13px;color:#55534E">Linear &middot; Issues</div></div>
<div style="padding:10px 14px;display:flex;gap:10px;border-bottom:1px solid #EEE"><div class="url">app.runcompact.com/mail/inbox</div></div><div style="height:44px"></div></div>
<div class="frame" style="margin-top:16px;background:#1C1C1C;border-color:#333"><div style="background:#111;padding:8px 10px 0;display:flex;gap:4px">%s%s</div><div style="height:44px;background:#262626"></div></div>
<div class="cap" style="margin-top:10px">04 · Browser tabs — dedicated 16 px optical favicon cut in light and dark `prefers-color-scheme`</div></div>""" % (
        w, tab("Inbox (12) · Compact Mail", True), tab("Calendar · Compact Workspace", False),
        dtab("Inbox (12) · Compact Mail", True), dtab("Files · Compact Workspace", False))


def signature(k, w=1600):
    return """<div style="padding:40px;width:%dpx"><div class="frame" style="padding:38px 48px;font-size:15px;line-height:1.6">
<div class="mono muted" style="font-size:12px;margin-bottom:18px">To: daniel@northwind.example &nbsp; &middot; &nbsp; Subject: Executed supplier agreement</div>
<p>Hi Daniel,</p><p style="margin-top:10px">Countersigned PDF is attached and filed. Thursday at 10:00 UTC is on the calendar.</p>
<div style="margin-top:22px;border-left:2px solid #DEDBD6;padding-left:14px"><b>Priya Natarajan</b><br><span class="muted">VP Finance, Meridian</span><br><span class="mono muted" style="font-size:12px">priya@meridian.example</span></div>
<div style="margin-top:28px;padding-top:14px;border-top:1px solid #EEEBE5;display:flex;align-items:center;gap:8px;font-size:12px;color:#6B6862">%s<span>Sent with</span>%s<span class="mono" style="font-size:11px;color:#8A877F">&middot; runcompact.com</span></div>
</div><div class="cap" style="margin-top:10px">05 · Email signature — 14 px favicon cut + custom wordmark</div></div>""" % (
        w, k.symbol(px=14, fav=True), k.word(h=13))


def card(k, w=1600):
    if isinstance(k.m, Dispatch):
        front = S(svg(dispatch_field_art(k.m, rect(0, 0, ICON, ICON * 0.64), ICON * 0.56, centre=(ICON * 0.62, ICON * 0.32)),
                      {"ink": BLUE, "accent": PAPER}, pad=0, box=(0, 0, ICON, ICON * 0.64)), width=540, height=346)
    else:
        front = '<div style="width:540px;height:346px;background:%s;display:flex;align-items:center;justify-content:center">%s</div>' % (INK, k.lockup("dark", h=44, colour_symbol=True))
    return """<div style="padding:40px;width:%dpx;display:flex;gap:28px;background:#E9E6DF;border-radius:12px">
<div style="border-radius:8px;overflow:hidden;border:1px solid #D5D1C8">%s</div>
<div style="width:540px;height:346px;background:%s;border:1px solid #D5D1C8;border-radius:8px;padding:36px 40px;display:flex;flex-direction:column;justify-content:space-between;align-items:flex-start">%s
<div><b style="font-size:18px">Priya Natarajan</b><div class="muted" style="font-size:14px">VP Finance &middot; Meridian</div><div class="mono" style="margin-top:14px;color:#33312D;font-size:12.5px">priya@meridian.example<br>meridian.example</div></div>
<div class="mono muted" style="font-size:10.5px">COMPACT WORKSPACE &middot; RUNCOMPACT.COM</div></div>
<div style="flex:1;align-self:flex-end" class="cap">06 · Business card (85 x 55 mm): the card itself is the Signature Blue C; the negative-space dispatch arrow shoots off the right edge</div></div>""" % (
        w, front, PAPER, k.lockup(h=24))


def deck(k, w=1600):
    return """<div style="padding:40px;width:%dpx"><div style="width:1440px;height:810px;background:%s;border:1px solid #262626;border-radius:8px;padding:64px 76px;display:flex;flex-direction:column;justify-content:space-between;align-items:flex-start;position:relative;overflow:hidden;color:%s">
<div class="row" style="width:100%%;justify-content:space-between;border-bottom:1px solid #262626;padding-bottom:24px">%s<span class="mono" style="color:#8C91FF;font-size:12px;letter-spacing:.08em">CONFIDENTIAL &middot; SERIES SEED / A</span></div>
<div style="position:relative;z-index:2;max-width:920px">
 <div class="mono" style="color:#8C91FF;font-size:13px;letter-spacing:.1em;text-transform:uppercase;margin-bottom:18px">&#9632; &nbsp; Category creation</div>
 <div class="disp" style="font-size:108px;line-height:.92;color:#FAF9F6">The independent<br>workspace.</div>
 <p style="font-size:24px;color:#A8A49C;margin-top:24px;max-width:660px">Own your company's communication: email, calendar, contacts and files on open standards.</p>
</div>
<div class="row" style="width:100%%;justify-content:space-between;border-top:1px solid #262626;padding-top:22px;position:relative;z-index:2">
 <span class="mono" style="color:#8A877F;font-size:12px">COMPACT WORKSPACE &middot; RUNCOMPACT.COM</span>
 <span class="mono" style="color:#8A877F;font-size:12px">DECEMBER 2026</span>
</div>
<div style="position:absolute;right:-90px;bottom:-90px;opacity:.95">%s</div>
</div><div class="cap" style="margin-top:10px">07 · Investor deck cover (16:9) — Ink &amp; Signature Blue architectural authority</div></div>""" % (
        w, INK, PAPER, k.lockup("dark", h=30, colour_symbol=True),
        S(svg(k.m.symbol_mono, {"ink": BLUE}, pad=0, box=(0, 0, ICON, ICON)), width=500, height=500) if isinstance(k.m, Dispatch)
        else S(svg(k.m.symbol, THEMES["dark"], pad=0, box=(0, 0, ICON, ICON)), width=480, height=480))


def social(k, w=1600):
    return """<div style="padding:40px;width:%dpx"><div class="frame" style="width:1060px">
<div style="height:260px;background:%s;display:flex;align-items:center;justify-content:space-between;padding:0 60px;position:relative;overflow:hidden">
 <div class="disp" style="color:#FAF9F6;font-size:52px;line-height:.98;max-width:620px">Own your company's<br>communication.</div>
 <div style="opacity:.22;margin-right:-40px">%s</div>
</div>
<div style="padding:0 36px 28px;position:relative;background:%s"><div style="margin-top:-68px;border:5px solid %s;border-radius:50%%;width:144px;height:144px;overflow:hidden;background:%s">%s</div>
<div style="font-size:22px;font-weight:700;margin-top:10px">Compact</div><div class="muted" style="font-size:14.5px">@runcompact &middot; The independent workspace: mail, calendar, contacts and files on your own domain. runcompact.com</div></div></div>
<div class="row" style="margin-top:20px;gap:24px">%s%s%s%s<span class="cap">08 · X / LinkedIn header &amp; circular avatars at 200, 96, 48, 32 px</span></div></div>""" % (
        w, BLUE, S(svg(k.m.symbol_mono, {"ink": PAPER}, pad=0, box=(0, 0, ICON, ICON)), width=240, height=240),
        PAPER, PAPER, BLUE, k.avatar(134), k.avatar(200), k.avatar(96), k.avatar(48), k.avatar(32))


def billboard(k, w=1600):
    if isinstance(k.m, Dispatch):
        art = S(svg(dispatch_field_art(k.m, rect(0, 0, ICON, ICON), ICON * 1.18, centre=(ICON * 0.56, ICON * 0.5)),
                    {"ink": INK, "accent": BLUE}, pad=0, box=(0, 0, ICON, ICON)), width=600, height=600)
    else:
        art = '<div style="display:flex;align-items:center;justify-content:center">%s</div>' % S(svg(k.m.symbol, THEMES["dark"], pad=0, box=(0, 0, ICON, ICON)), width=460, height=460)
    return """<div style="padding:40px;width:%dpx;background:#D9D6CF;border-radius:12px">
<div style="margin:24px auto 0;width:1440px;height:600px;background:%s;display:grid;grid-template-columns:840px 600px;overflow:hidden;border:10px solid #262626">
<div style="padding:58px 68px;display:flex;flex-direction:column;justify-content:space-between">
 <div class="disp" style="font-size:88px;line-height:.94;color:#FAF9F6">Own your<br>company's<br>communication.</div>
 <div class="row" style="justify-content:space-between;width:100%%">%s<span class="mono" style="color:#8C91FF;font-size:18px">runcompact.com</span></div>
</div>%s</div>
<div style="width:22px;height:96px;background:#262626;margin:0 auto"></div>
<div class="cap" style="text-align:center">09 · 48-sheet OOH billboard (6 x 3 m) — zero security cliches, readable from five blocks away</div></div>""" % (
        w, INK, k.lockup("mono_white", h=44), art)


def quick_sheet(k):
    m = k.m
    home = "".join('<div style="text-align:center">%s<div style="font-size:11px;color:#fff;margin-top:6px">%s</div></div>' % (ic, nm)
                   for ic, nm in [
                       (k.icon("blue", 76), "Compact"),
                       (S(svg([(squircle(500, 500, 1000), "t")], {"t": "#3B3B3B"}, box=(0, 0, 1000, 1000)), width=76, height=76), "Notes"),
                       (S(svg([(squircle(500, 500, 1000), "t")], {"t": "#5A5A5A"}, box=(0, 0, 1000, 1000)), width=76, height=76), "Calendar"),
                       (k.icon("ink", 76), "Compact (dark)"),
                   ])
    return """<div class="sheet">
<div class="eyebrow"><b>%s · %s</b> &nbsp; side-by-side application check</div><h2>%s in context</h2>
<div class="grid" style="grid-template-columns:1.4fr 1fr;margin-top:18px">
<div class="card" style="background:%s;display:flex;flex-direction:column;justify-content:space-between">
 <div class="row" style="justify-content:space-between">%s<span class="btn blue" style="height:34px;font-size:13px">Get early access</span></div>
 <div><div class="disp" style="font-size:58px;line-height:.96;margin:48px 0 12px">Own your company's communication.</div><p class="muted">The independent workspace &middot; runcompact.com</p></div>
</div>
<div class="grid" style="gap:16px">
<div class="card stone"><div class="row" style="gap:6px"><div style="background:#fff;border-radius:8px 8px 0 0;padding:8px 12px;display:flex;gap:8px;align-items:center;font-size:12.5px">%s Inbox (12) &middot; Compact</div><div style="background:#111;color:#ddd;border-radius:8px 8px 0 0;padding:8px 12px;display:flex;gap:8px;align-items:center;font-size:12.5px">%s Inbox &middot; Compact</div></div><div class="cap">browser tabs at 16 px</div></div>
<div class="card"><div class="row" style="gap:18px">%s%s%s<span class="cap">avatars (110 / 56 / 32 px)</span></div></div>
<div class="card" style="background:#1E2430"><div class="row" style="gap:26px">%s</div><div class="cap" style="color:#B9C3CF">iOS home screen dock</div></div>
</div></div></div>""" % (
        m.letter, m.name, m.name, PAPER,
        k.word(h=28) if m.key == "chisel" else k.lockup(h=26, colour_symbol=not m.mono_primary),
        k.symbol(px=16, fav=True), k.symbol("dark", px=16, fav=True),
        k.avatar(110), k.avatar(56), k.avatar(32), home)


FULL = [
    ("hero", hero, "01 Landing hero at runcompact.com"),
    ("product", product, "02 Product top-left lockup"),
    ("signin", signin, "03 Sign-in page"),
    ("tabs", tabs, "04 Browser tabs"),
    ("signature", signature, "05 Sent with Compact signature"),
    ("card", card, "06 Business card"),
    ("deck", deck, "07 Investor deck cover"),
    ("social", social, "08 X / LinkedIn avatar and header"),
    ("billboard", billboard, "09 48-sheet billboard"),
]


def build():
    ms = build_marks()
    jobs = []
    rec = ms[0]
    k = Kit(rec)
    for key, fn, title in FULL:
        p = os.path.join(APP, "html", "%s_%s.html" % (rec.key, key))
        wfile(p, page(fn(k), extra_css=EXTRA, title=title))
        jobs.append(dict(src=p, out=os.path.join(APP, "%s_%s.png" % (rec.key, key)), w=1600, h=600, full=True))
    for m in ms:
        km = Kit(m)
        p = os.path.join(APP, "html", "%s_quick.html" % m.key)
        wfile(p, page(quick_sheet(km), extra_css=EXTRA, title="Compact · " + m.name))
        jobs.append(dict(src=p, out=os.path.join(APP, "%s_quick.png" % m.key), w=1600, h=600, full=True))
    render(jobs)
    print("Built all 9 applications + 3 side-by-side sheets.")


if __name__ == "__main__":
    build()
