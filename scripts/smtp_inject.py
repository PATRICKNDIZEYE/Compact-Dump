"""Deliver a realistic HTML message with a remote image and a PDF attachment via SMTP (port 2525)."""
import smtplib, sys
from email.message import EmailMessage
to = sys.argv[1] if len(sys.argv) > 1 else "kwame@fllare.test"
m = EmailMessage()
m["From"] = "Rwanda Tech Weekly <news@rwandatech.example>"
m["To"] = to
m["Subject"] = "Rwanda Tech Weekly: Kigali data centres and mobile money APIs"
m.set_content("Plain-text fallback: Kigali data centres and mobile money APIs.")
m.add_alternative("""<html><body style="font-family:Georgia,serif;color:#222">
<h1 style="color:#0a3d62">Rwanda Tech Weekly</h1>
<p>Three stories this week:</p>
<ol><li><b>Kigali</b> adds new colocation capacity.</li><li>MTN MoMo pre-approval goes live for subscriptions.</li><li>Why data residency matters for ministries.</li></ol>
<p><img src="https://example.com/tracking-pixel.gif?u=kwame" width="1" height="1" alt="">
<img src="https://example.com/banner.png" alt="Banner" style="width:100%"></p>
<p><a href="https://example.com/read">Read the full issue</a></p>
{HOSTILE}
</body></html>""".replace("{HOSTILE}", "<style>body{background:hotpink !important}</style>" if "--hostile" in sys.argv else ""), subtype="html")
m.add_attachment(b"%PDF-1.4\n% Compact test PDF\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF\n", maintype="application", subtype="pdf", filename="Q4-Report.pdf")
with smtplib.SMTP("127.0.0.1", 2525, timeout=180) as s:
    s.set_debuglevel(1 if "-v" in sys.argv else 0)
    s.send_message(m)
print("delivered to", to)
