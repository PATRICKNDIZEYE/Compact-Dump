"""Seed N separate conversations into a user's Inbox via JMAP Email/set (no delivery), for paging and load tests."""
import base64, json, sys, time, urllib.request
user = sys.argv[1] if len(sys.argv) > 1 else "kwame@fllare.test"
n = int(sys.argv[2]) if len(sys.argv) > 2 else 70
GW = "http://127.0.0.1:4000"
AUTH = "Basic " + base64.b64encode(f"{user}:fllare-dev-1".encode()).decode()
def call(body=None, path="/jmap/"):
    r = urllib.request.Request(GW + path, data=json.dumps(body).encode() if body else None, headers={"Authorization": AUTH, "Content-Type": "application/json"})
    return json.load(urllib.request.urlopen(r))
U = ["urn:ietf:params:jmap:core", "urn:ietf:params:jmap:mail"]
acct = call(path="/jmap/session")["primaryAccounts"]["urn:ietf:params:jmap:mail"]
boxes = call({"using": U, "methodCalls": [["Mailbox/get", {"accountId": acct}, "0"]]})["methodResponses"][0][1]["list"]
inbox = next(b["id"] for b in boxes if b.get("role") == "inbox")
senders = [("Grace Uwase", "grace@rdb.example"), ("Jean Bosco", "bosco@kcb.example"), ("Aisha Bello", "aisha@lagos.example"), ("Thabo Nkosi", "thabo@jhb.example")]
stamp = int(time.time())
create = {}
for i in range(n):
    name, email = senders[i % len(senders)]
    create[f"e{i}"] = {"mailboxIds": {inbox: True}, "keywords": {} if i % 3 else {"$seen": True},
        "from": [{"name": name, "email": email}], "to": [{"email": user}],
        "subject": f"Seeded conversation {i+1:03d} ({stamp})", "receivedAt": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime(time.time() - 3600 * (i + 2))),
        "bodyValues": {"b": {"value": f"Seeded message {i+1} for paging tests."}}, "textBody": [{"partId": "b", "type": "text/plain"}]}
r = call({"using": U, "methodCalls": [["Email/set", {"accountId": acct, "create": create}, "c"]]})
res = r["methodResponses"][0][1]
print(f"created {len(res.get('created') or {})}, failed {len(res.get('notCreated') or {})}")
