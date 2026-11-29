#!/usr/bin/env bash
# Start the Fllare dev stack: Stalwart (Docker), the web build, and the gateway.
# Usage: scripts/dev.sh   (from anywhere; Ctrl-C stops the gateway)
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT"

need() { command -v "$1" >/dev/null 2>&1 || { echo "dev.sh: '$1' not found on PATH" >&2; exit 1; }; }
need docker
need pnpm
need cargo

echo "==> Stalwart (fllare-stalwart)"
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
