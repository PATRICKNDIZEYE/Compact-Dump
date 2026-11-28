"""Seed a realistic week of events into a user's default calendar (Africa/Kigali)."""
import base64, datetime, json, sys, urllib.request
user = sys.argv[1] if len(sys.argv) > 1 else "kwame@fllare.test"
A = "Basic " + base64.b64encode(f"{user}:fllare-dev-1".encode()).decode()
U = ["urn:ietf:params:jmap:core", "urn:ietf:params:jmap:calendars"]
def post(calls):
    r = urllib.request.Request("http://127.0.0.1:4000/jmap/", data=json.dumps({"using": U, "methodCalls": calls}).encode(), headers={"Authorization": A, "Content-Type": "application/json"})
    return json.loads(urllib.request.urlopen(r).read(), strict=False)
acct = "d" if user.startswith("kwame") else None
s = json.loads(urllib.request.urlopen(urllib.request.Request("http://127.0.0.1:4000/jmap/session", headers={"Authorization": A})).read(), strict=False)
acct = s["primaryAccounts"]["urn:ietf:params:jmap:calendars"]
cal = next(c["id"] for c in post([["Calendar/get", {"accountId": acct}, "c"]])["methodResponses"][0][1]["list"] if c.get("isDefault")) 
today = datetime.date.today(); monday = today - datetime.timedelta(days=today.weekday())
plan = [(0, "09:00", "PT1H", "Weekly leadership", "Board room"), (1, "11:00", "PT1H30M", "Lagos data centre vendor call", "Video call"),
        (2, "14:00", "PT1H", "MoMo integration review", "Fllare HQ, Kigali"), (3, "09:30", "PT30M", "Engineering stand-up", ""),
        (3, "09:45", "PT1H15M", "Ministry of ICT onboarding", "Ministry of ICT"), (4, "16:00", "PT1H", "Sprint retro", ""),
        (today.weekday(), "15:00", "PT1H", "Deliverability check-in", "Video call")]
create = {f"e{i}": {"@type": "Event", "calendarIds": {cal: True}, "title": t, "start": f"{monday + datetime.timedelta(days=d)}T{h}:00", "timeZone": "Africa/Kigali", "duration": dur, "location": loc or None}
          for i, (d, h, dur, t, loc) in enumerate(plan)}
r = post([["CalendarEvent/set", {"accountId": acct, "create": create}, "s"]])
print("created", len(r["methodResponses"][0][1].get("created") or {}))
