# Compact Admin: design

Compact Admin is the tool the Compact team uses to run the platform: look after customer organizations, move people through onboarding, watch mail delivery and trust and safety, and see whether the platform is healthy. Operators use it all day and sometimes during an incident. It has to be dense, calm, hard to misuse, and impossible to confuse with the customer app.

## What we looked at, and what we took

| Reference | What we took |
|---|---|
| Stripe Dashboard: [test mode](https://docs.stripe.com/test-mode), [search](https://docs.stripe.com/dashboard/search), [accessible colour systems](https://stripe.com/blog/accessible-color-systems) | An environment is always labelled on screen (Stripe shows a banner when you are not in live mode). One global search that jumps straight to an object. Status colours chosen for contrast first, so meaning survives low vision and colour blindness. |
| Vercel dashboard and [Geist](https://vercel.com/geist/introduction) | Flat, monochrome-led UI with one accent; Geist and Geist Mono; mono for ids, domains and codes; compact tables with quiet row separators. |
| Linear: [search](https://linear.app/docs/search) and the [UI refresh](https://linear.app/now/how-we-redesigned-the-linear-ui) | Keyboard-first: a command palette for anything, filters held in the URL so a view can be shared. Dark chrome around light content to reduce visual noise. |
| HubSpot [company records](https://knowledge.hubspot.com/records/work-with-records) and Intercom-style people/company profiles | The workspace page is a record: a profile column, a main column with the things you act on (domains, people), an activity timeline, and internal notes beside it. |
| Retool [admin-panel templates](https://retool.com/templates) | Operational tables first: search, filter chips, sort, export, row opens a detail panel, every action has an obvious result. |
| GitHub Primer [UI patterns](https://primer.style/product/ui-patterns/): loading, empty states, saving, degraded experiences | Four honest states for every data region (loading, empty, error with retry, populated). A saving state on every action. Keep stale data visible when a refresh fails. |
| NN/g [data tables](https://www.nngroup.com/articles/data-tables/) | Left-aligned text, right-aligned numbers, tabular figures, sticky context, no decorative zebra stripes. |

## Same family, clearly a different room

Shared with the customer app: paper and ink tokens, the deep ink blue accent (`#0007CB`, `#8C91FF` in dark), Geist and Geist Mono, shadcn/ui (radix-nova), flat everything. **No shadows, glows or gradients anywhere.** Structure comes from borders and type. Light and dark themes follow the system and can be set per operator.

What makes it unmistakably the admin tool:

1. **Always-dark chrome.** The sidebar and the login side panel stay near-black (`--chrome`) in both themes. The customer app never has a dark sidebar in light mode.
2. **Environment band.** A 28 px full-width band on every screen, including sign-in: `PRODUCTION` in deep red, `STAGING` in amber-brown, `DEVELOPMENT` in the accent blue. White text on all three, at least 6:1 contrast. An unknown value falls back to PRODUCTION, so a misconfiguration makes the tool more careful, not less.
3. **"Compact / ADMIN" lockup** in the sidebar, the Keyhold mark on dark (paper block, `#8C91FF` key).
4. Denser type: 14 px base, 13 px navigation, tabular figures for every number.

## Status language

Three status colours plus neutral, each a flat tint with text on top (`ok`, `warn`, `bad`, `neutral`; plus `brand` for in-progress). Colour is never the only signal: every pill has its word ("Degraded", "Suspended"), every health card has an icon and a left edge, every DNS check prints pass, fail or missing.

| Meaning | Light | Dark |
|---|---|---|
| ok | `#1B6B3A` on `#E4F0E7` | `#5CC785` on `#17261D` |
| warn | `#8A5300` on `#F8EBD2` | `#E8B04A` on `#2B2212` |
| bad | `#B42318` on `#F8E3E0` | `#F97066` on `#2D1815` |

## Layout

- **Sidebar** (240 px, collapses to a sheet below 1024 px): the approved information architecture, in grouped, collapsible sections with small-caps labels. Home; Customers (Organizations, People, Domains, Onboarding); Support (Requests, Conversations); Mail operations (Delivery & queue, Deliverability, Suppressions); Trust & safety (Abuse reports, Blocks & suspensions, Sending limits); Platform (Service health with a live status dot, Incidents & maintenance, Background jobs, Engine & versions, Backups); Staff & access (Staff, Roles & permissions, Audit log); Settings (Signup policy, Invite codes). Revenue (Plans, Subscriptions, Invoices) is hidden until billing exists (`billing` runtime config). Badges only on work queues (Onboarding needing action, Abuse reports open). Up/Down, Home/End move between entries, Left/Right collapse and expand a group. The operator menu at the bottom shows the signed-in role.
- **Top bar:** one wide search button that opens the command palette (Ctrl/Cmd K). It jumps to any organization or signup, any page, and runs two actions.
- **Content:** max 1280 px, 24 px padding. Page title, one sentence of description, page-level actions on the right.
- **Lists** (signups, workspaces, audit log): filter bar on top, sortable dense table, pager. All state lives in the URL, so a filtered view is a link. Signups also have saved views (this browser only, and the UI says so).
- **Detail:** signups, queued messages, abuse cases, incidents and audit entries open in a right-hand drawer (the list stays visible behind it, `?id=` deep-links). Organizations get a full page (Organization 360) with a summary strip and tabs.
- **Charts:** one series per chart, brand colour, 2 px line, flat tint under it, no legend needed because the title names the series. Hover shows a crosshair and the exact value; a hidden data table carries the same numbers for screen readers. The funnel is horizontal bars with direct labels: count and the drop from the previous step.

## Doing things safely

- Every action goes through one confirmation pattern (`ConfirmDialog`): plain-language consequence, optional reason (kept in the audit log), real pending state, the server's error shown inside the dialog, closes only on success.
- Destructive or access-changing actions (suspend, delete, transfer ownership) require typing the workspace name. The button stays disabled until it matches exactly.
- Nothing is optimistic. The UI changes when the API says it changed, then the timeline and audit log show the entry.
- Invite codes are shown once, in a dialog that says so.
- A session warning appears 5 minutes before expiry. After expiry or a 401, the operator lands on sign-in with a notice, and returns to the page they were on.

## Accessibility

WCAG 2.2 AA is the bar, checked with axe on every page and dialog in both themes (`e2e/a11y.spec.ts`). Focus ring is 2 px accent. Everything works from the keyboard. Charts have text alternatives. Reduced-motion is honoured. Toasts are live regions (`status` for success, `alert` for errors).

## Not in v1

Mobile layouts beyond a working collapsed sidebar, bulk actions, shared (server-side) saved views, and live-updating tables. They are not needed to run the platform on day one and would each need API support.

## Roles and unavailable pages

- **Role-aware.** `GET /auth/me` returns the staff member's role (Owner, Operations, Support, Read-only) and permission list. A control the role cannot use stays visible but inert (`aria-disabled`) with a tooltip that says why and who can; nothing is hidden silently. The server still enforces every permission (403 `insufficient_role`).
- **Two people for the dangerous things.** Deleting an organization and transferring its ownership are requests (202): a different Owner approves or rejects them under Staff or on the organization's Danger zone tab, within 24 hours.
- **Not available on this server yet.** Pages built on an Operator API route the server does not have (404) show a calm explanation, never placeholder numbers. Values the API cannot compute (bounce rates before delivery events are connected) show the API's reason instead of zeros.
- **No fake data in the app.** All sample data lives in `mock/`; the production build contains none.
