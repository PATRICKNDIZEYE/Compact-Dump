"""End-to-end: Amara sends to Kwame through the gateway (JMAP), Kwame receives."""
import base64, json, os, time, urllib.request, sys
GW = os.environ.get("FLLARE_URL", "http://127.0.0.1:4000").rstrip("/")
def call(user, body=None, path="/jmap/"):
    req = urllib.request.Request(GW + path, data=json.dumps(body).encode() if body else None,
        headers={"Authorization": "Basic " + base64.b64encode(f"{user}:fllare-dev-1".encode()).decode(), "Content-Type": "application/json"})
    return json.load(urllib.request.urlopen(req))
U = ["urn:ietf:params:jmap:core", "urn:ietf:params:jmap:mail", "urn:ietf:params:jmap:submission"]
def acct(user):
    s = call(user, path="/jmap/session"); return s["primaryAccounts"]["urn:ietf:params:jmap:mail"]
def roles(user, a):
    r = call(user, {"using": U, "methodCalls": [["Mailbox/get", {"accountId": a}, "0"], ["Identity/get", {"accountId": a}, "1"]]})
    mb = {m.get("role"): m["id"] for m in r["methodResponses"][0][1]["list"]}
    return mb, r["methodResponses"][1][1]["list"][0]["id"]
a = acct("amara@fllare.test"); mb, ident = roles("amara@fllare.test", a)
subject = f"Compact v0 test {int(time.time())}"
r = call("amara@fllare.test", {"using": U, "methodCalls": [
  ["Email/set", {"accountId": a, "create": {"d1": {"mailboxIds": {mb["drafts"]: True}, "keywords": {"$draft": True},
     "from": [{"name": "Amara Okafor", "email": "amara@fllare.test"}], "to": [{"email": "kwame@fllare.test"}],
     "subject": subject, "bodyValues": {"b": {"value": "Hello Kwame, this is the first email sent on Compact."}},
     "textBody": [{"partId": "b", "type": "text/plain"}]}}}, "0"],
  ["EmailSubmission/set", {"accountId": a, "create": {"s1": {"identityId": ident, "emailId": "#d1"}},
     "onSuccessUpdateEmail": {"#s1": {f"mailboxIds/{mb['drafts']}": None, f"mailboxIds/{mb['sent']}": True, "keywords/$draft": None}}}, "1"]]})
for m in r["methodResponses"]:
    if m[0] == "error" or m[1].get("notCreated"): print("SEND ERROR", json.dumps(m)[:400]); sys.exit(1)
print("sent:", subject)
k = acct("kwame@fllare.test"); kmb, _ = roles("kwame@fllare.test", k)
for i in range(20):
    q = call("kwame@fllare.test", {"using": U, "methodCalls": [["Email/query", {"accountId": k, "filter": {"inMailbox": kmb["inbox"], "subject": subject}}, "0"]]})
    if q["methodResponses"][0][1]["ids"]: print(f"RECEIVED in Kwame's inbox after {i}s"); sys.exit(0)
    time.sleep(1)
print("NOT RECEIVED within 20s"); sys.exit(2)
