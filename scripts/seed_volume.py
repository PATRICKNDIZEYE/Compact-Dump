"""Seed realistic volume into elena@fllare.test: ~300 emails over 90 days (threads, labels, archive,
attachments, newsletters, notifications, invitations), 3 months of calendar, 40 contacts, ~60 files.

Run scripts/seed_demo.py first (creates the people, the first mails, events, contacts and files).
Test accounts (kwame, amara) are never touched. Elena's password comes from dev/demo_accounts.json
and is never printed.

Idempotent per section: emails are marked with the keyword $seedvol, events and contacts with a
uid starting "seedvol-", files by their planned path. A section that is already seeded is skipped.

Usage:
  python3 scripts/seed_volume.py            seed whatever is missing
  python3 scripts/seed_volume.py --reset    remove only what this script created, then exit
  python3 scripts/seed_volume.py --reseed   reset, then seed again
"""
import base64, datetime as dt, hashlib, io, json, os, random, struct, sys, urllib.error, urllib.request, uuid, zlib
from urllib.parse import urlparse

GW = "http://127.0.0.1:4000"
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
CREDS = os.path.join(ROOT, "dev", "demo_accounts.json")
DOMAIN = "fllare.test"
USER = f"elena@{DOMAIN}"
MARK_KW = "$seedvol"
UID_PREFIX = "seedvol-"
LABELS = ["Finance", "Legal", "Hiring", "Board", "Clients", "Product", "Travel"]
PRE_DIRS = {"Board", "Finance", "Brand", "Contracts"}  # created by seed_demo.py; reset keeps them

RESET = "--reset" in sys.argv or "--reseed" in sys.argv
SEED = "--reset" not in sys.argv

creds = json.load(open(CREDS)) if os.path.exists(CREDS) else {}
if USER not in creds: sys.exit(f"no password for {USER} in {CREDS}; run scripts/seed_demo.py first")
AUTH = "Basic " + base64.b64encode(f"{USER}:{creds[USER]}".encode()).decode()
CORE, MAIL = "urn:ietf:params:jmap:core", "urn:ietf:params:jmap:mail"
CAL, CONTACTS, FILES = "urn:ietf:params:jmap:calendars", "urn:ietf:params:jmap:contacts", "urn:ietf:params:jmap:filenode"

def http(path, data=None, ctype="application/json"):
    req = urllib.request.Request(GW + path, data=data, headers={"Authorization": AUTH, "Content-Type": ctype})
    try:
        with urllib.request.urlopen(req) as r: return json.loads(r.read(), strict=False)
    except urllib.error.HTTPError as e:
        sys.exit(f"HTTP {e.code} on {path}: {e.read()[:400]!r}")

session = http("/jmap/session")
A = session["primaryAccounts"][MAIL]
UPLOAD = urlparse(session["uploadUrl"].replace("{accountId}", A)).path  # Stalwart reports its own host

def call(using, calls, strict=True):
    res = http("/jmap/", json.dumps({"using": using, "methodCalls": calls}).encode())["methodResponses"]
    for name, body, _ in res:
        if name == "error" or (strict and body.get("notCreated")):
            sys.exit(f"JMAP error: {json.dumps(body)[:900]}")
    return res

def upload(data, mime):
    return http(UPLOAD, data, mime)["blobId"]

def chunks(d, n):
    items = list(d.items()) if isinstance(d, dict) else list(d)
    for i in range(0, len(items), n):
        part = items[i:i + n]
        yield dict(part) if isinstance(d, dict) else part

# =========================================================================== RESET
def reset():
    removed = {}
    ids = []
    while True:
        r = call([CORE, MAIL], [["Email/query", {"accountId": A, "filter": {"hasKeyword": MARK_KW}, "limit": 200}, "0"]])[0][1]["ids"]
        if not r: break
        for part in chunks(r, 100):
            call([CORE, MAIL], [["Email/set", {"accountId": A, "destroy": part}, "0"]], strict=False)
        ids += r
    removed["emails"] = len(ids)
    boxes = call([CORE, MAIL], [["Mailbox/get", {"accountId": A}, "0"]])[0][1]["list"]
    lab = [m["id"] for m in boxes if m["name"] in LABELS and not m.get("role") and not m.get("parentId")]
    if lab: call([CORE, MAIL], [["Mailbox/set", {"accountId": A, "destroy": lab, "onDestroyRemoveEmails": True}, "0"]], strict=False)
    removed["labels"] = len(lab)
    evs = all_events()
    mine = [e["id"] for e in evs if str(e.get("uid", "")).startswith(UID_PREFIX)]
    for part in chunks(mine, 100): call([CORE, CAL], [["CalendarEvent/set", {"accountId": A, "destroy": part}, "0"]], strict=False)
    removed["events"] = len(mine)
    cards = all_cards()
    mine = [c["id"] for c in cards if str(c.get("uid", "")).startswith(UID_PREFIX)]
    for part in chunks(mine, 100): call([CORE, CONTACTS], [["ContactCard/set", {"accountId": A, "destroy": part}, "0"]], strict=False)
    removed["contacts"] = len(mine)
    nodes = file_paths()
    want = {p for p, *_ in FILE_PLAN}
    files = [i for p, (i, t) in nodes.items() if t == "File" and p in want]
    for part in chunks(files, 100): call([CORE, FILES], [["FileNode/set", {"accountId": A, "destroy": part}, "0"]], strict=False)
    dirs = [i for p, (i, t) in nodes.items() if t == "Directory" and p in dir_paths() and p not in PRE_DIRS]
    if dirs: call([CORE, FILES], [["FileNode/set", {"accountId": A, "destroy": dirs, "onDestroyRemoveChildren": True}, "0"]], strict=False)
    removed["files"] = len(files); removed["folders"] = len(dirs)
    print("reset:", removed)

def all_events():
    ids = call([CORE, CAL], [["CalendarEvent/query", {"accountId": A}, "0"]])[0][1]["ids"]
    out = []
    for part in chunks(ids, 100):
        out += call([CORE, CAL], [["CalendarEvent/get", {"accountId": A, "ids": part, "properties": ["id", "uid", "title", "start"]}, "0"]])[0][1]["list"]
    return out

def all_cards():
    ids = call([CORE, CONTACTS], [["ContactCard/query", {"accountId": A}, "0"]])[0][1]["ids"]
    out = []
    for part in chunks(ids, 100):
        out += call([CORE, CONTACTS], [["ContactCard/get", {"accountId": A, "ids": part}, "0"]])[0][1]["list"]
    return out

def file_paths():
    nodes = call([CORE, FILES], [["FileNode/get", {"accountId": A, "ids": None}, "0"]])[0][1]["list"]
    by = {n["id"]: n for n in nodes}
    def path(n):
        p = [n["name"]]
        while n.get("parentId"): n = by[n["parentId"]]; p.append(n["name"])
        return "/".join(reversed(p))
    return {path(n): (n["id"], n["@type"]) for n in nodes}

def dir_paths():
    s = set()
    for p, *_ in FILE_PLAN:
        parts = p.split("/")[:-1]
        for i in range(1, len(parts) + 1): s.add("/".join(parts[:i]))
    return s

# =========================================================================== FILE GENERATORS
BIZ = [
    "Revenue for the quarter came in 6% ahead of plan, driven by expansion in existing accounts.",
    "Net revenue retention held at 112% and gross churn stayed under 1.4% per month.",
    "Headcount remains flat against plan; two engineering roles and one account executive are open.",
    "Cloud spend is up 14% following the storage migration and is expected to normalise by March.",
    "The security review identified no critical findings and four medium items, all with owners and dates.",
    "Customer onboarding time fell from 19 days to 11 days after the new migration guide shipped.",
    "We recommend approving the revised vendor terms, subject to a 30-day export window on termination.",
    "Support response times improved, with the median first reply now at 38 minutes.",
    "The pipeline for next quarter stands at 3.1x coverage, weighted toward mid-market accounts.",
    "Open risks: delivery dates for the March release, concentration in two large renewals, and FX exposure.",
    "Decisions needed: approve the travel reduction, confirm the pricing change, and sign off the hiring plan.",
    "Next steps are listed with owners below; progress will be reviewed at the next leadership meeting.",
]

def pdf_bytes(title, lines):
    def esc(s): return s.replace("\\", "\\\\").replace("(", "\\(").replace(")", "\\)").encode("latin-1", "replace").decode("latin-1")
    wrapped = []
    for l in lines:
        while len(l) > 88:
            cut = l.rfind(" ", 0, 88); cut = cut if cut > 0 else 88
            wrapped.append(l[:cut]); l = l[cut:].lstrip()
        wrapped.append(l)
    pages, cur = [], []
    for l in wrapped:
        cur.append(l)
        if len(cur) >= 46: pages.append(cur); cur = []
    if cur or not pages: pages.append(cur)
    objs = []
    def add(b): objs.append(b); return len(objs)
    add(b"<< /Type /Catalog /Pages 2 0 R >>")
    add(b"")  # pages placeholder
    font = add(b"<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>")
    bold = add(b"<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold >>")
    kids = []
    for pi, pl in enumerate(pages):
        s = "BT /F2 20 Tf 56 780 Td (%s) Tj ET\n" % esc(title) if pi == 0 else ""
        y = 744 if pi == 0 else 780
        s += "BT /F1 11 Tf 56 %d Td 15 TL\n" % y
        for l in pl: s += "(%s) Tj T*\n" % esc(l)
        s += "ET\nBT /F1 9 Tf 56 36 Td (Meridian - confidential - page %d of %d) Tj ET\n" % (pi + 1, len(pages))
        sb = s.encode("latin-1", "replace")
        c = add(b"<< /Length %d >>\nstream\n" % len(sb) + sb + b"endstream")
        p = add(("<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Contents %d 0 R /Resources << /Font << /F1 %d 0 R /F2 %d 0 R >> >> >>" % (c, font, bold)).encode())
        kids.append(p)
    objs[1] = ("<< /Type /Pages /Count %d /Kids [%s] >>" % (len(kids), " ".join("%d 0 R" % k for k in kids))).encode()
    out = b"%PDF-1.4\n"; offs = []
    for i, o in enumerate(objs, 1):
        offs.append(len(out)); out += b"%d 0 obj\n" % i + o + b"\nendobj\n"
    x = len(out)
    out += b"xref\n0 %d\n0000000000 65535 f \n" % (len(objs) + 1)
    for o in offs: out += b"%010d 00000 n \n" % o
    out += b"trailer\n<< /Size %d /Root 1 0 R >>\nstartxref\n%d\n%%%%EOF\n" % (len(objs) + 1, x)
    return out

def doc_lines(title, seed):
    r = random.Random(seed)
    lines = ["Prepared by Elena Marsh, Chief Operating Officer", "", "Summary", ""]
    lines += r.sample(BIZ, 4) + ["", "Detail", ""]
    for i, s in enumerate(r.sample(BIZ, 6), 1): lines += ["%d. %s" % (i, s), ""]
    lines += ["Table: key figures", "  Metric                 Plan        Actual", "  Revenue ($k)           %-11d %d" % (r.randint(900, 1400), r.randint(900, 1500)),
              "  Gross margin (%%)       %-11d %d" % (r.randint(70, 78), r.randint(70, 80)), "  Cash runway (months)   %-11d %d" % (r.randint(20, 26), r.randint(20, 27))]
    return lines

def gen_docx(title, seed):
    from docx import Document
    r = random.Random(seed); d = Document(); d.add_heading(title, 0)
    d.add_paragraph("Owner: Elena Marsh   |   Status: Draft for review")
    d.add_heading("Summary", 1)
    for s in r.sample(BIZ, 3): d.add_paragraph(s)
    d.add_heading("Details", 1)
    for s in r.sample(BIZ, 4): d.add_paragraph(s, style="List Bullet")
    t = d.add_table(rows=1, cols=3); t.style = "Light List"
    for c, h in zip(t.rows[0].cells, ["Item", "Owner", "Due"]): c.text = h
    for item, own in [("Finalise numbers", "Priya"), ("Legal review", "Lucas"), ("Share with board", "Elena"), ("Customer comms", "Tom")]:
        row = t.add_row().cells; row[0].text, row[1].text, row[2].text = item, own, "Week %d" % r.randint(1, 6)
    d.add_paragraph(); d.add_paragraph(r.choice(BIZ))
    b = io.BytesIO(); d.save(b); return b.getvalue()

def gen_xlsx(title, seed):
    from openpyxl import Workbook
    from openpyxl.styles import Font
    r = random.Random(seed); wb = Workbook(); ws = wb.active; ws.title = "Summary"
    t = title.lower()
    if "cap table" in t:
        ws.append(["Holder", "Class", "Shares", "Ownership %"]); rows = [("Founders", "Common", 5200000), ("Grant Capital", "Series A", 1800000), ("Employee pool", "Options", 900000), ("Angels", "Seed", 600000)]
        for h, c, s in rows: ws.append([h, c, s])
        n = len(rows) + 1
        for i in range(2, n + 1): ws.cell(i, 4, f"=C{i}/SUM($C$2:$C${n})"); ws.cell(i, 4).number_format = "0.0%"
        ws.append(["Total", "", f"=SUM(C2:C{n})"])
    elif "hiring" in t:
        ws.append(["Role", "Team", "Level", "Target start", "Status", "Salary band ($k)"])
        for role, team in [("Backend Engineer", "Engineering"), ("Account Executive", "Sales"), ("Product Designer", "Design"), ("Data Analyst", "Finance"), ("Support Specialist", "Customer"), ("Engineering Manager", "Engineering"), ("Security Engineer", "Engineering")]:
            ws.append([role, team, r.choice(["Mid", "Senior"]), f"2026-{r.randint(1, 6):02d}-01", r.choice(["Open", "Interviewing", "Offer out"]), r.randrange(80, 160, 5)])
    else:
        ws.append(["Line", "Plan", "Forecast", "Variance"])
        for i, ln in enumerate(["Headcount", "Cloud infrastructure", "Software & tools", "Marketing", "Travel", "Professional fees", "Facilities", "Training"], 2):
            p = r.randrange(40, 1300, 10) * 1000; ws.append([ln, p, int(p * r.uniform(0.85, 1.15))]); ws.cell(i, 4, f"=C{i}-B{i}")
        ws.append(["Total", "=SUM(B2:B9)", "=SUM(C2:C9)", "=SUM(D2:D9)"])
        for c in ws[10]: c.font = Font(bold=True)
        for row in ws.iter_rows(min_row=2, min_col=2, max_col=4):
            for c in row: c.number_format = "#,##0"
    for c in ws[1]: c.font = Font(bold=True)
    for col in "ABCDEF": ws.column_dimensions[col].width = 22
    b = io.BytesIO(); wb.save(b); return b.getvalue()

def gen_png(title, seed):
    import matplotlib; matplotlib.use("Agg")
    import matplotlib.pyplot as plt
    r = random.Random(seed); INK, GREY = "#1f3a8a", "#8b8b8b"
    fig, ax = plt.subplots(figsize=(7.2, 4), dpi=110)
    fig.patch.set_facecolor("#fbfaf7"); ax.set_facecolor("#fbfaf7")
    months = ["Jun", "Jul", "Aug", "Sep", "Oct", "Nov"]
    v = [r.uniform(80, 100)]
    for _ in range(5): v.append(v[-1] * r.uniform(1.0, 1.12))
    if "logo" in title.lower() or "palette" in title.lower():
        cols = [INK, "#0f172a", "#e8e4da", "#b45309", "#2f6f4f", "#fbfaf7"]
        for i, c in enumerate(cols): ax.add_patch(plt.Rectangle((i, 0), 0.92, 1, color=c, ec="#cfcabd"))
        ax.set_xlim(0, 6); ax.set_ylim(0, 1); ax.axis("off")
    elif r.random() < 0.5:
        ax.bar(months, v, color=INK, width=0.6); ax.set_ylabel("$k")
    else:
        ax.plot(months, v, color=INK, lw=2.2, marker="o"); ax.set_ylabel("$k")
    if ax.axison:
        for s in ("top", "right"): ax.spines[s].set_visible(False)
        ax.grid(axis="y", color="#e2dfd6", lw=0.8); ax.set_axisbelow(True); ax.tick_params(colors=GREY)
    ax.set_title(title, loc="left", fontsize=12, color="#111")
    b = io.BytesIO(); fig.savefig(b, format="png", facecolor=fig.get_facecolor()); plt.close(fig); return b.getvalue()

MIME = {"pdf": "application/pdf", "png": "image/png", "md": "text/markdown", "txt": "text/plain", "csv": "text/csv",
        "docx": "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
        "xlsx": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"}
_cache = {}
def generate(name):
    """Real file bytes for a given file name, chosen by extension."""
    if name in _cache: return _cache[name]
    ext = name.rsplit(".", 1)[1]; title = name.rsplit(".", 1)[0]; seed = int(hashlib.md5(name.encode()).hexdigest()[:8], 16)
    if ext == "pdf" and title.startswith(("Receipt", "Cloudway invoice", "Invoice", "Itinerary", "Hotel", "Train")):
        r = random.Random(seed); amt = r.uniform(120, 4900)
        lines = ["Meridian Ltd - Elena Marsh", "", "Document: " + title, "Date: see email", "", "Description                         Qty      Amount",
                 "Service fee                         1        $%.2f" % (amt * 0.85), "Taxes                               1        $%.2f" % (amt * 0.15), "", "Total                                        $%.2f" % amt, "",
                 "Payment method: Visa ending 4417", "Thank you for your business."]
        b = pdf_bytes(title, lines)
    elif ext == "pdf": b = pdf_bytes(title, doc_lines(title, seed))
    elif ext == "docx": b = gen_docx(title, seed)
    elif ext == "xlsx": b = gen_xlsx(title, seed)
    elif ext == "png": b = gen_png(title, seed)
    else:
        r = random.Random(seed); b = ("# %s\n\n%s\n\n- %s\n- %s\n- %s\n" % (title, r.choice(BIZ), *r.sample(BIZ, 3))).encode()
    _cache[name] = (b, MIME[ext]); return _cache[name]

# =========================================================================== PEOPLE
COLL = {  # key: (name, role)
    "sofia": ("Sofia Reyes", "Head of Product"), "marcus": ("Marcus Lindqvist", "VP Engineering"),
    "priya": ("Priya Natarajan", "Finance Director"), "tom": ("Tom Becker", "Head of Sales"),
    "aiko": ("Aiko Tanaka", "Design Lead"), "grace": ("Grace Mwangi", "People & Operations"),
    "lucas": ("Lucas Moreau", "Legal Counsel"),
}
ELENA = {"name": "Elena Marsh", "email": USER}
def colleague(k): return {"name": COLL[k][0], "email": f"{k}@{DOMAIN}", "sig": f"\n\n{COLL[k][0]}\n{COLL[k][1]}"}

COMPANIES = {  # name: (domain, [(person, title, phone, existing?)])
    "Northwind": ("northwind.example", [("Hannah Cole", "Procurement Lead", "+1 415 555 0142"), ("Jacob Osei", "VP Operations", "+1 415 555 0177"), ("Ingrid Larsen", "IT Director", "+1 415 555 0118"), ("Marta Silva", "Finance Manager", "+1 415 555 0163")]),
    "Halden & Co": ("halden.example", [("Daniel Weber", "Partner", "+49 30 5550 1987"), ("Sana Qureshi", "Senior Associate", "+49 30 5550 1932"), ("Felix Brandt", "Managing Director", "+49 30 5550 1901"), ("Leona Voss", "Office Manager", "+49 30 5550 1955")]),
    "Brightlane": ("brightlane.example", [("Amina Diallo", "CTO", "+33 1 5550 2290"), ("Pierre Dufour", "Head of Procurement", "+33 1 5550 2244"), ("Chloe Martin", "Product Manager", "+33 1 5550 2271"), ("Yusuf Aydin", "Engineering Lead", "+33 1 5550 2203")]),
    "Grant Capital": ("grantcapital.example", [("Oliver Grant", "Board member", "+44 20 5550 7781"), ("Eleanor Fitch", "Principal", "+44 20 5550 7742"), ("Rohan Mehta", "Investment Associate", "+44 20 5550 7765"), ("Beatrice Holm", "Chief of Staff", "+44 20 5550 7710")]),
    "Cloudway": ("cloudway.example", [("Mei Lin", "Account Manager", "+65 5550 3321"), ("Anders Nygaard", "Solutions Architect", "+65 5550 3350"), ("Tariq Hassan", "Support Director", "+65 5550 3388"), ("Olivia Park", "Billing Specialist", "+65 5550 3302")]),
    "Costa Design": ("costadesign.example", [("Rafael Costa", "Founder", "+55 11 5550 4410"), ("Camila Rocha", "Creative Director", "+55 11 5550 4432"), ("Mateo Alvarez", "Senior Designer", "+55 11 5550 4451"), ("Lucia Ferreira", "Studio Manager", "+55 11 5550 4467")]),
    "Orbis Logistics": ("orbislogistics.example", [("Kenji Watanabe", "COO", "+81 3 5550 2210"), ("Nadia Petrova", "Head of Data", "+81 3 5550 2234"), ("Samuel Adeyemi", "Operations Manager", "+81 3 5550 2258"), ("Isla Campbell", "Procurement Analyst", "+81 3 5550 2279")]),
    "Kestrel Analytics": ("kestrelanalytics.example", [("Priscilla Okafor", "CEO", "+1 212 555 0190"), ("Gabriel Moretti", "Head of Partnerships", "+1 212 555 0172"), ("Noor Rahman", "Data Engineer", "+1 212 555 0146"), ("Victor Lang", "Customer Success Lead", "+1 212 555 0129")]),
    "Meridian Health": ("meridianhealth.example", [("Dr. Anika Rao", "Chief Medical Officer", "+61 2 5550 6601"), ("Liam O'Connor", "Director of IT", "+61 2 5550 6634"), ("Zara Ahmed", "Compliance Officer", "+61 2 5550 6678"), ("Tomas Novak", "Operations Lead", "+61 2 5550 6650")]),
    "Tallis Foods": ("tallisfoods.example", [("Greta Johansson", "Managing Director", "+46 8 5550 3300"), ("Emeka Eze", "Head of Supply Chain", "+46 8 5550 3322"), ("Clara Bianchi", "Finance Controller", "+46 8 5550 3344"), ("Hugo Peeters", "Marketing Manager", "+46 8 5550 3366")]),
}
CONTACT_NOTES = ["Prefers a short call over email. Best before 11:00.", "Met at the annual partner summit. Interested in the analytics add-on.",
                 "Decision maker on renewals. Copy the finance contact on all quotes.", "Introduced by Oliver Grant.", "Asked for a named support contact.",
                 "Sensitive about data retention terms; loop in Lucas early.", "Runs the pilot on their side. Weekly check-in on Thursdays."]
def ext_person(co, i):
    n, t, ph = COMPANIES[co][1][i]
    local = ".".join(w.lower().replace("'", "").replace(".", "") for w in n.split() if w.lower() != "dr.")
    return {"name": n, "email": f"{local}@{COMPANIES[co][0]}", "sig": f"\n\nBest regards,\n{n}\n{t}, {co}", "co": co}
# the first six people already exist in seed_demo.py with their own addresses
KNOWN = {"Hannah Cole": "hannah.cole@northwind.example", "Daniel Weber": "d.weber@halden.example", "Mei Lin": "mei@cloudway.example",
         "Oliver Grant": "oliver@grantcapital.example", "Amina Diallo": "amina.diallo@brightlane.example", "Rafael Costa": "rafael@costadesign.example"}
def person(co, i):
    p = ext_person(co, i)
    if p["name"] in KNOWN: p["email"] = KNOWN[p["name"]]
    return p
def first(p): return p["name"].split()[0] if not p["name"].startswith("Dr.") else p["name"].split()[1]

# =========================================================================== EMAIL CONTENT
# Internal threads: (subject, label, colleague keys, [(msg_index, file)], [bodies alternating other/Elena]); {n}=their first name
INT_THREADS = [
    ("{q} budget: final numbers before the board", "Finance", ["priya"], [(0, "{q} budget v3.xlsx")], [
        "Hi Elena,\n\nAttached is the revised {q} budget. Headcount is flat, but cloud spend is up 14% after the storage migration. I've marked the two lines I'd like your call on before it goes to the board.\n\nCan we take 20 minutes tomorrow morning?",
        "Thanks {n}. Let's do 9:30. I'd rather keep the storage line and trim travel. Can you model that version too?",
        "Done. Both versions are in the folder. The travel cut gets us back under plan by 2.1%.",
        "Perfect, that's the one I'll take to the board."]),
    ("Launch checklist for the {rel} release", "Product", ["sofia"], [], [
        "Elena,\n\nWe're on track for the {rel} release. Three items are still open:\n\n1. Pricing page copy (Tom)\n2. Security review sign-off (Lucas)\n3. Migration guide for existing customers (Aiko + Marcus)\n\nI'll run a go/no-go on Friday at 15:00.",
        "Thanks Sofia. Can you flag the security review earlier if it slips? I'd rather know on Wednesday than Friday.",
        "Will do. Lucas expects the sign-off by Wednesday noon, so we'll know quickly."]),
    ("Contract redlines: {co2}", "Legal", ["lucas"], [(0, "{co2} MSA redlines summary.pdf")], [
        "Elena,\n\n{co2} came back with redlines on liability and data retention. Liability is fine. On retention they want 30 days after termination; we offer 90. I suggest we accept 30 with an export window. Summary attached.",
        "Agreed on 30 days with a 14-day export window. Please send the final version.",
        "Final version sent to their counsel this morning. I'll let you know as soon as it's countersigned."]),
    ("Engineering offsite: agenda draft", "Product", ["marcus"], [(0, "Offsite agenda.docx")], [
        "Draft agenda for the engineering offsite is attached. Day one is architecture and reliability, day two is the roadmap with Sofia. Anything you want added before I share it with the team?",
        "Add a session on on-call load. It keeps coming up in the 1:1s.",
        "Good call. I'll give it 45 minutes on day one and ask Priya to join for the cost discussion."]),
    ("Brand guidelines v2 review", "Product", ["aiko"], [(0, "Brand guidelines v2.pdf")], [
        "Hi Elena,\n\nBrand guidelines v2 are ready for your review. The main changes are a simpler colour set, clearer rules for the logo clear space, and new templates for decks and one-pagers. I'd like to publish on Monday.",
        "This looks great. One request: add a short section on how we write about customers, with a couple of examples.",
        "Added. I've also put the templates in Files > Brand."]),
    ("Hiring plan {q}", "Hiring", ["grace"], [(0, "Hiring plan {q}.xlsx")], [
        "Morning Elena,\n\nHere's the hiring plan for {q}: seven roles, four already in process. The sheet shows target start dates and salary bands. Engineering Manager is the one I'm least sure we can close on time.",
        "Let's prioritise the account executive and the backend engineer, and hold the data analyst until the budget is final.",
        "Understood. I'll tell the agencies and update the plan today."]),
    ("Offer for the {role} role", "Hiring", ["grace"], [(2, "Offer letter - {role}.pdf")], [
        "Elena, the panel unanimously recommends the candidate for {role}. Proposed base is at the 60th percentile of the band, plus the standard equity grant. Can I get your approval to send the offer?",
        "Approved. Please move quickly, I know they have another process running.",
        "Offer letter attached. I'll call them at 16:00 and share their response."]),
    ("Interview feedback: {role}", "Hiring", ["grace", "marcus"], [], [
        "Hi Elena, quick summary of today's interviews for the {role} role. Strong on fundamentals and communication, a little light on system design. Scores are in the tracker. I'd move them to the final round.",
        "Agree. Let's schedule the final round with Sofia and me next week."]),
    ("Board pack: draft for {mon}", "Board", ["priya", "sofia"], [(0, "Board pack - {mon}.pdf")], [
        "Elena, the draft board pack is attached. The trading update and financials are done; product and hiring sections are still waiting on final numbers. Please comment by Wednesday so we can circulate on Thursday.",
        "Read it twice. Tighten the trading update to one page and add a slide on customer concentration.",
        "Done and re-attached. The concentration slide shows the top five customers at 38% of revenue.",
        "Good. Send it out."]),
    ("Security review: findings and owners", "Product", ["marcus", "lucas"], [(1, "Security review findings.docx")], [
        "Elena, the external security review is complete: no critical findings, four medium. Each item has an owner and a date in the attached document. Two of them touch the mail pipeline and need sign-off from you before we change retention behaviour.",
        "Thanks. I'll read it tonight and confirm in the morning. Is anything blocking the March release?",
        "No blockers. Items 2 and 3 should be fixed before launch but don't gate it."]),
    ("Pricing change: {rel} plans", "Product", ["sofia", "tom"], [], [
        "Hi Elena,\n\nWe'd like to simplify pricing to three plans with annual discounts of 15%. Tom has modelled the impact on the pipeline and expects a small drop in conversion offset by higher average contract value.",
        "I'm in favour but want to grandfather existing customers for twelve months. Can you size what that costs?",
        "About $38k over the year. I've added it to the model.",
        "Fine. Let's take it to the leadership meeting on Monday."]),
    ("Expense policy update", "Finance", ["priya"], [(0, "Expense policy.docx")], [
        "Elena, I've updated the expense policy: a clearer per-diem table, a $150 cap for team meals, and a requirement to book travel through the portal. Attached for your approval before it goes to everyone.",
        "Looks reasonable. Please make the approval limits explicit for managers and then send it."]),
    ("Q&A before the all-hands", "Product", ["grace", "sofia"], [], [
        "Elena, we collected 23 questions for the all-hands. The most common are about hiring, the roadmap and bonus timing. I've grouped them in a doc. Do you want to see the answers before Friday?",
        "Yes please, send me the draft answers tomorrow. I'll take the hiring and bonus ones.",
        "Will do. Sofia has taken the roadmap answers."]),
    ("Customer escalation: {co2}", "Clients", ["tom", "marcus"], [], [
        "Elena, heads up: {co2} reported slow search for a few hours this morning. Marcus's team traced it to a bad index rebuild and has fixed it. I'll call their lead this afternoon with a short written summary.",
        "Thanks Tom. Please offer a call with me if they want one, and make sure the summary says what we are changing so it doesn't repeat.",
        "Agreed. Marcus is adding an alert and a rebuild guard and I'll include both in the note."]),
    ("Pipeline review: {q}", "Clients", ["tom"], [(0, "Pipeline {q}.xlsx")], [
        "Hi Elena,\n\nPipeline for {q} is at 3.1x coverage, weighted toward mid-market. The two large renewals are the main risk. Spreadsheet attached with stage, owner and close dates.",
        "Thanks. Let's spend half of Monday's meeting on the two renewals. What would help you most from me?",
        "An executive call with each of them. I'll set them up."]),
    ("Design review notes: onboarding", "Product", ["aiko", "sofia"], [(0, "Onboarding flow - review.png")], [
        "Notes from today's design review are below. We simplified the first-run to three steps and moved the import choice to the end. Attached is the revised flow. Next review is Thursday.",
        "Nice, the new flow is much clearer. Could we test it with two customers before launch?",
        "Yes, Sofia is lining up Brightlane and Orbis for sessions next week."]),
    ("Vendor contract: Cloudway renewal", "Finance", ["priya", "lucas"], [], [
        "Elena, the Cloudway contract renews on the 1st. They offered 8% off for a two-year commit. Priya's model shows we'd save about $41k but lose flexibility on storage tiers. My view is to take a one-year term and negotiate the tiers.",
        "I agree on one year. Priya, can you push for the tier flexibility and a price cap for year two?",
        "On it. I'll come back with their answer this week."]),
    ("Office move: options and costs", "Finance", ["grace", "priya"], [(0, "Office options comparison.xlsx")], [
        "Hi Elena, I've compared three options for the new office: stay, a smaller space with flexible desks, or a co-working deal. The spreadsheet shows cost per seat and flexibility. My recommendation is the flexible-desk option.",
        "Thanks Grace. Let's discuss on Thursday. I'd like to know how the team feels about it before deciding."]),
    ("Customer advisory board: invite list", "Clients", ["sofia", "tom"], [], [
        "Elena, here is the proposed list for the first customer advisory board: eight companies across industries, with Northwind, Brightlane and Kestrel Analytics as anchors. We'd hold the first session in the new year, 90 minutes online.",
        "Good mix. Add one smaller customer so we hear from a different kind of team. And please keep it to eight people."]),
    ("Data retention policy: draft", "Legal", ["lucas"], [(0, "Data retention policy - draft.docx")], [
        "Elena, draft data retention policy attached. Key points: 90 days for deleted mail, 30 days after contract termination with a 14-day export window, and annual review. I'd like your view before it goes to Marcus.",
        "Fine with the structure. Make sure the export window language matches what we offered Halden.",
        "Good catch, aligned. Final version attached."]),
    ("Customer success: renewals next quarter", "Clients", ["tom"], [], [
        "Quick summary of renewals next quarter: 14 accounts, $1.2M ARR, nine with a healthy usage trend, three flagged for low engagement, two with open support issues. I'll share a plan per account by Friday.",
        "Good. Please include named executive sponsors from our side on the five largest."]),
    ("Team survey results", "Hiring", ["grace"], [(0, "Team survey results.pdf")], [
        "Hi Elena, the quarterly survey results are attached. Engagement is up four points, workload is the lowest scoring item, and managers are rated highly. Suggested focus areas are on-call load and meeting hygiene.",
        "Thanks Grace. Please present it at leadership on Monday and propose two concrete changes."]),
    ("Budget approval: tooling", "Finance", ["marcus", "priya"], [], [
        "Elena, Marcus needs approval for a $24k annual observability tool. Priya has found offsets in the software line, so it's net neutral. I'm comfortable with it.",
        "Approved. Marcus, please set up a review at six months to check we actually use it."]),
    ("Customer story: draft for review", "Clients", ["aiko", "tom"], [(0, "Customer story - Brightlane.pdf")], [
        "Elena, draft customer story with Brightlane attached. Amina has approved the quotes. We'd like to publish on Tuesday with a short post and email.",
        "It reads well. Change the headline to focus on the 40% faster onboarding. Then good to go."]),
]
INT_SINGLES = [
    ("Out of office: Friday", None, "grace", "Hi Elena, just a note that I'm out on Friday for a family event. Priya has my approvals and Marcus covers the new starters. Back Monday."),
    ("Weekly leadership notes", None, "sofia", "Notes from this week's leadership meeting are in the shared doc. Three actions are yours: confirm the offsite date, approve the pricing page, and meet the Northwind team. Let me know if I missed anything."),
    ("Quick question on the roadmap deck", "Product", "sofia", "Do you want the roadmap deck at full detail for the board, or a one-page summary with an appendix? I'm leaning towards the second."),
    ("Invoice approval needed", "Finance", "priya", "Elena, two invoices need your approval before payment run on Thursday: design agency ($6,200) and legal fees ($3,450). Both are within budget."),
    ("Incident report: slow search on Tuesday", "Product", "marcus", "Summary of Tuesday's incident: a bad index rebuild slowed search for about three hours. No data was lost. We've added an alert and a guard on rebuilds, and I'll walk the team through the details on Thursday."),
    ("New logo files in the brand folder", "Product", "aiko", "I've uploaded the final logo files, including dark and light versions, to Files > Brand. Please use these for the board deck."),
    ("Lunch Thursday?", None, "tom", "Elena, free for lunch on Thursday? I'd like to talk through the Q1 targets before the sales kickoff."),
    ("References for the candidate", "Hiring", "grace", "Both references for the account executive finalist were excellent. I've put the notes in the hiring folder."),
    ("Updated NDA template", "Legal", "lucas", "I've updated the mutual NDA template: shorter term, clearer definition of confidential information, and a carve-out for residual knowledge removed at the request of two partners. Attached in Files > Legal."),
    ("Payroll run confirmed", "Finance", "priya", "Payroll for this month has been processed. Totals are in line with forecast. Let me know if you want the summary."),
    ("Thanks for the all-hands", None, "grace", "Great all-hands today. Lots of positive comments on the clarity of your update. A few people asked for the slides, so I've shared them."),
    ("Heads up: customer call moved", "Clients", "tom", "The call with Kestrel Analytics moved to Thursday at 14:00. I've updated your calendar. Same agenda."),
    ("Dependency upgrade scheduled", "Product", "marcus", "We're upgrading a core dependency on Saturday morning. Expected downtime is under ten minutes. I'll post the status page notice today."),
    ("Draft: customer newsletter", None, "aiko", "Draft of the customer newsletter is in the doc. It leads with the new migration guide and a short note from you. Can you read it before Wednesday?"),
    ("Referral from Oliver", "Clients", "tom", "Oliver Grant introduced us to a logistics company that is interested in a pilot. I've booked a first call for next week. Do you want to join?"),
    ("Visa letters for the offsite", "Travel", "grace", "Visa support letters are ready for the three team members travelling to the offsite. Flights and hotel are booked through the portal."),
    ("Feedback on the investor update", "Board", "priya", "Elena, a few edits on the investor update: I'd lead with ARR and retention, move hiring lower, and add a line on cash runway. Track changes in the doc."),
    ("Anniversary: Marcus, 5 years", None, "grace", "A reminder that Marcus hits five years next Tuesday. I've ordered a small gift and arranged a team lunch. Would you say a few words?"),
    ("Training budget request", "Finance", "sofia", "Can I get approval for $3,000 for a product leadership course for two PMs? It fits within the training budget."),
    ("Calendar clash on Wednesday", None, "tom", "I noticed the board prep and the Kestrel call overlap on Wednesday. I can move the call to 16:00 if that helps."),
]
# External threads: (subject, label, [(msg_index, file)], bodies alternating them/Elena)
EXT_THREADS = [
    ("{co}: renewal terms for next year", "Clients", [(0, "{co} renewal proposal.pdf")], [
        "Hi Elena,\n\nThanks for the call last week. We'd like to renew for three years at 180 seats and ask for a 12% discount and a named support contact. Can you send an updated proposal?",
        "Thanks {n}. We can do 9% plus a named support contact. Tom will send a revised proposal today.",
        "That works for us in principle. Please include the SLA language we discussed.",
        "Included. The updated proposal is attached to Tom's email."]),
    ("Re: Quarterly business review with {co}", "Clients", [(0, "{co} QBR deck.pdf")], [
        "Hi Elena, ahead of our QBR I've attached the usage summary. Active users are up 22% and ticket volume is down 15%. We'd like to talk about the roadmap for integrations and reporting.",
        "Thanks {n}. Those numbers are great. I'll bring Sofia to cover the roadmap. Does Thursday at 15:00 still work?",
        "Thursday works. See you then."]),
    ("Introduction: {co} and Meridian", "Clients", [], [
        "Dear Elena,\n\nOliver Grant suggested I get in touch. We're evaluating options for our team email and workspace and your approach to privacy caught our attention. Would you have time for a 30-minute call next week?",
        "Hi {n}, nice to hear from you and thank you to Oliver. I'd be happy to talk. Tom Becker will join to cover pricing. Would Tuesday at 11:00 work?",
        "Tuesday at 11:00 is perfect. I'll send a short list of requirements beforehand."]),
    ("Pilot proposal: {co}", "Clients", [(1, "{co} pilot plan.docx")], [
        "Hi Elena, we'd like to run a 60-day pilot with 40 users in our operations team. Success measures would be migration time, support tickets and user satisfaction. Is that something you'd support?",
        "Absolutely. I've attached a draft pilot plan with milestones and a named contact on our side. Please edit anything that doesn't match your expectations.",
        "Thank you, this is almost exactly what we need. I've added two stakeholders and will confirm the start date by Friday."]),
    ("Invoice question: {co}", "Finance", [(0, "Invoice {inv}.pdf")], [
        "Hello Elena, we have a question about invoice {inv}: the seat count shows 212 but our contract says 200. Could you check?",
        "Thanks for flagging, {n}. You're right, the extra twelve seats were a trial that should have been credited. Priya is issuing a credit note today.",
        "Thank you for sorting it out so quickly."]),
    ("Security questionnaire from {co}", "Legal", [(0, "{co} security questionnaire.xlsx")], [
        "Hi Elena, our compliance team needs the attached security questionnaire completed before we sign. It covers encryption, access control and incident response. Deadline is end of next week.",
        "Thanks {n}. Marcus and Lucas will complete it and I'll review. You'll have it by Wednesday.",
        "Received, thank you. Our team will review it and revert with any follow-ups."]),
    ("Feature request: shared mailboxes ({co})", "Product", [], [
        "Hi Elena, our support team would love shared mailboxes with assignment and internal comments. It's the main gap versus our current setup. Is it on your roadmap?",
        "Good timing: Sofia is scoping it now. I'll ask her to include you in the design feedback sessions.",
        "That would be great. We'd happily share how we work today."]),
    ("Contract signature: {co} order form", "Legal", [(1, "{co} order form - signed.pdf")], [
        "Hi Elena, please find our signed order form attached. Could you countersign and send back the final version for our records?",
        "Countersigned and attached. Welcome aboard, {n}. Our onboarding lead will contact you tomorrow.",
        "Thank you. Looking forward to the kickoff."]),
    ("Meeting follow-up: {co}", "Clients", [], [
        "Dear Elena, thanks for the time today. To recap: we agreed to share data export samples, schedule a technical session with our engineers, and review pricing options next week. Please correct anything I've missed.",
        "Your recap is accurate. I'll ask Marcus to set up the technical session and Tom will send pricing options by Monday."]),
    ("Partnership: co-marketing with {co}", "Clients", [(0, "{co} co-marketing outline.docx")], [
        "Hi Elena, we'd like to explore a joint webinar and case study. Outline attached: three sessions over two months, shared leads and equal promotion. Would you be open to this?",
        "Open to it. Our concern is lead sharing: we'd prefer opt-in only. Otherwise the outline looks good. Aiko will join to plan the content.",
        "Opt-in only works for us. I'll update the outline."]),
    ("Migration plan for {co}", "Product", [(1, "{co} migration plan.pdf")], [
        "Hello Elena, we're ready to start migrating mailboxes. Could you confirm the plan and the cutover window?",
        "Yes. Plan attached. We suggest migrating in three waves over two weeks, with the cutover on a weekend. Marcus's team will be on standby.",
        "Plan approved by our IT team. Wave one begins Monday."]),
    ("Board materials for {mon}", "Board", [(0, "Board materials - {mon}.pdf")], [
        "Elena, please find the investor materials attached for the {mon} meeting. I'd particularly like your view on the hiring plan and the cash position before we meet. Happy to discuss by phone.",
        "Thanks Oliver. I'll prepare answers on both and share an update on churn as well.",
        "Perfect. See you at the meeting."]),
    ("Quote for annual support plan: {co}", "Finance", [(1, "Support plan quote - {co}.pdf")], [
        "Hi Elena, could you send a quote for the premium support plan for our 120 seats? We'd like 24x7 coverage and a named engineer.",
        "Quote attached, {n}. It includes 24x7 coverage and a named engineer. Happy to adjust the scope.",
        "Thanks, we'll review internally and get back to you."]),
]
EXT_SINGLES = [
    ("Thanks for the demo", "Clients", "Hi Elena, thank you for the demo yesterday. The team liked the search and the calendar views. We'll discuss internally and come back with questions next week."),
    ("Following up on our conversation", "Clients", "Dear Elena, a quick note to follow up on our conversation. We are still interested and are waiting on budget approval. I expect to have an answer in two weeks."),
    ("Updated contact details", None, "Hello Elena, please note our new billing contact and address for invoices. The accounts payable mailbox has changed. Thank you."),
    ("Invitation to our customer event", "Clients", "Dear Elena, we'd be delighted to have you speak at our customer event in the spring. It's a half-day conference with about 200 attendees. Let me know if you'd consider it."),
    ("Case study approval", "Clients", "Hi Elena, our communications team has approved the case study text. A couple of small edits to the quotes are attached. Fine to publish once you've reviewed them."),
    ("Question about data export", "Product", "Hello Elena, can you tell us how export works if we leave? Our legal team asked for a clear description including formats and timing."),
    ("Reference call request", "Clients", "Hi Elena, a prospect asked for a reference. Would you be willing to take a call with them next week? Happy to arrange a time that suits you."),
    ("Holiday schedule", None, "Dear Elena, our offices will be closed over the holiday period. For urgent matters please use the support line. Wishing you and the team a good break."),
]
NEWSLETTERS = [  # (sender name, address, list id, subject templates, body)
    ("Product Weekly", "digest@productweekly.example", "productweekly.productweekly.example", ["The roadmap trap: why you should say no more", "How five teams run discovery in 2026", "Pricing pages that convert: a teardown", "Metrics that matter after product-market fit", "Shipping less, learning more"],
     "This week's picks:\n\n- A teardown of three pricing pages and what they get right\n- How a 12-person team cut their release cycle in half\n- Interview: a head of product on saying no\n\nRead the full issue on the web."),
    ("Operator's Brief", "hello@operatorsbrief.example", "brief.operatorsbrief.example", ["Operating cadence for scale-ups", "What boards want to see in Q4", "Hiring in a slow market: notes from 30 COOs", "The cost of meetings, in numbers", "Planning season: a checklist"],
     "Good morning. This issue covers operating rhythm for teams between 50 and 300 people, plus a checklist for planning season. We also summarise a new survey of 30 COOs on hiring.\n\nRead more at operatorsbrief.example."),
    ("Design Notes", "editor@designnotes.example", "notes.designnotes.example", ["Design systems without the dogma", "Typography for dense interfaces", "Why flat interfaces are winning", "Designing empty states that help", "Case study: rebuilding onboarding"],
     "In this issue: practical notes on type for dense software, a case study on onboarding, and five examples of empty states that actually help. Plus a reading list."),
    ("SaaS Metrics Weekly", "team@saasmetrics.example", "weekly.saasmetrics.example", ["Benchmarks: net revenue retention by segment", "CAC payback in 2026: what changed", "The new rule of 40", "Annual vs monthly: churn data", "Gross margin and the cost of AI features"],
     "New benchmarks are in. Median net revenue retention for mid-market SaaS is 107%, up two points on last year, with a wider gap between top and bottom quartile. We break it down by segment and contract size."),
    ("Stackline Digest", "digest@stackline.example", "digest.stackline.example", ["Reliability patterns for small teams", "Postmortems worth reading", "Rust in production: three years on", "Observability on a budget"],
     "This month in infrastructure: five postmortems worth reading, an honest look at running Rust services for three years, and a guide to observability on a budget. Links below."),
]
NOTIF_KINDS = ["github", "stripe", "calcal", "invoice", "travel", "security"]
PR_TITLES = ["Add retention settings to admin console", "Fix flaky calendar sync test", "Improve search ranking for recent mail", "Migrate file previews to new renderer", "Bump dependencies", "Add label filter to mailbox list", "Handle large attachments in upload path", "Refactor session handling"]
REPOS = ["fllare/gateway", "fllare/web", "fllare/infra"]
INVITES = [
    ("Board meeting: {mon}", "Board", "oliver"), ("Customer call: {co}", "Clients", "co"), ("Weekly leadership", None, "sofia"), ("Interview: {role}", "Hiring", "grace"),
    ("Quarterly planning workshop", "Product", "sofia"), ("Investor update call", "Board", "oliver"), ("Legal review: contracts", "Legal", "lucas"), ("Brand review", "Product", "aiko"),
    ("Budget checkpoint", "Finance", "priya"), ("Vendor call: Cloudway", "Finance", "cloudway"), ("Offsite planning", "Travel", "grace"), ("Sales kickoff prep", "Clients", "tom"),
    ("Candidate debrief: {role}", "Hiring", "grace"), ("Customer advisory board prep", "Clients", "sofia"),
]
ROLES = ["Backend Engineer", "Account Executive", "Product Designer", "Data Analyst", "Support Specialist", "Engineering Manager", "Security Engineer"]

# =========================================================================== FILE PLAN
FILE_PLAN = []  # (path,)
def _f(folder, names):
    for n in names: FILE_PLAN.append((f"{folder}/{n}",))
_f("Board", ["Board pack - November.pdf", "Board pack - October.pdf", "Board minutes - October.docx", "Board minutes - September.docx", "Cap table summary.xlsx", "Board calendar 2026.md", "Investor update Q3.pdf"])
_f("Finance/2026", ["Budget Q1.xlsx", "Forecast Q4.xlsx", "Actuals Q3.xlsx", "Expense policy.docx", "Revenue by segment.png", "Monthly close checklist.md", "Cash runway.png", "Vendor spend by category.png"])
_f("Finance/2026/Invoices", ["Cloudway - August.pdf", "Cloudway - September.pdf", "Cloudway - October.pdf", "Streamline receipts Q3.xlsx"])
_f("Legal/Contracts", ["Halden MSA.pdf", "Northwind order form.pdf", "Brightlane SOW.docx", "Mutual NDA template.docx", "DPA template.docx", "Cloudway services agreement.pdf"])
_f("Legal/Policies", ["Data retention policy.docx", "Privacy policy.pdf", "Acceptable use policy.pdf", "Security policy.docx"])
for _co in COMPANIES: _f(f"Clients/{_co}", [f"{_co} - Contract summary.pdf", f"{_co} - Account plan.docx"])
_f("Brand", ["Brand guidelines v2.pdf", "Logo usage.png", "Color palette.png", "Presentation guidelines.docx", "Tone of voice.md"])
_f("Hiring", ["Hiring plan Q1.xlsx", "Interview scorecard.docx", "Backend Engineer job description.docx", "Account Executive job description.docx", "Onboarding checklist.md"])
_f("Product/Specs", ["Search ranking spec.docx", "Shared mailboxes spec.docx", "Label filters spec.md", "Calendar sharing spec.docx"])
_f("Product/Roadmap", ["Roadmap 2027.pdf", "Roadmap overview.png"])
_f("Product/Research", ["User interview notes.md", "Competitor overview.xlsx"])

# =========================================================================== MAIN
if RESET: reset()
if not SEED: sys.exit(0)

rng = random.Random(20261130)
boxes = {m.get("role") or m["name"]: m["id"] for m in call([CORE, MAIL], [["Mailbox/get", {"accountId": A}, "0"]])[0][1]["list"] if not m.get("parentId")}
need = {}
if "archive" not in boxes: need["archive"] = {"name": "Archive", "role": "archive"}
for l in LABELS:
    if l not in boxes: need[l] = {"name": l}
if need:
    res = call([CORE, MAIL], [["Mailbox/set", {"accountId": A, "create": need}, "0"]])[0][1]["created"]
    for k, v in res.items(): boxes[k] = v["id"]
print("mailboxes:", {k: boxes[k] for k in ["archive"] + LABELS})

# ---------------------------------------------------------------- emails
seeded = call([CORE, MAIL], [["Email/query", {"accountId": A, "filter": {"hasKeyword": MARK_KW}, "limit": 1, "calculateTotal": True}, "0"]])[0][1]["total"]
if seeded:
    print(f"emails: {seeded} seeded messages exist; skipping mail section (use --reseed to rebuild)")
else:
    NOW = dt.datetime.now().astimezone().replace(tzinfo=None, second=0, microsecond=0)  # naive local time
    def utc(d): return d.astimezone(dt.timezone.utc)
    def iso(d): return utc(d).strftime("%Y-%m-%dT%H:%M:%SZ")

    def place(n, d=None, weekend_ok=False, hours=(7, 17)):
        d = int(90 * rng.random() ** 1.8) if d is None else d
        while True:
            d = min(d, 89)
            day = NOW.date() - dt.timedelta(days=d)
            if not weekend_ok and day.weekday() >= 5 and rng.random() < 0.93: d += 1; continue
            t = dt.datetime.combine(day, dt.time(rng.randint(*hours), rng.randint(0, 59)))
            times = [t]
            for _ in range(n - 1):
                nt = times[-1] + dt.timedelta(minutes=rng.choice([22, 40, 75, 130, 200, 320, 480, 900, 1300]))
                if nt.hour >= 19: nt = (nt + dt.timedelta(days=1)).replace(hour=rng.randint(7, 9), minute=rng.randint(0, 59))
                elif nt.hour < 7: nt = nt.replace(hour=rng.randint(7, 9), minute=rng.randint(0, 59))
                times.append(nt)
            if times[-1] <= NOW - dt.timedelta(minutes=5) or d >= 89: return times
            d += 1

    MSGS = []  # dicts
    THREAD_SEQ = [0]
    def new_msg(**kw): MSGS.append(kw); return kw

    class Fmt(dict):
        def __missing__(self, k): return "{" + k + "}"
    def fm(s, p): return s.format_map(Fmt(p)) if s else s

    def greeting(body, sender, rcpt_first):
        if body.startswith(("Hi", "Hello", "Dear", "Elena", "Morning", "Good", "Quick", "Notes", "Draft", "This", "Both", "Thanks", "Done", "Yes", "Absolutely", "Agree", "Approved", "Looks", "Fine", "Perfect", "Will", "Plan", "Your", "Added", "Final", "Good")):
            return body
        return rng.choice(["Hi %s,\n\n" % rcpt_first, "%s,\n\n" % rcpt_first, ""]) + body

    def add_thread(kind, subject, label, other, cc, bodies, atts, params, label2=None):
        THREAD_SEQ[0] += 1; tid = THREAD_SEQ[0]
        times = place(len(bodies), weekend_ok=False)
        mids = []
        for i, body in enumerate(bodies):
            mine = i % 2 == 1
            body = fm(body, params)
            if mine:
                body = greeting(body, "elena", other["name"].split()[0] if not other["name"].startswith("Dr.") else other["name"].split()[1])
                sig = "\n\nBest,\nElena Marsh\nChief Operating Officer, Meridian" if "co" in other else rng.choice(["\n\nElena", "\n\nThanks,\nElena", ""])
            else:
                body = greeting(body, other["name"], "Elena")
                sig = other["sig"]
            body += sig
            mid = f"{uuid.uuid4()}@{DOMAIN}"
            m = new_msg(tid=tid, kind=kind, mine=mine, frm=ELENA if mine else other, to=[other] if mine else [ELENA], cc=[cc] if cc and rng.random() < 0.5 else [],
                        subject=subject if i == 0 else "Re: " + subject, body=body, time=times[i], mid=mid, irt=mids[-1] if mids else None, refs=list(mids),
                        label=label, label2=label2, atts=[fm(n, params) for (idx, n) in atts if idx == i], last=(i == len(bodies) - 1))
            mids.append(mid)
        return tid

    cos = list(COMPANIES)
    def params(**kw):
        p = {"q": "Q1", "rel": "March", "mon": "November", "co2": rng.choice(cos), "role": rng.choice(ROLES), "inv": f"INV-{rng.randint(1000, 9999)}"}
        p.update(kw); return p

    # internal threads (each once, eight again with other parameters)
    plan = [(t, params()) for t in INT_THREADS]
    for t in rng.sample(INT_THREADS, 8):
        plan.append((t, params(q="Q4", rel="February", mon="October", role=rng.choice(ROLES))))
    for (subject, label, keys, atts, bodies), p in plan:
        k = keys[0] if len(keys) == 1 else rng.choice(keys[:1])
        other = colleague(k); cc = colleague(keys[1]) if len(keys) > 1 else None
        s = fm(subject, p)
        if any(m["subject"] == s for m in MSGS): s = fm(subject, p) + f" ({p['mon']})"
        add_thread("person", s, label, other, cc, bodies, atts, p)
    # external threads
    used = set()
    for subject, label, atts, bodies in EXT_THREADS:
        for rep in range(2):
            if "Board materials" in subject: co, idx = "Grant Capital", 0
            else:
                co = rng.choice([c for c in cos if (subject, c) not in used]); idx = rng.randrange(4)
            used.add((subject, co))
            other = person(co, idx); p = params(co=co, n=first(other), mon=rng.choice(["November", "October", "September"]))
            add_thread("person", fm(subject, p), label, other, None, bodies, atts, p, label2=("Clients" if label in ("Legal", "Finance", "Product") else None))
            if "Board materials" in subject: break
    # singles from colleagues and externals
    for subject, label, k, body in INT_SINGLES:
        other = colleague(k); t = place(1)[0]
        new_msg(tid=(THREAD_SEQ.__setitem__(0, THREAD_SEQ[0] + 1) or THREAD_SEQ[0]), kind="person", mine=False, frm=other, to=[ELENA], cc=[], subject=subject, body=greeting(body, k, "Elena") + other["sig"],
                time=t, mid=f"{uuid.uuid4()}@{DOMAIN}", irt=None, refs=[], label=label, label2=None, atts=[], last=True)
    for subject, label, body in EXT_SINGLES:
        for co in rng.sample(cos, 2):
            other = person(co, rng.randrange(4)); t = place(1)[0]
            s = subject if subject not in {m["subject"] for m in MSGS} else f"{subject} ({co})"
            new_msg(tid=(THREAD_SEQ.__setitem__(0, THREAD_SEQ[0] + 1) or THREAD_SEQ[0]), kind="person", mine=False, frm=other, to=[ELENA], cc=[], subject=s,
                    body=greeting(body, other["name"], "Elena") + other["sig"], time=t, mid=f"{uuid.uuid4()}@{DOMAIN}", irt=None, refs=[], label=label, label2=None, atts=[], last=True)
    # a few messages Elena starts herself
    SENT_SINGLES = [("Introduction: {n} and Tom Becker", "Clients", "Hi {n},\n\nI'd like to introduce Tom Becker, our Head of Sales. He'll be your main contact for pricing and rollout planning. Tom, over to you.\n\nBest,\nElena"),
                    ("Board call: notes and next steps", "Board", "Oliver,\n\nThanks for the time today. Next steps from our side: updated cash forecast by Friday, hiring plan in the pack, and a note on customer concentration. Let me know if you need anything else.\n\nElena"),
                    ("Thank you for the introduction", "Clients", "Hi {n},\n\nThank you for the introduction. We had a good first call and are preparing a proposal. I'll keep you updated.\n\nBest,\nElena"),
                    ("Welcome to the team", "Hiring", "Hi all,\n\nPlease join me in welcoming two new colleagues who start on Monday: a backend engineer joining Marcus's team and an account executive joining Tom's. Grace will share the onboarding plan.\n\nElena"),
                    ("Approval: vendor contract", "Finance", "Priya,\n\nApproved. Please go ahead with the one-year term and try to get the storage tier flexibility we discussed.\n\nElena"),
                    ("Meeting request: this week", "Clients", "Hi {n},\n\nCould we find 30 minutes this week to review the rollout plan? I can do Wednesday afternoon or Thursday morning.\n\nBest,\nElena"),
                    ("Quick favour", None, "Sofia,\n\nCould you send me the one-page version of the roadmap before the board call? Thanks.\n\nElena"),
                    ("Update on the March release", "Product", "Team,\n\nQuick update: security review is complete with no blockers and the migration guide is in final review. We stay on track for the go/no-go on Friday. Thanks everyone for the push.\n\nElena")]
    for subject, label, body in SENT_SINGLES:
        co = rng.choice(cos)
        key = subject.split()[0]
        other = {"Board": person("Grant Capital", 0), "Welcome": colleague("grace"), "Approval:": colleague("priya"), "Quick": colleague("sofia"), "Update": colleague("marcus")}.get(key) or person(co, rng.randrange(4))
        t = place(1)[0]; THREAD_SEQ[0] += 1
        new_msg(tid=THREAD_SEQ[0], kind="person", mine=True, frm=ELENA, to=[other], cc=[], subject=fm(subject, {"n": first(other)}), body=fm(body, {"n": first(other)}),
                time=t, mid=f"{uuid.uuid4()}@{DOMAIN}", irt=None, refs=[], label=label, label2=None, atts=[], last=True)

    # newsletters: weekly-ish per sender
    for ni, (sname, saddr, lid, subjects, body) in enumerate(NEWSLETTERS):
        for k, subj in enumerate(subjects):
            d = 2 + ni + k * rng.randint(11, 16)
            if d > 88: break
            t = place(1, d=d, weekend_ok=True, hours=(6, 8))[0]; THREAD_SEQ[0] += 1
            new_msg(tid=THREAD_SEQ[0], kind="newsletter", mine=False, frm={"name": sname, "email": saddr}, to=[ELENA], cc=[], subject=subj,
                    body=body + f"\n\n--\nYou are receiving this because you subscribed at {saddr.split('@')[1]}.\nUnsubscribe: https://{saddr.split('@')[1]}/unsubscribe", time=t,
                    mid=f"{uuid.uuid4()}@{saddr.split('@')[1]}", irt=None, refs=[], label=None, label2=None, atts=[], last=True,
                    headers={"header:List-Id:asText": f"<{lid}>", "header:List-Unsubscribe:asURLs": [f"https://{saddr.split('@')[1]}/unsubscribe", f"mailto:unsubscribe@{saddr.split('@')[1]}"],
                             "header:List-Unsubscribe-Post:asText": "List-Unsubscribe=One-Click", "header:Precedence:asText": "bulk"})
    # notifications
    def notif(frm, subj, body, label=None, att=None, d=None, hours=(7, 18), **kw):
        t = place(1, d=d, weekend_ok=kw.pop("we", False), hours=hours)[0]; THREAD_SEQ[0] += 1
        return new_msg(tid=THREAD_SEQ[0], kind="notification", mine=False, frm=frm, to=[ELENA], cc=[], subject=subj, body=body, time=t, mid=f"{uuid.uuid4()}@{DOMAIN}",
                       irt=None, refs=[], label=label, label2=None, atts=[att] if att else [], last=True, headers={"header:Auto-Submitted:asText": "auto-generated"})
    GH = {"name": "Codehub", "email": "noreply@codehub.example"}
    for i in range(14):
        repo = rng.choice(REPOS); pr = rng.choice(PR_TITLES); n = rng.randint(180, 460); who = rng.choice(["marcus", "sofia", "aiko"])
        what = rng.choice(["requested your review on", "mentioned you in", "commented on", "merged"])
        notif(GH, f"[{repo}] {pr} (#{n})", f"{COLL[who][0]} {what} pull request #{n}.\n\n{pr}\n\nView it on Codehub: https://codehub.example/{repo}/pull/{n}\n\nYou are receiving this because you were mentioned.\nUnsubscribe from this thread: https://codehub.example/notifications/unsubscribe", "Product")
    ST = {"name": "Streamline Payments", "email": "receipts@streamline.example"}
    for i in range(8):
        amt = rng.choice([49, 129, 249, 480, 899, 1250, 36.5, 72]); no = f"{rng.randint(1000, 9999)}-{rng.randint(1000, 9999)}"
        if i % 3 == 2: notif(ST, f"Your payout of ${amt * 7:,.2f} is on the way", f"A payout of ${amt * 7:,.2f} has been initiated to your bank account ending 4417. It should arrive within 2 business days.\n\nView payout details: https://streamline.example/payouts", "Finance")
        else: notif(ST, f"Receipt #{no} from {rng.choice(['Cloudway', 'Costa Design', 'Orbis Logistics', 'Studio Supplies'])}", f"Amount paid: ${amt:,.2f}\nDate paid: see receipt\nPayment method: Visa ending 4417\n\nThis is a receipt for your records. If you have questions about this payment, contact the merchant.", "Finance", att=f"Receipt {no}.pdf")
    CALN = {"name": "Compact Calendar", "email": f"calendar-noreply@{DOMAIN}"}
    for i, t in enumerate(["Board meeting", "Weekly leadership", "Customer call: Northwind", "Budget review with Priya", "1:1 with Marcus", "Product leadership sync", "Interview: Backend Engineer", "Investor call", "Design review: onboarding", "All-hands"]):
        notif(CALN, f"Reminder: {t} starts in 15 minutes", f"{t}\nStarts in 15 minutes.\n\nOpen your calendar to join or reschedule.", None)
    CW = {"name": "Cloudway Billing", "email": "billing@cloudway.example"}
    for mon, d in [("August", 78), ("September", 48), ("October", 18)]:
        amt = rng.uniform(4300, 4900)
        notif(CW, f"Your invoice from Cloudway, {mon}", f"Your invoice for {mon} is ready. Amount due: ${amt:,.2f}. Payment will be taken automatically on the 5th of the following month. The invoice is attached.", "Finance", att=f"Cloudway invoice - {mon}.pdf", d=d)
    for frm, subj, body, att in [({"name": "Skyway Airlines", "email": "noreply@skyway.example"}, "Booking confirmed: Flight SK 482 on 12 January", "Your booking is confirmed. Departing 12 January at 08:15, arriving 11:40. Seat 14A. Your itinerary is attached.", "Itinerary SK482.pdf"),
                                 ({"name": "Stayly", "email": "noreply@stayly.example"}, "Your stay at Harbour Hotel is confirmed", "Thank you for booking. Check-in from 15:00 on 12 January, check-out 14 January. Total: $412.00. Free cancellation until 9 January.", "Hotel confirmation.pdf"),
                                 ({"name": "Skyway Airlines", "email": "noreply@skyway.example"}, "Check in now: Flight SK 219 tomorrow", "Online check-in is open for your flight tomorrow. Please check in to receive your boarding pass.", None),
                                 ({"name": "Railgo", "email": "tickets@railgo.example"}, "Your train tickets for Thursday", "Your tickets for Thursday 07:45 are attached. Please show the QR code at the gate.", "Train tickets.pdf")]:
        notif(frm, subj, body, "Travel", att=att)
    for i in range(3):
        notif({"name": "Compact Security", "email": f"noreply@{DOMAIN}"}, rng.choice(["New sign-in to your Compact account", "Your weekly security summary"]), "We noticed a new sign-in to your account from a laptop. If this was you, no action is needed. If not, change your password and review your sessions in Settings.", None)

    # calendar invitations (text/calendar part)
    for i, (title, label, who) in enumerate(INVITES):
        p = params(co=rng.choice(cos)); title = fm(title, p)
        if who == "co": other = person(p["co"], rng.randrange(4))
        elif who == "oliver": other = person("Grant Capital", 0)
        elif who == "cloudway": other = person("Cloudway", 0)
        else: other = colleague(who)
        t = place(1)[0]; THREAD_SEQ[0] += 1
        start = (t + dt.timedelta(days=rng.randint(2, 9))).replace(hour=rng.randint(9, 16), minute=rng.choice([0, 30]))
        end = start + dt.timedelta(minutes=rng.choice([30, 45, 60]))
        ics = "\r\n".join(["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//Compact//Calendar//EN", "METHOD:REQUEST", "BEGIN:VEVENT", f"UID:{uuid.uuid4()}@{DOMAIN}",
                           "DTSTAMP:" + utc(t).strftime("%Y%m%dT%H%M%SZ"), "DTSTART:" + utc(start).strftime("%Y%m%dT%H%M%SZ"), "DTEND:" + utc(end).strftime("%Y%m%dT%H%M%SZ"),
                           f"SUMMARY:{title}", f"ORGANIZER;CN={other['name']}:mailto:{other['email']}", f"ATTENDEE;CN=Elena Marsh;PARTSTAT=NEEDS-ACTION;RSVP=TRUE:mailto:{USER}",
                           "LOCATION:Video call", "END:VEVENT", "END:VCALENDAR", ""])
        new_msg(tid=THREAD_SEQ[0], kind="invite", mine=False, frm=other, to=[ELENA], cc=[], subject=f"Invitation: {title} @ {start.strftime('%a %d %b %H:%M')}",
                body=f"{other['name']} has invited you to {title}.\n\nWhen: {start.strftime('%A %d %B, %H:%M')} - {end.strftime('%H:%M')}\nWhere: Video call\n\nPlease respond from your calendar.", time=t,
                mid=f"{uuid.uuid4()}@{DOMAIN}", irt=None, refs=[], label=label, label2=None, atts=[], last=True, ics=ics)

    # force a handful of messages today and yesterday so the inbox looks alive
    # (place() already shifts anything in the future back a day)
    MSGS.sort(key=lambda m: m["time"])

    # ---- archive, unread, flagged
    thread_last = {}
    for m in MSGS: thread_last[m["tid"]] = max(thread_last.get(m["tid"], m["time"]), m["time"])
    arch_thread = {}
    for tid, last in thread_last.items():
        age = (NOW - last).days
        kind = next(m["kind"] for m in MSGS if m["tid"] == tid)
        arch_thread[tid] = age > (7 if kind != "person" else 10) and rng.random() < (0.62 if kind != "person" else 0.5)
    inbound = [m for m in MSGS if not m["mine"]]
    for m in MSGS: m["archived"] = (not m["mine"]) and arch_thread[m["tid"]]
    last_inbound = [m for m in inbound if m["last"] and not m["archived"]]
    recent = [m for m in last_inbound if (NOW - m["time"]).days < 3]
    older = [m for m in last_inbound if 3 <= (NOW - m["time"]).days < 21 and m["kind"] == "person"]
    unread = set(id(m) for m in rng.sample(recent, min(20, len(recent))) + rng.sample(older, min(5, len(older))))
    flaggable = [m for m in inbound if m["kind"] == "person" or m["kind"] == "invite"]
    flagged = set(id(m) for m in rng.sample(flaggable, 15))

    # ---- attachments: upload each distinct file once
    blob = {}
    def attach_blob(name):
        if name not in blob:
            ext_ = name.rsplit(".", 1)[1]
            data, mime = generate(name if ext_ in MIME else name + ".pdf")
            blob[name] = (upload(data, mime), mime)
        return blob[name]
    # receipts / invoices are generated as PDFs
    # ---- build JMAP creates
    def addr(p): return {"name": p["name"], "email": p["email"]}
    creates = {}
    for i, m in enumerate(MSGS):
        kw = {MARK_KW: True}
        if id(m) not in unread: kw["$seen"] = True
        if id(m) in flagged: kw["$flagged"] = True
        mb = {boxes["sent"] if m["mine"] else (boxes["archive"] if m["archived"] else boxes["inbox"]): True}
        for lab in (m["label"], m["label2"]):
            if lab: mb[boxes[lab]] = True
        rcv = iso(m["time"])
        e = {"mailboxIds": mb, "keywords": kw, "from": [addr(m["frm"])], "to": [addr(x) for x in m["to"]], "subject": m["subject"], "messageId": [m["mid"]],
             "receivedAt": rcv, "sentAt": rcv.replace("Z", "+00:00")}
        if m["cc"]: e["cc"] = [addr(x) for x in m["cc"]]
        if m["irt"]: e["inReplyTo"] = [m["irt"]]; e["references"] = m["refs"]
        e["bodyValues"] = {"b": {"value": m["body"]}}
        if m.get("ics"):
            e["bodyValues"]["c"] = {"value": m["ics"]}
            e["bodyStructure"] = {"type": "multipart/alternative", "subParts": [{"partId": "b", "type": "text/plain"}, {"partId": "c", "type": "text/calendar"}]}
        else:
            e["textBody"] = [{"partId": "b", "type": "text/plain"}]
        if m["atts"]:
            e["attachments"] = []
            for name in m["atts"]:
                bid, mime = attach_blob(name)
                fname = name if name.rsplit(".", 1)[-1] in MIME else name + ".pdf"
                e["attachments"].append({"blobId": bid, "type": mime, "name": fname, "disposition": "attachment"})
        e.update(m.get("headers", {}))
        creates[f"m{i}"] = e
    made = 0
    for part in chunks(creates, 50):
        res = call([CORE, MAIL], [["Email/set", {"accountId": A, "create": part}, "0"]], strict=False)[0][1]
        if res.get("notCreated"):
            k = next(iter(res["notCreated"])); sys.exit(f"Email/set notCreated ({len(res['notCreated'])}): {k}: {json.dumps(res['notCreated'][k])[:500]}")
        made += len(res.get("created", {}))
    print(f"emails: created {made} ({sum(1 for m in MSGS if m['atts'])} with attachments, {len(blob)} distinct files)")

# ---------------------------------------------------------------- contacts
book = next(b["id"] for b in call([CORE, CONTACTS], [["AddressBook/get", {"accountId": A}, "0"]])[0][1]["list"])
cards = all_cards()
if any(str(c.get("uid", "")).startswith(UID_PREFIX) for c in cards):
    print("contacts: already seeded; skipping")
else:
    have = {(e.get("address") or "").lower() for c in cards for e in (c.get("emails") or {}).values()}
    create, n = {}, 0
    crng = random.Random(5)
    for co in COMPANIES:
        for i in range(4):
            p = person(co, i)
            if p["email"].lower() in have: continue
            n += 1
            c = {"@type": "Card", "version": "1.0", "uid": f"{UID_PREFIX}card-{n}", "addressBookIds": {book: True}, "name": {"full": p["name"]},
                 "emails": {"e1": {"address": p["email"]}}, "phones": {"p1": {"number": COMPANIES[co][1][i][2]}},
                 "organizations": {"o1": {"name": co}}, "titles": {"t1": {"name": COMPANIES[co][1][i][1]}}}
            if crng.random() < 0.3: c["notes"] = {"n1": {"@type": "Note", "note": crng.choice(CONTACT_NOTES)}}
            create[f"c{n}"] = c
    made = 0
    for part in chunks(create, 50):
        made += len(call([CORE, CONTACTS], [["ContactCard/set", {"accountId": A, "create": part}, "0"]])[0][1]["created"])
    print(f"contacts: created {made} (+{len(have & {person(c, i)['email'].lower() for c in COMPANIES for i in range(4)})} already existed from seed_demo)")

# ---------------------------------------------------------------- calendar
evs = all_events()
if any(str(e.get("uid", "")).startswith(UID_PREFIX) for e in evs):
    print("calendar: already seeded; skipping")
else:
    cal_id = call([CORE, CAL], [["Calendar/get", {"accountId": A}, "0"]])[0][1]["list"][0]["id"]
    crng = random.Random(99); today = dt.date.today()
    TOPICS = ["renewal", "roadmap", "integration plan", "pilot review", "pricing", "onboarding", "support escalation"]
    RECUR = {0: ("09:00", "PT1H", "Weekly leadership", "Room 1", list(COLL)), 1: ("09:30", "PT45M", "Product and engineering sync", "Video call", ["sofia", "marcus", "aiko"]),
             2: ("15:00", "PT30M", "Finance review", "Room 2", ["priya"]), 3: ("10:00", "PT45M", "Sales pipeline review", "Video call", ["tom"]), 4: ("16:00", "PT45M", "Friday demo", "Main room", ["sofia", "marcus", "aiko"])}
    def pool():
        c = crng.choice(list(COLL)); co = crng.choice(list(COMPANIES)); cp = person(co, crng.randrange(4)); role = crng.choice(ROLES)
        return crng.choice([
            (f"1:1 with {COLL[c][0].split()[0]}", 30, "", [c]), (f"Call with {co}: {crng.choice(TOPICS)}", 45, "Video call", [("x", cp), "tom"]),
            (f"Interview: {role}", 60, "Video call", ["grace", "marcus"]), (f"Candidate debrief: {role}", 30, "Room 2", ["grace"]),
            ("Board prep", 90, "Room 1", ["priya", "sofia"]), ("Focus time", 120, "", []), ("Contract review with Lucas", 45, "Room 2", ["lucas"]),
            (f"Lunch with {cp['name']}", 60, "Corner Bistro", [("x", cp)]), ("Design review", 60, "Studio", ["aiko", "sofia"]), ("Budget checkpoint", 30, "Video call", ["priya"]),
            ("Vendor call: Cloudway", 45, "Video call", [("x", person("Cloudway", 0))]), (f"Customer QBR: {co}", 60, "Video call", [("x", cp), "tom", "sofia"]),
            ("Investor call: Grant Capital", 45, "Video call", [("x", person("Grant Capital", 0))]), ("Security review", 60, "Room 1", ["marcus", "lucas"]),
            ("Roadmap review", 90, "Room 1", ["sofia", "marcus"]), (f"Coffee with {cp['name']}", 30, "", [("x", cp)]), (f"Hiring panel: {role}", 60, "Video call", ["grace", "tom"]),
            ("Prepare all-hands", 45, "", ["grace"]), ("Writing time: board update", 60, "", []), ("Customer advisory board prep", 45, "Video call", ["sofia", "tom"]),
            (f"Training: {crng.choice(['security basics', 'managing remote teams', 'finance for non-finance'])}", 60, "Main room", []),
        ])
    def participants(keys, past):
        out = {"p0": {"@type": "Participant", "name": ELENA["name"], "email": USER, "kind": "individual", "roles": {"owner": True, "attendee": True}, "participationStatus": "accepted"}}
        for i, k in enumerate(keys, 1):
            who = k[1] if isinstance(k, tuple) else colleague(k)
            st = "accepted" if past else crng.choice(["accepted", "accepted", "accepted", "tentative", "needs-action", "declined"])
            out[f"p{i}"] = {"@type": "Participant", "name": who["name"], "email": who["email"], "kind": "individual", "roles": {"attendee": True}, "participationStatus": st}
        return out
    monday = today - dt.timedelta(days=today.weekday())
    skip_lo, skip_hi = min(monday, today - dt.timedelta(days=2)), max(monday + dt.timedelta(days=4), today + dt.timedelta(days=4))
    HOLIDAYS = {dt.date(2026, 12, 25), dt.date(2027, 1, 1)}
    create, seq = {}, 0
    def mk(day, start, dur, title, loc, keys, allday=False):
        global seq
        seq += 1
        e = {"@type": "Event", "uid": f"{UID_PREFIX}ev-{seq}", "calendarIds": {cal_id: True}, "title": title, "start": f"{day}T{start}:00", "duration": dur}
        if allday: e["showWithoutTime"] = True
        if loc: e["locations"] = {"l1": {"@type": "Location", "name": loc}}
        if keys: e["participants"] = participants(keys, day < today)
        create[f"e{seq}"] = e
    d = today - dt.timedelta(days=42)
    while d <= today + dt.timedelta(days=42):
        if d.weekday() < 5 and not (skip_lo <= d <= skip_hi) and d not in HOLIDAYS:
            busy = []
            def free(s, e_): return all(e_ + 10 <= bs or s >= be + 10 for bs, be in busy)
            def put(start_min, dur_min, title, loc, keys):
                busy.append((start_min, start_min + dur_min))
                mk(d, "%02d:%02d" % divmod(start_min, 60), "PT%dH%sM" % (dur_min // 60, dur_min % 60) if dur_min >= 60 else "PT%dM" % dur_min, title, loc, keys)
            if d.weekday() in RECUR and not (d.weekday() == 4 and d.isocalendar()[1] % 4 == 0):
                s, du, t, lo, ks = RECUR[d.weekday()]; h, m_ = map(int, s.split(":")); mins = {"PT1H": 60, "PT45M": 45, "PT30M": 30}[du]
                busy.append((h * 60 + m_, h * 60 + m_ + mins)); mk(d, s, du, t, lo, ks)
            elif d.weekday() == 4:
                busy.append((9 * 60, 10 * 60)); mk(d, "09:00", "PT1H", "All-hands", "Main room", list(COLL))
            target = crng.randint(3, 6)
            tries = 0
            while len(busy) < target and tries < 40:
                tries += 1
                title, dur, loc, keys = pool()
                if "Lunch" in title: s = crng.choice([12 * 60, 12 * 60 + 15, 12 * 60 + 30])
                else: s = crng.choice(range(8 * 60 + 30, 17 * 60 + 1, 15))
                if s + dur > 18 * 60 or not free(s, s + dur): continue
                put(s, dur, title, loc, keys)
        d += dt.timedelta(days=1)
    # all-day events
    ad = lambda off: today + dt.timedelta(days=off)
    def nextwd(day):
        while day.weekday() >= 5: day += dt.timedelta(days=1)
        return day
    for day, dur, title in [(nextwd(ad(-35)), "P2D", "Sales kickoff"), (nextwd(ad(-20)), "P1D", "Marcus: out of office"), (nextwd(ad(12)), "P3D", "Grace: on leave"),
                            (dt.date(2026, 12, 25), "P1D", "Company holiday"), (dt.date(2027, 1, 1), "P1D", "Company holiday"), (nextwd(ad(33)), "P2D", "Engineering offsite"), (nextwd(ad(-9)), "P1D", "Board meeting day")]:
        if today - dt.timedelta(days=42) <= day <= today + dt.timedelta(days=42): mk(day, "00:00", dur, title, "Boardroom" if "Board" in title else "", [], allday=True)
    made = 0
    for part in chunks(create, 50):
        made += len(call([CORE, CAL], [["CalendarEvent/set", {"accountId": A, "create": part}, "0"]])[0][1]["created"])
    print(f"calendar: created {made} events")

# ---------------------------------------------------------------- files
nodes = file_paths()
if all(p in nodes for p, *_ in FILE_PLAN):
    print("files: already seeded; skipping")
else:
    for depth in range(1, 5):
        dirs = sorted({"/".join(p.split("/")[:depth]) for p, *_ in FILE_PLAN if len(p.split("/")) > depth})
        todo = [x for x in dirs if x not in nodes]
        if todo:
            create = {f"d{i}": {"@type": "Directory", "name": x.split("/")[-1], "parentId": nodes["/".join(x.split("/")[:-1])][0] if depth > 1 else None} for i, x in enumerate(todo)}
            res = call([CORE, FILES], [["FileNode/set", {"accountId": A, "create": create}, "0"]])[0][1]["created"]
            for i, x in enumerate(todo): nodes[x] = (res[f"d{i}"]["id"], "Directory")
    create = {}
    for i, (p, *_) in enumerate(FILE_PLAN):
        if p in nodes: continue
        name = p.split("/")[-1]; data, mime = generate(name)
        create[f"f{i}"] = {"@type": "File", "name": name, "parentId": nodes["/".join(p.split("/")[:-1])][0], "blobId": upload(data, mime), "mediaType": mime}
    made = 0
    for part in chunks(create, 25):
        made += len(call([CORE, FILES], [["FileNode/set", {"accountId": A, "create": part}, "0"]])[0][1]["created"])
    print(f"files: created {made} in {len(dir_paths())} folders")

# ---------------------------------------------------------------- verify
print("\n--- verification (elena@fllare.test) ---")
q = lambda f: call([CORE, MAIL], [["Email/query", {"accountId": A, "filter": f, "limit": 1, "calculateTotal": True}, "0"]])[0][1]["total"]
print("emails total:", q({}), "| seeded:", q({"hasKeyword": MARK_KW}), "| unread:", q({"notKeyword": "$seen"}), "| flagged:", q({"hasKeyword": "$flagged"}), "| with attachments:", q({"hasAttachment": True}))
for m in call([CORE, MAIL], [["Mailbox/get", {"accountId": A}, "0"]])[0][1]["list"]:
    print(f"  {m['name']:<14} role={str(m.get('role')):<8} total={m['totalEmails']:<4} unread={m['unreadEmails']}")
print("events:", len(all_events()), "| contacts:", len(all_cards()))
fp = file_paths(); print("files:", sum(1 for v in fp.values() if v[1] == "File"), "| folders:", sum(1 for v in fp.values() if v[1] == "Directory"))
