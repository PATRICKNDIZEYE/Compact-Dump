# 03 — Data & Platform Review (Layers 2–3 data/platform + client)

Adversarial review of the Compact.so blueprint (PDF §1.1, §2.2, §4, §5; diagram v2.4) against what exists in `compact-release`. Date: 4 Dec 2026.

Conventions. **[V]** = verified by fetching the cited primary source during this review. **[M]** = from memory or well-known practice, not re-fetched; check before relying on it. **[Est]** = my arithmetic, assumptions stated. Opinion is labelled as opinion.

---

## 0. Ground truth: what exists today

From `compact-release` (read, not assumed):

- **Gateway**: Rust/axum, about 21k lines in `services/gateway/src`. **SQLite** (`rusqlite` bundled) holds about 40 tables (prefs, snoozes, audit_events, sign-ins, MFA, workspaces, approvals, delivery_events, DMARC, abuse cases, incidents) behind **one `Mutex<Connection>`**. There are about 290 `.c()` call sites and **zero `spawn_blocking`** (`db.rs`). Every DB call blocks a tokio worker while it holds the lock.
- **Sessions, lockout counters and the directory cache are in process memory** (`session.rs`, `CONTRACT.md`). A restart signs everyone out. That blocks a second gateway instance and zero-downtime deploys. It is the real scaling wall, ahead of any graph or vector question.
- **Mail engine**: Stalwart v1.2.1 pinned by digest (`deploy/ENGINE_VERSION`), **RocksDB** store, single node. Backup is `docker pause` plus a directory copy (`deploy/BACKUPS.md`), which is crash-consistent only.
- **Seams that already exist**: HMAC-signed engine webhooks (`engine_events.rs`), JMAP push in the web app (`jmap.ts`), a master-user `user_call` for background jobs (`mailjobs.rs`). These are the ingestion points for extraction.
- **Audit**: SQLite `audit_events` with `BEFORE UPDATE/DELETE` triggers that abort (append-only by convention), plus a JSON-lines `audit.log`. There is no hash chain and no external anchor.
- **Client**: React 19 + Vite + Tiptap, speaking JMAP through the gateway. **No IndexedDB or local store** (`grep` finds none), and no local cache beyond the UI state. So "local-first" is a plan, not a regression.
- **Not built**: Gmail/Graph overlay ingestion, extraction, graph, vectors, MCP server, NATS, Temporal.

**Inconsistency to resolve first.** The PDF's Phase 1 is an *overlay* on Gmail and Graph. The code is *hosted mail first* (Stalwart, JMAP, domain setup, import). The PDF puts "sovereign MTA" in Phase 3, but the product being built is already sovereign. This changes the data-platform design, because overlay mode needs a sync layer that does not exist and hosted mode gets JMAP states for free. See the founder questions (§9).

---

## 1. Executive verdict

1. **Build a modular Rust monolith on one PostgreSQL, with object storage and Stalwart.** Postgres is the system of record for tenants, the commitment ledger, evidence, vectors (pgvector), keyword chunks (tsvector), the outbox and the hash-chained audit. Nothing else is needed to ship M1 or M2.
2. **Drop Neo4j and Apache AGE from phase 1.** The graph is small, tenant-scoped and 1–3 hops deep. The valuable part is **provenance and temporal history**, which is a relational problem. Recursive CTEs cover the traversals. Trigger table in §6.
3. **pgvector, not Qdrant, for phase 1–2**, with the vectors shrunk (`halfvec`, Matryoshka-truncated) and partitioned. The PDF and the diagram disagree, and the diagram (pgvector) is the better choice. Introduce Qdrant at about 100M vectors or when filtered recall or RAM breaks the SLO.
4. **Drop NATS, Kafka and Temporal from phase 1.** Use a transactional outbox plus `SELECT … FOR UPDATE SKIP LOCKED` workers in the same binary. Human-approval workflows are rows plus a timer. "Exactly-once" is not a thing a broker gives you. Design idempotent consumers instead.
5. **Drop Go.** Gmail and Graph webhooks need an HTTP 2xx and an enqueue, which axum does trivially. Do not run a second language in a five-person team. (Haraka in the diagram is Node, not Rust or Go.)
6. **Drop gRPC-everywhere and SPIFFE/SPIRE for now.** There is one deployable plus Stalwart plus Postgres. Use TLS and per-service credentials. Keep service boundaries as Rust modules with trait seams so they can be cut later.
7. **Local-first: do a read-through local cache plus an outbox of mutations, not CRDTs for mail.** Use Yjs only for collaborative draft bodies (Tiptap already in the app). Treat "0 ms navigation" as "p95 under 100 ms from local cache", and measure it.
8. **ClickHouse: not needed** until audit or analytics outgrow Postgres (hundreds of millions of rows, or analytic queries that fail on a replica). Partitioned Postgres plus BRIN covers the MPD analytics and audit for years.
9. **Audit "immutability"**: a per-tenant SHA-256 hash chain in Postgres, `REVOKE UPDATE, DELETE`, and periodic head anchoring to S3 Object Lock. That is verifiable by an auditor and costs nothing. Trillian and immudb are over-engineering (immudb is BSL 1.1 [V]).
10. **SOC 2 Type II "in months 10–18" is plausible only if controls start in M1.** It is an attestation report, not a "certification". The observation window is the schedule driver (3–12 months). Start it early with compliance automation, which costs no engineering time.
11. **The real phase-1 platform risks are not in the blueprint**: SQLite plus in-memory sessions (no HA), Stalwart RocksDB single-node (HA needs shared stores), and backup RPO. Fix those before adding stores.

---

## 2. Claim-by-claim table

| # | Claim (source) | Verdict | Evidence | Recommendation |
|---|---|---|---|---|
| 1 | Temporal knowledge graph in "Neo4j / Apache AGE", "Neo4j Enterprise" (PDF §4, diagram) | **DROP** (phase 1–2) | Neo4j Community is GPL v3 and Enterprise is under a commercial "Software Agreement" with no public price [V: https://neo4j.com/licensing/]. Clustering is an Enterprise chapter [V: https://neo4j.com/docs/operations-manual/current/clustering/]. AGE is Apache-2.0 and lists PG 11–18, but Rust/.NET drivers are community-maintained and the README gives no production-readiness statement [V: https://github.com/apache/age]. | Model entities and edges as relational tables with FKs. Use recursive CTEs for dependency chains. Revisit at the triggers in §6. |
| 2 | "Bi-temporal edge versioning" | **MODIFY** | PG 18 adds `WITHOUT OVERLAPS` / `PERIOD` temporal constraints for one range column [V: https://www.postgresql.org/docs/18/release-18.html]. Two time axes need a GiST exclusion constraint on PG ≤17. | Event-sourced `commitment_events` (immutable, with `recorded_at` and `effective_at`) plus a current-state projection. Full two-range versioning only on the few fields that need "what did we believe on date X" (due date, owner, status). |
| 3 | Commitment Ledger "relational state store" (PDF §1.1 L3) | **KEEP** | This is the right call and it contradicts the need for a graph DB. | Make it the core schema (§5). Add evidence spans, extractor version, confidence and a human-confirmation state. Those are the product's trust layer. |
| 4 | Qdrant for hybrid semantic search (PDF) vs pgvector HNSW (diagram) | **MODIFY → pgvector** | pgvector 0.8.x: `vector` HNSW up to 2,000 dims, `halfvec` up to 4,000; filtering is post-index and under-returns without iterative scans; list-partition by tenant; a shared approximate index lets one tenant's vectors affect another's recall [V: https://github.com/pgvector/pgvector]. Qdrant recommends one collection with a tenant payload index (`is_tenant`) for many small tenants and tiered shards from v1.16 [V: https://qdrant.tech/documentation/guides/multiple-partitions/]. Vendor benchmarks conflict and are biased either way (search result only, not read: https://machinelearningmastery.com/pgvector-vs-dedicated-vector-databases-a-production-benchmark/). | pgvector with `halfvec`. Benchmark on your own data before M2 exit. Qdrant is the pre-agreed escape hatch (§6). |
| 5 | "1024-d Matryoshka dense + SPLADE" hybrid | **MODIFY** | Matryoshka lets you index a 256-d prefix and rerank at 1024-d. `sparsevec` exists in pgvector ≥0.7 [M]. Stalwart ships FTS (built-in; Postgres FTS if on a Postgres store; Elasticsearch/Meilisearch/OpenSearch) [V: https://stalw.art/docs/storage/backends/overview]. | User-facing keyword search: Stalwart's JMAP `Email/query` text filter (already used by the app). Memory retrieval: dense `halfvec` + Postgres `tsvector`, fused with Reciprocal Rank Fusion in SQL. Defer SPLADE and a custom embedder (§3.2). |
| 6 | pg_search / ParadeDB as the BM25 option | **KEEP as a later option** | Community edition is **AGPL v3**; Enterprise is commercial and bundled with ParadeDB Cloud [V: https://github.com/paradedb/paradedb]. Postgres `ts_rank` is not IDF-aware BM25. | AGPL is compatible with a self-hosted SaaS but check counsel. A managed Postgres likely cannot install it [M]. Alternative: embed Tantivy (Rust, MIT [M]) in the monolith. Trigger: keyword relevance complaints on memory search. |
| 7 | "PostgreSQL 17 (partitioned) + RLS" | **MODIFY → PG 18 if the host offers it; else 17** | PG18 gives `uuidv7()`, temporal constraints and async I/O [V: release notes URL above]. | Use PG 18 for greenfield tables. Time-partition the audit, outbox and event tables. Hash-partition big per-tenant tables only when needed. |
| 8 | RLS tenant isolation | **KEEP, with guard rails** | RLS filters are applied by the planner; table owners and superusers bypass them; pooling in transaction mode needs `SET LOCAL`. pgvector warns about shared-index recall (above). | RLS plus `tenant_id` in every PK, `FORCE ROW LEVEL SECURITY`, an app role that is not the owner, `SET LOCAL app.tenant_id` per transaction, and a CI test that runs every query as the wrong tenant. Schema-per-tenant does not scale in catalog size past hundreds of tenants [M]. DB-per-tenant is the M4 "cell" for sovereign customers. |
| 9 | ClickHouse for audit and analytics (diagram only) | **DROP** (until a trigger) | Not in the PDF. MPD analytics and audit are small relative to Postgres capacity. | Postgres partitions + BRIN + a read replica. Trigger in §6. |
| 10 | "Cryptographically hashed audit logs", "Immutable ledger" | **MODIFY** | SOC 2 trust criteria require log integrity and monitoring; they do not prescribe a Merkle log [M: https://www.aicpa-cima.com/resources/download/2017-trust-services-criteria-with-revised-points-of-focus-2022]. immudb is BSL 1.1 and its README gives no independent audit of its threat model [V: https://github.com/codenotary/immudb]. | Per-tenant hash chain in Postgres, append-only via grants and trigger, daily head anchored to S3 Object Lock in compliance mode. Provide a `verify` CLI. Say "tamper-evident", never "immutable", in marketing. |
| 11 | NATS JetStream / Kafka for ingestion decoupling | **DROP** in M1–M2 | JetStream is documented as at-least-once [V: https://docs.nats.io/nats-concepts/jetstream]. Publisher-side dedup via `Nats-Msg-Id` gives a bounded window, not end-to-end exactly-once [M]. | Postgres outbox + SKIP LOCKED workers (or `pgmq`, PostgreSQL-licensed, Rust client, supports PG 15–18 [V: https://github.com/pgmq/pgmq]). Add NATS when you have a second *consumer deployment* that must not poll Postgres. |
| 12 | "Exactly-once" (implied by durable pipelines) | **CHALLENGE** | Kafka's EOS holds only within Kafka. pgmq itself says exactly-once only within a visibility timeout [V: pgmq]. | State the contract as "at-least-once delivery, idempotent effects", with an idempotency key `(tenant, source_ref, extractor_version, span_hash)` and unique constraints. |
| 13 | Temporal.io orchestrates durable HITL approvals | **DROP** (phase 1–2) | Cloud: $0 base pay-as-you-go, Business from $500/month (greater of that or 10% of usage), $50 per million Actions for the first 5M, active storage about $31/GB-month [V: https://temporal.io/pricing]. Self-hosting means running its services plus a database [M]. | An `approvals` state machine in Postgres (a table already exists for operator four-eyes in `db.rs`) plus a due-time worker. Adopt a durable-execution engine only when you have multi-step sagas with compensation (domain migration, large imports). |
| 14 | Rust *and* Go for backend | **DROP Go** | Graph webhook deliveries must be acknowledged with 2xx within 3 seconds, and slow endpoints get throttled or dropped [V: https://learn.microsoft.com/en-us/graph/change-notifications-delivery-webhooks]. Gmail push needs `watch` renewed at least every 7 days, one event per second per mailbox, then `history.list` [V: https://developers.google.com/workspace/gmail/api/guides/push]. Both are "persist and return 202" plus a renewal timer. | Rust only. Tokio handles it, and the gateway already runs workers (`mailjobs.rs`). A second runtime doubles CI, on-call and hiring surface. |
| 15 | gRPC/Protobuf "everywhere", NATS/Protobuf | **CHALLENGE** | Browsers cannot speak native gRPC (needs gRPC-web or Connect [M]). The gateway already has an OpenAPI 3.1 operator contract. | In-process calls inside the monolith. HTTP/JSON with OpenAPI at the edges. Protobuf only if and when a service is actually extracted. |
| 16 | mTLS / SPIFFE / SPIRE for workload identity | **DROP** for now | One binary, one database, one mail engine. | TLS to Postgres, a private network, per-service credentials from a cloud secret store, and short-lived DB creds if available. Revisit with more than 3 independently deployed services or a multi-cluster cell design. |
| 17 | Vault + AWS KMS, per-tenant CMKs | **MODIFY** | KMS: $1 per key per month, about $0.03 per 10k requests [V: https://aws.amazon.com/kms/pricing/]. The price is trivial. The effort is in data paths. Vault moved to BSL 1.1 in Aug 2023 [V: https://www.hashicorp.com/en/blog/hashicorp-adopts-business-source-license]. | Phase 1: KMS-backed envelope encryption for gateway secrets plus encrypted volumes and SSE-KMS. Per-tenant CMK only at M4 and only for the blob and secret paths you can actually cover (§8). Skip Vault. |
| 18 | Local-first: IndexedDB/SQLite-WASM + CRDTs for "0 ms navigation" and co-authoring | **MODIFY** | OPFS `opfs` VFS needs COOP/COEP (SharedArrayBuffer); `opfs-sahpool` does not but allows one connection per DB [V: https://sqlite.org/wasm/doc/trunk/persistence.md]. Storage is best-effort unless `persist()` is granted, and Safari deletes script-written data after 7 days without interaction (when tracking prevention is on) [V: https://developer.mozilla.org/en-US/docs/Web/API/Storage_API/Storage_quotas_and_eviction_criteria]. JMAP messages are immutable apart from `mailboxIds` and `keywords` [V: https://www.rfc-editor.org/rfc/rfc8621]. | Read cache + mutation outbox on JMAP state strings. CRDT only for draft bodies. See §4. |
| 19 | "Sub-100ms real-time client sync" (diagram) vs "sub-500ms inbox sync" (PDF M1) | **CHALLENGE** | The two documents disagree by 5×. Neither says what is measured. | Adopt SLOs (§7): push-to-UI p95 2 s, delta-sync round trip p95 300 ms, local open p95 100 ms. |
| 20 | "Sub-second search across millions of messages" | **MODIFY** | Mail search is per-account. Stalwart's FTS is per-mailbox scoped. The "millions" is a per-tenant corpus for memory search. | SLO: keyword p95 800 ms, hybrid memory p95 1.5 s, at 5M chunks per tenant. Validate with a load test (§7). |
| 21 | SOC 2 Type II + ISO 27001 by Phase 3 (months 10–18) | **MODIFY** | Sources give a 3–12 month observation window and 6–15 months end-to-end for a first Type II; Type I is not a prerequisite [V search: https://www.scrut.io/hub/soc-2/soc-2-compliance-timeline, https://bastion.tech/learn/soc2/how-long-does-soc2-take, https://drata.com/learn/soc-2/type-1-vs-type-2]. They disagree on the minimum window. | Start controls and the observation clock in M1–M2. Ask the auditor for the window. ISO 27001 needs an ISMS and a two-stage audit [M]. Do SOC 2 first. |
| 22 | "Zero-retention inference guarantees" | **KEEP (policy)** | Contractual with the model vendors; outside this scope. | Record it per vendor in the sub-processor list. |
| 23 | Stalwart as the MTA/store ("Stalwart / Haraka") | **KEEP Stalwart, DROP Haraka** | Stalwart is dual-licensed AGPL-3.0 and Enterprise (SELv2); multi-tenancy, SCIM, sharded storage and live telemetry are Enterprise features. RocksDB and SQLite stores are single-node; clustering needs shared stores [V: https://github.com/stalwartlabs/stalwart, https://stalw.art/docs/storage/backends/overview]. | Keep the `MailEngine` adapter. Check which Enterprise features you need before M4. Plan the HA move to a Postgres or FoundationDB data store plus S3 blobs (§5.4). |

---

## 3. Data layer in depth

### 3.1 Organizational State Graph / Commitment Ledger

What the product needs to store: **Decision, Commitment, Blocker, Question, Approval** as *objects extracted from messages*, each with owner(s), counterparty, due date, status history, and **evidence** (which message, which span, which model, how confident, who confirmed).

Queries that matter (from PDF §2.2):

| Query | Shape | Postgres can do it? |
|---|---|---|
| Open commitments by owner / counterparty / overdue | filter + index | Yes, trivial |
| "Who promised what to org X last quarter" | join commitment → party → org | Yes |
| Overdue reply tracking | commitment with `kind = awaiting_reply` and due time | Yes (a timer index) |
| Dependency chain (A blocks B blocks C) | recursive, depth 2–5 | Yes, `WITH RECURSIVE` with a depth cap |
| Contradiction / drift detection | same subject, conflicting terms across threads | **Not a graph problem.** It is candidate retrieval (vector similarity + entity/subject match) followed by an LLM or rule check. |
| As-of reconstruction ("what did we think on 3 March") | temporal | Yes with the event model below |
| Identity resolution (same person across Gmail, Graph, hosted) | union-find / merge table | Yes, a `party_identity` table with merge events |

A graph database earns its keep with unbounded-depth traversals over hundreds of millions of edges, or with graph algorithms (centrality, community detection). Neither is on the roadmap. Tenant-scoped data is also naturally sharded, so each query touches one tenant's few million rows. **Opinion**: Neo4j Enterprise adds a commercial licence, a JVM operational surface, and a second consistency domain (your outbox cannot atomically write to Postgres and Neo4j) for no capability you will use before M4.

Apache AGE is cheaper (Apache-2.0, in-Postgres) but still a poor fit: openCypher over agtype adds a query language the team must learn, there is no first-class RLS story on its per-graph tables [M], and managed-Postgres availability is uneven [M, verify with your host]. If a graph *API* is wanted later, expose it as a view layer over the relational tables.

**Bi-temporal pattern that is not over-engineered**

- **Transaction time** ("when did Compact record it") is `recorded_at` on an append-only `commitment_events` table. It never changes.
- **Valid time** ("when was this true in the world") applies to *a few fields*: due date, owner, status. Carry `effective_at` on the event. Cases: "Thursday's deadline moved to Friday on Tuesday".
- The **current state** is a projection (`commitments`) updated in the same transaction as the event.
- As-of queries: replay events where `recorded_at <= T` (transaction as-of) or `effective_at <= T` (valid as-of). Add a snapshot table only if replay is slow.
- Only if you later need bitemporal *row versioning* for arbitrary tables: two `tstzrange` columns plus `EXCLUDE USING gist (id WITH =, valid WITH &&, sys WITH &&)` (`btree_gist`) works on PG 17. PG 18's `WITHOUT OVERLAPS` covers one axis.

**Extraction results are probabilistic.** Every object needs `status` (`proposed → confirmed | dismissed | superseded`), confidence, `extractor_version`, and **evidence rows pointing to message ids and character offsets**. The "dismiss false-positive" action is both UX and the preference-pair signal (PDF §3.1) – store it as an event, not as a delete.

### 3.2 Vector search and hybrid retrieval

**What gets embedded.** Not every message. Embed *de-quoted, de-boilerplated thread chunks* and *extracted objects*. Do this only for mail that arrived or was backfilled within the retention window the customer chooses.

**Scale estimates [Est]** (assumptions: 1.3 chunks per message after dedupe and quote stripping; 16 HNSW links, about 150 B per vector of graph overhead, which I have not measured):

| Tier | Assumption | Messages | Vectors | 1024-d fp32 (4 KB) | 1024-d halfvec (2 KB) | 256-d halfvec (512 B) + graph |
|---|---|---|---|---|---|---|
| M1–M2 pilot | 10 tenants × 25 seats × 50k msgs | 12.5M | 16M | 66 GB | 33 GB | about 11 GB |
| Growth | 200 tenants × 50 seats × 60k | 600M | 780M | 3.2 TB | 1.6 TB | about 0.5 TB |
| Per-tenant (typical) | 25 seats × 50k | 1.25M | 1.6M | 6.6 GB | 3.3 GB | about 1.1 GB |

Reading: the pilot fits in one Postgres node's RAM if you shrink the vectors, and a typical tenant (1.6M vectors) is small enough for a per-tenant partial index. The growth tier is a dedicated-engine problem regardless of vendor.

**pgvector pattern**

- `halfvec(1024)` stored; HNSW index on a **256-d truncated prefix** (`halfvec_l2_ops` or cosine on a normalised expression) for candidate generation, rerank on the full 1024-d in SQL. If recall suffers, index full `halfvec` (the limit is 4,000 dims [V]).
- **Partition**: `LIST` by tenant for the few large tenants, `HASH(tenant_id)` buckets for the rest. pgvector explicitly recommends partitioning for tenant isolation of approximate indexes [V]. Avoid relying on RLS alone for ANN, because the filter runs after the index scan and under-returns. Turn on `hnsw.iterative_scan` as a backstop [V].
- **HNSW build memory**: builds are fast only when the graph fits `maintenance_work_mem` [V]. Plan for index builds on a replica or during backfill windows.
- **Hybrid**: `tsvector` GIN on the same chunk table; run both queries (top 50 each), fuse with RRF in SQL. Keep sparse/SPLADE out until a measured relevance gap exists.
- **Embedder**: "Compact-Embed-Org" (PDF §3) is a research project. In M2 call a hosted or open-weights embedder behind an interface and **version every vector** (`embedder_id`), so a later swap is a backfill job, not a rewrite.

**Why not Qdrant now.** It is a good engine, and its tenant-payload and tiered-shard story is exactly aimed at Compact's shape [V]. But it adds a second store that cannot join your RLS-protected relational data, a second backup and a second delete path (GDPR erasure must hit both), and consistency work (outbox to a vector DB). Choose it when a number forces you (§6), not for the architecture diagram.

### 3.3 Postgres, RLS, and the SQLite migration

**When Postgres is needed**: now-ish. The gateway's single `Mutex<Connection>` with no `spawn_blocking` serialises 290 call sites, and in-memory sessions block a second instance. Ledger writes (bursty, from extraction workers) would contend with request-path auth queries on the same mutex. The commitment tables should *start* in Postgres, not be migrated later.

**Migration path (strangler, low risk)**

1. Add Postgres (`sqlx` or `tokio-postgres` + `deadpool`) beside SQLite. New features (ledger, evidence, outbox, vectors) go to Postgres only.
2. Introduce a `Store` trait per bounded context in the gateway (prefs, audit, workspaces, sessions, delivery, abuse). Port one context at a time: `audit_events` first (needs the hash chain anyway), then `sessions` (to unblock multi-instance), then `workspaces`, then the rest. Dual-write and compare for the risky ones.
3. Move sessions to Postgres (or Redis/Valkey) with a server-side `sessions` table (opaque id hashed at rest). This unlocks rolling deploys.
4. Retire SQLite when the last table is moved. Data copy per table with a checksum. The existing backup scripts keep working until then.
5. Make `FLLARE_DB` a URL. Keep the integration tests running against a Postgres container.

**Tenant isolation strategy**

| Option | Verdict |
|---|---|
| Shared tables + RLS + `tenant_id` PKs | **Default.** Cheapest ops. Needs guard rails (§2 row 8). |
| Schema-per-tenant | **Skip.** Migrations multiply by tenant count and catalog bloat grows [M]. |
| DB/cell-per-tenant | **M4 only**, for sovereign/regulated customers. Deploy a whole cell (Postgres + Stalwart + workers) per customer. This is the honest meaning of "sovereign". |

The leakiest layer is *not* Postgres. Mail content lives in Stalwart, whose multi-tenancy is an Enterprise feature [V]. Compact's workspace isolation there currently rests on the gateway's domain scoping. A review of that boundary is a security task (issue 22).

### 3.4 ClickHouse and the audit ledger

- **Volume reality [Est]**: 1,000 seats × 200 audited actions/day = 200k rows/day = 73M rows/year. Postgres with monthly partitions and BRIN handles that on one node. ClickHouse earns its place beyond about 1B rows or for interactive multi-dimension analytics. Neither is a phase 1–2 problem.
- **MPD (Messages-Per-Decision)** is a rollup of `decision` events against thread message counts. A nightly materialised table is enough.
- **Hash chain design** (no new infrastructure):
  - `audit_events(tenant_id, seq, ts, actor, actor_kind, action, target, result, payload_hash, prev_hash, hash)`.
  - `hash = SHA-256(canonical_json(row without hash) || prev_hash)`, `seq` gap-free per tenant (take an advisory lock per tenant or a per-tenant counter row).
  - App role has `INSERT` only. A trigger rejects `UPDATE` and `DELETE` (the SQLite schema already does this).
  - Every hour/day, write `(tenant_id, seq, hash)` heads to an **S3 bucket with Object Lock (compliance mode)** and optionally publish a signed checkpoint. A `compact-audit verify` command recomputes the chain and compares to the anchors.
  - Store *what was prompted and retrieved* as references and content hashes, not raw mail bodies, so the ledger does not become a second copy of customer data.
- Claims to avoid: "immutable" and "cryptographic proof" without the anchor. A DBA with write access can rewrite a chain unless it is anchored externally.

---

## 4. Event streaming, workflows, service shape

### 4.1 Events: outbox first

Pattern: a business transaction writes its rows *and* an `outbox(event_id, tenant_id, topic, payload, available_at, attempts)` row in the same Postgres transaction. Workers claim with `FOR UPDATE SKIP LOCKED`, process, and mark done. Postgres-backed queues are fine at the thousands-per-second range [M]; mail extraction at a 25-seat tenant is a few per second at peak. Alternative with less code: **pgmq** [V].

Pipeline for M2:

```
Stalwart delivery -> signed webhook (engine_events.rs seam) -> outbox(message.ingested)
  -> worker: strip/dedupe/thread -> outbox(extract.requested)
  -> worker: guard classifier -> LLM extract -> commitment_events (+evidence, +chunks, +embeddings)
```

Overlay mode: Gmail `watch` (renew daily; the doc says at least every 7 days) and Graph subscriptions (3 s ack, renew) write a `sync_cursor` per mailbox and enqueue a *poll*, never trust the notification payload as the data. The periodic `history.list` / delta reconciliation is the correctness mechanism; push is an optimisation [V].

**Scale triggers for NATS** (§6): multiple independent consumers outside the monolith, fan-out to the client edge at scale, or Postgres queue tables exceeding about 5k jobs/s sustained. **Kafka**: not before a data-platform team exists.

### 4.2 Workflows and HITL approvals

PDF: "Temporal orchestrates durable human-in-the-loop agent approval workflows." Reality: an approval is *a request, a decision, and a timeout*.

```
approval_requests(id, tenant_id, requested_by, action_payload_hash, policy_rule_id,
                  state, expires_at, decided_by, decided_at, decision_reason)
```

State machine `pending → approved | rejected | expired | cancelled`, enforced in Rust (the PDF already insists on programmatic policy checks in Rust, §6) and a worker that expires rows. Policy evaluation (new domain, spend threshold, legal-term edits) is a pure function plus a rule table. OPA and Cedar are optional: a typed Rust rule evaluator is auditable and testable. Temporal adds value when you have saga-style, multi-day, compensating processes. It does not yet.

### 4.3 One language, one deployable

- **Rust only.** Hiring: five engineers cannot staff two backend ecosystems, an ML stack (Python), a web app, and on-call. Rust async handles the webhook listeners. Go would be defensible if the team already knew it, which is not stated.
- **Modular monolith**: crates `core` (domain), `ledger`, `retrieval`, `sync`, `policy`, `audit`, `engine` (Stalwart adapter), `api` (axum). Boundaries are trait objects and event types, so a worker pool can be split into a separate binary (same repo) when CPU isolation is needed, e.g. a guard classifier or extractor client.
- **Separate processes that are justified**: Stalwart (existing), the model-serving tier (GPU, Python, Phase 2), and the admin app (already separate).

---

## 5. Client and security

### 5.1 Local-first: what is realistic

| Piece | Verdict |
|---|---|
| "0 ms navigation" | Marketing. Target **p95 under 100 ms** for list and thread open from local cache, measured with real-user monitoring. |
| IndexedDB vs SQLite-WASM/OPFS | IndexedDB is the safe default; use a thin typed layer (Dexie). SQLite-WASM is attractive for local FTS and complex queries, but the `opfs` VFS needs COOP/COEP headers (which constrain third-party embeds), and `opfs-sahpool` allows one connection per DB, so multi-tab needs a SharedWorker or leader election [V sqlite.org]. RxDB reports OPFS about 4× faster than IndexedDB in its tests, a vendor claim [V https://rxdb.info/slow-indexeddb.html]. **Start with IndexedDB**; move to SQLite-WASM only if local search or query needs force it. |
| Sync protocol | JMAP is already a sync protocol: `Email/changes` since a state string, then `Email/get` on the changed ids; `Thread/changes`, `Mailbox/changes`; EventSource/WebSocket push signals "state changed" [V RFC 8621/8620]. Keep per-type state strings in the local store. On `cannotCalculateChanges`, resync that type. |
| Conflict semantics | Messages are **immutable** (all body/header properties); only `mailboxIds` and `keywords` mutate [V]. Conflicts reduce to flag and folder sets, which are set-CRDT-like with **server-ordered last-writer-wins** (JMAP `/set` with `ifInState` and per-id patches). No CRDT library is needed. |
| Drafts | Drafts are mutable documents: a single-author draft syncs as an `Email/set` with a debounce. **Collaborative co-authoring** (PDF "Inline Co-Authoring") is the one place for **Yjs**. The app already uses Tiptap, whose collaboration extension is built on Yjs [M]. Store the Yjs doc server-side per draft (Postgres `bytea` updates) with a WebSocket relay. Convert to a JMAP draft on save. |
| Offline sends | Mutation outbox in IndexedDB, replayed with idempotency keys. Show "queued" in the UI. |
| Encryption at rest on device | Browser storage is not encrypted by the app. Options: WebCrypto with a non-extractable key held in IndexedDB (protects against casual disk reads only). Offer **"keep mail on this device" off by default on shared machines**, clear on sign-out, and cap cache to recent mail (for example 30 days or 2 GB). Say clearly to buyers what this does and does not protect. |
| Quotas and eviction | Request `navigator.storage.persist()`; handle `QuotaExceededError`; Safari may purge after 7 days without interaction [V MDN]. The cache must be disposable and rebuildable. |
| Prior art | Linear's sync engine: server-assigned monotonically increasing sync ids, optimistic local transactions, delta packets over WebSocket, IndexedDB, central ordering instead of CRDTs [V https://github.com/wzhudev/reverse-linear-sync-engine]. Zero (Rocicorp) is a query-driven sync layer over a server database; its maturity and licence were not stated on the intro page I fetched, so evaluate separately [V partial: https://zero.rocicorp.dev/docs/introduction]. Superhuman, ElectricSQL, Triplit not fetched; treat as [M]. |

**What Compact should do**: JMAP-native read cache in IndexedDB with state strings + a mutation outbox + virtualised lists (already using `@tanstack/react-virtual`) + prefetch of the next N threads. For overlay mode (Gmail/Graph) the gateway should expose a **JMAP-shaped facade** backed by a per-mailbox change log in Postgres (`seq` per mailbox, Linear-style), so the client has *one* sync protocol. This is real work (issue 12) and is the main reason to settle the overlay-vs-hosted question early.

### 5.2 Security and compliance

- **Envelope encryption**: data keys per tenant (or per object), wrapped by a KMS key. KMS price is negligible ($1 per key per month plus about $0.03 per 10k requests [V]). The cost is architectural: which stores can you actually encrypt per tenant?
  - S3 blobs: SSE-KMS with a per-tenant key (bucket or prefix per tenant). Feasible if Stalwart uses an S3 blob store.
  - Stalwart's RocksDB: whole-volume encryption only. Per-tenant keys there are not available.
  - **Derived data** (embeddings, tsvectors, extracted text) is plaintext-derived. A CMK that is revoked does not erase it unless it is encrypted with the same key or deleted. Be explicit with customers about this. "HYOK" (customer-held keys) means every decrypt crosses to the customer's KMS, which affects latency and availability of search and extraction.
  - **Recommendation**: phase 1 sells "encrypted at rest with provider-managed keys". M4 sells BYOK for blob + extracted-data stores, per cell.
- **Vault**: BSL 1.1 since August 2023 [V]. A cloud secrets manager plus KMS is enough. OpenBao exists if Vault semantics are needed [M].
- **SOC 2 Type II**: attestation, not certification. Plan: M1 pick a platform (Vanta/Drata/etc) and an auditor; write policies, access reviews, vendor inventory, change management via PR approvals, backup and restore tests (already scripted), incident process. Choose the observation window with the auditor (sources say 3–12 months [V search]). A report in months 10–18 is feasible only if the window opens by about month 6–9 and the product scope is frozen (a moving scope resets evidence).
- **ISO 27001**: ISMS plus Stage 1 and 2 audits. Do it after SOC 2 unless a customer requires it. EU buyers often ask for it, so ask the design partners.
- **Honest scope**: the AI pipeline sends mail content to model vendors in phase 1. SOC 2 scope and the sub-processor list must reflect that.

---

## 6. Target architecture and scale triggers

### 6.1 Phase 1 (M0–M2): simplest viable

```mermaid
flowchart LR
  subgraph Client
    WEB[React 19 web app<br/>IndexedDB cache + mutation outbox<br/>Tiptap + Yjs for drafts]
  end
  subgraph Edge
    LB[TLS / WAF / CDN]
  end
  subgraph Monolith["Compact Rust monolith (axum, tokio) - N identical instances"]
    API[HTTP API + JMAP proxy + MCP v1]
    SYNC[sync: overlay connectors<br/>Gmail watch / Graph delta]
    ING[ingest + dedupe + thread]
    EXT[extract client + guard client]
    LED[ledger + retrieval + policy]
    AUD[audit hash-chain]
    WRK[outbox workers SKIP LOCKED]
  end
  subgraph Data
    PG[(PostgreSQL 18<br/>RLS, partitions, pgvector, tsvector,<br/>outbox, ledger, audit)]
    S3[(Object storage<br/>blobs, backups, audit anchors<br/>Object Lock)]
  end
  STW[Stalwart v1.2.x<br/>JMAP / SMTP / IMAP]
  GM[Gmail API / Graph]
  LLM[Model tier<br/>hosted APIs now, vLLM later]
  WEB --> LB --> API
  API --> PG
  API --> STW
  SYNC --> GM
  SYNC --> PG
  STW -- signed webhook --> ING
  ING --> PG
  WRK --> PG
  WRK --> EXT --> LLM
  EXT --> LED --> PG
  AUD --> PG
  AUD -. daily head .-> S3
  STW --> S3
```

Operational shape: two or more identical monolith instances behind a load balancer (sessions in Postgres), one managed Postgres primary with a replica and PITR, S3-compatible storage, Stalwart on its own volume. Admin app stays separate.

### 6.2 Scale triggers (introduce a component only when a number says so)

| Component | Trigger (any one) | What you do first |
|---|---|---|
| Read replica | Primary CPU > 60% sustained, or analytics queries affect p95 | Add a replica, route reports and search to it |
| Qdrant (or another vector engine) | > 100M vectors total; or HNSW working set > 50% of DB RAM; or filtered recall@10 < 0.9 at p95 latency SLO after partitioning and iterative scans; or index rebuild blocks releases | Run the same benchmark on both; migrate tenant by tenant through the outbox |
| ParadeDB `pg_search` / Tantivy / OpenSearch | Keyword relevance complaints, or `tsvector` p95 > 1 s at target corpus | Embed Tantivy first |
| Graph database (Neo4j or AGE) | Traversal depth > 5 as a core product feature, or multi-hop queries over > 50M edges/tenant failing p95, or a customer needs graph algorithms | Prove with recursive CTE benchmark; try AGE before Neo4j |
| NATS JetStream | Second independently deployed consumer needs push fan-out; queue throughput > 5k jobs/s sustained; or realtime push to > 100k connected clients | Keep the outbox as source of truth; NATS as a transport |
| Temporal (or similar) | 3+ multi-step workflows with timers and compensations in production, or approval flows spanning systems | Start with Temporal Cloud pay-as-you-go [V pricing] to avoid self-hosting |
| ClickHouse | Audit/event tables > 1B rows, or analytic queries > 10 s on a replica | Ship CDC from Postgres |
| Go or a second backend language | A mandatory library or SDK that exists only there | Wrap it as a sidecar, not a platform choice |
| gRPC + mTLS/SPIFFE | > 3 independently deployed services, or a cell-per-customer design | Start with a mesh your cloud provides |
| Per-tenant cell (DB + Stalwart) | A signed customer needing data residency, BYOK, or isolation contractually | Automate cell provisioning (Terraform) first |
| Stalwart HA | Any availability SLO > 99.5% or data > 100 GB | Move the Stalwart store to Postgres or FoundationDB + S3 blobs and test failover (multi-node needs shared stores [V]) |

---

## 7. Reliability targets and SLOs to adopt

What delivers the PDF's claims:

| Claim | What makes it true |
|---|---|
| "Sub-second search across millions of messages" | Per-account FTS (Stalwart), per-tenant partitioned vector and tsvector, `halfvec` index in RAM, result limit and snippet cost bounded |
| "Sub-100 ms sync" | Local cache for reads; push signal then a small delta fetch. Server-side processing is not the long pole, the network RTT is |
| "Sub-500 ms inbox sync" | Same, with a defined measurement point |

Proposed SLOs (to be measured from M1; opinion, to be tuned with design partners):

| SLI | Target | Measured at |
|---|---|---|
| Open a thread from local cache | p95 < 100 ms | client RUM |
| JMAP delta sync round trip (changes + get) | p95 < 300 ms | gateway |
| Delivery to visible in UI | p95 < 2 s | synthetic probe |
| Keyword search | p95 < 800 ms | gateway |
| Memory (hybrid) retrieval | p95 < 1.5 s at 5M chunks/tenant | load test |
| Commitment proposed after delivery | p95 < 60 s (async, not in the delivery path) | pipeline lag metric |
| API availability | 99.9% monthly (M1 target 99.5%) | synthetic + gateway |
| Data durability | RPO ≤ 5 min (Postgres WAL/PITR); Stalwart RPO today is the backup interval (daily), so state that honestly | restore drill |
| Restore | RTO ≤ 4 h, drilled quarterly | restore test |
| Ledger correctness | 0 cross-tenant reads; evidence present for 100% of confirmed objects | CI + audit |

---

## 8. Risks

1. **SQLite mutex plus in-memory sessions**: a single gateway cannot be restarted without signing everyone out and cannot scale out. Highest-likelihood near-term failure.
2. **Stalwart single node plus pause-and-copy backups**: no HA and a loss window up to the backup interval. Weak for an email product's trust story.
3. **Stalwart licence boundary**: multi-tenancy and sharded storage are Enterprise features [V]. A dependency on those without a licence is a cost or architecture surprise.
4. **Extraction quality** (false positives destroy trust in a ledger) matters more than store choice. Budget evaluation sets and human-in-the-loop dismiss flows early.
5. **Prompt injection into the extraction pipeline**: inbound mail is attacker-controlled, and extracted "commitments" can be forged. Store evidence, never auto-act on extracted objects without policy, and run the guard step before the LLM.
6. **Overlay mode complexity**: Gmail 7-day watch expiry, one event/second/mailbox, Graph's 3 s ack and throttle states [V] all create silent-drop failure modes. Reconciliation polling is mandatory.
7. **Over-claiming**: "immutable", "0 ms", "exactly-once", "sovereign" without definitions create audit and sales risk.
8. **GDPR erasure** across Postgres, vectors, derived text, backups and the audit chain (hash chain vs deletion): design a crypto-shredding scheme (per-tenant data key) so payloads are erasable while the chain remains verifiable (the chain holds hashes and references).
9. **pgvector at the edge of its range**: recall under filters and index build memory. Mitigated by partitioning and the Qdrant trigger.
10. **Vendor benchmark noise**: all public pgvector vs Qdrant comparisons are vendor-authored; run your own.
11. **Team capacity**: five engineers for sync, extraction, a ledger, MCP, local-first and compliance. Every extra datastore costs roughly one person-month per year of operations [Est, opinion].

---

## 9. Founder questions

1. **Overlay or hosted first?** The code is hosted-first (Stalwart). The PDF's M1 is overlay on Gmail/Graph. Which is the first paid product? The sync design (§5.1) depends on it.
2. What is the **first design-partner profile** (seats, mail volume, history to backfill)? That sets embedding volume and the vector trigger.
3. Which **customers require BYOK, residency or SOC 2 *before* signing**? If none in the first 12 months, defer M4 items.
4. Is the **extraction model** hosted API in M1–M2 (assumed here), or must mail never leave your infrastructure from day one? That changes the SOC 2 scope and the GPU plan.
5. Will you buy **Stalwart Enterprise**, or stay on AGPL and build multi-tenancy in the gateway? (Licence counsel needed; AGPL network-use obligations also apply to Compact's own modifications.)
6. What **RPO/RTO** are you willing to promise for mail? Current backups are daily and crash-consistent.
7. Is "**commitment**" accountable data (customers will dispute it, so evidence and as-of queries matter) or a convenience feature? That decides how much bitemporal rigour the ledger gets.
8. Does the team have **Go experience** that justifies a second language? If yes, that is a separate decision from the blueprint's reasons.
9. What is the **target user count at 12 months**? It sizes every trigger above.

---

## 10. Issues list

```csv
Title,Description,Priority,Estimate,Labels,Milestone,DependsOn
Decision record: monolith-first data platform,"Write ADR-001 recording: Rust monolith, one PostgreSQL, object storage, Stalwart, outbox events; no NATS, Temporal, graph DB, ClickHouse, Go, gRPC or SPIFFE in M0-M2, with the scale-trigger table from 03_DATA_PLATFORM.md section 6. AC: ADR merged; triggers have numeric thresholds and owners; blueprint PDF and diagram v2.4 updated or annotated to match.",Urgent,2,"platform,architecture,docs","M0 Foundations & Decisions",
Decision: overlay vs hosted-first sync scope,"Founders choose whether M1 ships Gmail/Graph overlay, hosted Stalwart mail, or both, and record the sync architecture consequences. AC: written decision with the first paying customer profile; sync design issue re-scoped accordingly; PDF phase 1 text reconciled with code.",Urgent,1,"product,architecture","M0 Foundations & Decisions",
Introduce PostgreSQL alongside SQLite in the gateway,"Add Postgres 17/18 (sqlx or tokio-postgres plus pool), config via DATABASE_URL, a migration tool, and a Postgres container in dev and CI. AC: gateway boots with both stores; integration tests run against Postgres; SQLite behaviour unchanged; FLLARE_DB documented.",Urgent,3,"platform,data,backend","M0 Foundations & Decisions",Decision record: monolith-first data platform
Fix SQLite blocking and mutex contention,"The gateway holds one Mutex<Connection> across about 290 call sites with no spawn_blocking. Wrap DB access so it never blocks tokio workers (spawn_blocking or a dedicated DB thread) as an interim step. AC: load test shows request-path p95 unaffected by a concurrent heavy write; no new unbounded lock holds; clippy clean.",High,3,"platform,backend,performance","M0 Foundations & Decisions",
Move sessions and rate-limit state out of process memory,"Store sessions (opaque id hashed at rest), lockout counters and directory cache in Postgres or Valkey so a restart does not sign users out and two instances can run. AC: rolling deploy keeps sessions; two gateway instances behind a load balancer pass the e2e suite; lockout counts shared across instances.",High,5,"platform,security,backend","M0 Foundations & Decisions",Introduce PostgreSQL alongside SQLite in the gateway
Define Store traits and port audit_events to Postgres,"Introduce a store trait per bounded context in the gateway and port the audit table first. AC: audit writes go to Postgres via the trait; UPDATE and DELETE are rejected by grants and trigger; existing audit tests pass; dual-write comparison script shows zero diffs for 7 days.",High,5,"platform,data,backend","M0 Foundations & Decisions",Introduce PostgreSQL alongside SQLite in the gateway
Hash-chained tamper-evident audit ledger,"Implement per-tenant SHA-256 hash chain (seq, prev_hash, hash over canonical JSON), gap-free sequence, and an hourly or daily head anchor written to S3 with Object Lock (compliance mode); ship a verify CLI. AC: verify detects an edited or deleted row in a test; anchors written and readable; docs state tamper-evident and not immutable; threat model one-pager written.",High,5,"security,data,compliance","M1 Overlay Beta",Define Store traits and port audit_events to Postgres
Tenant isolation with RLS and a cross-tenant test harness,"Add tenant_id to every PK on new tables, FORCE ROW LEVEL SECURITY, a non-owner app role, SET LOCAL app.tenant_id per transaction, and a CI harness that runs every query as the wrong tenant. AC: CI fails on any cross-tenant read; PgBouncer transaction-mode compatibility verified; policy performance checked with EXPLAIN on the top 10 queries.",Urgent,5,"security,data,backend","M1 Overlay Beta",Introduce PostgreSQL alongside SQLite in the gateway
Transactional outbox and SKIP LOCKED worker framework,"Implement outbox table, claim/ack/retry with backoff and dead-letter, idempotency keys and metrics (lag, attempts), in-process worker pool. Evaluate pgmq as an alternative and record the choice. AC: kill -9 mid-job loses nothing and duplicates are absorbed by idempotency; lag metric exported; documented at-least-once contract.",High,5,"platform,backend,events","M1 Overlay Beta",Introduce PostgreSQL alongside SQLite in the gateway
Ingestion pipeline from Stalwart webhooks to outbox,"Extend the signed engine-event route (engine_events.rs) or JMAP push to enqueue message.ingested with message and thread ids only (no bodies in events). Add strip/dedupe/thread normalisation worker. AC: new mail produces one outbox event per message within 2 s p95; replay of the same event is idempotent; no message content in logs.",High,5,"platform,backend,ingestion","M2 Intelligence Layer",Transactional outbox and SKIP LOCKED worker framework
Gmail and Graph connector reliability layer,"Implement watch renewal (daily), Graph subscription renewal and lifecycle notifications, ack-then-enqueue within 3 s, per-mailbox sync cursors, and mandatory reconciliation polling (history.list, delta). AC: soak test with dropped notifications recovers within the reconcile interval; watch never lapses over 14 days in staging; Rust only, no Go service.",High,8,"integrations,backend,sync","M1 Overlay Beta",Transactional outbox and SKIP LOCKED worker framework
JMAP-shaped change log facade for overlay mailboxes,"Per-mailbox monotonic seq in Postgres exposing Email/Mailbox/Thread changes and state strings so the client uses one sync protocol for hosted and overlay mail. AC: client sync code path is identical for both modes; cannotCalculateChanges triggers a clean resync; contract tests in CONTRACT.md.",High,8,"sync,backend,client","M1 Overlay Beta",Decision: overlay vs hosted-first sync scope | Gmail and Graph connector reliability layer
Commitment ledger schema v1,"Create tables: parties, party_identity, threads_ref, commitment_events (recorded_at, effective_at, actor, kind, payload), commitments projection, evidence (message id, offsets, extractor_version, confidence), approval_requests; all with tenant_id and RLS. AC: migration applied; as-of queries (transaction and valid time) pass tests; uniqueness on (tenant, source_ref, extractor_version, span_hash); dismiss is an event not a delete.",Urgent,8,"data,backend,ledger","M2 Intelligence Layer",Tenant isolation with RLS and a cross-tenant test harness
Recursive CTE benchmark for dependency and counterparty queries,"Generate synthetic ledger data (5M commitments per large tenant) and benchmark dependency chains, counterparty roll-ups and overdue queries. AC: p95 below 200 ms for depth 5 chains; report states whether the graph-DB trigger is met; indexes documented.",Medium,2,"data,performance,ledger","M2 Intelligence Layer",Commitment ledger schema v1
Chunk store with pgvector halfvec and tsvector hybrid retrieval,"Create chunks table partitioned by tenant (list for large, hash for others), halfvec(1024) with 256-d prefix HNSW and full-dim rerank, tsvector GIN, RRF fusion query, iterative scans on, embedder_id versioning. AC: recall@10 >= 0.9 against exact search on a real-data sample; p95 < 1.5 s at 5M chunks per tenant; filtered queries never leak across tenants.",High,8,"data,search,ai","M2 Intelligence Layer",Tenant isolation with RLS and a cross-tenant test harness
Vector engine bake-off harness (pgvector vs Qdrant),"Build a reproducible benchmark on Compact-shaped data (tenant-filtered, 16M and 100M vectors), measuring recall, latency, RAM, build time and erasure path. AC: scripted run and report; thresholds for the Qdrant trigger agreed; result committed to docs.",Medium,3,"data,search,performance","M2 Intelligence Layer",Chunk store with pgvector halfvec and tsvector hybrid retrieval
Extraction worker with guard step and evaluation set,"Worker calls the extraction model behind an interface, runs a guard/sanitiser before the LLM, writes ledger events with evidence and confidence. Build a labelled evaluation set from design-partner mail (with consent). AC: precision and recall reported per object kind; false-positive dismiss flow feeds a preference table; injection test corpus passes; nothing auto-acts without policy.",High,8,"ai,backend,ledger","M2 Intelligence Layer",Ingestion pipeline from Stalwart webhooks to outbox | Commitment ledger schema v1
Approval state machine and policy evaluator in Rust,"Implement approval_requests lifecycle (pending, approved, rejected, expired, cancelled) with a due-time worker and a typed rule evaluator (new domain, spend threshold, legal-term change). AC: expiry and double-decision races covered by tests; every transition writes to the audit chain; no Temporal dependency; decision documented for revisiting.",High,5,"backend,security,agents","M3 Agent Gateway",Commitment ledger schema v1 | Hash-chained tamper-evident audit ledger
MCP server v1 on the monolith,"Expose query_org_memory, draft and propose_email_send tools via streamable HTTP with OAuth 2.1 client auth, per-tool scopes, rate limits and audit entries; sends require human approval. AC: Claude and one other MCP client complete a draft flow; every call audited; cross-tenant query attempts rejected in tests.",High,8,"agents,backend,security","M3 Agent Gateway",Approval state machine and policy evaluator in Rust | Chunk store with pgvector halfvec and tsvector hybrid retrieval
Client JMAP read cache in IndexedDB,"Add a typed IndexedDB layer (for example Dexie) caching mailboxes, email list rows, recent thread bodies, with per-type JMAP state strings, push-driven delta sync, resync on cannotCalculateChanges, virtualised list integration, persist() request, quota handling and cache eviction. AC: thread open p95 < 100 ms from cache in RUM; app works read-only offline; cache wipes on sign-out; Safari 7-day purge tested.",High,8,"client,sync,performance","M1 Overlay Beta",
Client mutation outbox and idempotent offline actions,"Queue flag, move, archive, snooze and send actions in IndexedDB with idempotency keys and optimistic UI, replayed with ifInState handling and visible queued/failed states. AC: airplane-mode test replays correctly; duplicate sends impossible; conflicts resolved with server order and surfaced to the user.",Medium,5,"client,sync","M1 Overlay Beta",Client JMAP read cache in IndexedDB
Collaborative drafts with Yjs on Tiptap,"Add Yjs-backed shared drafts (Tiptap collaboration), server-side update log in Postgres, WebSocket relay with per-draft ACL, and conversion to a JMAP draft on save. AC: two users co-edit with presence; permissions enforced per thread; draft survives reconnect; no CRDT used for message storage.",Medium,8,"client,collaboration,backend","M2 Intelligence Layer",Client mutation outbox and idempotent offline actions
Define and instrument SLOs and load tests,"Instrument the SLIs in 03_DATA_PLATFORM.md section 7 (client RUM, gateway histograms, pipeline lag), create dashboards and alerts, and add k6 or equivalent load tests for sync and search. AC: dashboards live; SLO doc published; load test in CI nightly; marketing claims map to measured numbers.",High,5,"reliability,observability,platform","M1 Overlay Beta",Introduce PostgreSQL alongside SQLite in the gateway
Postgres backup PITR and restore drills,"Managed or self-run Postgres with WAL archiving to S3, PITR, encrypted backups, and a scripted restore test; extend backup.sh to coordinate with the Stalwart snapshot. AC: RPO 5 min verified by drill; RTO measured and documented; restore test automated monthly; backup encryption keys documented.",High,3,"platform,reliability,security","M1 Overlay Beta",Introduce PostgreSQL alongside SQLite in the gateway
Stalwart HA and store migration plan,"Prototype Stalwart on a shared Postgres or FoundationDB data store with S3 blobs, test failover, export/import from RocksDB, and confirm which features need the Enterprise licence. AC: runbook and measured failover time; licence decision recorded; backup consistency story updated.",Medium,5,"platform,mail-engine,reliability","M4 Sovereign Fabric & Enterprise",Postgres backup PITR and restore drills
SOC 2 programme kickoff and observation window,"Select a compliance platform and auditor, define scope including model vendors as sub-processors, write core policies, enable access reviews, change management evidence and vendor inventory, and agree the Type II observation window. AC: auditor engaged; scope document signed; evidence collection live; target report date set against the observation window.",High,3,"compliance,security","M1 Overlay Beta",
Cloud KMS envelope encryption for secrets and blobs,"Replace env-held FLLARE_SECRET_KEY usage with KMS-wrapped data keys and a secrets manager; SSE-KMS on object storage; document what is and is not covered including derived data. AC: no plaintext master secret in env or image; key rotation tested; coverage matrix reviewed by security.",Medium,5,"security,platform","M2 Intelligence Layer",
Crypto-shredding and erasure design,"Design per-tenant and per-user data keys so erasure covers Postgres payloads, chunks, embeddings and backups while the audit chain stays verifiable (hashes and references only). AC: written design reviewed; prototype erases a test tenant end to end; backup retention policy aligned.",Medium,5,"security,data,compliance","M4 Sovereign Fabric & Enterprise",Cloud KMS envelope encryption for secrets and blobs | Hash-chained tamper-evident audit ledger
Per-tenant cell and BYOK offering design,"Design a deployable cell (Postgres, Stalwart, workers, KMS key) with Terraform, tenant routing, and a clear BYOK/HYOK scope statement for customers. AC: cell provisioned from code in under 2 hours in staging; isolation tests pass; customer-facing coverage matrix drafted.",Low,8,"platform,security,enterprise","M4 Sovereign Fabric & Enterprise",Cloud KMS envelope encryption for secrets and blobs | Stalwart HA and store migration plan
Review Stalwart multi-tenant isolation boundary,"Threat-model and test cross-workspace isolation for accounts, domains, JMAP proxy paths, shared mailboxes and master-user background jobs in the gateway and Stalwart. AC: written findings; tests for cross-domain access added; decision on Stalwart Enterprise multi-tenancy recorded.",High,3,"security,mail-engine","M1 Overlay Beta",
```
