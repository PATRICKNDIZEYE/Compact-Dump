# Fllare development plan, v1

Prepared 28 November 2026. The backend is Rust. Where these recommendations go beyond your brief, they say so.

## 1. Recommendations

1. **Build on Stalwart for the mail engine, not from scratch.**
   - Stalwart is a complete mail and collaboration server written in Rust. It supports JMAP, IMAP, SMTP, CalDAV and Exchange ActiveSync.
   - It is dual-licensed under AGPL-3.0 and a proprietary enterprise licence ([github.com](https://github.com/stalwartlabs/mail-server)).
   - Writing a standards-complete mail server that delivers reliably would take years. Building on Stalwart gets Fllare to market in months and keeps the whole backend in Rust.
2. **Write everything that makes Fllare a business as your own Rust services:** tenants, billing, migration, AI, notifications, deliverability control and the admin API. Stalwart is the engine. These services are the product.
3. **One shared Rust core runs on every client.**
   - A single Rust crate handles JMAP sync, the offline store and MIME parsing.
   - It compiles to WebAssembly for the web app and to native code for Android, iOS and desktop.
   - That is the same approach teams like Signal and 1Password use. It goes beyond your brief, but it makes Rust the heart of the whole product, not just the server.
4. **Write the screens in the best tool for each platform:**
   - **Web:** TypeScript and React. This is my suggestion, explained in section 4.
   - **Android:** Kotlin with Jetpack Compose. Android has about 83% of mobile share in Africa ([statcounter.com](https://gs.statcounter.com/os-market-share/mobile-tablet/africa/2025)).
   - **Desktop:** Tauri, which is itself Rust.
5. **Keep a clean licence boundary.**
   - Fllare's own services talk to Stalwart only over network APIs.
   - Any change made to Stalwart itself is either contributed back upstream or kept under a commercial licence.
   - Get a lawyer to confirm this before launch.

## 2. Architecture

```
                 ┌──────────── Clients ────────────┐
 Web PWA (React + Rust core via WASM) · Android (Compose + Rust core via UniFFI)
 Desktop (Tauri + Rust core) · Outlook / phone mail apps (IMAP, ActiveSync)
                 └───────────────┬─────────────────┘
                     JMAP · HTTPS · WebSocket push
 ┌──────────────────────────────▼──────────────────────────────┐
 │  fllare-gateway (Rust, axum)  auth · rate limits · routing   │
 └───┬──────────┬──────────┬──────────┬──────────┬─────────┬───┘
  tenants   billing    migrate      ai      notify    deliverability
  (admin)  (MoMo,M-Pesa (Graph,    (summary,(WhatsApp, (DKIM/SPF/DMARC,
            Airtel,cards) IMAP)    translate) SMS,push)  abuse, IP pools)
     │          │          │          │          │          │
 ┌───▼──────────▼──────────▼──────────▼──────────▼──────────▼───┐
 │  Event bus (NATS JetStream)  ·  PostgreSQL  ·  Valkey cache    │
 └──────────────────────────────┬────────────────────────────────┘
          management API · JMAP · OIDC
 ┌──────────────────────────────▼────────────────────────────────┐
 │  Stalwart cluster per region (Rust)                            │
 │  SMTP in/out · JMAP · IMAP · CalDAV · spam filter · search     │
 │  Metadata: FoundationDB or PostgreSQL · Blobs: S3-compatible   │
 └──────────────────────────────┬────────────────────────────────┘
   Region KGL (Kigali) · Region JNB (Johannesburg) · outbound relay pool
```

Each country region is a full stack: Stalwart, its databases, blob storage and the Fllare services. A customer's data never leaves its region. Only the anonymous control plane is shared across regions: plan catalogue, status page and code releases.

## 3. Backend: the Rust stack

| Layer | Choice | Why |
|---|---|---|
| Mail engine | Stalwart (Rust) | Complete protocol support, one binary, clustering, built-in spam filtering. |
| Service framework | axum, tokio, tower | The standard async Rust web stack. Middleware handles auth, tracing and limits. |
| Database | PostgreSQL with sqlx | Compile-time checked SQL. One database per region. |
| Events | NATS JetStream | Lightweight, durable, works across regions. Each service listens to events like "mailbox created" or "payment received". |
| Cache and queues | Valkey | Rate limits, sessions, short-lived state. |
| Object storage | S3-compatible, self-hosted in each region | Mail blobs and attachments stay in-country. Garage, an S3 server written in Rust, is a candidate to test in the first spike. |
| Identity | OIDC with passkeys and two-factor codes | Stalwart supports OIDC, so one Fllare login covers web, mobile and Outlook. Kanidm, an identity server written in Rust, is a candidate to test against building in-house. |
| Payments | The `mtnmomo` and `async-mpesa` Rust crates | MTN MoMo supports request-to-pay and pre-approval for repeat charges ([momoapi.mtn.co.rw](https://momoapi.mtn.co.rw/api-documentation/use-cases/)). M-Pesa Ratiba supports standing orders through the Daraja API ([safaricom.co.ke](https://safaricom.co.ke/media-center-landing/frequently-asked-questions/m-pesa-ratiba)). Crates: [docs.rs/mtnmomo](https://docs.rs/crate/mtnmomo/latest/source/src/lib.rs) and [docs.rs/async-mpesa](https://docs.rs/crate/async-mpesa/latest/source/src/ratiba.rs). |
| Migration | Microsoft Graph and IMAP clients in Rust | Exchange Web Services shuts down in April 2027, so Microsoft 365 import must use Graph ([techcommunity.microsoft.com](https://techcommunity.microsoft.com/blog/exchange/exchange-online-ews-your-time-is-almost-up/4492361)). |
| AI | A separate service behind one interface | Commercial models for business tenants, and models hosted in-country for government tenants. Mail content never leaves the region unless the tenant allows it. |
| Observability | OpenTelemetry, Prometheus, Grafana, Loki | Traces from the gateway through to Stalwart. |
| Secrets and keys | OpenBao (the open fork of Vault) | Encryption keys per tenant, plus DKIM keys. |
| Quality gates | `cargo clippy`, `cargo deny`, `cargo nextest`, fuzzing for the MIME parser | Rust safety plus supply-chain checks on every pull request. |

### Code layout (one Cargo workspace)
```
fllare/
  crates/core          # shared client engine: JMAP sync, offline store, MIME (wasm + uniffi)
  crates/types         # shared API types (serde), generated TypeScript and Kotlin bindings
  services/gateway     # axum edge API, auth, rate limits
  services/tenants     # orgs, domains, users, plans, admin API
  services/billing     # MoMo, M-Pesa, Airtel Money, cards, invoices, VAT
  services/migrate     # Gmail, Microsoft 365 and IMAP import
  services/deliver     # DNS wizard, DKIM rotation, outbound policy, abuse desk
  services/ai          # summaries, translation, smart replies
  services/notify      # WhatsApp, SMS, web push, email digests
  apps/web             # React + Vite PWA, uses crates/core via WASM
  apps/android         # Kotlin + Compose, uses crates/core via UniFFI
  apps/desktop         # Tauri shell around the web app
  infra/               # OpenTofu, Ansible, Helm charts, runbooks
  design/              # fllare.css tokens, logo files (from Fllare_Design)
```

## 4. Frontend: my suggestion and why

**Web:** React and TypeScript with Vite, Tailwind and shadcn/ui, built on the `fllare.css` design tokens.
- **The shared Rust core runs inside the browser.** The JMAP sync engine is compiled to WebAssembly and keeps mail in IndexedDB, so the inbox opens instantly and works offline.
- **Why not a Rust interface framework like Leptos or Dioxus?** They are promising, but an email client needs mature accessibility, right-to-left support, rich text editing and virtualised lists. The React ecosystem has all of these today. Keeping the logic in Rust and only the screens in React gives most of Rust's benefit without slowing the team down.
- **Existing JMAP code to learn from:** TypeScript JMAP libraries like [jmap-kit](https://lachlanhunt.github.io/jmap-kit) and open-source Stalwart webmail clients such as Bulwark ([awesome.ecosyste.ms](https://awesome.ecosyste.ms/projects/github.com%2Fbulwarkmail%2Fwebmail)). Read these, but write Fllare's own.

**Android:** Kotlin and Jetpack Compose, with the same Rust core connected through UniFFI.
- **Small and light:** target an install under 15 MB and a lite mode that respects data saver.
- **Why native and not React Native:** low-end Tecno, Itel and Infinix phones are the main market, and native Compose with a Rust core runs fastest on them.

**iOS:** SwiftUI with the same core. This starts after Android, and the web app covers iPhone users until then.

**Desktop:** Tauri 2, a Rust shell around the web app. It produces small installers and gives native notifications.

## 5. Infrastructure

- **Regions:**
  - Start in **Kigali**, because Rwanda requires data to be stored there by default.
  - Add **Johannesburg** in colocation, for the South African market and as the disaster-recovery site.
  - Add Lagos and Nairobi when a government contract requires them.
- **Hardware model:** each region begins as 3 or more bare-metal servers in colocation, plus object storage.
  - Use Kubernetes (k3s) only for the stateless Fllare services. Run Stalwart and the databases on dedicated machines to keep them simple.
  - Run every region on two power feeds with on-site generation. Kenya's grid shortfall stalled a large Microsoft data-centre project ([semafor.com](https://semafor.com/article/05/06/2026/energy-shortfall-problem-scuppers-kenyas-1b-microsoft-data-center)).
- **Deliverability:**
  - Use separate outbound IP pools for paid, free and bulk mail, and warm them up from day one.
  - An outbound relay in well-reputed IP space carries the reputation while the data stays in-country.
  - Register with the Google and Microsoft sender programmes.
- **Backups:**
  - Take encrypted snapshots every night and copy them to a second site within the same country.
  - Hold a restore drill every month.

## 6. Build order

| Phase | Timing | Goal | Done when |
|---|---|---|---|
| 0 · Foundations | Weeks 1–6 | Workspace, CI, staging Stalwart cluster, domains, IP warm-up started, Stalwart licence agreed | A test domain sends to Gmail and Outlook and lands in the inbox |
| 1 · MVP | Months 2–5 | Web PWA (inbox, reader, compose, search), tenants and admin, DNS wizard, MoMo billing, Gmail and Microsoft 365 import | The Fllare team runs entirely on Fllare for 4 weeks |
| 2 · Pilot | Months 5–8 | 10 pilot companies and 1 government pilot, Android app, calendar and contacts, AI summaries, WhatsApp alerts | 5,000 pilot seats and fewer than 1 serious incident a month |
| 3 · Launch | Months 9–12 | Johannesburg region, public status page and SLA, M-Pesa and Airtel billing, security audit, ISO 27001 preparation | General availability with paid customers in 2 countries |
| 4 · Suite | Year 2 | Files, documents, meetings, iOS, Lagos and Nairobi regions | 3 or more products used per customer |

### Phase 1 work, in order
1. A Stalwart cluster in staging, provisioned by Ansible, with one-click rebuild.
2. `tenants`: create an organisation, a domain and users through the Stalwart management API.
3. `deliver`: a DNS wizard that checks SPF, DKIM and DMARC live and rotates DKIM keys.
4. `crates/core`: JMAP session, mailbox and email sync, an offline store and push over WebSocket.
5. Web app: the inbox and reader from `Fllare_Screens.html`, then compose, then search and the command menu.
6. `billing`: MoMo request-to-pay, then pre-approval, then invoices with VAT.
7. `migrate`: IMAP import first, then Microsoft Graph and Gmail.
8. Hardening: rate limits, abuse controls, audit logs, backups and restore drills.

## 7. Team for the first 12 months

These are assumptions to adjust once you know local salaries and your budget.

| Role | Count | Focus |
|---|---|---|
| Lead engineer (Rust, distributed systems) | 1 | Architecture, Stalwart integration, code review |
| Rust backend engineers | 2–3 | Gateway, tenants, billing, migration |
| Frontend engineers (TypeScript, React) | 2 | Web PWA, design system |
| Android engineer (Kotlin, Rust) | 1 | From month 4 |
| Infrastructure and deliverability engineer | 1 | Regions, IP reputation, monitoring, on-call |
| Product designer | 1 | Carries the brand into every screen |
| Security and compliance (part-time or contract) | 0.5 | Data protection registrations, ISO 27001, penetration tests |

Rwanda and Kenya both have strong engineering talent. Rust specialists are rare, though, so hire 1 or 2 experienced Rust engineers and train the rest.

## 8. Risks and how to handle them

| Risk | Mitigation |
|---|---|
| Dependence on Stalwart | Sign a commercial licence and support contract. Contribute fixes upstream. Keep Fllare's services behind your own APIs so the engine can be swapped. |
| AGPL obligations | Never mix Fllare's proprietary code into Stalwart's code. Get legal review of the boundary before launch. |
| Licence cost at scale | Public prices for Stalwart's enterprise tiers conflict between sources ([stalw.art](https://stalw.art/pricing), [opencollective.com](https://opencollective.com/stalwart)), so negotiate a volume or OEM deal early. |
| Deliverability | Warm up IPs early, onboard every tenant's DNS strictly, and staff an abuse desk from the first pilot. |
| Mobile money API quirks | Developers report MoMo status checks returning errors in production ([momodevelopercommunity.mtn.com](https://momodevelopercommunity.mtn.com/momo-api-production-q-a-7/index2.html)). Build idempotent payments, check status from callbacks and polling, and reconcile daily. |
| Small Rust talent pool | Hire seniors first, pair them with juniors, and keep the code conventional. |

## 9. Decisions needed from you

1. **Stalwart licence:** an Enterprise agreement now (recommended), or start under AGPL and sign once revenue comes in.
2. **First region:** Kigali only, or Kigali and Johannesburg from launch.
3. **AI provider for business tenants**, and whether government tenants need models hosted in-country from day one.
4. **Budget envelope for year one,** which sets team size and how much hardware to buy.
