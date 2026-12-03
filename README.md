# Compact: complete project dump

This repo holds everything produced while building **Compact** (formerly "Fllare"), so the whole history can be tracked in one place. It contains the research, design explorations, reports, the full code history of both apps, and a record of every pull request.

> Secrets are deliberately **not** included: `dev/.env`, `dev/secrets/` (the Anthropic API key), `dev/demo_accounts.json`, databases and logs. The history was scanned before pushing.

## What's where

### `main` branch: research, design and reports

| Path | Contents |
|---|---|
| `reports/` | The original market research: `African_Email_Provider_Strategy_Report.docx`, `African_Email_Provider_Market_Model.xlsx`, the first brand board and UI mockup, `Name_Brand_UI_Guide.md`, `Fllare_Development_Plan.md` |
| `research/Fllare_Design/` | Everything from design and research. Index below. |
| `prs/` | Every pull request, open or closed, from both GitHub repos: title, state, base and head branches, link and full description. `prs/INDEX.md` is the list. |
| `scripts/export_prs.sh` | Regenerates `prs/` from GitHub. Needs `gh` signed in. |

#### `research/Fllare_Design/` index

| Folder | What it is |
|---|---|
| `HANDOFF_STATUS.md` | Running status log of the whole build, newest first |
| `HANDOVER_GEMINI_BRAND_AND_SITE.md` | Handover brief for the brand mark and the marketing site |
| `NAME_RESEARCH_BRIEF.md` | Brief for external name and domain research |
| `UI_v2_plan.md` | The approved UI v2 diagnosis and plan |
| `research_signin/`, `research_intercom/`, `research_v2/` | Reference boards (sign-in, Intercom paper aesthetic, mail, calendar, contacts, files, admin, settings) with `SPEC.md` files |
| `paper_v1/`, `v2_phase1` … `v2_phase8/` | Screenshots of each product phase |
| `onboarding_domain/`, `onboarding_sso/`, `onboarding_signup/`, `onboarding_signup_v2/`, `research_onboarding/` | Domain onboarding, SSO, and the signup research and screens |
| `engine_independence/` | Audit of the Stalwart mail-engine coupling, the licence notes and the detachment plan |
| `admin_app/`, `admin_ia_study/`, `admin_v2/`, `admin_v2_compact/` | Internal admin console: v1, the information-architecture study, v2, and v2 rebranded to Compact |
| `assistant_study/`, `assistant_mvp/` | The "Need a hand?" support-assistant study and the MVP screenshots |
| `auth_rebrand/` | Sign-in and auth rebrand research, direction, and screenshots |
| `landing/` | Marketing-site research (navigation, design-led startups, galleries, backgrounds), `DIRECTION.md`, and screenshots |
| `brand_candidates/` | Dernby, Traycom and Compact brand-mark candidates |
| `compact_brand/`, `compact_brand_v2/` | The Compact brand-mark explorations: research, 10 concepts, shortlist, applications, generator scripts |
| `compact_rollout/` | Screenshots of the product rebranded to Compact |
| `logo_svg/`, `logo_png/`, `Fllare_*.html/png` | Early Fllare brand and logo work |

### Code branches: full history of both repositories
- **`product/*`:** every branch of the main product repo, `DEVSPARK-GLOBAL/flarre` (gateway, web app, marketing site). The ones to know:
  - `product/release/compact`: everything consolidated and renamed Compact (PR #11).
  - `product/feat/*`, `product/chore/*`, `product/fix/*`, `product/docs/*`: the individual PR branches.
  - `product/integration/all`: the local integration branch used for live demos.
  - `product/snapshot/release-compact-wip`: a snapshot of uncommitted brand and site work found in the `release/compact` checkout when this dump was made.
- **`admin/*`:** every branch of the internal admin console, `DEVSPARK-GLOBAL/fllare-admin-Mails`.
  - `admin/feat/rebrand-compact`: the latest, Compact Admin.
  - `admin/feat/ia-*`: the per-section build branches.
  - `admin/worktree-agent-*`: intermediate parallel-build branches.
  - `admin/snapshot/rebrand-compact-wip`: a snapshot of uncommitted logo work.

To look at a branch: `git fetch origin && git checkout product/release/compact`.
