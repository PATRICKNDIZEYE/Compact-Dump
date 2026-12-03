#!/usr/bin/env bash
# Compact backup: Stalwart data + gateway SQLite + audit log + config, in one timestamped archive.
#
#   scripts/backup.sh [options]          (run from anywhere; defaults match the dev stack)
#
# Consistency: RocksDB (Stalwart's store) cannot be copied while it is being written, and Stalwart 1.2.1 has no
# online checkpoint. So the container is PAUSED (cgroup freezer: writes stop, connections stay open), the data
# directory is copied, and the container is resumed in a trap that always runs. The copy is crash-consistent: the
# same state RocksDB recovers from after a power cut. It is then opened by a throwaway Stalwart (`stalwart --export`)
# to prove the archive is usable. The gateway SQLite is copied with SQLite's online backup (WAL-safe, no pause).
#
# Options:
#   --out DIR               where archives go (default ./backups, or $FLLARE_BACKUP_DIR)
#   --keep N                keep the newest N archives, prune older ones (default 14)
#   --container NAME        Stalwart container (default fllare-stalwart; compose: fllare-stalwart-1)
#   --mode pause|stop       pause (default, short freeze) or stop (docker stop/start, longer downtime)
#   --stalwart-data X       directory, or volume:NAME   (default dev/stalwart/data)
#   --stalwart-etc X        directory, or volume:NAME   (default dev/stalwart/etc)
#   --gateway-db X          SQLite file, or volume:NAME/path/in/volume (default dev/fllare.db)
#   --audit-log X           file, or volume:NAME/path   (default dev/audit.log)
#   --env-file FILE         gateway env file to record (default dev/.env if present, else deploy/.env)
#   --include-secrets       keep real secret values (env file, config). Loud warning; encrypt the result!
#   --no-verify             skip the throwaway Stalwart export check
#   --age-recipient R       encrypt with age (needs the `age` binary), or $FLLARE_BACKUP_AGE_RECIPIENT
#   --passphrase-file F     encrypt with openssl AES-256 (PBKDF2), or $FLLARE_BACKUP_PASSPHRASE_FILE
#   --helper-image IMG      image used to read named volumes (default debian:bookworm-slim)
#   --sqlite-image IMG      image with a sqlite3 binary, used only for volume: gateway DBs (default keinos/sqlite3)
set -euo pipefail
set +x
ROOT="$(cd "$(dirname "$0")/.." && pwd)"

OUT="${FLLARE_BACKUP_DIR:-$ROOT/backups}"; KEEP=14; CONTAINER="fllare-stalwart"; MODE=pause
SW_DATA="$ROOT/dev/stalwart/data"; SW_ETC="$ROOT/dev/stalwart/etc"
GW_DB="$ROOT/dev/fllare.db"; AUDIT="$ROOT/dev/audit.log"
ENV_FILE=""; INCLUDE_SECRETS=0; VERIFY=1
AGE_R="${FLLARE_BACKUP_AGE_RECIPIENT:-}"; PASS_FILE="${FLLARE_BACKUP_PASSPHRASE_FILE:-}"
HELPER="debian:bookworm-slim"; SQLITE_IMG="keinos/sqlite3"
while [ $# -gt 0 ]; do
  case "$1" in
    --out) OUT="$2"; shift 2;; --keep) KEEP="$2"; shift 2;; --container) CONTAINER="$2"; shift 2;;
    --mode) MODE="$2"; shift 2;; --stalwart-data) SW_DATA="$2"; shift 2;; --stalwart-etc) SW_ETC="$2"; shift 2;;
    --gateway-db) GW_DB="$2"; shift 2;; --audit-log) AUDIT="$2"; shift 2;; --env-file) ENV_FILE="$2"; shift 2;;
    --include-secrets) INCLUDE_SECRETS=1; shift;; --no-verify) VERIFY=0; shift;;
    --age-recipient) AGE_R="$2"; shift 2;; --passphrase-file) PASS_FILE="$2"; shift 2;;
    --helper-image) HELPER="$2"; shift 2;; --sqlite-image) SQLITE_IMG="$2"; shift 2;;
    -h|--help) sed -n '2,30p' "$0"; exit 0;;
    *) echo "unknown option: $1" >&2; exit 2;;
  esac
done
case "$MODE" in pause|stop) ;; *) echo "--mode must be pause or stop" >&2; exit 2;; esac
case "$KEEP" in ''|*[!0-9]*) echo "--keep must be a number" >&2; exit 2;; esac
if [ -z "$ENV_FILE" ]; then
  if [ -f "$ROOT/dev/.env" ]; then ENV_FILE="$ROOT/dev/.env"; elif [ -f "$ROOT/deploy/.env" ]; then ENV_FILE="$ROOT/deploy/.env"; fi
fi

mkdir -p "$OUT"; OUT="$(cd "$OUT" && pwd)"
TS="$(date -u +%Y%m%dT%H%M%SZ)"; NAME="fllare-backup-$TS"
STAGE="$OUT/.tmp-$NAME"; PKG="$STAGE/$NAME"
MARKER="$OUT/last_backup.json"
STATE=running   # running | paused | stopped
FAIL_MSG=""
now_ms() { python3 -c 'import time;print(int(time.time()*1000))'; }
log() { printf '[backup] %s\n' "$*"; }

# Write last_backup.json. ok: replaces it; fail: keeps the last good fields and only adds lastError.
# Each run is also appended to backup_history.jsonl in the same directory.
marker() { # marker ok FILE BYTES ENCRYPTED VERIFIED | marker fail MESSAGE
  python3 - "$MARKER" "$@" <<'PY'
import json, os, sys, datetime
path, kind = sys.argv[1], sys.argv[2]
now = datetime.datetime.now(datetime.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")
if kind == "ok":
    f, b, e, v = sys.argv[3:7]
    doc = {"at": now, "file": f, "bytes": int(b), "encrypted": e == "1", "verified": v == "1", "ok": True}
else:
    try: doc = json.load(open(path))
    except Exception: doc = {}
    if not doc.get("ok"): doc = {"at": now, "ok": False}
    doc["lastError"] = {"at": now, "error": sys.argv[3][:300]}
tmp = path + ".tmp"
open(tmp, "w").write(json.dumps(doc) + "\n"); os.replace(tmp, path)
# Every run, good or failed, is also appended to backup_history.jsonl (the Operator API's Backups page).
run = {"at": now, "ok": kind == "ok"}
if kind == "ok":
    run.update({"file": doc["file"], "bytes": doc["bytes"], "encrypted": doc["encrypted"], "verified": doc["verified"]})
else:
    run["error"] = sys.argv[3][:300]
with open(os.path.join(os.path.dirname(path) or ".", "backup_history.jsonl"), "a") as h:
    h.write(json.dumps(run) + "\n")
PY
}

cleanup() {
  local rc=$?
  set +e
  if [ "$STATE" = paused ]; then docker unpause "$CONTAINER" >/dev/null 2>&1 && log "Stalwart resumed (cleanup)"; fi
  if [ "$STATE" = stopped ]; then docker start "$CONTAINER" >/dev/null 2>&1 && log "Stalwart started (cleanup)"; fi
  rm -rf "$STAGE"
  if [ $rc -ne 0 ]; then
    marker fail "${FAIL_MSG:-backup failed (exit $rc); see the log}" 2>/dev/null
    log "FAILED (exit $rc)"
  fi
  exit $rc
}
trap cleanup EXIT
trap 'FAIL_MSG="interrupted"; exit 130' INT TERM

command -v docker >/dev/null || { FAIL_MSG="docker not found"; echo "docker is required" >&2; exit 1; }
case "$GW_DB" in volume:*) ;; *) command -v sqlite3 >/dev/null || { FAIL_MSG="sqlite3 not found"; echo "sqlite3 is required" >&2; exit 1; } ;; esac
if ! docker inspect "$CONTAINER" >/dev/null 2>&1; then FAIL_MSG="Stalwart container '$CONTAINER' not found"; echo "$FAIL_MSG" >&2; exit 1; fi
IMAGE="$(docker inspect -f '{{.Config.Image}}' "$CONTAINER")"
SW_VERSION="${IMAGE##*:}"

ENCRYPT=none
if [ -n "$AGE_R" ]; then
  command -v age >/dev/null || { FAIL_MSG="age not installed"; echo "--age-recipient given but the age binary is not installed" >&2; exit 1; }
  ENCRYPT=age
elif [ -n "$PASS_FILE" ]; then
  [ -s "$PASS_FILE" ] || { FAIL_MSG="passphrase file missing or empty"; echo "passphrase file '$PASS_FILE' is missing or empty" >&2; exit 1; }
  command -v openssl >/dev/null || { FAIL_MSG="openssl not found"; echo "openssl is required for --passphrase-file" >&2; exit 1; }
  ENCRYPT=openssl
fi
if [ "$INCLUDE_SECRETS" = 1 ]; then
  echo "WARNING: --include-secrets puts real secrets (FLLARE_SECRET_KEY, Stalwart admin password, tokens) in the archive." >&2
  if [ "$ENCRYPT" = none ]; then echo "WARNING: this archive is NOT encrypted. Anyone who can read it owns the workspace. Use --age-recipient or --passphrase-file." >&2; fi
fi
if [ "$ENCRYPT" = none ]; then
  echo "NOTE: archive is not encrypted. It holds every mailbox, DKIM keys and password hashes; encrypt it before it leaves this machine." >&2
fi

mkdir -p "$PKG/stalwart" "$PKG/gateway"

# --- 1. gateway SQLite (online backup, no pause) ---
log "gateway database"
case "$GW_DB" in
  volume:*)
    spec="${GW_DB#volume:}"; vol="${spec%%/*}"; rel="${spec#*/}"
    docker run --rm -v "$vol:/v" -v "$PKG/gateway:/out" --entrypoint sqlite3 "$SQLITE_IMG" "/v/$rel" ".backup '/out/fllare.db'" ;;
  *)
    [ -f "$GW_DB" ] || { FAIL_MSG="gateway database not found"; echo "no gateway database at $GW_DB" >&2; exit 1; }
    sqlite3 "$GW_DB" ".backup '$PKG/gateway/fllare.db'" ;;
esac
chk="$(sqlite3 "$PKG/gateway/fllare.db" 'PRAGMA integrity_check;' 2>/dev/null || echo unreadable)"
if [ "$chk" != ok ]; then FAIL_MSG="gateway database copy failed integrity_check"; echo "integrity_check: $chk" >&2; exit 1; fi
# Make the copy one self-contained file (no -wal/-shm companions in the archive).
sqlite3 "$PKG/gateway/fllare.db" 'PRAGMA journal_mode=DELETE;' >/dev/null
rm -f "$PKG/gateway/fllare.db-wal" "$PKG/gateway/fllare.db-shm"
case "$AUDIT" in
  volume:*) spec="${AUDIT#volume:}"; docker run --rm -v "${spec%%/*}:/v:ro" -v "$PKG/gateway:/out" --entrypoint cp "$HELPER" "/v/${spec#*/}" /out/audit.log 2>/dev/null || true ;;
  *) if [ -f "$AUDIT" ]; then cp "$AUDIT" "$PKG/gateway/audit.log"; fi ;;
esac

# --- 2. config ---
log "config"
mkdir -p "$PKG/stalwart/etc"
case "$SW_ETC" in
  volume:*) docker run --rm -v "${SW_ETC#volume:}:/v:ro" -v "$PKG/stalwart/etc:/out" --entrypoint cp "$HELPER" -a /v/. /out/ ;;
  *) cp -R "$SW_ETC"/. "$PKG/stalwart/etc/" ;;
esac
python3 - "$PKG" "$INCLUDE_SECRETS" "${ENV_FILE:-}" <<'PY'
import json, os, re, sys
pkg, inc, envf = sys.argv[1], sys.argv[2] == "1", sys.argv[3]
sens = re.compile(r"(secret|password|passwd|token|private|api[_-]?key)", re.I)
def scrub(o):
    if isinstance(o, dict):
        return {k: ("<redacted>" if sens.search(k) and isinstance(v, str) and v else scrub(v)) for k, v in o.items()}
    if isinstance(o, list): return [scrub(x) for x in o]
    return o
etc = os.path.join(pkg, "stalwart", "etc")
for fn in os.listdir(etc):
    p = os.path.join(etc, fn)
    if fn.endswith(".json") and not inc:
        try: d = json.load(open(p))
        except Exception: continue
        open(p, "w").write(json.dumps(scrub(d), indent=2) + "\n")
out = os.path.join(pkg, "gateway", "gateway.env")
if envf and os.path.isfile(envf):
    lines = []
    for ln in open(envf):
        s = ln.rstrip("\n")
        if inc or not s.strip() or s.lstrip().startswith("#") or "=" not in s:
            lines.append(s); continue
        k, _ = s.split("=", 1)
        lines.append(f"{k}=<redacted>")
    open(out, "w").write("\n".join(lines) + "\n")
    os.chmod(out, 0o600)
PY

# --- 3. Stalwart data (the only step that freezes Stalwart) ---
log "Stalwart data ($MODE)"
copy_data() {
  case "$SW_DATA" in
    volume:*) docker run --rm -v "${SW_DATA#volume:}:/v:ro" -v "$PKG/stalwart:/out" --entrypoint tar "$HELPER" -C /v -cf /out/data.tar . ;;
    *) if [ ! -d "$SW_DATA" ]; then echo "no directory $SW_DATA" >&2; return 1; fi
       tar -C "$SW_DATA" -cf "$PKG/stalwart/data.tar" . ;;
  esac
}
T0=$(now_ms)
if [ "$MODE" = pause ]; then docker pause "$CONTAINER" >/dev/null; STATE=paused; else docker stop "$CONTAINER" >/dev/null; STATE=stopped; fi
copy_rc=0; copy_data || copy_rc=$?
if [ "$STATE" = paused ]; then docker unpause "$CONTAINER" >/dev/null; else docker start "$CONTAINER" >/dev/null; fi
STATE=running; T1=$(now_ms)
PAUSE_MS=$((T1 - T0))
if [ $copy_rc -ne 0 ]; then FAIL_MSG="could not copy Stalwart data"; exit 1; fi
log "Stalwart was frozen (mode $MODE) for $PAUSE_MS ms"

# --- 4. verify: open the COPY with a throwaway Stalwart and export it ---
VERIFIED=0; EXPORT_NOTE="skipped"
if [ "$VERIFY" = 1 ]; then
  log "verifying the copy with stalwart --export"
  V="$STAGE/verify"; mkdir -p "$V/data" "$V/out"
  tar -C "$V/data" -xf "$PKG/stalwart/data.tar"
  if docker run --rm -v "$V/data:/var/lib/stalwart" -v "$PKG/stalwart/etc:/etc/stalwart:ro" -v "$V/out:/export" \
       --entrypoint /usr/local/bin/stalwart "$IMAGE" --config /etc/stalwart/config.json --export /export >"$STAGE/export.log" 2>&1; then
    VERIFIED=1; EXPORT_NOTE="ok: $(du -sk "$V/out" | cut -f1) KB exported"
  else
    tail -n 5 "$STAGE/export.log" | sed 's/^/    /' >&2
    FAIL_MSG="the copied Stalwart data did not open in a throwaway Stalwart"; echo "$FAIL_MSG" >&2; exit 1
  fi
  rm -rf "$V"
fi

# --- 5. manifest, archive, encryption ---
python3 - "$PKG" "$NAME" "$MODE" "$PAUSE_MS" "$VERIFIED" "$EXPORT_NOTE" "$SW_VERSION" "$INCLUDE_SECRETS" "$ENCRYPT" <<'PY'
import hashlib, json, os, sys, datetime
pkg, name, mode, pause_ms, verified, note, ver, inc, enc = sys.argv[1:10]
members = {}
for d, _, fs in os.walk(pkg):
    for f in fs:
        p = os.path.join(d, f)
        if f == "manifest.json": continue
        h = hashlib.sha256()
        with open(p, "rb") as fh:
            for chunk in iter(lambda: fh.read(1 << 20), b""): h.update(chunk)
        members[os.path.relpath(p, pkg)] = {"sha256": h.hexdigest(), "bytes": os.path.getsize(p)}
doc = {"format": 1, "name": name, "createdAt": datetime.datetime.now(datetime.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
       "stalwartVersion": ver, "mode": mode, "pauseMs": int(pause_ms), "verifiedByExport": verified == "1", "exportCheck": note,
       "includesSecrets": inc == "1", "encryption": enc, "members": members}
open(os.path.join(pkg, "manifest.json"), "w").write(json.dumps(doc, indent=2) + "\n")
PY
TAR="$STAGE/$NAME.tar.gz"
tar -C "$STAGE" -czf "$TAR" "$NAME"
case "$ENCRYPT" in
  age) FINAL="$OUT/$NAME.tar.gz.age"; age -r "$AGE_R" -o "$FINAL.part" "$TAR" ;;
  openssl) FINAL="$OUT/$NAME.tar.gz.enc"; openssl enc -aes-256-cbc -pbkdf2 -salt -pass "file:$PASS_FILE" -in "$TAR" -out "$FINAL.part" ;;
  *) FINAL="$OUT/$NAME.tar.gz"; cp "$TAR" "$FINAL.part" ;;
esac
chmod 600 "$FINAL.part"; mv "$FINAL.part" "$FINAL"
BYTES=$(python3 -c 'import os,sys;print(os.path.getsize(sys.argv[1]))' "$FINAL")
ENC01=0; if [ "$ENCRYPT" != none ]; then ENC01=1; fi
marker ok "$(basename "$FINAL")" "$BYTES" "$ENC01" "$VERIFIED"

# --- 6. retention: only our own names, newest KEEP stay ---
if [ "$KEEP" -gt 0 ]; then
  n=0
  for f in $(ls -1 "$OUT" | grep -E '^fllare-backup-[0-9]{8}T[0-9]{6}Z\.tar\.gz(\.age|\.enc)?$' | sort -r); do
    n=$((n + 1))
    if [ $n -gt "$KEEP" ]; then rm -f "$OUT/$f"; log "pruned $f"; fi
  done
fi
log "done: $FINAL ($BYTES bytes, encryption=$ENCRYPT, verified=$VERIFIED, freeze=${PAUSE_MS} ms)"
