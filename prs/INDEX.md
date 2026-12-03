# Pull requests

Exported 2026-12-03T18:49Z. One file per PR with the full description.

## DEVSPARK-GLOBAL/flarre

| # | Title | State | Base ← Head | File |
|---|---|---|---|---|
| 1 | Bring your own domain: guided DNS setup, Cloudflare one-click and mail import | OPEN | `main ← feat/domain-onboarding` | [flarre-PR-001.md](flarre-PR-001.md) |
| 2 | Sign in with Microsoft, Google and company SSO, plus SCIM provisioning | OPEN | `feat/domain-onboarding ← feat/sso-scim` | [flarre-PR-002.md](flarre-PR-002.md) |
| 3 | Docs: rewrite README for the current product | OPEN | `main ← docs/readme` | [flarre-PR-003.md](flarre-PR-003.md) |
| 4 | Self-serve business signup with multi-tenant workspaces and simple domain setup | OPEN | `feat/sso-scim ← feat/signup` | [flarre-PR-004.md](flarre-PR-004.md) |
| 5 | Engine independence step 1: pin and mirror the mail engine, live contract tests as the upgrade gate | OPEN | `feat/signup ← chore/engine-pin-contract` | [flarre-PR-005.md](flarre-PR-005.md) |
| 6 | Signup without a business email: personal contact address, domain proof by DNS, no-domain guidance | OPEN | `chore/engine-pin-contract ← feat/signup-no-business-email` | [flarre-PR-006.md](flarre-PR-006.md) |
| 7 | Rebrand sign-in and auth pages, legal pages, cookie consent and the stuck helper | OPEN | `feat/signup-no-business-email ← feat/auth-rebrand` | [flarre-PR-007.md](flarre-PR-007.md) |
| 8 | Operator API: private, 2FA-only backend for the separate Fllare admin app; system health moved out of customer admin | OPEN | `feat/signup-no-business-email ← feat/operator-api` | [flarre-PR-008.md](flarre-PR-008.md) |
| 9 | Catch misspelt domains early with a suggestion; never show mail-engine errors to customers | OPEN | `feat/operator-api ← fix/domain-typos` | [flarre-PR-009.md](flarre-PR-009.md) |
| 10 | Operator API v2: staff roles and four-eyes approvals, audit before/after, mail operations, trust & safety, incidents | OPEN | `fix/domain-typos ← feat/operator-api-v2` | [flarre-PR-010.md](flarre-PR-010.md) |
| 11 | Compact release: everything consolidated and renamed to Compact (assistant, admin API v2, marketing site) | OPEN | `main ← release/compact` | [flarre-PR-011.md](flarre-PR-011.md) |

## DEVSPARK-GLOBAL/fllare-admin-Mails

| # | Title | State | Base ← Head | File |
|---|---|---|---|---|
| 1 | Connect to the real Operator API: generated types, auth to spec, pages aligned, live-verified | OPEN | `main ← feat/real-operator-api` | [fllare-admin-Mails-PR-001.md](fllare-admin-Mails-PR-001.md) |
| 2 | Restructure the console to the approved IA and align to Operator API v2 (roles, four-eyes approvals, mail ops, trust & safety, platform) | OPEN | `feat/real-operator-api ← feat/ia-restructure` | [fllare-admin-Mails-PR-002.md](fllare-admin-Mails-PR-002.md) |
| 3 | Rebrand the console to Compact Admin (Keyhold mark, favicon, copy, docs) | OPEN | `feat/ia-restructure ← feat/rebrand-compact` | [fllare-admin-Mails-PR-003.md](fllare-admin-Mails-PR-003.md) |

