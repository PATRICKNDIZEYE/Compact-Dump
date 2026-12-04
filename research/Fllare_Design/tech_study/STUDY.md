# Compact.so blueprint: technical study (master synthesis)

Date: 4 Dec 2026. Inputs: `Compact.so — Technical Architecture & Solution Blueprint.pdf`, diagram `compact-so-architecture-v2.4.svg`, and the real code in `compact-release` (gateway, web app, engine pin).

Four adversarial reviews sit behind this summary. Each has a claim-by-claim table with sources:

| Study | Scope | Issues |
|---|---|---|
| [`01_MAIL_FABRIC.md`](01_MAIL_FABRIC.md) | Layer 1: Gmail/Graph ingestion, the sovereign MTA, deliverability | 27 |
| [`02_AI_MODELS.md`](02_AI_MODELS.md) | Layer 2 and the proprietary model plan, plus unit economics | 24 |
| [`03_DATA_PLATFORM.md`](03_DATA_PLATFORM.md) | Data stores, eventing, service shape, client, SOC 2 | 30 |
| [`04_AGENT_GATEWAY.md`](04_AGENT_GATEWAY.md) | Layer 4: MCP, agent identity, policy, provenance, audit | 25 |

The backlog is in [`BACKLOG.md`](BACKLOG.md) and is importable into Linear as [`compact_backlog_linear.csv`](compact_backlog_linear.csv). There are 98 issues after de-duplication, totalling 481 points.

---

## 1. Verdict in one paragraph

The blueprint has the right **thesis**: a work-graph of commitments on top of mail, with agents governed by a deterministic policy engine. It has the wrong **build plan**:

- Its phases run in the opposite order to the code we already have.
- It names four mail stacks, three databases, two policy engines, a message broker, a workflow engine, a second programming language and four in-house models.
- Several of its claims are physically or legally impossible as written.

Our recommendation:

- A **Rust monolith on Postgres, with Stalwart and object storage**.
- **Claude Haiku 5.5 / Sonnet 5.5 through the API**, not trained models.
- **One policy engine (Cedar)**.
- An MCP server on the **2026-07-28 spec**.
- A **"Bridge, not an overlay"** for Gmail and Outlook.

Under this plan the moat is the deterministic control plane and the evidence-backed commitment ledger, not custom models.

---

## 2. What we challenge (blueprint claims we reject or rewrite)

| # | Blueprint claim | Verdict | Why (short) | Study |
|---|---|---|---|---|
| 1 | Phase 1 overlay → Phase 3 sovereign MTA | **Inverted** | Sovereign hosting is already built (Stalwart, DNS, DKIM/DMARC, tiers, abuse mailbox). The overlay is the new work. | 01 §1, 03 §0 |
| 2 | A permanent Gmail/Outlook overlay | **Rewrite as Bridge** | It contradicts "independent of Google and Microsoft". Notion Mail, a funded overlay, shut down on 22 Sep 2026 ([notion.com](https://www.notion.com/help/notion-mail-inbox-is-going-away-what-to-do-next)). A Bridge mirrors the mailbox into Compact and offers a guided cutover. | 01 |
| 3 | Data flywheel: tenant LoRA and DPO trained on overlay mail | **Legally blocked for Gmail** | Google forbids training models "beyond that specific user's personalized model" on Gmail data ([developers.google.com](https://developers.google.com/workspace/gmail/api/policy)). | 01 #8, 02 #4 |
| 4 | CASA is a one-off hurdle | **Annual** | Apps must be revalidated every year ([support.google.com](https://support.google.com/cloud/answer/13465431)). Start in M0 because of lead time. | 01 #2 |
| 5 | Real-time Gmail sync, "sub-500 ms" | **Mis-specified** | Push is only a hint and can be dropped. Quotas mean a 50k-message mailbox takes about 8 h to backfill ([developers.google.com](https://developers.google.com/workspace/gmail/api/reference/quota)). Measure p95 open time from a local cache instead. | 01 #3–4, #11 |
| 6 | "Stalwart / Haraka (Rust & Go)", Postfix, Rspamd | **Incoherent** | Haraka is Node.js ([haraka.github.io](https://haraka.github.io/)). Stalwart already does DKIM, ARC, DMARC, the queue and spam filtering, so keep one MTA. | 01 #12 |
| 7 | EWS as an Exchange path | **Drop** | Microsoft starts disabling EWS in Exchange Online in October 2026 ([learn.microsoft.com](https://learn.microsoft.com/en-us/exchange/clients-and-mobile-in-exchange-online/deprecation-of-ews-exchange-online)). Use Graph only. | 01 #7 |
| 8 | BIMI "cryptographic signing" for agents | **Drop** | BIMI is a DNS record plus a mark certificate. It is a customer-domain feature, not an agent feature. | 01 #19 |
| 9 | Frontier APIs make margins "unsustainable" | **Stale** | Haiku 5.5 costs $0.10 / $0.50 per MTok ([platform.claude.com](https://platform.claude.com/docs/en/about-claude/pricing)), about $0.25 per 1k emails. That beats a self-hosted 7B at 100, 1k and 10k workspaces. | 02 §5 |
| 10 | Extract-7B "<180 ms" | **Not achievable** | Realistically 1–3 s on an H100. It runs as an async job anyway, so the number doesn't matter. | 02 #3 |
| 11 | Compress-3B | **Drop** | The architecture is undecided, and a 3B model is a hallucination risk on the surface users trust. | 02 #5 |
| 12 | Guard-1B blocks prompt injection | **Drop as a boundary** | Adaptive attacks broke 12 of 12 published defences ([arxiv.org](https://arxiv.org/abs/2510.09023)). A guard model can be a telemetry signal only. | 02 #8–10, 04 §8 |
| 13 | Distilling Claude into in-house models | **Terms risk** | Anthropic's Commercial Terms D.4 bar training competing models ([anthropic.com](https://www.anthropic.com/legal/commercial-terms)). Use human labels or get written permission. | 02 #4 |
| 14 | "ZDR guarantees data never trains shared weights" | **Conflated** | Zero data retention (ZDR) covers the vendor's inference, not our own training. Batch and Fable-tier models are not ZDR-eligible ([platform.claude.com](https://platform.claude.com/docs/en/manage-claude/api-and-data-retention)). | 02 #17 |
| 15 | GPU training cluster, 2 ML hires in month 5 | **Drop** | An 8B LoRA run costs about $10–15 of rented GPU time. Spend the money on a gold eval set and labelling instead. | 02 #19, §7 |
| 16 | Neo4j / Apache AGE knowledge graph | **Drop for M1–M3** | The graph is small and 1–3 hops deep, so recursive CTEs in Postgres cover it. Neo4j clustering requires the Enterprise edition ([neo4j.com](https://neo4j.com/licensing/)). | 03 #1 |
| 17 | Qdrant (PDF) vs pgvector (diagram) | **pgvector** | Use pgvector until about 100M vectors or until filtered-recall service levels break. | 03 |
| 18 | NATS, Kafka and Temporal | **Drop** | A transactional outbox plus `SKIP LOCKED` workers covers it. "Exactly-once" delivery comes from idempotent consumers, not from a broker. | 03 §4 |
| 19 | Go for webhooks, gRPC everywhere, SPIFFE/SPIRE | **Drop** | We have one deployable and a small team. Use axum and TLS. SPIFFE is for workloads we run ourselves, not for external agents. | 03, 04 #4 |
| 20 | OPA *and* Cedar | **Cedar only** | Cedar embeds in Rust. | 04 #5 |
| 21 | MCP over "SSE + Dynamic Client Registration" | **A spec revision behind** | MCP 2026-07-28 is stateless, deprecates SSE and DCR, and prefers Client ID Metadata Documents (CIMD) ([modelcontextprotocol.io](https://modelcontextprotocol.io/specification/2026-07-28/changelog)). | 04 #3 |
| 22 | "OpenAI dots / Claude Duet / Meta Muse / Gemini Agents connect via MCP" | **Products real, wiring unverified** | All but "Gemini Agents" exist (Sep–Oct 2026). None documents plugging an arbitrary MCP server into the agent. Publish a supported-clients matrix rather than their logos. | 04 §2 |
| 23 | "Immutable ledger of every prompt" | **Wrong on two counts** | We can't see external agents' prompts, and an immutable store conflicts with GDPR erasure. Use a tamper-evident hash chain plus crypto-shredded evidence instead. | 03 #9, 04 #8 |
| 24 | SOC 2 "certification" in months 10–18 | **Start controls in M1** | SOC 2 is an attestation, and the 3–12-month observation window drives the schedule. | 03 #10 |

## 3. What we construct (what the blueprint is missing or under-specifies)

1. **Bridge sync engine (M1).**
   - Graph first: there is no CASA gate and publisher verification is free.
   - Gmail follows once verification clears.
   - Push is a hint and reconciliation is the truth. Each mailbox gets a resync state machine and a dead-man timer.
   - Backfill is tiered: headers, then bodies for the last 90 days, then lazy.
   - A per-project token bucket protects the quota.
   - There is a guided cutover to native hosting.
2. **Provenance gate on data.**
   - Every message carries a `source` tag.
   - Google-restricted data feeds user-facing features and per-user personalization only.
   - Shared models train only on consented native mail, public corpora and synthetic data.
3. **Platform hardening the blueprint never mentions.** These are the real scaling wall, ahead of any graph or vector question:
   - **SQLite → Postgres.** Today there is one `Mutex<Connection>` with about 290 call sites and no `spawn_blocking`.
   - **Sessions out of process memory.** A restart signs everyone out and rules out a second gateway.
   - **Engine backups and RPO.** Stalwart backups are crash-consistent only.
4. **Commitment ledger with evidence.**
   - Every extracted commitment carries a quote and its offsets, which code verifies.
   - Dates are resolved in code, not by the model.
   - The ledger is bitemporal so as-of queries work when a customer disputes something.
5. **Gold evaluation harness before any model work (M0–M2).**
   - 1–2k professionally labelled modern threads, with field-level F1 pass marks.
   - Self-hosting is justified only when the eval shows a gap.
   - Embeddings: Qwen3-Embedding or BGE-M3.
6. **Deterministic agent control plane (M3), extending the four-eyes approvals we already have.**
   - Cedar policies.
   - Capability-scoped OAuth tokens and org-owned agent service principals.
   - **No send tool exposed over MCP.** Agents propose; a human approves an approval **bound to the content hash** of the exact bytes they saw.
   - Real taint tracking only for agents Compact hosts.
7. **Tamper-evident audit.**
   - A per-tenant SHA-256 chain in Postgres with `REVOKE UPDATE, DELETE`.
   - The chain head is anchored to S3 Object Lock.
   - Content lives in a separate encrypted evidence store and is deleted by crypto-shredding.
   - Customers get a verifier.
8. **AI disclosure.**
   - A DKIM-covered `Compact-Origin` header, a visible disclosure line and signed receipts.
   - Built for EU AI Act Art. 50, which applies from 2 Aug 2026.
   - We state openly that headers don't survive forwarding.
9. **Deliverability programme.** The blueprint gives this one bullet; it gets its own track:
   - Warm IPs now with system and design-partner mail.
   - Abuse and fraud controls for self-serve signups.
   - Per-tenant DKIM `d=` so Postmaster Tools data is per tenant.
   - An alert when the spam rate reaches 0.1%.
   - Dedicated IPs as an enterprise-only feature.

## 4. Reconciled target architecture

```
Clients: web (React 19, IndexedDB read-through cache + mutation outbox, Yjs for drafts only)
         MCP clients (Claude, ChatGPT apps, Gemini Enterprise, Copilot Studio, custom agents)
            │ JMAP / HTTPS                     │ MCP 2026-07-28 (Streamable HTTP, OAuth + CIMD)
┌───────────▼──────────────────────────────────▼───────────────────────────┐
│ compact-gateway  (one Rust/axum binary, modules behind trait seams)       │
│  auth/sessions · tenancy · JMAP proxy · Bridge sync (Graph, then Gmail)   │
│  extraction jobs → Haiku 5.5 / Sonnet 5.5 (ZDR, JSON schema, evidence)    │
│  commitment ledger · retrieval (pgvector + tsvector)                      │
│  Cedar policy · approvals (content-hash bound) · MCP server (no send)     │
│  outbox workers (SKIP LOCKED) · audit hash-chain · disclosure/provenance  │
└──────┬──────────────────────┬──────────────────────┬──────────────────────┘
       │                      │                      │
  PostgreSQL              Object storage          Stalwart 1.2.x (pinned, AGPL,
  (system of record,      (evidence, blobs,        behind MailEngine adapter)
   vectors, outbox,        audit anchors on        SMTP/IMAP/JMAP, DKIM/DMARC,
   audit chain)            Object Lock)            outbound IP strategies
```

**Scale triggers for adding components back** (none apply before M4):

| Component | Trigger |
|---|---|
| Qdrant | About 100M vectors, or filtered-recall service levels breaking |
| ClickHouse | Hundreds of millions of audit or analytics rows |
| A graph database | More than 3-hop queries on the critical path |
| Temporal | A real multi-step orchestration need |
| A self-hosted LLM | A sovereign or air-gapped customer, or the eval showing a gap |
| Stalwart Enterprise | Tenancy or SCIM has to move into the engine |

## 5. Milestones (the Linear project "Compact Platform v1")

| Milestone | Issues | Points | Goal | Exit criterion |
|---|---|---|---|---|
| **M0 Foundations & Decisions** | 24 | 71 | ADRs (Bridge, Cedar, monolith on Postgres, API-first AI); start Google verification and CASA; publisher verification; counsel review of Gmail/Graph and Anthropic terms; SQLite → Postgres; sessions out of memory; gold eval set spec | Every founder decision below answered; gateway runs two instances |
| **M1 Bridge & Platform Beta** | 34 | 186 | Graph Bridge, then Gmail; tiered backfill; local cache; outbox; audit chain; abuse controls; IP warm-up; SOC 2 controls start | A design partner works from a mirrored mailbox; p95 open under 100 ms |
| **M2 Intelligence Layer** | 19 | 93 | Extraction on Haiku 5.5 with evidence; commitment ledger; pgvector retrieval; eval dashboards | Field F1 at or above the agreed pass mark on the gold set |
| **M3 Agent Gateway** | 10 | 57 | MCP server; OAuth + CIMD; agent principals; Cedar; content-hash approvals; disclosure header; ledger verifier | External pen test passed; clients matrix published |
| **M4 Sovereign Fabric & Enterprise** | 11 | 74 | Dedicated IPs, regions, BYOK, optional self-hosted model, Stalwart Enterprise decision | Driven by signed enterprise demand |

The full per-issue tables with keys, priorities, estimates and dependencies are in `BACKLOG.md`. Priorities: 16 Urgent, 52 High, 26 Medium, 4 Low.

## 6. Decisions only the founders can make (answer before M0 closes)

Recommended answers are in **bold**.

1. **Bridge or a permanent overlay?** **Bridge: an on-ramp to native hosting.** This sets the pricing, the CASA spend and the marketing.
2. **Graph or Gmail first?** **Graph**, because Gmail waits on CASA.
3. **Is the shared-model data flywheel core to the thesis?** If it is, its training data cannot come from Gmail. **Use consented native mail plus labelled and synthetic data.**
4. **Gross margin, sovereignty or latency: which is the real AI goal?** **Margin is already solved by Haiku 5.5.** Self-host only for sovereign customers.
5. **Distillation:** **human labels only,** unless Anthropic gives written permission.
6. **Gold-set budget:** **about $15–25k** for v1 and v2, with a named owner.
7. **No send over MCP for delegated tokens, ever?** **Yes.**
8. **Compact-hosted agents in M3,** or only a gateway for others' agents? Hosting gives us CaMeL-grade control but makes us the "provider" under the EU AI Act.
9. **SQLite → Postgres before the ledger and OAuth work?** **Yes.**
10. **Stalwart Enterprise key or the AGPL path?** **AGPL plus tenancy in the gateway through M3;** decide again at M4.
11. **RPO/RTO promise for mail,** and the retention and deletion promise for mirrored data after a customer disconnects.
12. **Agent addressing:** `agent@company.com` or `agent@agents.company.com`.
13. **Security budget:** a dedicated security engineer and an external pen test before M3.
14. **Trademark clearance for "Compact"** before any BIMI/VMC spend.
15. **Fix the diagram naming now** (dots, Duet, Muse, Gemini Enterprise) and publish a supported-clients page in place of logos.

## 7. Honesty notes

- Items marked "unverified", [M] or [S] in the studies were not re-fetched from a primary source today. They are listed as spikes in M0.
- CASA prices have no official price sheet. The quoted ranges are secondary sources.
- The cost model in study 02 §5 is my own arithmetic, with the assumptions shown there.
