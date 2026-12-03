#!/usr/bin/env bash
# Real round-trip test of backup + restore against the running dev stack.
#
#   bash scripts/test_restore.sh
#
# 1. As kwame@fllare.test, creates four known items in the LIVE stack through the gateway on :4000:
#    a draft message, a calendar event, a file (with known bytes) and a preference.
# 2. Runs scripts/backup.sh against the live Stalwart (pause mode) and the live gateway database.
# 3. Restores the archive into temp dirs, starts a throwaway Stalwart container (fllare-restore-test, host port 18081)
#    on the restored data, and a SECOND gateway process on :4190 (a copy of target/debug/fllare-gateway) on the
#    restored SQLite file. The gateway on :4000 is never touched.
# 4. Reads all four items back through the restored stack and checks them.
# 5. Always: removes the container, stops the :4190 gateway, deletes temp dirs and deletes the four items from the live stack.
# Secrets are read from dev/.env by the child gateway only; nothing is echoed.
set -uo pipefail
set +x
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
# The live stack can be another checkout's (see scripts/test_all.sh): FLLARE_URL, FLLARE_DB, FLLARE_ENV_FILE,
# STALWART_DATA, STALWART_ETC and FLLARE_AUDIT_LOG override the dev defaults.
LIVE="${FLLARE_URL:-http://127.0.0.1:4000}"; LIVE="${LIVE%/}"; RESTORED="http://127.0.0.1:4190"
LIVE_DB="${FLLARE_DB:-$ROOT/dev/fllare.db}"; ENV_FILE="${FLLARE_ENV_FILE:-$ROOT/dev/.env}"
LIVE_SW_DATA="${STALWART_DATA:-$ROOT/dev/stalwart/data}"; LIVE_SW_ETC="${STALWART_ETC:-$ROOT/dev/stalwart/etc}"
LIVE_AUDIT_LOG="${FLLARE_AUDIT_LOG:-$ROOT/dev/audit.log}"
CONTAINER="fllare-restore-test"; SW_PORT=18081
USER_EMAIL="kwame@fllare.test"; USER_PW="fllare-dev-1"
MARK="restore-test-$(date +%s)"
WORK="$(mktemp -d "$ROOT/.restore-test.XXXXXX")"
GW_PID=""; RESULT=1
log() { printf '[test_restore] %s\n' "$*"; }
ms() { python3 -c 'import time;print(int(time.time()*1000))'; }

cat > "$WORK/jm.py" <<'PY'
# Tiny JMAP/prefs client (stdlib only). usage: jm.py BASE create|check|delete MARKER
import json, sys, urllib.request, urllib.error, urllib.parse, http.cookiejar
base, cmd, marker = sys.argv[1], sys.argv[2], sys.argv[3]
EMAIL, PW = sys.argv[4], sys.argv[5]
CORE, MAIL, CAL, FILES = ("urn:ietf:params:jmap:" + x for x in ("core", "mail", "calendars", "filenode"))
jar = http.cookiejar.CookieJar()
op = urllib.request.build_opener(urllib.request.HTTPCookieProcessor(jar))
def http(method, path, body=None, raw=False, ctype="application/json"):
    data = body if raw else (None if body is None else json.dumps(body).encode())
    req = urllib.request.Request(base + path, data=data, method=method,
                                 headers={"x-fllare-request": "1", "content-type": ctype})
    try:
        with op.open(req, timeout=30) as r:
            b = r.read()
            return r.status, b
    except urllib.error.HTTPError as e:
        return e.code, e.read()
st, b = http("POST", "/api/v1/auth/login", {"email": EMAIL, "password": PW})
if st != 200: sys.exit(f"login failed on {base}: {st}")
sess = json.loads(b)
acct = sess["primaryAccounts"][MAIL]
def jmap(calls, using):
    st, b = http("POST", "/jmap/", {"using": using, "methodCalls": calls})
    if st != 200: sys.exit(f"jmap {st}: {b[:200]!r}")
    return {c[2]: c[1] for c in json.loads(b)["methodResponses"]}
FILE_NAME = f"{marker}.txt"
FILE_BYTES = f"fllare restore test file {marker}\n".encode() * 50
def find_ids(kind):
    if kind == "mail":
        r = jmap([["Email/query", {"accountId": acct, "filter": {"subject": marker}}, "q"]], [CORE, MAIL])
        return r["q"]["ids"]
    if kind == "event":
        r = jmap([["CalendarEvent/query", {"accountId": acct}, "q"],
                  ["CalendarEvent/get", {"accountId": acct, "#ids": {"resultOf": "q", "name": "CalendarEvent/query", "path": "/ids"}, "properties": ["title"]}, "g"]], [CORE, CAL])
        return [e["id"] for e in r["g"]["list"] if e.get("title") == marker]
    if kind == "file":
        r = jmap([["FileNode/query", {"accountId": acct}, "q"],
                  ["FileNode/get", {"accountId": acct, "#ids": {"resultOf": "q", "name": "FileNode/query", "path": "/ids"}, "properties": ["name", "blobId", "size"]}, "g"]], [CORE, FILES])
        return [n for n in r["g"]["list"] if n.get("name") == FILE_NAME]
if cmd == "create":
    r = jmap([["Mailbox/query", {"accountId": acct, "filter": {"role": "drafts"}}, "m"]], [CORE, MAIL])
    drafts = r["m"]["ids"][0]
    r = jmap([["Email/set", {"accountId": acct, "create": {"e": {
        "mailboxIds": {drafts: True}, "keywords": {"$draft": True}, "from": [{"email": EMAIL}], "to": [{"email": EMAIL}],
        "subject": marker, "bodyStructure": {"partId": "1", "type": "text/plain"},
        "bodyValues": {"1": {"value": f"restore test body {marker}"}}}}}, "s"]], [CORE, MAIL])
    assert "e" in r["s"].get("created", {}), r["s"]
    r = jmap([["Calendar/get", {"accountId": acct}, "c"]], [CORE, CAL])
    cals = r["c"]["list"]; cal = next((c for c in cals if c.get("isDefault")), cals[0])["id"]
    r = jmap([["CalendarEvent/set", {"accountId": acct, "create": {"n": {"@type": "Event", "calendarIds": {cal: True}, "title": marker,
        "start": "2031-03-04T10:00:00", "timeZone": "UTC", "duration": "PT30M"}}}, "s"]], [CORE, CAL])
    assert "n" in r["s"].get("created", {}), r["s"]
    up = sess["uploadUrl"].replace("{accountId}", acct)
    st, b = http("POST", urllib.parse.urlparse(up).path, FILE_BYTES, raw=True, ctype="text/plain")
    assert st in (200, 201), (st, b[:200])
    blob = json.loads(b)["blobId"]
    r = jmap([["FileNode/set", {"accountId": acct, "create": {"f": {"@type": "File", "name": FILE_NAME, "parentId": None, "blobId": blob, "mediaType": "text/plain"}}}, "s"]], [CORE, FILES])
    assert "f" in r["s"].get("created", {}), r["s"]
    st, _ = http("PUT", "/api/v1/prefs/restore-test", {"marker": marker})
    assert st == 204, st
    print("created mail, event, file, pref")
elif cmd == "check":
    res = {}
    res["message"] = len(find_ids("mail")) == 1
    res["event"] = len(find_ids("event")) == 1
    files = find_ids("file")
    ok = False
    if len(files) == 1:
        url = sess["downloadUrl"].replace("{accountId}", acct).replace("{blobId}", files[0]["blobId"]).replace("{name}", FILE_NAME).replace("{type}", "text/plain")
        u = urllib.parse.urlparse(url)
        st, b = http("GET", u.path + ("?" + u.query if u.query else ""))
        ok = st == 200 and b == FILE_BYTES
    res["file (name + bytes)"] = ok
    st, b = http("GET", "/api/v1/prefs")
    res["pref"] = st == 200 and json.loads(b).get("restore-test", {}).get("marker") == marker
    for k, v in res.items(): print(f"  {'PASS' if v else 'FAIL'}  {k}")
    sys.exit(0 if all(res.values()) else 1)
elif cmd == "delete":
    ids = find_ids("mail")
    if ids: jmap([["Email/set", {"accountId": acct, "destroy": ids}, "s"]], [CORE, MAIL])
    ids = find_ids("event")
    if ids: jmap([["CalendarEvent/set", {"accountId": acct, "destroy": ids}, "s"]], [CORE, CAL])
    ids = [n["id"] for n in find_ids("file")]
    if ids: jmap([["FileNode/set", {"accountId": acct, "destroy": ids}, "s"]], [CORE, FILES])
    http("DELETE", "/api/v1/prefs/restore-test")
    print("deleted")
PY

cleanup() {
  set +e
  [ -n "$GW_PID" ] && kill "$GW_PID" 2>/dev/null
  docker rm -f "$CONTAINER" >/dev/null 2>&1
  # remove the markers from the live stack, always
  python3 "$WORK/jm.py" "$LIVE" delete "$MARK" "$USER_EMAIL" "$USER_PW" >/dev/null 2>&1 && log "markers removed from the live stack" || log "WARNING: could not remove markers ($MARK) from kwame; delete them by hand"
  rm -rf "$WORK" 2>/dev/null
  if [ -d "$WORK" ]; then docker run --rm -v "$WORK:/w" debian:bookworm-slim rm -rf /w/restored >/dev/null 2>&1; rm -rf "$WORK"; fi
  exit $RESULT
}
trap cleanup EXIT INT TERM

T_START=$(ms)
curl -fsS "$LIVE/health" >/dev/null || { log "live gateway is not running at $LIVE"; exit 2; }
log "1. creating markers as $USER_EMAIL (marker $MARK)"
python3 "$WORK/jm.py" "$LIVE" create "$MARK" "$USER_EMAIL" "$USER_PW" || { log "could not create the markers"; exit 1; }

log "2. backing up the live stack (unencrypted, verify on)"
T0=$(ms)
bash "$ROOT/scripts/backup.sh" --out "$WORK/bk" --stalwart-data "$LIVE_SW_DATA" --stalwart-etc "$LIVE_SW_ETC" --gateway-db "$LIVE_DB" --audit-log "$LIVE_AUDIT_LOG" --env-file "$ENV_FILE" 2>&1 | sed 's/^/    /'
[ "${PIPESTATUS[0]}" = 0 ] || { log "backup failed"; exit 1; }
log "   backup took $(( $(ms) - T0 )) ms"
ARCHIVE="$(ls "$WORK"/bk/fllare-backup-*.tar.gz | head -n1)"
log "   archive: $(basename "$ARCHIVE") ($(wc -c < "$ARCHIVE" | tr -d ' ') bytes)"
docker inspect -f '{{.State.Status}}' fllare-stalwart | grep -qx running || { log "live Stalwart is not running after the backup"; exit 1; }

log "3. restoring into temp dirs"
R="$WORK/restored"
bash "$ROOT/scripts/restore.sh" "$ARCHIVE" --dry-run --stalwart-data "$R/data" --gateway-db "$R/fllare.db" 2>&1 | sed 's/^/    /'
[ -e "$R" ] && { log "dry run touched the target"; exit 1; }
bash "$ROOT/scripts/restore.sh" "$ARCHIVE" --stalwart-data "$R/data" --stalwart-etc "$R/etc" --gateway-db "$R/fllare.db" --audit-log "$R/audit.log" 2>&1 | sed 's/^/    /'
[ "${PIPESTATUS[0]}" = 0 ] || { log "restore failed"; exit 1; }
mkdir -p "$R/log"

log "4. starting a throwaway Stalwart on restored data (:$SW_PORT) and a second gateway (:4190)"
IMAGE="$(docker inspect -f '{{.Config.Image}}' fllare-stalwart)"
docker rm -f "$CONTAINER" >/dev/null 2>&1
docker run -d --name "$CONTAINER" -p "127.0.0.1:$SW_PORT:8080" -v "$R/data:/var/lib/stalwart" -v "$R/etc:/etc/stalwart" -v "$R/log:/var/log/stalwart" \
  "$IMAGE" --config /etc/stalwart/config.json >/dev/null || { log "could not start the throwaway Stalwart"; exit 1; }
for _ in $(seq 1 60); do curl -s -o /dev/null "http://127.0.0.1:$SW_PORT/.well-known/jmap" && break; sleep 1; done
curl -s -o /dev/null "http://127.0.0.1:$SW_PORT/.well-known/jmap" || { log "restored Stalwart did not come up"; docker logs --tail 10 "$CONTAINER" 2>&1 | sed 's/^/    /'; exit 1; }
cp "$ROOT/target/debug/fllare-gateway" "$WORK/gw"
(
  set -a; . "$ENV_FILE"; set +a
  export STALWART_URL="http://127.0.0.1:$SW_PORT" FLLARE_DB="$R/fllare.db" FLLARE_AUDIT_LOG="$R/audit.log" FLLARE_GATEWAY_BIND="127.0.0.1:4190" FLLARE_OPERATOR_BIND="127.0.0.1:4191"
  exec "$WORK/gw" >"$WORK/gw.log" 2>&1
) &
GW_PID=$!
for _ in $(seq 1 30); do curl -fsS "$RESTORED/health" >/dev/null 2>&1 && break; sleep 1; done
curl -fsS "$RESTORED/health" >/dev/null 2>&1 || { log "restored gateway did not come up"; tail -n 5 "$WORK/gw.log" | sed 's/^/    /'; exit 1; }

log "5. reading the markers back through the restored stack"
python3 "$WORK/jm.py" "$RESTORED" check "$MARK" "$USER_EMAIL" "$USER_PW"; CHECK=$?
rows() { sqlite3 "$R/fllare.db" "$1"; }
log "   restored SQLite: $(rows 'SELECT COUNT(*) FROM audit_events') audit events, $(rows 'SELECT COUNT(*) FROM prefs') prefs, $(rows 'SELECT COUNT(*) FROM mfa') 2FA rows, $(rows 'SELECT COUNT(*) FROM signins') sign-ins"
LIVE_AUDIT=$(sqlite3 "$LIVE_DB" 'SELECT COUNT(*) FROM audit_events')
[ "$(rows 'SELECT COUNT(*) FROM audit_events')" -gt 0 ] && SQLOK=0 || SQLOK=1
log "   (live database has $LIVE_AUDIT audit events now)"
if [ $CHECK = 0 ] && [ $SQLOK = 0 ]; then RESULT=0; log "RESULT: PASS ($(( ($(ms) - T_START) / 1000 )) s)"; else log "RESULT: FAIL"; fi
# The last result, for System health in the Operator API (FLLARE_STATUS_DIR).
STATUS_DIR="${FLLARE_STATUS_DIR:-$ROOT/dev/status}"
mkdir -p "$STATUS_DIR" && printf '{"ok":%s,"at":"%s","seconds":%s}\n' "$([ $RESULT = 0 ] && echo true || echo false)" "$(date -u +%Y-%m-%dT%H:%M:%SZ)" "$(( ($(ms) - T_START) / 1000 ))" > "$STATUS_DIR/restore_test.json" || true
