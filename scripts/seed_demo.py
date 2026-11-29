"""Seed a realistic demo workspace on fllare.test for screenshots and sales demos.

Creates colleagues through the gateway admin API (signed in as the org admin), then fills
elena@fllare.test with mail threads, a week of meetings, contacts and files.
Test accounts (kwame, amara) are not touched. Safe to re-run: it skips existing people,
and only adds content when Elena's inbox is empty.

Passwords for created accounts are written to dev/demo_accounts.json (git-ignored).
Usage: python3 scripts/seed_demo.py
"""
import base64, datetime as dt, http.cookiejar, json, os, sys, urllib.error, urllib.request, uuid

GW = "http://127.0.0.1:4000"
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
CREDS = os.path.join(ROOT, "dev", "demo_accounts.json")
ADMIN = ("amara@fllare.test", "fllare-dev-1")
DOMAIN = "fllare.test"

PEOPLE = [  # local part, name, role
    ("elena", "Elena Marsh", "Chief Operating Officer"),
    ("sofia", "Sofia Reyes", "Head of Product"),
    ("marcus", "Marcus Lindqvist", "VP Engineering"),
    ("priya", "Priya Natarajan", "Finance Director"),
    ("tom", "Tom Becker", "Head of Sales"),
    ("aiko", "Aiko Tanaka", "Design Lead"),
    ("grace", "Grace Mwangi", "People & Operations"),
    ("lucas", "Lucas Moreau", "Legal Counsel"),
]
ROLE = {lp: role for lp, _, role in PEOPLE}
NAME = {lp: n for lp, n, _ in PEOPLE}

# --- gateway admin (cookie session) -------------------------------------------------------
jar = http.cookiejar.CookieJar()
opener = urllib.request.build_opener(urllib.request.HTTPCookieProcessor(jar))

def api(method, path, body=None):
    req = urllib.request.Request(GW + path, method=method, data=json.dumps(body).encode() if body is not None else None,
                                 headers={"Content-Type": "application/json", "x-fllare-request": "1"})
    try:
        with opener.open(req) as r:
            return r.status, json.loads(r.read() or b"{}")
    except urllib.error.HTTPError as e:
        return e.code, json.loads(e.read() or b"{}")

creds = json.load(open(CREDS)) if os.path.exists(CREDS) else {}
st, _ = api("POST", "/api/v1/auth/login", {"email": ADMIN[0], "password": ADMIN[1]})
if st != 200: sys.exit(f"admin sign-in failed ({st})")
for lp, name, _ in PEOPLE:
    st, res = api("POST", "/api/v1/admin/users", {"localPart": lp, "name": name})
    if st == 201:
        creds[f"{lp}@{DOMAIN}"] = res["tempPassword"]; print("created", lp)
    elif st == 409:
        print("exists ", lp)
    else:
        sys.exit(f"create {lp} failed: {st} {res}")
os.makedirs(os.path.dirname(CREDS), exist_ok=True)
with open(CREDS, "w") as f: json.dump(creds, f, indent=2)
os.chmod(CREDS, 0o600)

USER = f"elena@{DOMAIN}"
if USER not in creds: sys.exit(f"no password for {USER} in {CREDS}; reset it in Admin and add it there")
AUTH = "Basic " + base64.b64encode(f"{USER}:{creds[USER]}".encode()).decode()

# --- JMAP as Elena ------------------------------------------------------------------------
CORE, MAIL = "urn:ietf:params:jmap:core", "urn:ietf:params:jmap:mail"
CAL, CONTACTS, FILES = "urn:ietf:params:jmap:calendars", "urn:ietf:params:jmap:contacts", "urn:ietf:params:jmap:filenode"

def http(path, data=None, ctype="application/json"):
    req = urllib.request.Request(GW + path, data=data, headers={"Authorization": AUTH, "Content-Type": ctype})
    with urllib.request.urlopen(req) as r: return json.load(r)

session = http("/jmap/session")
A = session["primaryAccounts"][MAIL]

def call(using, calls):
    res = http("/jmap/", json.dumps({"using": using, "methodCalls": calls}).encode())["methodResponses"]
    for name, body, _ in res:
        if name == "error" or body.get("notCreated"):
            sys.exit(f"JMAP error: {json.dumps(body)[:600]}")
    return res

boxes = {m.get("role"): m["id"] for m in call([CORE, MAIL], [["Mailbox/get", {"accountId": A}, "0"]])[0][1]["list"]}
count = call([CORE, MAIL], [["Email/query", {"accountId": A, "filter": {"inMailbox": boxes["inbox"]}, "limit": 1, "calculateTotal": True}, "0"]])[0][1]["total"]
SKIP_MAIL = bool(count)
if SKIP_MAIL: print(f"Elena already has {count} messages; skipping mail, calendar and contacts.")

now = dt.datetime.now(dt.timezone.utc).replace(second=0, microsecond=0)
def ago(**kw): return (now - dt.timedelta(**kw)).strftime("%Y-%m-%dT%H:%M:%SZ")
def addr(lp): return [{"name": NAME[lp], "email": f"{lp}@{DOMAIN}"}] if lp in NAME else [{"name": lp[0], "email": lp[1]}]
def sig(lp): return f"\n\n{NAME[lp]}\n{ROLE[lp]}" if lp in ROLE else ""

# Threads: list of (from, to, minutes_ago, body); the first message carries the subject.
THREADS = [
    ("Q1 budget: final numbers before Thursday", {"$flagged"}, [
        ("priya", "elena", 300, "Hi Elena,\n\nAttached is the revised Q1 budget. Headcount is flat, but cloud spend is up 14% after the storage migration. I've marked the two lines I'd like your call on before it goes to the board on Thursday.\n\nCan we take 20 minutes tomorrow morning?"),
        ("elena", "priya", 270, "Thanks Priya. Let's do 9:30. I'd rather keep the storage line and trim travel. Can you model that version too?"),
        ("priya", "elena", 35, "Done. Both versions are in the folder. The travel cut gets us back under plan by 2.1%."),
    ]),
    ("Launch checklist for the March release", set(), [
        ("sofia", "elena", 140, "Elena,\n\nWe're on track for the March release. Three items are still open:\n\n1. Pricing page copy (Tom)\n2. Security review sign-off (Lucas)\n3. Migration guide for existing customers (Aiko + Marcus)\n\nI'll run a go/no-go on Friday at 15:00. I've sent the invite."),
    ]),
    ("Re: Northwind renewal, 3-year term", {"$flagged"}, [
        ("tom", "elena", 95, "Good news: Northwind wants a 3-year renewal at 180 seats. They're asking for a 12% discount and a named support contact. I think we can do 9% plus the support contact. OK to go back with that?"),
    ]),
    ("Contract redlines from Halden & Co", set(), [
        ("lucas", "elena", 60 * 20, "Elena,\n\nHalden came back with redlines on liability and data retention. Liability is fine. On retention they want 30 days after termination; we offer 90. I suggest we accept 30 with an export window. Summary attached."),
        ("elena", "lucas", 60 * 19, "Agreed on 30 days with a 14-day export window. Please send the final version."),
    ]),
    ("Engineering offsite: agenda draft", set(), [
        ("marcus", "elena", 60 * 26, "Draft agenda for the engineering offsite is below. Day one is architecture and reliability, day two is the roadmap with Sofia. Anything you want added before I share it with the team?"),
    ]),
    ("New brand guidelines are live", set(), [
        ("aiko", "elena", 60 * 30, "Hi all,\n\nThe new brand guidelines are live in Files > Brand. Please use the new templates for anything customer-facing from Monday. Questions welcome."),
    ]),
    ("Onboarding: two new starters on Monday", set(), [
        ("grace", "elena", 25, "Morning Elena,\n\nWe have two new starters on Monday: a backend engineer for Marcus and an account executive for Tom. Laptops and accounts are ready. Would you be able to do the 10-minute welcome at 9:00?"),
    ]),
    ("Your invoice from Cloudway, November", set(), [
        (("Cloudway Billing", "billing@cloudway.example"), "elena", 60 * 8, "Your invoice for November is ready. Amount due: $4,812.40. Payment will be taken automatically on 5 December."),
    ]),
]
UNREAD_LAST = {"Q1 budget: final numbers before Thursday", "Launch checklist for the March release",
               "Re: Northwind renewal, 3-year term", "Onboarding: two new starters on Monday"}

creates = {}
for ti in ([] if SKIP_MAIL else range(len(THREADS))):
    subject, kw, msgs = THREADS[ti]
    ids = []
    for mi, (frm, to, mins, body) in enumerate(msgs):
        mid = f"{uuid.uuid4()}@{DOMAIN}"
        mine = frm == "elena"
        last = mi == len(msgs) - 1
        keywords = {"$seen": True}
        if last and subject in UNREAD_LAST and not mine: keywords = {}
        for k in kw: keywords[k] = True
        e = {
            "mailboxIds": {boxes["sent"] if mine else boxes["inbox"]: True},
            "keywords": keywords,
            "from": addr(frm) if isinstance(frm, str) else [{"name": frm[0], "email": frm[1]}],
            "to": addr(to),
            "subject": subject if mi == 0 else ("Re: " + subject.removeprefix("Re: ")),
            "messageId": [mid],
            "receivedAt": ago(minutes=mins), "sentAt": ago(minutes=mins).replace("Z", "+00:00"),
            "bodyValues": {"b": {"value": body + (sig(frm) if isinstance(frm, str) else "")}},
            "textBody": [{"partId": "b", "type": "text/plain"}],
        }
        if ids: e["inReplyTo"] = [ids[-1]]; e["references"] = list(ids)
        ids.append(mid)
        creates[f"t{ti}m{mi}"] = e
if creates: call([CORE, MAIL], [["Email/set", {"accountId": A, "create": creates}, "0"]])
print("mail:", len(creates), "messages")

# Calendar: this week, floating local times.
cal_id = call([CORE, CAL], [["Calendar/get", {"accountId": A}, "0"]])[0][1]["list"][0]["id"]
today = dt.date.today()
monday = today - dt.timedelta(days=today.weekday())
EVENTS = [  # day offset from today (or "mon".. via monday), start, duration, title, location
    (0, "09:30", "PT30M", "Budget review with Priya", "Room 2 / video"),
    (0, "11:00", "PT1H", "Product leadership sync", "Video call"),
    (0, "14:00", "PT45M", "Northwind renewal call", "Video call"),
    (0, "16:30", "PT30M", "1:1 with Marcus", ""),
    (1, "09:00", "PT15M", "Welcome new starters", "Main room"),
    (1, "10:00", "PT1H30M", "Board prep", "Room 1"),
    (2, "13:00", "PT1H", "Hiring panel: Account Executive", "Video call"),
    (3, "10:00", "PT2H", "Board meeting", "Boardroom"),
    (4, "15:00", "PT45M", "March release go/no-go", "Video call"),
    (-1, "11:00", "PT1H", "Weekly leadership", "Room 1"),
    (-2, "14:00", "PT1H", "Design review: onboarding", "Studio"),
]
WEEK = [  # Mon=0 .. Fri=4 of the current week, so the week view is full whatever day it is
    (0, "09:00", "PT1H", "Weekly leadership kickoff", ""), (0, "13:30", "PT1H", "Pipeline review with Tom", ""),
    (0, "16:00", "PT30M", "1:1 with Sofia", ""), (1, "10:00", "PT1H30M", "Q1 planning workshop", ""),
    (1, "14:00", "PT45M", "Vendor call: Cloudway", ""), (2, "09:30", "PT30M", "1:1 with Priya", ""),
    (2, "11:00", "PT1H", "Customer call: Brightlane", ""), (2, "15:00", "PT1H", "Security review", ""),
    (3, "10:00", "PT1H", "Interview: Backend Engineer", ""), (3, "13:00", "PT1H", "Lunch with Oliver Grant", ""),
    (3, "16:00", "PT30M", "1:1 with Lucas", ""), (4, "09:00", "PT45M", "All-hands", ""), (4, "12:00", "PT1H", "Brand review with Aiko", ""),
]
ev = {}
for i, (d, start, dur, title, loc) in enumerate([(e[0], *e[1:]) for e in EVENTS] + [((monday - today).days + w[0], *w[1:]) for w in WEEK]):
    day = today + dt.timedelta(days=d)
    e = {"@type": "Event", "calendarIds": {cal_id: True}, "title": title, "start": f"{day}T{start}:00", "duration": dur}
    if loc: e["locations"] = {"l1": {"@type": "Location", "name": loc}}
    ev[f"e{i}"] = e
if not SKIP_MAIL: call([CORE, CAL], [["CalendarEvent/set", {"accountId": A, "create": ev}, "0"]])
print("calendar:", len(ev), "events")

# Contacts: external people Elena works with.
book = next(b["id"] for b in call([CORE, CONTACTS], [["AddressBook/get", {"accountId": A}, "0"]])[0][1]["list"])
CARDS = [
    ("Hannah Cole", "hannah.cole@northwind.example", "Northwind", "Procurement Lead", "+1 415 555 0142"),
    ("Daniel Weber", "d.weber@halden.example", "Halden & Co", "Partner", "+49 30 5550 1987"),
    ("Mei Lin", "mei@cloudway.example", "Cloudway", "Account Manager", "+65 5550 3321"),
    ("Oliver Grant", "oliver@grantcapital.example", "Grant Capital", "Board member", "+44 20 5550 7781"),
    ("Amina Diallo", "amina.diallo@brightlane.example", "Brightlane", "CTO", "+33 1 5550 2290"),
    ("Rafael Costa", "rafael@costadesign.example", "Costa Design", "Founder", "+55 11 5550 4410"),
]
cards = {}
for i, (n, em, org, title, ph) in enumerate(CARDS):
    cards[f"c{i}"] = {"@type": "Card", "version": "1.0", "addressBookIds": {book: True}, "name": {"full": n},
                      "emails": {"e1": {"address": em}}, "phones": {"p1": {"number": ph}},
                      "organizations": {"o1": {"name": org}}, "titles": {"t1": {"name": title}}}
if not SKIP_MAIL: call([CORE, CONTACTS], [["ContactCard/set", {"accountId": A, "create": cards}, "0"]])
print("contacts:", len(cards))

# Files: a few folders and small real files.
from urllib.parse import urlparse
upload_path = urlparse(session["uploadUrl"].replace("{accountId}", A)).path  # Stalwart reports its own host; go via the gateway
def upload(text, mime):
    return http(upload_path, text.encode(), mime)["blobId"]
FOLDERS = ["Board", "Finance", "Brand", "Contracts"]
existing = call([CORE, FILES], [["FileNode/get", {"accountId": A, "ids": None}, "0"]])[0][1]["list"]
if any(n.get("@type") == "File" for n in existing): print("files exist; done."); sys.exit(0)
fid = {n["name"]: n["id"] for n in existing if n.get("@type") == "Directory" and not n.get("parentId")}
missing = [f for f in FOLDERS if f not in fid]
if missing:
    res = call([CORE, FILES], [["FileNode/set", {"accountId": A, "create": {f: {"@type": "Directory", "name": f, "parentId": None} for f in missing}}, "0"]])
    fid.update({k: v["id"] for k, v in res[0][1]["created"].items()})
DOCS = [
    ("Board", "Board pack - December.md", "text/markdown", "# Board pack, December\n\n1. Trading update\n2. Q1 budget\n3. March release\n4. Hiring plan\n"),
    ("Finance", "Q1 budget v3.csv", "text/csv", "Line,Plan,Forecast\nHeadcount,1200000,1195000\nCloud,310000,353400\nTravel,90000,61000\n"),
    ("Finance", "Q1 budget v3 (travel cut).csv", "text/csv", "Line,Plan,Forecast\nHeadcount,1200000,1195000\nCloud,310000,353400\nTravel,90000,40000\n"),
    ("Brand", "Brand guidelines.md", "text/markdown", "# Brand guidelines\n\nUse the paper palette. Type is Geist. No gradients, no shadows.\n"),
    ("Contracts", "Halden MSA - redlines summary.txt", "text/plain", "Liability: accepted.\nRetention: 30 days after termination plus a 14-day export window.\n"),
    ("Contracts", "Northwind renewal - terms.txt", "text/plain", "Term: 3 years. Seats: 180. Discount: 9%. Named support contact.\n"),
    (None, "Offsite agenda.md", "text/markdown", "# Engineering offsite\n\nDay 1: architecture and reliability\nDay 2: roadmap\n"),
]
files = {}
for i, (folder, name, mime, text) in enumerate(DOCS):
    files[f"f{i}"] = {"@type": "File", "name": name, "parentId": fid[folder] if folder else None, "blobId": upload(text, mime), "mediaType": mime}
call([CORE, FILES], [["FileNode/set", {"accountId": A, "create": files}, "0"]])
print("files:", len(files), "in", len(FOLDERS), "folders")
print(f"Done. Sign in as {USER} (password in dev/demo_accounts.json).")
