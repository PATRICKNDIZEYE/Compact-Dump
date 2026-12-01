#!/usr/bin/env bash
# Run the whole Fllare test suite: gateway (Rust), web unit tests + typecheck, and real-browser end-to-end tests.
# Requires the dev stack running (scripts/dev.sh): Stalwart on :8081 and the gateway on :4000.
set -uo pipefail
cd "$(dirname "$0")/.."

pass=0; fail=0; failed=()
step() {
  local name="$1"; shift
  printf '%-34s ' "$name"
  local log; log="$(mktemp)"
  if "$@" >"$log" 2>&1; then echo "ok"; pass=$((pass + 1))
  else echo "FAILED"; fail=$((fail + 1)); failed+=("$name"); tail -n 15 "$log" | sed 's/^/    /'; fi
  rm -f "$log"
}

if ! curl -fsS http://127.0.0.1:4000/health >/dev/null 2>&1; then
  echo "The gateway is not running on :4000. Start the stack with scripts/dev.sh first." >&2
  exit 2
fi

step "gateway: cargo test"            cargo test -q -p fllare-gateway
step "gateway: clippy"                cargo clippy -q --all-targets -- -D warnings
step "web: unit tests"                bash -c 'cd apps/web && pnpm -s test'
step "web: typecheck + build"         bash -c 'cd apps/web && pnpm -s build'
step "engine: contract suite (pinned)" bash scripts/engine_contract.sh
step "backup + restore round trip"    bash scripts/test_restore.sh
step "api: JMAP send/receive"         python3 scripts/e2e_send.py
step "e2e: mail flow"                 node apps/web/qa/e2e.mjs
step "e2e: rich text + viewer"        node apps/web/qa/e2e_rich.mjs
step "e2e: signature, templates, bell" node apps/web/qa/e2e_editor.mjs
step "e2e: snooze, rules, shared inbox" node apps/web/qa/e2e_mailstate.mjs
step "e2e: settings + auto-reply"     node apps/web/qa/e2e_settings.mjs
step "e2e: workspace admin"           node apps/web/qa/e2e_admin.mjs
step "e2e: two-step sign-in, password" node apps/web/qa/e2e_security.mjs
step "e2e: SSO, SSO only, SCIM"      node apps/web/qa/e2e_sso.mjs
step "e2e: error reports, system health" node apps/web/qa/e2e_ops.mjs
step "e2e: first-run welcome + 2FA cancel" node apps/web/qa/e2e_onboarding.mjs
step "e2e: deliverability + DMARC"    node apps/web/qa/e2e_deliverability.mjs
step "e2e: bring your domain"         node apps/web/qa/e2e_domains.mjs
step "e2e: mail import"               node apps/web/qa/e2e_import.mjs
step "e2e: signup, setup, workspaces" node apps/web/qa/e2e_signup.mjs
step "e2e: signup without work email" node apps/web/qa/e2e_signup_nomail.mjs
step "e2e: Operator API"              node apps/web/qa/e2e_operator_api.mjs
step "e2e: calendar"                  node apps/web/qa/e2e_calendar.mjs
step "e2e: contacts"                  node apps/web/qa/e2e_contacts.mjs
step "e2e: files"                     node apps/web/qa/e2e_files.mjs
step "e2e: notifications"             bash -c 'cd apps/web && node qa/notify.mjs'
step "e2e: paging"                    node apps/web/qa/paging.mjs
step "e2e: phone flows"               node apps/web/qa/e2e_mobile.mjs
step "perf: 10,000-message list"      bash -c 'cd apps/web && node qa/perf_biglist.mjs desktop && node qa/perf_biglist.mjs phone'
step "perf: request bursts (max 4)"   node apps/web/qa/perf_burst.mjs
step "e2e: installable PWA"           node apps/web/qa/pwa.mjs
step "a11y: WCAG 2.2 AA (axe)"        node apps/web/qa/a11y.mjs
step "a11y: composer, help, viewer"   node apps/web/qa/a11y_frame.mjs
step "a11y: contacts and files"       node apps/web/qa/a11y_apps.mjs
step "a11y: all apps, phone + desktop" node apps/web/qa/a11y_all.mjs
step "a11y: keyboard, focus, motion"  node apps/web/qa/a11y_keyboard.mjs
step "a11y: phone touch targets 44px" node apps/web/qa/targets_mobile.mjs

echo
echo "$pass passed, $fail failed"
if [ "$fail" -gt 0 ]; then printf '  - %s\n' "${failed[@]}"; exit 1; fi
