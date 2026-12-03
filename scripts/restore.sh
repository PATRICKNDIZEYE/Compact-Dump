#!/usr/bin/env bash
# Restore a Compact backup made by scripts/backup.sh.
#
#   scripts/restore.sh ARCHIVE [targets] [--dry-run] [--force]
#
# Targets (give the ones you want restored; each must be empty or absent unless --force):
#   --stalwart-data X     directory, or volume:NAME     (Stalwart's RocksDB; stop Stalwart first)
#   --stalwart-etc X      directory, or volume:NAME
#   --gateway-db FILE     SQLite file to write (stop the gateway first; stale -wal/-shm files are removed with --force)
#   --audit-log FILE      audit log file to write
# Options:
#   --dry-run             decrypt to a temp dir, check every sha256 against the manifest, run integrity_check on the
#                         SQLite copy, print what would be written. Touches no target.
#   --force               replace non-empty targets
#   --passphrase-file F   decrypt a .enc archive (or $FLLARE_BACKUP_PASSPHRASE_FILE)
#   --age-identity F      decrypt a .age archive (needs the `age` binary), or $FLLARE_BACKUP_AGE_IDENTITY
#   --helper-image IMG    image used to write named volumes (default debian:bookworm-slim)
# Secrets are never restored from an archive made without --include-secrets: put FLLARE_SECRET_KEY and the
# Stalwart admin credentials back from your own secret store.
set -euo pipefail
set +x

ARCHIVE=""; DRY=0; FORCE=0
T_DATA=""; T_ETC=""; T_DB=""; T_AUDIT=""
PASS_FILE="${FLLARE_BACKUP_PASSPHRASE_FILE:-}"; AGE_ID="${FLLARE_BACKUP_AGE_IDENTITY:-}"; HELPER="debian:bookworm-slim"
while [ $# -gt 0 ]; do
  case "$1" in
    --dry-run) DRY=1; shift;; --force) FORCE=1; shift;;
    --stalwart-data) T_DATA="$2"; shift 2;; --stalwart-etc) T_ETC="$2"; shift 2;;
    --gateway-db) T_DB="$2"; shift 2;; --audit-log) T_AUDIT="$2"; shift 2;;
    --passphrase-file) PASS_FILE="$2"; shift 2;; --age-identity) AGE_ID="$2"; shift 2;;
    --helper-image) HELPER="$2"; shift 2;;
    -h|--help) sed -n '2,22p' "$0"; exit 0;;
    -*) echo "unknown option: $1" >&2; exit 2;;
    *) ARCHIVE="$1"; shift;;
  esac
done
[ -f "$ARCHIVE" ] || { echo "usage: restore.sh ARCHIVE [targets] [--dry-run]" >&2; exit 2; }
if [ $DRY = 0 ] && [ -z "$T_DATA$T_ETC$T_DB$T_AUDIT" ]; then echo "no targets given; nothing to restore (use --dry-run to only check the archive)" >&2; exit 2; fi

WORK="$(mktemp -d "${TMPDIR:-/tmp}/fllare-restore.XXXXXX")"
trap 'rm -rf "$WORK"' EXIT
log() { printf '[restore] %s\n' "$*"; }

# --- decrypt / unpack into WORK only ---
case "$ARCHIVE" in
  *.age) command -v age >/dev/null || { echo "age is required for .age archives" >&2; exit 1; }
         [ -n "$AGE_ID" ] || { echo "--age-identity is required for .age archives" >&2; exit 1; }
         age -d -i "$AGE_ID" -o "$WORK/a.tar.gz" "$ARCHIVE" ;;
  *.enc) [ -n "$PASS_FILE" ] || { echo "--passphrase-file is required for .enc archives" >&2; exit 1; }
         openssl enc -d -aes-256-cbc -pbkdf2 -pass "file:$PASS_FILE" -in "$ARCHIVE" -out "$WORK/a.tar.gz" 2>/dev/null \
           || { echo "could not decrypt (wrong passphrase file?)" >&2; exit 1; } ;;
  *) cp "$ARCHIVE" "$WORK/a.tar.gz" ;;
esac
mkdir "$WORK/x"
tar -C "$WORK/x" -xzf "$WORK/a.tar.gz" || { echo "not a valid backup archive" >&2; exit 1; }
PKG="$(ls -d "$WORK"/x/fllare-backup-* 2>/dev/null | head -n1)"
[ -n "$PKG" ] && [ -f "$PKG/manifest.json" ] || { echo "archive has no manifest.json" >&2; exit 1; }

# --- verify against the manifest ---
python3 - "$PKG" <<'PY'
import hashlib, json, os, sys
pkg = sys.argv[1]
m = json.load(open(os.path.join(pkg, "manifest.json")))
bad = 0
for rel, info in m["members"].items():
    p = os.path.join(pkg, rel)
    if not os.path.isfile(p): print(f"  MISSING  {rel}"); bad += 1; continue
    h = hashlib.sha256()
    with open(p, "rb") as f:
        for c in iter(lambda: f.read(1 << 20), b""): h.update(c)
    if h.hexdigest() != info["sha256"]: print(f"  BAD HASH {rel}"); bad += 1
print(f"[restore] {m['name']}: created {m['createdAt']}, Stalwart {m['stalwartVersion']}, "
      f"{len(m['members'])} members, verified-by-export={m['verifiedByExport']}, secrets-included={m['includesSecrets']}")
sys.exit(1 if bad else 0)
PY
log "all sha256 sums match the manifest"
if [ -f "$PKG/gateway/fllare.db" ]; then
  chk="$(sqlite3 "$PKG/gateway/fllare.db" 'PRAGMA integrity_check;')"
  [ "$chk" = ok ] || { echo "gateway database in the archive fails integrity_check: $chk" >&2; exit 1; }
  log "gateway database integrity_check: ok"
fi

# --- targets ---
nonempty() { # nonempty TARGET -> 0 if it has content
  case "$1" in
    volume:*) [ -n "$(docker run --rm -v "${1#volume:}:/v:ro" --entrypoint ls "$HELPER" -A /v 2>/dev/null)" ] ;;
    *) [ -e "$1" ] && { [ ! -d "$1" ] || [ -n "$(ls -A "$1")" ]; } ;;
  esac
}
plan() { # plan LABEL TARGET SRC_DESC
  [ -z "$2" ] && return 0
  local note=""
  if nonempty "$2"; then
    if [ $FORCE = 1 ]; then note=" (non-empty: would be REPLACED, --force)"
    else echo "refusing: $2 is not empty (use --force to replace it)" >&2; REFUSED=1; return 0; fi
  fi
  log "$([ $DRY = 1 ] && echo 'would restore' || echo 'restoring') $1 -> $2$note"
}
REFUSED=0
plan "Stalwart data" "$T_DATA"; plan "Stalwart config" "$T_ETC"; plan "gateway database" "$T_DB"; plan "audit log" "$T_AUDIT"
[ $REFUSED = 0 ] || exit 1
if [ $DRY = 1 ]; then log "dry run: nothing was written"; exit 0; fi

write_dir() { # write_dir TARGET SRC_DIR_OR_TAR kind
  local target="$1" src="$2" kind="$3"
  case "$target" in
    volume:*)
      local vol="${target#volume:}"; docker volume create "$vol" >/dev/null
      if [ $FORCE = 1 ]; then docker run --rm -v "$vol:/v" --entrypoint sh "$HELPER" -c 'find /v -mindepth 1 -delete'; fi
      if [ "$kind" = tar ]; then docker run --rm -v "$vol:/v" -v "$(dirname "$src"):/in:ro" --entrypoint tar "$HELPER" -C /v -xf "/in/$(basename "$src")"
      else docker run --rm -v "$vol:/v" -v "$src:/in:ro" --entrypoint cp "$HELPER" -a /in/. /v/; fi ;;
    *)
      mkdir -p "$target"
      if [ $FORCE = 1 ]; then find "$target" -mindepth 1 -delete; fi
      if [ "$kind" = tar ]; then tar -C "$target" -xf "$src"; else cp -R "$src"/. "$target"/; fi ;;
  esac
}
[ -n "$T_DATA" ] && write_dir "$T_DATA" "$PKG/stalwart/data.tar" tar
[ -n "$T_ETC" ] && write_dir "$T_ETC" "$PKG/stalwart/etc" dir
if [ -n "$T_DB" ]; then
  mkdir -p "$(dirname "$T_DB")"; rm -f "$T_DB-wal" "$T_DB-shm"; cp "$PKG/gateway/fllare.db" "$T_DB"
fi
if [ -n "$T_AUDIT" ]; then
  mkdir -p "$(dirname "$T_AUDIT")"
  if [ -f "$PKG/gateway/audit.log" ]; then cp "$PKG/gateway/audit.log" "$T_AUDIT"; else : > "$T_AUDIT"; fi
fi
log "done. Start Stalwart on the restored data, then the gateway; put FLLARE_SECRET_KEY back from your secret store."
