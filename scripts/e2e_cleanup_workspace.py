#!/usr/bin/env python3
"""Remove test workspaces created by the signup e2e (development only).

    python3 scripts/e2e_cleanup_workspace.py signup-123.test [more.test ...]

For each domain: every Stalwart account on it, its DKIM keys and the domain itself (with the Stalwart
admin credentials from dev/.env), then the gateway's rows for it in dev/fllare.db (the workspace, its
roles, domain row, settings, signup drafts, contact addresses and invitations). Refuses anything but reserved `.test`
names so it can never touch a real customer.
"""
import base64
import json
import os
import sqlite3
import sys
import urllib.request

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..")


def env():
    out = {}
    for name in (os.path.join(ROOT, "dev/.env"), os.path.join(ROOT, ".env")):
        if os.path.isfile(name):
            for line in open(name):
                line = line.strip()
                if line and not line.startswith("#") and "=" in line:
                    k, v = line.split("=", 1)
                    out.setdefault(k.strip(), v.strip())
    out.update({k: v for k, v in os.environ.items() if k.startswith(("STALWART_", "FLLARE_"))})
    return out


E = env()
URL = E.get("STALWART_URL", "http://127.0.0.1:8081").rstrip("/")
AUTH = "Basic " + base64.b64encode(f"{E.get('STALWART_ADMIN_USER', 'admin')}:{E['STALWART_ADMIN_PASSWORD']}".encode()).decode()
DB = E.get("FLLARE_DB", os.path.join(ROOT, "dev/fllare.db"))


def call(calls):
    body = json.dumps({"using": ["urn:ietf:params:jmap:core", "urn:stalwart:jmap"], "methodCalls": calls}).encode()
    req = urllib.request.Request(URL + "/jmap/", data=body, headers={"Authorization": AUTH, "Content-Type": "application/json"})
    return json.load(urllib.request.urlopen(req, timeout=30))["methodResponses"]


def clean(domain):
    if not domain.endswith(".test"):
        raise SystemExit(f"refusing {domain}: only reserved .test domains")
    r = call([["x:Account/query", {}, "q"], ["x:Account/get", {"#ids": {"resultOf": "q", "name": "x:Account/query", "path": "/ids"}, "properties": ["emailAddress"]}, "g"]])
    ids = [a["id"] for a in r[1][1]["list"] if (a.get("emailAddress") or "").lower().endswith("@" + domain)]
    if ids:
        call([["x:Account/set", {"destroy": ids}, "d"]])
    r = call([["x:Domain/query", {"filter": {"name": domain}}, "q"]])
    for did in r[0][1].get("ids", []):
        k = call([["x:DkimSignature/query", {}, "q"], ["x:DkimSignature/get", {"#ids": {"resultOf": "q", "name": "x:DkimSignature/query", "path": "/ids"}, "properties": ["domainId"]}, "g"]])
        keys = [x["id"] for x in k[1][1]["list"] if x.get("domainId") == did]
        calls = ([["x:DkimSignature/set", {"destroy": keys}, "k"]] if keys else []) + [["x:Domain/set", {"destroy": [did]}, "d"]]
        call(calls)
    db = sqlite3.connect(DB, timeout=10)
    try:
        ws = [row[0] for row in db.execute("SELECT id FROM workspaces WHERE primary_domain = ?", (domain,))]
        for w in ws:
            db.execute("DELETE FROM workspace_members WHERE workspace_id = ?", (w,))
            db.execute("DELETE FROM team_invites WHERE workspace_id = ?", (w,))
            db.execute("DELETE FROM workspace_sends WHERE workspace_id = ?", (w,))
            for t in ("operator_notes", "mail_volume", "account_contacts"):
                try:
                    db.execute(f"DELETE FROM {t} WHERE workspace_id = ?", (w,))
                except sqlite3.OperationalError:
                    pass  # an older database without the table
            db.execute("DELETE FROM workspaces WHERE id = ?", (w,))
        db.execute("DELETE FROM workspace_domains WHERE domain = ? OR workspace = ?", (domain, domain))
        db.execute("DELETE FROM org_settings WHERE domain = ?", (domain,))
        db.execute("DELETE FROM signup_drafts WHERE email LIKE ?", ("%@" + domain,))
        db.execute("DELETE FROM mfa WHERE email LIKE ?", ("%@" + domain,))
        db.execute("DELETE FROM account_contacts WHERE email LIKE ? OR contact LIKE ?", ("%@" + domain, "%@" + domain))
        db.execute("DELETE FROM workspace_members WHERE email LIKE ?", ("%@" + domain,))
        db.commit()
    finally:
        db.close()
    print(f"cleaned {domain}: {len(ids)} accounts")


if __name__ == "__main__":
    for d in sys.argv[1:]:
        clean(d.lower())
