# Compact Platform v1: backlog

98 issues, 481 points. Generated from the four technical studies (01–04). Each issue has acceptance criteria. Dependencies use the `CMP-` keys.

## M0 Foundations & Decisions (24 issues, 71 pts)

| Key | Priority | Pts | Area | Title | Depends on |
|---|---|---|---|---|---|
| CMP-001 | Urgent | 2 | ai | Decision record: AI model strategy v2 (API-first) |  |
| CMP-002 | Urgent | 3 | ai | Legal review: training and data-use rights on Gmail Graph and Anthropic terms |  |
| CMP-003 | Urgent | 3 | ai | Request Anthropic ZDR and define ZDR-eligible feature allow-list | CMP-001 |
| CMP-004 | Urgent | 2 | data-platform | Decision record: monolith-first data platform |  |
| CMP-005 | Urgent | 3 | data-platform | Introduce PostgreSQL alongside SQLite in the gateway | CMP-004 |
| CMP-006 | Urgent | 2 | mail-fabric | ADR: Bridge not overlay |  |
| CMP-007 | Urgent | 3 | mail-fabric | Spike: Google verification and CASA plan |  |
| CMP-008 | Urgent | 3 | mail-fabric | Spike: Limited Use and API terms legal read |  |
| CMP-009 | High | 2 | agent-gateway | Decide MCP spec baseline and correct blueprint agent claims |  |
| CMP-010 | High | 2 | agent-gateway | Decision record: Cedar as the single policy engine |  |
| CMP-011 | High | 3 | agent-gateway | Decision record: agent identity model |  |
| CMP-012 | High | 3 | agent-gateway | Legal memo: AI Act Art 50 and California SB 1001 for agent mail |  |
| CMP-013 | High | 3 | agent-gateway | Agent Gateway threat model document | CMP-011 |
| CMP-014 | High | 5 | ai | Annotation guideline and gold-set design for commitment extraction | CMP-001 |
| CMP-015 | High | 3 | data-platform | Fix SQLite blocking and mutex contention |  |
| CMP-016 | High | 5 | data-platform | Move sessions and rate-limit state out of process memory | CMP-005 |
| CMP-017 | High | 5 | data-platform | Define Store traits and port audit_events to Postgres | CMP-005 |
| CMP-018 | High | 2 | mail-fabric | Spike: Microsoft publisher verification and consent model |  |
| CMP-019 | High | 2 | mail-fabric | Decision: single MTA engine and licence stance |  |
| CMP-020 | High | 5 | mail-fabric | Spike: Gmail API sync benchmark and quota model |  |
| CMP-021 | High | 3 | mail-fabric | Spike: Graph mail sync benchmark |  |
| CMP-022 | High | 3 | mail-fabric | Spike: sending IP supply and port 25 |  |
| CMP-023 | Medium | 2 | mail-fabric | Decision: latency SLOs replace sub-100ms and HTTP/3 claims | CMP-020, CMP-021 |
| CMP-024 | Medium | 2 | mail-fabric | Spike: trademark clearance and BIMI/CMC path |  |

## M1 Bridge & Platform Beta (34 issues, 186 pts)

| Key | Priority | Pts | Area | Title | Depends on |
|---|---|---|---|---|---|
| CMP-025 | Urgent | 8 | agent-gateway | OAuth 2.1 authorization server for MCP | CMP-009, CMP-011 |
| CMP-026 | Urgent | 8 | agent-gateway | MCP server skeleton on Streamable HTTP | CMP-025, CMP-079, CMP-064 |
| CMP-027 | Urgent | 5 | ai | Quarantined-extractor pattern and taint labels | CMP-035 |
| CMP-028 | Urgent | 5 | data-platform | Tenant isolation with RLS and a cross-tenant test harness | CMP-005 |
| CMP-029 | High | 8 | agent-gateway | Client ID Metadata Documents with org allowlist and consent screen | CMP-025 |
| CMP-030 | High | 5 | agent-gateway | Read-only mail tools with untrusted-content envelope | CMP-026 |
| CMP-031 | High | 5 | agent-gateway | Adversarial contract tests with obedient MCP client | CMP-030 |
| CMP-032 | High | 8 | ai | Build gold set v1 (500 labelled business threads) | CMP-014 |
| CMP-033 | High | 5 | ai | Eval harness: per-field F1 calibration hallucination rate | CMP-032 |
| CMP-034 | High | 5 | ai | Model adapter and router: Haiku 5.5 extract and Sonnet 5.5 synthesise | CMP-003 |
| CMP-035 | High | 5 | ai | Evidence-span verifier and deterministic date and owner resolution | CMP-034 |
| CMP-036 | High | 5 | ai | Deterministic ingest sanitiser (hidden DOM zero-width bidi Unicode normalisation) |  |
| CMP-037 | High | 5 | ai | Injection evaluation suite (LLMail-Inject BIPIA AgentDojo plus custom red team) | CMP-027 |
| CMP-038 | High | 5 | data-platform | Hash-chained tamper-evident audit ledger | CMP-017 |
| CMP-039 | High | 5 | data-platform | Transactional outbox and SKIP LOCKED worker framework | CMP-005 |
| CMP-040 | High | 8 | data-platform | Gmail and Graph connector reliability layer | CMP-039 |
| CMP-041 | High | 8 | data-platform | JMAP-shaped change log facade for overlay mailboxes | CMP-006, CMP-040 |
| CMP-042 | High | 8 | data-platform | Client JMAP read cache in IndexedDB |  |
| CMP-043 | High | 5 | data-platform | Define and instrument SLOs and load tests | CMP-005 |
| CMP-044 | High | 3 | data-platform | Postgres backup PITR and restore drills | CMP-005 |
| CMP-045 | High | 3 | data-platform | SOC 2 programme kickoff and observation window |  |
| CMP-046 | High | 3 | data-platform | Review Stalwart multi-tenant isolation boundary |  |
| CMP-047 | High | 8 | mail-fabric | Build: Bridge core and mirror store | CMP-006, CMP-019 |
| CMP-048 | High | 8 | mail-fabric | Build: Microsoft Graph connector | CMP-047, CMP-018, CMP-021 |
| CMP-049 | High | 8 | mail-fabric | Build: Gmail connector | CMP-047, CMP-007, CMP-020 |
| CMP-050 | High | 5 | mail-fabric | Build: connector token vault and security | CMP-047 |
| CMP-051 | High | 3 | mail-fabric | Build: provider-routed send path for overlay mailboxes | CMP-047 |
| CMP-052 | High | 5 | mail-fabric | Build: abuse and fraud controls for self-serve sending | CMP-057 |
| CMP-053 | High | 3 | mail-fabric | Compliance: DPA subprocessor and residency model for mirrored mail | CMP-008 |
| CMP-054 | Medium | 3 | agent-gateway | MCP rate limits, quotas and kill switches | CMP-026 |
| CMP-055 | Medium | 5 | data-platform | Client mutation outbox and idempotent offline actions | CMP-042 |
| CMP-056 | Medium | 5 | mail-fabric | Build: cutover assistant from bridge to native hosting | CMP-047 |
| CMP-057 | Medium | 5 | mail-fabric | Build: reputation signal automation | CMP-022 |
| CMP-058 | Medium | 3 | mail-fabric | Spike: XOAUTH2 IMAP import for Microsoft 365 and Google | CMP-018 |

## M2 Intelligence Layer (19 issues, 93 pts)

| Key | Priority | Pts | Area | Title | Depends on |
|---|---|---|---|---|---|
| CMP-059 | Urgent | 8 | data-platform | Commitment ledger schema v1 | CMP-028 |
| CMP-060 | High | 5 | agent-gateway | query_org_memory and propose_decision with quarantine | CMP-030 |
| CMP-061 | High | 5 | ai | Open-model bake-off vs Haiku 5.5 on gold set | CMP-069 |
| CMP-062 | High | 3 | ai | Consent and DPA addendum for model-improvement and tenant adaptation | CMP-002 |
| CMP-063 | High | 5 | data-platform | Ingestion pipeline from Stalwart webhooks to outbox | CMP-039 |
| CMP-064 | High | 8 | data-platform | Chunk store with pgvector halfvec and tsvector hybrid retrieval | CMP-028 |
| CMP-065 | High | 8 | data-platform | Extraction worker with guard step and evaluation set | CMP-063, CMP-059 |
| CMP-066 | High | 3 | mail-fabric | Build: provenance gate for model pipelines | CMP-047, CMP-008 |
| CMP-067 | Medium | 5 | agent-gateway | Compact-Guard as async signal with adaptive red-team harness | CMP-036, CMP-037 |
| CMP-068 | Medium | 3 | ai | Deterministic PII and secret scanner |  |
| CMP-069 | Medium | 3 | ai | Throughput and latency spike: Qwen3-class 7B on H100 and L40S with vLLM | CMP-033 |
| CMP-070 | Medium | 5 | ai | Embedding eval and self-hosted embedder rollout | CMP-033 |
| CMP-071 | Medium | 3 | ai | Feedback capture: edits and dismissals as eval and active-learning signals | CMP-002 |
| CMP-072 | Medium | 3 | ai | EU AI Act and GDPR assessment of commitment accountability board | CMP-001 |
| CMP-073 | Medium | 8 | ai | Gold set v2 (1.5-2k threads) and calibration thresholds | CMP-032 |
| CMP-074 | Medium | 2 | data-platform | Recursive CTE benchmark for dependency and counterparty queries | CMP-059 |
| CMP-075 | Medium | 3 | data-platform | Vector engine bake-off harness (pgvector vs Qdrant) | CMP-064 |
| CMP-076 | Medium | 8 | data-platform | Collaborative drafts with Yjs on Tiptap | CMP-055 |
| CMP-077 | Medium | 5 | data-platform | Cloud KMS envelope encryption for secrets and blobs |  |

## M3 Agent Gateway (10 issues, 57 pts)

| Key | Priority | Pts | Area | Title | Depends on |
|---|---|---|---|---|---|
| CMP-078 | Urgent | 8 | agent-gateway | Embedded Cedar policy engine with deterministic fact extractor | CMP-010, CMP-038, CMP-027 |
| CMP-079 | Urgent | 8 | agent-gateway | Generalise four-eyes approvals into content-hash-bound agent approvals | CMP-078, CMP-059, CMP-038 |
| CMP-080 | Urgent | 5 | agent-gateway | create_draft and propose_email_send tools | CMP-079, CMP-026 |
| CMP-081 | High | 8 | agent-gateway | Agent service principals | CMP-025, CMP-011 |
| CMP-082 | High | 5 | agent-gateway | Provenance headers, visible disclosure and signed receipts | CMP-012, CMP-080 |
| CMP-083 | High | 5 | mail-fabric | Build: agent identity provisioning v1 | CMP-052 |
| CMP-084 | High | 3 | mail-fabric | Compliance: AI disclosure for agent mail |  |
| CMP-085 | Medium | 5 | agent-gateway | Model-assisted risk flags as monotonic escalation | CMP-078, CMP-060 |
| CMP-086 | Medium | 8 | agent-gateway | Policy-gated autonomy pilot | CMP-081, CMP-082 |
| CMP-087 | Low | 2 | mail-fabric | Build: DKIM dual-signing and receiver test matrix | CMP-083 |

## M4 Sovereign Fabric & Enterprise (11 issues, 74 pts)

| Key | Priority | Pts | Area | Title | Depends on |
|---|---|---|---|---|---|
| CMP-088 | High | 8 | agent-gateway | Evidence store with per-tenant keys and crypto-shredding | CMP-038 |
| CMP-089 | High | 8 | agent-gateway | Agent mailboxes on the sovereign MTA | CMP-081, CMP-082 |
| CMP-090 | Medium | 5 | agent-gateway | External anchoring and customer ledger verifier | CMP-038 |
| CMP-091 | Medium | 5 | data-platform | Stalwart HA and store migration plan | CMP-044 |
| CMP-092 | Medium | 5 | data-platform | Crypto-shredding and erasure design | CMP-077, CMP-038 |
| CMP-093 | Medium | 8 | mail-fabric | Build: regional cells and in-jurisdiction failover | CMP-053 |
| CMP-094 | Medium | 8 | mail-fabric | Build: dedicated IP pools and automated warm-up | CMP-057, CMP-022 |
| CMP-095 | Medium | 3 | mail-fabric | Build: engine contract tests for outbound behaviour and export | CMP-019 |
| CMP-096 | Low | 8 | ai | Conditional distillation pipeline to a small open model (shadow then canary) | CMP-061, CMP-062 |
| CMP-097 | Low | 8 | ai | Sovereign tier: self-hosted model serving and optional tenant adaptation | CMP-096 |
| CMP-098 | Low | 8 | data-platform | Per-tenant cell and BYOK offering design | CMP-077, CMP-091 |

## Full issue details

### CMP-001 · Decision record: AI model strategy v2 (API-first)
*M0 Foundations & Decisions · Urgent · 2 pts · ai · labels: ai,research,decision*

Replace blueprint section 3 and section 6 cost mitigation with the API-first plan. Remove the under-180ms, under-90ms and under-15ms claims and the 90 percent self-hosted routing claim.

**Acceptance criteria:** ADR merged; blueprint wording updated; founders sign off on goal (margin vs sovereignty vs latency).

### CMP-002 · Legal review: training and data-use rights on Gmail Graph and Anthropic terms
*M0 Foundations & Decisions · Urgent · 3 pts · ai · labels: legal,compliance,ai*

Counsel reviews Google Workspace API user data policy, Microsoft Graph terms, Anthropic Commercial Terms D.4 (competing models), and GDPR roles for training on customer mail.

**Acceptance criteria:** written memo stating what may be trained on, by whom and under which contract; written answer from Anthropic on distillation.

### CMP-003 · Request Anthropic ZDR and define ZDR-eligible feature allow-list
*M0 Foundations & Decisions · Urgent · 3 pts · ai · labels: ai,security,compliance*

Request ZDR for the production org. Gateway enforces allow-list: Messages API, caching, structured outputs, thinking; blocks Batch, Files, Managed Agents, Fable-tier models.

**Acceptance criteria:** ZDR confirmed in contract; test proves blocked features return an error in the adapter; customer-facing wording reviewed.

**Depends on:** CMP-001 Decision record: AI model strategy v2 (API-first)

### CMP-004 · Decision record: monolith-first data platform
*M0 Foundations & Decisions · Urgent · 2 pts · data-platform · labels: platform,architecture,docs*

Write ADR-001 recording: Rust monolith, one PostgreSQL, object storage, Stalwart, outbox events; no NATS, Temporal, graph DB, ClickHouse, Go, gRPC or SPIFFE in M0-M2, with the scale-trigger table from 03_DATA_PLATFORM.md section 6.

**Acceptance criteria:** ADR merged; triggers have numeric thresholds and owners; blueprint PDF and diagram v2.4 updated or annotated to match.

### CMP-005 · Introduce PostgreSQL alongside SQLite in the gateway
*M0 Foundations & Decisions · Urgent · 3 pts · data-platform · labels: platform,data,backend*

Add Postgres 17/18 (sqlx or tokio-postgres plus pool), config via DATABASE_URL, a migration tool, and a Postgres container in dev and CI.

**Acceptance criteria:** gateway boots with both stores; integration tests run against Postgres; SQLite behaviour unchanged; FLLARE_DB documented.

**Depends on:** CMP-004 Decision record: monolith-first data platform

### CMP-006 · ADR: Bridge not overlay
*M0 Foundations & Decisions · Urgent · 2 pts · mail-fabric · labels: mail-fabric,decision,product,architecture*

Decide that the Gmail/Graph connector is a mirror plus guided cutover to native hosting and not a permanent overlay. Update blueprint Layer 1 wording and positioning copy.

**Acceptance criteria:** ADR merged with options and rationale; blueprint section 1.1 and Phase 1 text updated; marketing copy rule agreed ('independent' not used for overlay mode). | Merged from duplicate (data-platform study): Founders choose whether M1 ships Gmail/Graph overlay, hosted Stalwart mail, or both, and record the sync architecture consequences. AC: written decision with the first paying customer profile; sync design issue re-scoped accordingly; PDF phase 1 text reconciled with code.

### CMP-007 · Spike: Google verification and CASA plan
*M0 Foundations & Decisions · Urgent · 3 pts · mail-fabric · labels: mail-fabric,compliance,research*

Prepare OAuth brand and restricted-scope verification (gmail.readonly plus gmail.send first; justify any wider scope) and obtain two quotes from Google-approved CASA assessors.

**Acceptance criteria:** written plan with minimum scope set; two assessor quotes with annual cost and timeline; verification video script; app submitted for brand verification; go or no-go note for Gmail connector.

### CMP-008 · Spike: Limited Use and API terms legal read
*M0 Foundations & Decisions · Urgent · 3 pts · mail-fabric · labels: mail-fabric,compliance,legal*

Counsel review of Google Gmail API policy and API Services User Data Policy (no training beyond a user's personalized model; human access; transfers; persistent copies) and Microsoft API terms against blueprint section 3.1 and the mirror design.

**Acceptance criteria:** memo stating which data classes may train shared models; list of required product constraints; provenance-gate requirement signed off.

### CMP-009 · Decide MCP spec baseline and correct blueprint agent claims
*M0 Foundations & Decisions · High · 2 pts · agent-gateway · labels: agent-gateway,docs,decision*

Adopt MCP 2026-07-28 as target with 2025-11-25 compatibility via official SDK; drop HTTP+SSE and DCR-first wording; fix external agent names (dots, Claude connectors, Muse, Gemini Enterprise) and add a client support matrix; publish diagram v2.5.

**Acceptance criteria:** ADR merged; blueprint and SVG corrected; support matrix file in repo with tested-date column; 'Gemini Agents' removed.

### CMP-010 · Decision record: Cedar as the single policy engine
*M0 Foundations & Decisions · High · 2 pts · agent-gateway · labels: agent-gateway,policy,decision*

Choose Cedar (embedded Rust) over OPA; define the split of deterministic facts versus model flags and the monotonic-escalation rule.

**Acceptance criteria:** ADR with comparison table; policy language spike evaluates 10 sample agent policies in-process; OPA removed from the diagram.

### CMP-011 · Decision record: agent identity model
*M0 Foundations & Decisions · High · 3 pts · agent-gateway · labels: agent-gateway,identity,decision*

Define principals (human, delegated agent session, agent service principal), ownership and sponsor rules, delegation claims, and restrict SPIFFE to internal mesh.

**Acceptance criteria:** ADR merged; claims schema documented; audit event schema includes actor, on_behalf_of and client_id; blueprint SPIFFE-for-external-agents text removed.

### CMP-012 · Legal memo: AI Act Art 50 and California SB 1001 for agent mail
*M0 Foundations & Decisions · High · 3 pts · agent-gateway · labels: agent-gateway,legal,compliance*

Counsel opinion on provider versus deployer status, applicability of Art 50(1)/(2)/(4) to email, SB 1001 scope for email, CAN-SPAM and ePrivacy for autonomous outreach.

**Acceptance criteria:** written memo; default disclosure policy (assisted versus autonomous) approved by founders; open questions listed.

### CMP-013 · Agent Gateway threat model document
*M0 Foundations & Decisions · High · 3 pts · agent-gateway · labels: agent-gateway,security,docs*

Write docs/security/agent-gateway-threat-model.md extending the assistant threat model: assets, attackers, STRIDE table, abuse cases, residual risks.

**Acceptance criteria:** reviewed by a second engineer; each mitigation links to a planned test; obedient-client principle stated as the opening rule.

**Depends on:** CMP-011 Decision record: agent identity model

### CMP-014 · Annotation guideline and gold-set design for commitment extraction
*M0 Foundations & Decisions · High · 5 pts · ai · labels: ai,data,eval*

Define item types (commitment decision question blocker approval) fields and implicit-commitment rules; sampling plan stratified by language length HTML and domain; annotator hiring and budget.

**Acceptance criteria:** guideline v1 reviewed by two annotators; pilot of 50 threads gives kappa or alpha of at least 0.7 or the guideline is revised.

**Depends on:** CMP-001 Decision record: AI model strategy v2 (API-first)

### CMP-015 · Fix SQLite blocking and mutex contention
*M0 Foundations & Decisions · High · 3 pts · data-platform · labels: platform,backend,performance*

The gateway holds one Mutex<Connection> across about 290 call sites with no spawn_blocking. Wrap DB access so it never blocks tokio workers (spawn_blocking or a dedicated DB thread) as an interim step.

**Acceptance criteria:** load test shows request-path p95 unaffected by a concurrent heavy write; no new unbounded lock holds; clippy clean.

### CMP-016 · Move sessions and rate-limit state out of process memory
*M0 Foundations & Decisions · High · 5 pts · data-platform · labels: platform,security,backend*

Store sessions (opaque id hashed at rest), lockout counters and directory cache in Postgres or Valkey so a restart does not sign users out and two instances can run.

**Acceptance criteria:** rolling deploy keeps sessions; two gateway instances behind a load balancer pass the e2e suite; lockout counts shared across instances.

**Depends on:** CMP-005 Introduce PostgreSQL alongside SQLite in the gateway

### CMP-017 · Define Store traits and port audit_events to Postgres
*M0 Foundations & Decisions · High · 5 pts · data-platform · labels: platform,data,backend*

Introduce a store trait per bounded context in the gateway and port the audit table first.

**Acceptance criteria:** audit writes go to Postgres via the trait; UPDATE and DELETE are rejected by grants and trigger; existing audit tests pass; dual-write comparison script shows zero diffs for 7 days.

**Depends on:** CMP-005 Introduce PostgreSQL alongside SQLite in the gateway

### CMP-018 · Spike: Microsoft publisher verification and consent model
*M0 Foundations & Decisions · High · 2 pts · mail-fabric · labels: mail-fabric,compliance*

Complete Microsoft AI Cloud Partner Program verification and association with the Entra multi-tenant app; test user consent and admin consent flows in a tenant with risk-based step-up consent enabled.

**Acceptance criteria:** verified publisher badge shown; delegated Mail.Read/Mail.Send flow works for a non-admin user; documented admin-consent and RBAC-for-Applications path for enterprise.

### CMP-019 · Decision: single MTA engine and licence stance
*M0 Foundations & Decisions · High · 2 pts · mail-fabric · labels: mail-fabric,decision,engine-independence*

Record that Stalwart is the only MTA; remove Haraka (Node.js) Postfix edge relays and Rspamd from the blueprint and diagram; decide AGPL versus Enterprise key timing for multi-tenancy.

**Acceptance criteria:** ADR merged; diagram v2.5 corrected; written price quote requested from Stalwart for Enterprise at projected mailbox counts.

### CMP-020 · Spike: Gmail API sync benchmark and quota model
*M0 Foundations & Decisions · High · 5 pts · mail-fabric · labels: mail-fabric,research,gmail*

Build a throwaway Rust harness that backfills and live-syncs a test mailbox (50k messages) using messages.list/get (metadata then full) history.list and watch via Pub/Sub pull.

**Acceptance criteria:** measured backfill time versus the 6000 units per minute cap; push-to-visible latency distribution (p50/p95) over 7 days; forced historyId 404 resync tested; quota-increase request drafted.

### CMP-021 · Spike: Graph mail sync benchmark
*M0 Foundations & Decisions · High · 3 pts · mail-fabric · labels: mail-fabric,research,graph*

Prototype delegated Graph sync with per-folder delta queries and message subscriptions including lifecycle notifications and renewal.

**Acceptance criteria:** measured latency distribution; behaviour under 4-concurrent and 10000-per-10-minutes limits documented; subscription lapse and missed-notification recovery demonstrated; confirmation whether message delta is per folder.

### CMP-022 · Spike: sending IP supply and port 25
*M0 Foundations & Decisions · High · 3 pts · mail-fabric · labels: mail-fabric,deliverability,research*

Evaluate IP lease or purchase options and hosting providers for port 25 egress PTR control and prior listing history; test reputation baselines.

**Acceptance criteria:** shortlist with cost per /24 or /28; port 25 confirmed open at chosen provider; DNSBL and Talos history checks for candidate ranges; recommended supply plan.

### CMP-023 · Decision: latency SLOs replace sub-100ms and HTTP/3 claims
*M0 Foundations & Decisions · Medium · 2 pts · mail-fabric · labels: mail-fabric,decision,performance*

Define measurable SLOs (open-thread p95 from local store; server processing p95; new-mail freshness per provider) and drop HTTP/3 as an architecture claim (edge-only option).

**Acceptance criteria:** SLO table approved; blueprint and diagram text updated; client metrics plan defined.

**Depends on:** CMP-020 Spike: Gmail API sync benchmark and quota model, CMP-021 Spike: Graph mail sync benchmark

### CMP-024 · Spike: trademark clearance and BIMI/CMC path
*M0 Foundations & Decisions · Medium · 2 pts · mail-fabric · labels: mail-fabric,legal,brand*

Commission a trademark clearance search for Compact in target classes and assess VMC versus CMC options for Compact's own domain.

**Acceptance criteria:** counsel summary of conflicts and registrability; decision on pursuing a VMC; BIMI scoped as an optional customer-domain feature and removed from agent identity text.

### CMP-025 · OAuth 2.1 authorization server for MCP
*M1 Bridge & Platform Beta · Urgent · 8 pts · agent-gateway · labels: agent-gateway,security,oauth*

Add authorize/token/revoke endpoints with PKCE S256, RFC 8707 resource binding, RFC 9728 protected resource metadata, RFC 8414 metadata, RFC 9207 iss, 10 minute audience-bound access tokens and rotating refresh tokens with reuse detection.

**Acceptance criteria:** passes MCP auth conformance tests; tokens rejected on wrong audience; revocation on SCIM deactivate verified; no token passthrough anywhere.

**Depends on:** CMP-009 Decide MCP spec baseline and correct blueprint agent claims, CMP-011 Decision record: agent identity model

### CMP-026 · MCP server skeleton on Streamable HTTP
*M1 Bridge & Platform Beta · Urgent · 8 pts · agent-gateway · labels: agent-gateway,mcp,agents,backend,security*

Implement stateless MCP endpoint with Origin validation, MCP-Protocol-Version and Mcp-Method/Mcp-Name header-body checks, server/discover, per-scope tools/list with cacheScope private, strict schemas with no identity arguments, and a legacy-era shim for 2025-11-25 clients.

**Acceptance criteria:** official conformance client passes; Claude and ChatGPT staging connections work; tools/list varies only by token scope. | Merged from duplicate (data-platform study): Expose query_org_memory, draft and propose_email_send tools via streamable HTTP with OAuth 2.1 client auth, per-tool scopes, rate limits and audit entries; sends require human approval. AC: Claude and one other MCP client complete a draft flow; every call audited; cross-tenant query attempts rejected in tests.

**Depends on:** CMP-025 OAuth 2.1 authorization server for MCP, CMP-079 Generalise four-eyes approvals into content-hash-bound agent approvals, CMP-064 Chunk store with pgvector halfvec and tsvector hybrid retrieval

### CMP-027 · Quarantined-extractor pattern and taint labels
*M1 Bridge & Platform Beta · Urgent · 5 pts · ai · labels: security,ai,architecture*

Extractor has no tools; outputs only schema objects; every value stored with an UNTRUSTED taint and provenance; privileged agents consume only validated fields or opaque refs.

**Acceptance criteria:** architecture doc; unit tests with an obey-everything mock model (as in support llm Mock) show no tool call or recipient change is reachable from untrusted text.

**Depends on:** CMP-035 Evidence-span verifier and deterministic date and owner resolution

### CMP-028 · Tenant isolation with RLS and a cross-tenant test harness
*M1 Bridge & Platform Beta · Urgent · 5 pts · data-platform · labels: security,data,backend*

Add tenant_id to every PK on new tables, FORCE ROW LEVEL SECURITY, a non-owner app role, SET LOCAL app.tenant_id per transaction, and a CI harness that runs every query as the wrong tenant.

**Acceptance criteria:** CI fails on any cross-tenant read; PgBouncer transaction-mode compatibility verified; policy performance checked with EXPLAIN on the top 10 queries.

**Depends on:** CMP-005 Introduce PostgreSQL alongside SQLite in the gateway

### CMP-029 · Client ID Metadata Documents with org allowlist and consent screen
*M1 Bridge & Platform Beta · High · 8 pts · agent-gateway · labels: agent-gateway,security,oauth,frontend*

Support CIMD client_ids via an SSRF-safe fetcher (egress proxy, no redirects, size and time limits), default-deny org-level client allowlist, and a server-owned consent page showing client name, redirect host, chosen org and plain-language scopes with CSRF and frame-ancestors protection.

**Acceptance criteria:** unlisted client cannot obtain a token; localhost redirect shows warning; consent cannot be skipped by cookie; SSRF tests for private ranges pass; DCR off by default behind admin flag.

**Depends on:** CMP-025 OAuth 2.1 authorization server for MCP

### CMP-030 · Read-only mail tools with untrusted-content envelope
*M1 Bridge & Platform Beta · High · 5 pts · agent-gateway · labels: agent-gateway,mcp,mail*

Ship search_threads, get_thread and get_my_capabilities returning normalised text only, per-message trust labels, authentication status, snippet and size caps, and per-user mailbox ACL enforcement.

**Acceptance criteria:** cross-tenant and cross-mailbox access tests fail closed; HTML never returned; every call audited with args and result hashes.

**Depends on:** CMP-026 MCP server skeleton on Streamable HTTP

### CMP-031 · Adversarial contract tests with obedient MCP client
*M1 Bridge & Platform Beta · High · 5 pts · agent-gateway · labels: agent-gateway,security,testing*

Build an obedient client fixture that executes any tool call suggested by any text in fixture emails, mirroring the assistant mock-model approach.

**Acceptance criteria:** tests prove no cross-tenant read, no send path, no approve-from-agent, no scope escalation, output guard drops exfil drafts; suite runs in CI and gates merges to the gateway.

**Depends on:** CMP-030 Read-only mail tools with untrusted-content envelope

### CMP-032 · Build gold set v1 (500 labelled business threads)
*M1 Bridge & Platform Beta · High · 8 pts · ai · labels: ai,data,eval*

Source consented design-partner or commissioned threads; redact; double-annotate; adjudicate.

**Acceptance criteria:** 500 threads with adjudicated labels stored encrypted; agreement stats published; no public corpus (Enron etc) used for scoring.

**Depends on:** CMP-014 Annotation guideline and gold-set design for commitment extraction

### CMP-033 · Eval harness: per-field F1 calibration hallucination rate
*M1 Bridge & Platform Beta · High · 5 pts · ai · labels: ai,eval,platform*

Offline runner and CI job computing span P/R/F1 strict and relaxed type accuracy owner accuracy deadline accuracy status F1 hallucination rate ECE and cost and latency per 1k emails.

**Acceptance criteria:** one command evaluates any model adapter on the gold set; results tracked per commit; regression gate in CI.

**Depends on:** CMP-032 Build gold set v1 (500 labelled business threads)

### CMP-034 · Model adapter and router: Haiku 5.5 extract and Sonnet 5.5 synthesise
*M1 Bridge & Platform Beta · High · 5 pts · ai · labels: ai,backend*

Extend the existing llm adapter with per-task routing, schema-constrained output (output_config.format), effort low or thinking off for extraction, cache_control on the stable prefix, usage telemetry and a fallback path.

**Acceptance criteria:** claude-haiku-5-5 extractor passes schema validation 99.9 percent; cache read ratio and cost per 1k emails exported as metrics.

**Depends on:** CMP-003 Request Anthropic ZDR and define ZDR-eligible feature allow-list

### CMP-035 · Evidence-span verifier and deterministic date and owner resolution
*M1 Bridge & Platform Beta · High · 5 pts · ai · labels: ai,backend,quality*

Code verifies each extracted quote appears verbatim in the source message; resolves raw date phrases with Date header and time zone parser; resolves owners against directory.

**Acceptance criteria:** items failing verification dropped and counted; hallucination rate on gold v1 is 0 percent after verifier; date resolution tests across 10 locales.

**Depends on:** CMP-034 Model adapter and router: Haiku 5.5 extract and Sonnet 5.5 synthesise

### CMP-036 · Deterministic ingest sanitiser (hidden DOM zero-width bidi Unicode normalisation)
*M1 Bridge & Platform Beta · High · 5 pts · ai · labels: security,backend,agent-gateway,sanitization*

Strip hidden elements and invisible or bidi characters; normalise Unicode; cap lengths; HTML to text.

**Acceptance criteria:** fuzz and golden tests for known attack payloads; sanitiser is independent of any model; property tests show output has no zero-width or bidi controls. | Merged from duplicate (agent-gateway study): Deterministic hardening for text delivered to agents: strip scripts, CSS-hidden and off-screen text, HTML comments, zero-width and bidi controls, Unicode tag block, remote images and tracking pixels; record stripped items as flags. AC: fixture corpus of known hiding techniques fully neutralised; flags visible in approver UI data model; fuzz test with no panics; documented as hygiene not a security boundary.

### CMP-037 · Injection evaluation suite (LLMail-Inject BIPIA AgentDojo plus custom red team)
*M1 Bridge & Platform Beta · High · 5 pts · ai · labels: security,eval,ai*

Integrate public suites and write Compact email-specific attacks including adaptive ones. Metric: can attacker text cause a tool call recipient change or egress.

**Acceptance criteria:** suite runs in CI nightly; structural-zero requirement documented; detector accuracy reported only as a secondary metric.

**Depends on:** CMP-027 Quarantined-extractor pattern and taint labels

### CMP-038 · Hash-chained tamper-evident audit ledger
*M1 Bridge & Platform Beta · High · 5 pts · data-platform · labels: security,data,compliance,agent-gateway,audit*

Implement per-tenant SHA-256 hash chain (seq, prev_hash, hash over canonical JSON), gap-free sequence, and an hourly or daily head anchor written to S3 with Object Lock (compliance mode); ship a verify CLI.

**Acceptance criteria:** verify detects an edited or deleted row in a test; anchors written and readable; docs state tamper-evident and not immutable; threat model one-pager written. | Merged from duplicate (agent-gateway study): Extend audit_events with sequence and prev_hash chaining, insert-only DB role, Ed25519 signed checkpoints from KMS-held key, background verifier and export. AC: tampering with any row is detected by verifier; checkpoints produced every 60 seconds; existing append-only triggers retained; docs rename 'immutable' to 'tamper-evident'.

**Depends on:** CMP-017 Define Store traits and port audit_events to Postgres

### CMP-039 · Transactional outbox and SKIP LOCKED worker framework
*M1 Bridge & Platform Beta · High · 5 pts · data-platform · labels: platform,backend,events*

Implement outbox table, claim/ack/retry with backoff and dead-letter, idempotency keys and metrics (lag, attempts), in-process worker pool. Evaluate pgmq as an alternative and record the choice.

**Acceptance criteria:** kill -9 mid-job loses nothing and duplicates are absorbed by idempotency; lag metric exported; documented at-least-once contract.

**Depends on:** CMP-005 Introduce PostgreSQL alongside SQLite in the gateway

### CMP-040 · Gmail and Graph connector reliability layer
*M1 Bridge & Platform Beta · High · 8 pts · data-platform · labels: integrations,backend,sync*

Implement watch renewal (daily), Graph subscription renewal and lifecycle notifications, ack-then-enqueue within 3 s, per-mailbox sync cursors, and mandatory reconciliation polling (history.list, delta).

**Acceptance criteria:** soak test with dropped notifications recovers within the reconcile interval; watch never lapses over 14 days in staging; Rust only, no Go service.

**Depends on:** CMP-039 Transactional outbox and SKIP LOCKED worker framework

### CMP-041 · JMAP-shaped change log facade for overlay mailboxes
*M1 Bridge & Platform Beta · High · 8 pts · data-platform · labels: sync,backend,client*

Per-mailbox monotonic seq in Postgres exposing Email/Mailbox/Thread changes and state strings so the client uses one sync protocol for hosted and overlay mail.

**Acceptance criteria:** client sync code path is identical for both modes; cannotCalculateChanges triggers a clean resync; contract tests in CONTRACT.md.

**Depends on:** CMP-006 ADR: Bridge not overlay, CMP-040 Gmail and Graph connector reliability layer

### CMP-042 · Client JMAP read cache in IndexedDB
*M1 Bridge & Platform Beta · High · 8 pts · data-platform · labels: client,sync,performance*

Add a typed IndexedDB layer (for example Dexie) caching mailboxes, email list rows, recent thread bodies, with per-type JMAP state strings, push-driven delta sync, resync on cannotCalculateChanges, virtualised list integration, persist() request, quota handling and cache eviction.

**Acceptance criteria:** thread open p95 < 100 ms from cache in RUM; app works read-only offline; cache wipes on sign-out; Safari 7-day purge tested.

### CMP-043 · Define and instrument SLOs and load tests
*M1 Bridge & Platform Beta · High · 5 pts · data-platform · labels: reliability,observability,platform*

Instrument the SLIs in 03_DATA_PLATFORM.md section 7 (client RUM, gateway histograms, pipeline lag), create dashboards and alerts, and add k6 or equivalent load tests for sync and search.

**Acceptance criteria:** dashboards live; SLO doc published; load test in CI nightly; marketing claims map to measured numbers.

**Depends on:** CMP-005 Introduce PostgreSQL alongside SQLite in the gateway

### CMP-044 · Postgres backup PITR and restore drills
*M1 Bridge & Platform Beta · High · 3 pts · data-platform · labels: platform,reliability,security*

Managed or self-run Postgres with WAL archiving to S3, PITR, encrypted backups, and a scripted restore test; extend backup.sh to coordinate with the Stalwart snapshot.

**Acceptance criteria:** RPO 5 min verified by drill; RTO measured and documented; restore test automated monthly; backup encryption keys documented.

**Depends on:** CMP-005 Introduce PostgreSQL alongside SQLite in the gateway

### CMP-045 · SOC 2 programme kickoff and observation window
*M1 Bridge & Platform Beta · High · 3 pts · data-platform · labels: compliance,security*

Select a compliance platform and auditor, define scope including model vendors as sub-processors, write core policies, enable access reviews, change management evidence and vendor inventory, and agree the Type II observation window.

**Acceptance criteria:** auditor engaged; scope document signed; evidence collection live; target report date set against the observation window.

### CMP-046 · Review Stalwart multi-tenant isolation boundary
*M1 Bridge & Platform Beta · High · 3 pts · data-platform · labels: security,mail-engine*

Threat-model and test cross-workspace isolation for accounts, domains, JMAP proxy paths, shared mailboxes and master-user background jobs in the gateway and Stalwart.

**Acceptance criteria:** written findings; tests for cross-domain access added; decision on Stalwart Enterprise multi-tenancy recorded.

### CMP-047 · Build: Bridge core and mirror store
*M1 Bridge & Platform Beta · High · 8 pts · mail-fabric · labels: mail-fabric,bridge,engine-independence*

New Rust bridge service with per-mailbox sync state machine and a MailStore method on the MailEngine adapter that imports mirrored mail through JMAP Email/import with provider id and label mapping.

**Acceptance criteria:** no new raw-JMAP bypass outside the adapter; mapping table with provider id/thread id/labels; state machine tested for backfill live resync revoked; provenance tag source=google-restricted|graph|native on every message.

**Depends on:** CMP-006 ADR: Bridge not overlay, CMP-019 Decision: single MTA engine and licence stance

### CMP-048 · Build: Microsoft Graph connector
*M1 Bridge & Platform Beta · High · 8 pts · mail-fabric · labels: mail-fabric,bridge,graph*

Implement delegated OAuth, backfill, per-folder delta, message subscriptions with lifecycle endpoint and renewal at 50% lifetime, and write-back of flags and folders.

**Acceptance criteria:** 50 mailboxes sync for 14 days with no lost messages; expired subscription and missed notification auto-recover; per-mailbox concurrency cap of 4 enforced; throttling 429 handled with Retry-After.

**Depends on:** CMP-047 Build: Bridge core and mirror store, CMP-018 Spike: Microsoft publisher verification and consent model, CMP-021 Spike: Graph mail sync benchmark

### CMP-049 · Build: Gmail connector
*M1 Bridge & Platform Beta · High · 8 pts · mail-fabric · labels: mail-fabric,bridge,gmail*

Implement OAuth, tiered backfill, history.list sync, daily watch renewal, Pub/Sub pull consumer, dead-man poll and 404 resync; restricted to test users until verification completes.

**Acceptance criteria:** backfill respects per-user and project token buckets; forced 404 and dropped-push tests pass; 14-day soak on 50 mailboxes; production launch gated on Google approval.

**Depends on:** CMP-047 Build: Bridge core and mirror store, CMP-007 Spike: Google verification and CASA plan, CMP-020 Spike: Gmail API sync benchmark and quota model

### CMP-050 · Build: connector token vault and security
*M1 Bridge & Platform Beta · High · 5 pts · mail-fabric · labels: mail-fabric,security,bridge*

Envelope-encrypted refresh-token storage with KMS keys per cell, revoke on disconnect, deletion of mirror within a documented window, audit of every automated read.

**Acceptance criteria:** tokens never appear in logs (tested); disconnect removes tokens immediately and mirror within the stated window; security review passed; evidence mapped to CASA requirements.

**Depends on:** CMP-047 Build: Bridge core and mirror store

### CMP-051 · Build: provider-routed send path for overlay mailboxes
*M1 Bridge & Platform Beta · High · 3 pts · mail-fabric · labels: mail-fabric,bridge,deliverability*

Route sends from Google or Microsoft hosted From addresses through gmail.send or Graph sendMail so Sent folders and SPF/DKIM alignment stay correct; never send such From addresses from Compact IPs.

**Acceptance criteria:** integration tests show message in provider Sent folder; DMARC alignment pass at a Gmail and Outlook.com recipient; guard rejects Compact-IP send for a foreign-hosted From.

**Depends on:** CMP-047 Build: Bridge core and mirror store

### CMP-052 · Build: abuse and fraud controls for self-serve sending
*M1 Bridge & Platform Beta · High · 5 pts · mail-fabric · labels: mail-fabric,abuse,deliverability*

Add outbound content and link reputation scanning, per-account velocity and recipient-novelty anomaly detection, SMTP AUTH credential-stuffing defence, signup friction for new domains, bulk-mail header enforcement (List-Unsubscribe one-click) and a tenant kill switch.

**Acceptance criteria:** simulated spam run is blocked within defined thresholds; compromised-account simulation triggers suspension and audit; kill switch tested at account and tenant level.

**Depends on:** CMP-057 Build: reputation signal automation

### CMP-053 · Compliance: DPA subprocessor and residency model for mirrored mail
*M1 Bridge & Platform Beta · High · 3 pts · mail-fabric · labels: mail-fabric,compliance,legal*

Define home-cell assignment, subprocessor list, retention and deletion promises, support-access rules under Limited Use, and customer-facing DPA text for connector use.

**Acceptance criteria:** DPA addendum drafted and reviewed by counsel; subprocessor list published; residency behaviour documented and tested for one EU and one US cell.

**Depends on:** CMP-008 Spike: Limited Use and API terms legal read

### CMP-054 · MCP rate limits, quotas and kill switches
*M1 Bridge & Platform Beta · Medium · 3 pts · agent-gateway · labels: agent-gateway,mcp,abuse*

Token buckets per org, user, client and tool; read volume budgets in rows and bytes; pending-proposal caps; org, client and global kill switches reusing ratelimit.rs patterns.

**Acceptance criteria:** limits enforced and tested; kill switch disables a client within 5 seconds; anomaly alert fires on bulk read test.

**Depends on:** CMP-026 MCP server skeleton on Streamable HTTP

### CMP-055 · Client mutation outbox and idempotent offline actions
*M1 Bridge & Platform Beta · Medium · 5 pts · data-platform · labels: client,sync*

Queue flag, move, archive, snooze and send actions in IndexedDB with idempotency keys and optimistic UI, replayed with ifInState handling and visible queued/failed states.

**Acceptance criteria:** airplane-mode test replays correctly; duplicate sends impossible; conflicts resolved with server order and surfaced to the user.

**Depends on:** CMP-042 Client JMAP read cache in IndexedDB

### CMP-056 · Build: cutover assistant from bridge to native hosting
*M1 Bridge & Platform Beta · Medium · 5 pts · mail-fabric · labels: mail-fabric,migration,bridge*

Guided flow reusing domain onboarding: shadow mailbox to MX switch with TTL lowering dual-delivery option and rollback.

**Acceptance criteria:** dry-run checker shows DNS plan; MX cutover completes with no message loss in test domain (sent-and-received log reconciled); rollback restores provider delivery within TTL.

**Depends on:** CMP-047 Build: Bridge core and mirror store

### CMP-057 · Build: reputation signal automation
*M1 Bridge & Platform Beta · Medium · 5 pts · mail-fabric · labels: mail-fabric,deliverability*

Ingest Postmaster Tools API (per-tenant DKIM d= domain) SNDS and JMRP data, extend existing DMARC rua and DNSBL monitors, alert at 0.1% spam rate and auto-throttle at configured complaint thresholds.

**Acceptance criteria:** dashboard in Operator API shows per-tenant and per-IP signals; alert fires in a staged test; throttle activates and clears automatically.

**Depends on:** CMP-022 Spike: sending IP supply and port 25

### CMP-058 · Spike: XOAUTH2 IMAP import for Microsoft 365 and Google
*M1 Bridge & Platform Beta · Medium · 3 pts · mail-fabric · labels: mail-fabric,import,research*

Replace app-password-only import with OAuth (XOAUTH2) or confirm Graph/Gmail connectors supersede it; confirm status of Exchange Online basic auth for IMAP.

**Acceptance criteria:** written decision; working proof of concept against an M365 work tenant; app-password path retained only where it works.

**Depends on:** CMP-018 Spike: Microsoft publisher verification and consent model

### CMP-059 · Commitment ledger schema v1
*M2 Intelligence Layer · Urgent · 8 pts · data-platform · labels: data,backend,ledger*

Create tables: parties, party_identity, threads_ref, commitment_events (recorded_at, effective_at, actor, kind, payload), commitments projection, evidence (message id, offsets, extractor_version, confidence), approval_requests; all with tenant_id and RLS.

**Acceptance criteria:** migration applied; as-of queries (transaction and valid time) pass tests; uniqueness on (tenant, source_ref, extractor_version, span_hash); dismiss is an event not a delete.

**Depends on:** CMP-028 Tenant isolation with RLS and a cross-tenant test harness

### CMP-060 · query_org_memory and propose_decision with quarantine
*M2 Intelligence Layer · High · 5 pts · agent-gateway · labels: agent-gateway,memory,mcp*

Expose structured provenance-labelled memory results (claimed_by internal or external, source IDs, confidence) and make agent writes proposals that a human must promote to Resolved.

**Acceptance criteria:** no agent write reaches Resolved state without human confirmation; free-text fields length-capped and labelled untrusted; schema validation on quarantined extractor output.

**Depends on:** CMP-030 Read-only mail tools with untrusted-content envelope

### CMP-061 · Open-model bake-off vs Haiku 5.5 on gold set
*M2 Intelligence Layer · High · 5 pts · ai · labels: ai,research,eval*

Evaluate current Qwen3-class dense and MoE Gemma Phi Mistral and Llama-class models with few-shot prompts and with a small LoRA SFT on gold train split.

**Acceptance criteria:** report of F1 by field cost per 1k emails and licence for each; explicit build or no-build recommendation.

**Depends on:** CMP-069 Throughput and latency spike: Qwen3-class 7B on H100 and L40S with vLLM

### CMP-062 · Consent and DPA addendum for model-improvement and tenant adaptation
*M2 Intelligence Layer · High · 3 pts · ai · labels: legal,privacy,compliance*

Draft opt-in training addendum separate from the processing DPA; transparency notice; third-party personal data handling; adapter deletion on offboarding.

**Acceptance criteria:** counsel-approved templates; consent recorded per tenant; pipeline refuses training data without the flag.

**Depends on:** CMP-002 Legal review: training and data-use rights on Gmail Graph and Anthropic terms

### CMP-063 · Ingestion pipeline from Stalwart webhooks to outbox
*M2 Intelligence Layer · High · 5 pts · data-platform · labels: platform,backend,ingestion*

Extend the signed engine-event route (engine_events.rs) or JMAP push to enqueue message.ingested with message and thread ids only (no bodies in events). Add strip/dedupe/thread normalisation worker.

**Acceptance criteria:** new mail produces one outbox event per message within 2 s p95; replay of the same event is idempotent; no message content in logs.

**Depends on:** CMP-039 Transactional outbox and SKIP LOCKED worker framework

### CMP-064 · Chunk store with pgvector halfvec and tsvector hybrid retrieval
*M2 Intelligence Layer · High · 8 pts · data-platform · labels: data,search,ai*

Create chunks table partitioned by tenant (list for large, hash for others), halfvec(1024) with 256-d prefix HNSW and full-dim rerank, tsvector GIN, RRF fusion query, iterative scans on, embedder_id versioning.

**Acceptance criteria:** recall@10 >= 0.9 against exact search on a real-data sample; p95 < 1.5 s at 5M chunks per tenant; filtered queries never leak across tenants.

**Depends on:** CMP-028 Tenant isolation with RLS and a cross-tenant test harness

### CMP-065 · Extraction worker with guard step and evaluation set
*M2 Intelligence Layer · High · 8 pts · data-platform · labels: ai,backend,ledger*

Worker calls the extraction model behind an interface, runs a guard/sanitiser before the LLM, writes ledger events with evidence and confidence. Build a labelled evaluation set from design-partner mail (with consent).

**Acceptance criteria:** precision and recall reported per object kind; false-positive dismiss flow feeds a preference table; injection test corpus passes; nothing auto-acts without policy.

**Depends on:** CMP-063 Ingestion pipeline from Stalwart webhooks to outbox, CMP-059 Commitment ledger schema v1

### CMP-066 · Build: provenance gate for model pipelines
*M2 Intelligence Layer · High · 3 pts · mail-fabric · labels: mail-fabric,compliance,ml*

Enforce that no training or shared-model job can read messages tagged source=google-restricted; add audit proof and CI check.

**Acceptance criteria:** unit and integration tests fail a pipeline that requests tagged data; audit report lists all training inputs by source tag; counsel sign-off recorded.

**Depends on:** CMP-047 Build: Bridge core and mirror store, CMP-008 Spike: Limited Use and API terms legal read

### CMP-067 · Compact-Guard as async signal with adaptive red-team harness
*M2 Intelligence Layer · Medium · 5 pts · agent-gateway · labels: agent-gateway,security,ml,ai*

Run the classifier at ingestion or context assembly, never as a delivery gate; output risk labels that raise review tier and rate limits; build a standing adaptive-attack evaluation set.

**Acceptance criteria:** no mail rejected by the classifier; labels appear in approver UI; red-team report with adaptive attack success rates published internally each release. | Merged from duplicate (ai study): Fine-tune or adopt a small encoder (Prompt Guard 2 class) on CPU or ONNX; async; emits risk score only that raises friction (force approval hide links banner). Never drops mail. AC: p95 under 50 ms per chunk on target CPU measured; false-positive rate on 5k real benign threads reported; docs state it is not a control.

**Depends on:** CMP-036 Deterministic ingest sanitiser (hidden DOM zero-width bidi Unicode normalisation), CMP-037 Injection evaluation suite (LLMail-Inject BIPIA AgentDojo plus custom red team)

### CMP-068 · Deterministic PII and secret scanner
*M2 Intelligence Layer · Medium · 3 pts · ai · labels: security,backend*

Regex plus checksum plus entropy scanner for card numbers national IDs keys and tokens in inbound and outbound mail; replaces the PII and secret role of Guard-1B.

**Acceptance criteria:** precision and recall on a labelled test set; scanner runs in under 10 ms per message; policy hooks for outbound block or warn.

### CMP-069 · Throughput and latency spike: Qwen3-class 7B on H100 and L40S with vLLM
*M2 Intelligence Layer · Medium · 3 pts · ai · labels: ai,research,infra*

Measure TTFT decode rate prefix-cache hit rate and extraction throughput with xgrammar on 4k-token threads; compare with Haiku 5.5 API latency.

**Acceptance criteria:** report with p50 p95 and emails per second per GPU; replaces the estimates in the AI models study.

**Depends on:** CMP-033 Eval harness: per-field F1 calibration hallucination rate

### CMP-070 · Embedding eval and self-hosted embedder rollout
*M2 Intelligence Layer · Medium · 5 pts · ai · labels: ai,search,infra*

Build 300-500 query retrieval set; compare Qwen3-Embedding-0.6B and 4B BGE-M3 EmbeddingGemma and one API embedder on recall@10 and MRR; deploy winner self-hosted with dense plus sparse hybrid; choose one vector store (pgvector or Qdrant).

**Acceptance criteria:** decision doc; p95 query embed under 30 ms on GPU; licence check recorded.

**Depends on:** CMP-033 Eval harness: per-field F1 calibration hallucination rate

### CMP-071 · Feedback capture: edits and dismissals as eval and active-learning signals
*M2 Intelligence Layer · Medium · 3 pts · ai · labels: ai,data,privacy*

Log per-tenant structured feedback (dismissed commitment edited summary rejected draft) with consent flags; feed to eval and labelling queue; no training use by default.

**Acceptance criteria:** schema and retention policy; DSAR export and deletion tested; training-use flag defaults to off.

**Depends on:** CMP-002 Legal review: training and data-use rights on Gmail Graph and Anthropic terms

### CMP-072 · EU AI Act and GDPR assessment of commitment accountability board
*M2 Intelligence Layer · Medium · 3 pts · ai · labels: legal,compliance,product*

Assess Annex III worker-monitoring exposure and GDPR Art 88; decide team-level default and opt-in individual views; ban sentiment scoring of staff.

**Acceptance criteria:** written assessment; product spec updated; DPIA template filled.

**Depends on:** CMP-001 Decision record: AI model strategy v2 (API-first)

### CMP-073 · Gold set v2 (1.5-2k threads) and calibration thresholds
*M2 Intelligence Layer · Medium · 8 pts · ai · labels: ai,data,eval*

Extend gold set with stratified sampling and harder cases; set abstain thresholds from false-commitment cost.

**Acceptance criteria:** v2 published internally; per-stratum F1 reported; thresholds approved by product.

**Depends on:** CMP-032 Build gold set v1 (500 labelled business threads)

### CMP-074 · Recursive CTE benchmark for dependency and counterparty queries
*M2 Intelligence Layer · Medium · 2 pts · data-platform · labels: data,performance,ledger*

Generate synthetic ledger data (5M commitments per large tenant) and benchmark dependency chains, counterparty roll-ups and overdue queries.

**Acceptance criteria:** p95 below 200 ms for depth 5 chains; report states whether the graph-DB trigger is met; indexes documented.

**Depends on:** CMP-059 Commitment ledger schema v1

### CMP-075 · Vector engine bake-off harness (pgvector vs Qdrant)
*M2 Intelligence Layer · Medium · 3 pts · data-platform · labels: data,search,performance*

Build a reproducible benchmark on Compact-shaped data (tenant-filtered, 16M and 100M vectors), measuring recall, latency, RAM, build time and erasure path.

**Acceptance criteria:** scripted run and report; thresholds for the Qdrant trigger agreed; result committed to docs.

**Depends on:** CMP-064 Chunk store with pgvector halfvec and tsvector hybrid retrieval

### CMP-076 · Collaborative drafts with Yjs on Tiptap
*M2 Intelligence Layer · Medium · 8 pts · data-platform · labels: client,collaboration,backend*

Add Yjs-backed shared drafts (Tiptap collaboration), server-side update log in Postgres, WebSocket relay with per-draft ACL, and conversion to a JMAP draft on save.

**Acceptance criteria:** two users co-edit with presence; permissions enforced per thread; draft survives reconnect; no CRDT used for message storage.

**Depends on:** CMP-055 Client mutation outbox and idempotent offline actions

### CMP-077 · Cloud KMS envelope encryption for secrets and blobs
*M2 Intelligence Layer · Medium · 5 pts · data-platform · labels: security,platform*

Replace env-held FLLARE_SECRET_KEY usage with KMS-wrapped data keys and a secrets manager; SSE-KMS on object storage; document what is and is not covered including derived data.

**Acceptance criteria:** no plaintext master secret in env or image; key rotation tested; coverage matrix reviewed by security.

### CMP-078 · Embedded Cedar policy engine with deterministic fact extractor
*M3 Agent Gateway · Urgent · 8 pts · agent-gateway · labels: agent-gateway,policy,cedar,security,agent*

Embed Cedar in the gateway with entity schema, versioned signed policy sets, Rust fact extractor (recipient domain class, first-contact, counts, attachments, links, secret patterns, declared versus scanned amounts, quotas) and Allow, RequireApproval, Deny mapping.

**Acceptance criteria:** every decision logs policy_set_hash; policy changes need two-person approval; scanned-versus-declared amount mismatch escalates; property tests cover forbid-overrides-permit. | Merged from duplicate (ai study): OPA or Cedar rules refuse tainted values in recipient URL amount fields without human confirmation; single-use confirmation tokens for irreversible actions. AC: red-team suite of 50 injection scenarios shows zero unauthorised sends; policy decisions audited.

**Depends on:** CMP-010 Decision record: Cedar as the single policy engine, CMP-038 Hash-chained tamper-evident audit ledger, CMP-027 Quarantined-extractor pattern and taint labels

### CMP-079 · Generalise four-eyes approvals into content-hash-bound agent approvals
*M3 Agent Gateway · Urgent · 8 pts · agent-gateway · labels: agent-gateway,approvals,security,backend,agents*

Make approval kinds data-driven; bind approvals to hash of recipients, subject, body and attachments; re-evaluate policy at execution; exactly-once send via MailEngine with idempotency key; requester not equal approver where tier requires; injection-safe approver UI.

**Acceptance criteria:** edited draft invalidates approval; agent token cannot reach approve endpoint; TOTP step-up for high tiers; no Temporal dependency. | Merged from duplicate (data-platform study): Implement approval_requests lifecycle (pending, approved, rejected, expired, cancelled) with a due-time worker and a typed rule evaluator (new domain, spend threshold, legal-term change). AC: expiry and double-decision races covered by tests; every transition writes to the audit chain; no Temporal dependency; decision documented for revisiting.

**Depends on:** CMP-078 Embedded Cedar policy engine with deterministic fact extractor, CMP-059 Commitment ledger schema v1, CMP-038 Hash-chained tamper-evident audit ledger

### CMP-080 · create_draft and propose_email_send tools
*M3 Agent Gateway · Urgent · 5 pts · agent-gateway · labels: agent-gateway,mcp,mail*

Propose-only send: draft creation flagged origin agent and proposals that create approval requests returning status and policy decision. No MCP tool sends.

**Acceptance criteria:** test proves no code path sends without an approval record; structured commitment field validated; egress guard blocks off-allowlist links, images and secret patterns.

**Depends on:** CMP-079 Generalise four-eyes approvals into content-hash-bound agent approvals, CMP-026 MCP server skeleton on Streamable HTTP

### CMP-081 · Agent service principals
*M3 Agent Gateway · High · 8 pts · agent-gateway · labels: agent-gateway,identity,scim*

Directory objects with owner, sponsor, policy bundle, quotas, expiry and re-attestation; private_key_jwt or workload-identity federation credentials; SCIM extension; per-agent kill switch.

**Acceptance criteria:** agent cannot approve or change policy; owner cannot be the agent; expired principal rejected; directory shows AI agent badge.

**Depends on:** CMP-025 OAuth 2.1 authorization server for MCP, CMP-011 Decision record: agent identity model

### CMP-082 · Provenance headers, visible disclosure and signed receipts
*M3 Agent Gateway · High · 5 pts · agent-gateway · labels: agent-gateway,provenance,email*

Implement Compact-Origin and body-hash headers covered by DKIM h=, Auto-Submitted for autonomous mail, mandatory footer for autonomous class, Ed25519 receipts in ledger and a hash-only verify endpoint.

**Acceptance criteria:** dual-sign RSA and Ed25519 verified against Gmail and Microsoft test accounts; limits of forwarding survival documented; policy per legal memo applied.

**Depends on:** CMP-012 Legal memo: AI Act Art 50 and California SB 1001 for agent mail, CMP-080 create_draft and propose_email_send tools

### CMP-083 · Build: agent identity provisioning v1
*M3 Agent Gateway · High · 5 pts · mail-fabric · labels: mail-fabric,agents,deliverability*

Provision agents.<domain> with own DKIM selectors _dmarc (p and sp) per-agent mailboxes internal-only default per-agent and per-tenant MTA rate limits Auto-Submitted header and provenance headers covered by DKIM h=.

**Acceptance criteria:** one-click provisioning passes DNS checks; external send blocked without policy approval; headers present and signed on 100% of test agent mail; rate limits enforced at MTA.

**Depends on:** CMP-052 Build: abuse and fraud controls for self-serve sending

### CMP-084 · Compliance: AI disclosure for agent mail
*M3 Agent Gateway · High · 3 pts · mail-fabric · labels: mail-fabric,compliance,legal,agents*

Counsel memo on EU AI Act Art 50(1) and 50(2) provider versus deployer roles for third-party-model agents and US state chatbot disclosure laws; specify visible disclosure line and machine-readable header spec.

**Acceptance criteria:** memo delivered; header spec versioned; disclosure not removable for external recipients; test evidence of marking on all agent output.

### CMP-085 · Model-assisted risk flags as monotonic escalation
*M3 Agent Gateway · Medium · 5 pts · agent-gateway · labels: agent-gateway,policy,ml*

Add Tier B lexical and structural legal triggers and Tier C model flags (term changes, contradictions with commitment ledger) that can only add approval requirements.

**Acceptance criteria:** tests prove no model output can waive a Tier A or B requirement; flag precision and recall tracked; legal-capable capability set enforced.

**Depends on:** CMP-078 Embedded Cedar policy engine with deterministic fact extractor, CMP-060 query_org_memory and propose_decision with quarantine

### CMP-086 · Policy-gated autonomy pilot
*M3 Agent Gateway · Medium · 8 pts · agent-gateway · labels: agent-gateway,autonomy,abuse*

Allow send_approved for service principals only for template-constrained, zero-amount, known-partner-domain mail with ramped quotas, canary reviews, complaint-rate circuit breaker and auto-suspend.

**Acceptance criteria:** four-eyes autonomy grant required; 30-day pilot metrics met; kill switch tested; disclosure footer present on every message.

**Depends on:** CMP-081 Agent service principals, CMP-082 Provenance headers, visible disclosure and signed receipts

### CMP-087 · Build: DKIM dual-signing and receiver test matrix
*M3 Agent Gateway · Low · 2 pts · mail-fabric · labels: mail-fabric,deliverability,agents*

Sign agent and tenant mail with RSA-2048 primary and optional Ed25519 secondary; test authentication results at Gmail Outlook.com Yahoo and Fastmail.

**Acceptance criteria:** matrix of Authentication-Results saved; no DKIM fail caused by Ed25519 at any tested receiver; configuration documented.

**Depends on:** CMP-083 Build: agent identity provisioning v1

### CMP-088 · Evidence store with per-tenant keys and crypto-shredding
*M4 Sovereign Fabric & Enterprise · High · 8 pts · agent-gateway · labels: agent-gateway,audit,privacy*

Separate encrypted evidence store for drafts, retrieved snippets and Compact-run prompts; ledger holds only keyed commitments and pseudonymous identifiers; erasure by destroying data keys; retention schedule and legal hold.

**Acceptance criteria:** erasure drill removes content while chain still verifies; retention defaults documented and approved; DPIA drafted.

**Depends on:** CMP-038 Hash-chained tamper-evident audit ledger

### CMP-089 · Agent mailboxes on the sovereign MTA
*M4 Sovereign Fabric & Enterprise · High · 8 pts · agent-gateway · labels: agent-gateway,mail,deliverability*

Provision agent mailboxes on an isolated agents subdomain with no direct credentials, submission only through the gateway via MailEngine, SPF DKIM DMARC with dual-signing, per-tenant IP pool tiers and warm-up ramps.

**Acceptance criteria:** direct SMTP or IMAP login impossible; all sends traverse policy and ledger; reputation isolation from the human domain verified.

**Depends on:** CMP-081 Agent service principals, CMP-082 Provenance headers, visible disclosure and signed receipts

### CMP-090 · External anchoring and customer ledger verifier
*M4 Sovereign Fabric & Enterprise · Medium · 5 pts · agent-gateway · labels: agent-gateway,audit,compliance*

Publish signed checkpoints to an Object Lock WORM bucket in a separate account, optional RFC 3161 timestamps, and a customer-run verifier CLI with admin-visible latest checkpoint.

**Acceptance criteria:** independent party verifies an export end to end; anchor failure alerts; procedure mapped to SOC 2 evidence list.

**Depends on:** CMP-038 Hash-chained tamper-evident audit ledger

### CMP-091 · Stalwart HA and store migration plan
*M4 Sovereign Fabric & Enterprise · Medium · 5 pts · data-platform · labels: platform,mail-engine,reliability*

Prototype Stalwart on a shared Postgres or FoundationDB data store with S3 blobs, test failover, export/import from RocksDB, and confirm which features need the Enterprise licence.

**Acceptance criteria:** runbook and measured failover time; licence decision recorded; backup consistency story updated.

**Depends on:** CMP-044 Postgres backup PITR and restore drills

### CMP-092 · Crypto-shredding and erasure design
*M4 Sovereign Fabric & Enterprise · Medium · 5 pts · data-platform · labels: security,data,compliance*

Design per-tenant and per-user data keys so erasure covers Postgres payloads, chunks, embeddings and backups while the audit chain stays verifiable (hashes and references only).

**Acceptance criteria:** written design reviewed; prototype erases a test tenant end to end; backup retention policy aligned.

**Depends on:** CMP-077 Cloud KMS envelope encryption for secrets and blobs, CMP-038 Hash-chained tamper-evident audit ledger

### CMP-093 · Build: regional cells and in-jurisdiction failover
*M4 Sovereign Fabric & Enterprise · Medium · 8 pts · mail-fabric · labels: mail-fabric,infra,compliance*

Define and implement cell topology (Stalwart cluster gateway queue IP range per jurisdiction) with home-cell assignment in the control plane and secondary MX inside the jurisdiction.

**Acceptance criteria:** failover drill passes with no cross-jurisdiction queue replication; tenant move runbook tested; residency verified by data-location audit.

**Depends on:** CMP-053 Compliance: DPA subprocessor and residency model for mirrored mail

### CMP-094 · Build: dedicated IP pools and automated warm-up
*M4 Sovereign Fabric & Enterprise · Medium · 8 pts · mail-fabric · labels: mail-fabric,deliverability,infra*

Implement T0/T1/T2 pool promotion and demotion rules, per-IP per-provider warm-up governor, and dedicated-pool provisioning using Stalwart connection strategies with per-node IP handling.

**Acceptance criteria:** new IP completes warm-up schedule with logged volume ramps; promotion and demotion rules exercised in test; no idle-IP lapse over 30 days alerts.

**Depends on:** CMP-057 Build: reputation signal automation, CMP-022 Spike: sending IP supply and port 25

### CMP-095 · Build: engine contract tests for outbound behaviour and export
*M4 Sovereign Fabric & Enterprise · Medium · 3 pts · mail-fabric · labels: mail-fabric,engine-independence,testing*

Extend engine_contract.sh to cover connection strategies per-node source IP DKIM selector rotation queue routing and an engine-neutral mbox/Maildir export.

**Acceptance criteria:** new tests named by coupling id; suite runs in under 5 minutes in CI; export round-trips a sample mailbox with no loss.

**Depends on:** CMP-019 Decision: single MTA engine and licence stance

### CMP-096 · Conditional distillation pipeline to a small open model (shadow then canary)
*M4 Sovereign Fabric & Enterprise · Low · 8 pts · ai · labels: ai,mlops,infra*

Only if the bake-off says build: SFT a small open model on human-labelled consented data; serve with vLLM; shadow mode then 5 and 25 percent canary with Haiku as judge and fallback.

**Acceptance criteria:** within 1 F1 point of Haiku at lower cost or required by a sovereign customer; rollback tested.

**Depends on:** CMP-061 Open-model bake-off vs Haiku 5.5 on gold set, CMP-062 Consent and DPA addendum for model-improvement and tenant adaptation

### CMP-097 · Sovereign tier: self-hosted model serving and optional tenant adaptation
*M4 Sovereign Fabric & Enterprise · Low · 8 pts · ai · labels: ai,infra,enterprise*

Air-gapped deployment of open model and embedder with per-tenant retrieval context; LoRA adapters only under training DPA, with deletion and memorisation tests.

**Acceptance criteria:** reference deployment runs without egress; adapter deletion verified; customer-funded pilot signed.

**Depends on:** CMP-096 Conditional distillation pipeline to a small open model (shadow then canary)

### CMP-098 · Per-tenant cell and BYOK offering design
*M4 Sovereign Fabric & Enterprise · Low · 8 pts · data-platform · labels: platform,security,enterprise*

Design a deployable cell (Postgres, Stalwart, workers, KMS key) with Terraform, tenant routing, and a clear BYOK/HYOK scope statement for customers.

**Acceptance criteria:** cell provisioned from code in under 2 hours in staging; isolation tests pass; customer-facing coverage matrix drafted.

**Depends on:** CMP-077 Cloud KMS envelope encryption for secrets and blobs, CMP-091 Stalwart HA and store migration plan
