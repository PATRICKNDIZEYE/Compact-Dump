#!/usr/bin/env bash
# Start the Compact dev stack: Stalwart (Docker), the web build, and the gateway.
# Usage: scripts/dev.sh   (from anywhere; Ctrl-C stops the gateway)
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT"

need() { command -v "$1" >/dev/null 2>&1 || { echo "dev.sh: '$1' not found on PATH" >&2; exit 1; }; }
need docker
need pnpm
need cargo

echo "==> Stalwart (fllare-stalwart)"
# The engine image is pinned by digest in deploy/ENGINE_VERSION (see deploy/ENGINE.md).
ENGINE_IMAGE="$(sed -n 's/^image=//p' deploy/ENGINE_VERSION | head -n1)"
ENGINE_UPSTREAM="$(sed -n 's/^upstream=//p' deploy/ENGINE_VERSION | head -n1)"
if ! docker inspect fllare-stalwart >/dev/null 2>&1; then
  echo "dev.sh: creating fllare-stalwart from the pinned image $ENGINE_IMAGE"
  docker pull -q "$ENGINE_IMAGE" >/dev/null 2>&1 || { ENGINE_IMAGE="$ENGINE_UPSTREAM"; docker pull -q "$ENGINE_IMAGE" >/dev/null; }
  mkdir -p dev/stalwart/etc dev/stalwart/data dev/stalwart/log
  [ -f dev/stalwart/etc/config.json ] || echo '{"@type":"RocksDb","path":"/var/lib/stalwart/","blobSize":4096,"bufferSize":134217728,"poolWorkers":null,"cacheSize":null}' > dev/stalwart/etc/config.json
  docker create --name fllare-stalwart --restart unless-stopped \
    -p 127.0.0.1:2525:25 -p 127.0.0.1:1465:465 -p 127.0.0.1:1993:993 -p 127.0.0.1:8081:8080 \
    -v "$ROOT/dev/stalwart/etc:/etc/stalwart" -v "$ROOT/dev/stalwart/data:/var/lib/stalwart" -v "$ROOT/dev/stalwart/log:/var/log/stalwart" \
    "$ENGINE_IMAGE" --config /etc/stalwart/config.json >/dev/null
fi
# Warn when the dev container runs something other than the pin (the digest is the same for our mirror and upstream).
PIN_DIGEST="${ENGINE_IMAGE##*@}"
if ! docker image inspect -f '{{.RepoDigests}} {{.Id}}' "$(docker inspect -f '{{.Image}}' fllare-stalwart)" 2>/dev/null | grep -q "$PIN_DIGEST"; then
  echo "dev.sh: warning: fllare-stalwart does not run the pinned engine ($PIN_DIGEST). Recreate it from deploy/ENGINE_VERSION (see deploy/ENGINE.md)." >&2
fi
if [ "$(docker inspect -f '{{.State.Running}}' fllare-stalwart 2>/dev/null || true)" != "true" ]; then
  docker start fllare-stalwart >/dev/null
fi
for _ in $(seq 1 30); do
  curl -s -o /dev/null http://127.0.0.1:8081/.well-known/jmap && break
  sleep 1
done
curl -s -o /dev/null http://127.0.0.1:8081/.well-known/jmap \
  || echo "dev.sh: warning: Stalwart is not answering on 127.0.0.1:8081 yet" >&2

echo "==> Web app (apps/web)"
(cd apps/web && { [ -d node_modules ] || pnpm install --frozen-lockfile; } && pnpm build)

if curl -s -o /dev/null http://127.0.0.1:4000/health; then
  echo "dev.sh: port 4000 is in use; stop the running gateway first (pkill -f fllare-gateway)" >&2
  exit 1
fi

echo "==> Gateway on http://127.0.0.1:4000 (Ctrl-C to stop)"
# The e2e suite makes deliberate failed sign-ins; a higher local limit keeps runs from locking 127.0.0.1 out.
export FLLARE_AUTH_MAX_FAILURES="${FLLARE_AUTH_MAX_FAILURES:-200}"
exec cargo run -p fllare-gateway
