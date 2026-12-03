"""Shared HTML page shell for sheets, mockups and the board (flat, paper, no shadows)."""
import os

from kit import ROOT, PAPER, INK, BLUE, BLUE_DARK

FONTS = "file://" + os.path.join(ROOT, "assets", "fonts")

CSS = """
@font-face{font-family:Geist;src:url('%(f)s/Geist-Variable.ttf');font-weight:100 900}
@font-face{font-family:'Geist Mono';src:url('%(f)s/GeistMono-Variable.ttf');font-weight:100 900}
*{box-sizing:border-box;margin:0;padding:0}
body{background:%(paper)s;color:%(ink)s;font-family:Geist,system-ui,sans-serif;font-size:15px;line-height:1.5;-webkit-font-smoothing:antialiased}
.sheet{width:1600px;padding:64px 72px}
.eyebrow{font-family:'Geist Mono',monospace;font-size:12px;letter-spacing:.08em;text-transform:uppercase;color:#6B6862}
.eyebrow b{color:%(blue)s;font-weight:500}
h1{font-size:44px;line-height:1.08;letter-spacing:-.025em;font-weight:600;margin:10px 0 14px}
h2{font-size:30px;line-height:1.15;letter-spacing:-.02em;font-weight:600;margin:8px 0 10px}
h3{font-size:18px;letter-spacing:-.01em;font-weight:600;margin:0 0 6px}
p{max-width:860px;color:#33312D}
.muted{color:#6B6862}
.mono{font-family:'Geist Mono',monospace;font-size:12px}
.card{background:#FFFFFF;border:1px solid #E4E1DA;border-radius:14px;padding:22px}
.stone{background:#F1EFEA}
.inkbg{background:%(ink)s;color:%(paper)s}
.bluebg{background:%(blue)s;color:#fff}
.grid{display:grid;gap:16px}
.row{display:flex;gap:16px;align-items:center}
.cap{font-family:'Geist Mono',monospace;font-size:11px;color:#6B6862;margin-top:8px;letter-spacing:.02em}
hr{border:0;border-top:1px solid #E4E1DA;margin:36px 0}
ul{padding-left:18px} li{margin:3px 0;color:#33312D}
.tag{display:inline-block;font-family:'Geist Mono',monospace;font-size:11px;border:1px solid #D9D5CC;border-radius:99px;padding:2px 9px;color:#4A4843}
.tag.on{background:%(blue)s;border-color:%(blue)s;color:#fff}
""" % dict(f=FONTS, paper=PAPER, ink=INK, blue=BLUE)


def page(body, title="Compact", extra_css="", width=None):
    w = "" if width is None else "<style>.sheet{width:%dpx}</style>" % width
    return ("<!doctype html><html><head><meta charset='utf-8'><title>%s</title><style>%s%s</style>%s</head>"
            "<body>%s</body></html>" % (title, CSS, extra_css, w, body))


def write(path, text):
    os.makedirs(os.path.dirname(path), exist_ok=True)
    with open(path, "w") as fh:
        fh.write(text)
