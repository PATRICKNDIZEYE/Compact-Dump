# Rebrand the console to Compact Admin (Keyhold mark, favicon, copy, docs)

- Repo: DEVSPARK-GLOBAL/fllare-admin-Mails
- PR: #3 (https://github.com/DEVSPARK-GLOBAL/fllare-admin-Mails/pull/3)
- State: OPEN
- Base ← Head: `feat/ia-restructure` ← `feat/rebrand-compact`
- Created: 2026-12-03T09:03:04Z
- Merged: not merged

---

## Summary
Rebrands the internal console to **Compact Admin**, using the approved **Keyhold** mark: the C is a solid block, and the space cut out of it is a key. Signature Blue is `#0007CB`, and `#8C91FF` on dark.

> Stacked on #2.

## What changed
- **UI:**
  - The Keyhold mark is an inline SVG in `src/components/Logo.tsx`: a paper block with a light-blue key on the dark chrome, and an ink block with a blue key on light surfaces.
  - The sidebar lockup reads "Compact / ADMIN".
  - Sign-in reads "Sign in to Compact Admin, restricted to the Compact team".
  - New favicon (SVG, `.ico` and Apple touch icon), and the title is "Compact Admin".
  - The remaining copy is updated on Staff, Engine, Requests and Conversations.
- **Mock data:** demo staff are `ops@compact.test` / `compact-ops-1…6`. The old `@fllare.test` / `fllare-ops-N` credentials still work, and a contract test covers them. Organization names, domains and backup filenames now use Compact names.
- **Docs and packaging:** README, DESIGN, Caddyfile, compose, Dockerfile user, and the package name `compact-admin`. The deploy example is `admin.internal.compact.so`.

## Deliberately unchanged
The gateway's wire contract stays as it is: the `__Host-fllare_op` cookie, the `x-fllare-op` / `x-fllare-confirm` headers and the `FLLARE_*` env vars. Renaming them needs a coordinated gateway change. The `fllare-admin.*` localStorage keys also stay, so saved themes and filters aren't reset.

## How it was tested
- Typecheck clean, 87 unit tests pass.
- 170 e2e tests pass, including axe in both themes.
- 68 screenshots are in `Fllare_Design/admin_v2_compact/`.

