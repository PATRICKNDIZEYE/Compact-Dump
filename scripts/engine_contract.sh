#!/usr/bin/env bash
# Engine contract suite: start a throwaway mail engine from an image, run services/gateway/tests/engine_contract.rs
# against it, tear it down. This is the upgrade gate (see deploy/ENGINE.md).
#
# Usage: scripts/engine_contract.sh [image]      default: the digest pinned in deploy/ENGINE_VERSION
#   image    any reference docker can run, e.g. stalwartlabs/stalwart:v1.2.2 or ...@sha256:...
# Needs Docker and cargo. Touches nothing of the dev stack: own container, own random port, own data, no files kept.
set -uo pipefail
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT"
log() { printf '==> %s\n' "$*"; }

command -v docker >/dev/null 2>&1 || { echo "engine_contract.sh: docker not found" >&2; exit 2; }
docker info >/dev/null 2>&1 || { echo "engine_contract.sh: docker is not running" >&2; exit 2; }

ver() { sed -n "s/^$1=//p" deploy/ENGINE_VERSION | head -n1; }
PINNED="$(ver image)"; UPSTREAM="$(ver upstream)"

# The pin must be the same everywhere: ENGINE_VERSION, compose, and the docs that quote it.
DIGEST="${PINNED##*@}"
pin_ok=1
grep -q "$PINNED" deploy/docker-compose.yml || { echo "engine_contract.sh: deploy/docker-compose.yml does not use $PINNED" >&2; pin_ok=0; }
grep -q "$DIGEST" deploy/ENGINE.md || { echo "engine_contract.sh: deploy/ENGINE.md does not mention $DIGEST" >&2; pin_ok=0; }
[ "$pin_ok" = 1 ] || exit 1

IMAGE="${1:-$PINNED}"
if ! docker image inspect "$IMAGE" >/dev/null 2>&1; then
  log "pulling $IMAGE"
  if ! docker pull -q "$IMAGE" >/dev/null 2>&1; then
    if [ "$IMAGE" = "$PINNED" ] && [ -n "$UPSTREAM" ]; then
      log "our registry is not reachable with this login; using the upstream digest (same bytes): $UPSTREAM"
      IMAGE="$UPSTREAM"
      docker pull -q "$IMAGE" >/dev/null || { echo "engine_contract.sh: cannot pull $IMAGE" >&2; exit 2; }
    else
      echo "engine_contract.sh: cannot pull $IMAGE" >&2; exit 2
    fi
  fi
fi
log "engine image: $IMAGE"
log "engine reports: $(docker image inspect -f '{{index .Config.Labels "org.opencontainers.image.version"}} {{index .Config.Labels "org.opencontainers.image.revision"}}' "$IMAGE" 2>/dev/null)"

WORK="$(mktemp -d)"
NAME="fllare-engine-contract-$$"
cleanup() { docker rm -f "$NAME" >/dev/null 2>&1; rm -rf "$WORK"; }
trap cleanup EXIT INT TERM

# Minimal config: the engine's data store only; everything else is created through its management API.
mkdir -p "$WORK/etc"
echo '{"@type":"RocksDb","path":"/var/lib/stalwart/","blobSize":4096,"bufferSize":134217728,"poolWorkers":null,"cacheSize":null}' > "$WORK/etc/config.json"
chmod -R a+rX "$WORK/etc"

PORT="$(python3 -c 'import socket;s=socket.socket();s.bind(("127.0.0.1",0));print(s.getsockname()[1])')"
ADMIN="contract-admin:$(LC_ALL=C tr -dc 'A-Za-z0-9' </dev/urandom | head -c 24)"
docker run -d --name "$NAME" -e "STALWART_RECOVERY_ADMIN=$ADMIN" -p "127.0.0.1:$PORT:8080" \
  -v "$WORK/etc:/etc/stalwart:ro" "$IMAGE" --config /etc/stalwart/config.json >/dev/null \
  || { echo "engine_contract.sh: could not start the engine" >&2; exit 2; }

URL="http://127.0.0.1:$PORT"
up=0
for _ in $(seq 1 90); do
  code="$(curl -s -o /dev/null -w '%{http_code}' -u "$ADMIN" "$URL/jmap/session" 2>/dev/null)"
  [ "$code" = 200 ] && { up=1; break; }
  sleep 1
done
if [ "$up" != 1 ]; then
  echo "engine_contract.sh: the engine did not come up on $URL" >&2
  docker logs --tail 20 "$NAME" 2>&1 | sed 's/^/    /' >&2
  exit 2
fi
log "engine up on $URL"

export FLLARE_ENGINE_CONTRACT_URL="$URL" FLLARE_ENGINE_CONTRACT_ADMIN="$ADMIN"
export FLLARE_ENGINE_CONTRACT_CONTAINER="$NAME" FLLARE_ENGINE_CONTRACT_IMAGE="$IMAGE" FLLARE_ENGINE_CONTRACT_ETC="$WORK/etc"

log "contract tests"
cargo test -q -p fllare-gateway --test engine_contract -- --skip d3_export
rc=$?
log "backup export test (pauses the engine, so it runs last)"
FLLARE_ENGINE_CONTRACT_EXPORT=1 cargo test -q -p fllare-gateway --test engine_contract -- d3_export
rc2=$?

# The last result, for System health in the Operator API (FLLARE_STATUS_DIR).
STATUS_DIR="${FLLARE_STATUS_DIR:-$ROOT/dev/status}"
mkdir -p "$STATUS_DIR" && printf '{"ok":%s,"at":"%s","image":"%s"}\n' "$([ "$rc" -eq 0 ] && [ "$rc2" -eq 0 ] && echo true || echo false)" "$(date -u +%Y-%m-%dT%H:%M:%SZ)" "$IMAGE" > "$STATUS_DIR/contract_suite.json" || true
if [ "$rc" -eq 0 ] && [ "$rc2" -eq 0 ]; then
  log "engine contract: ALL GREEN for $IMAGE"
  exit 0
fi
echo "engine contract: FAILED for $IMAGE (see 'ENGINE CONTRACT BROKEN [..]' lines above)" >&2
exit 1
