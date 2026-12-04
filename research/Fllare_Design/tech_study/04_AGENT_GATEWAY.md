# 04 — Layer 4: Governed Agent Gateway, Provenance, Policy, Audit

Adversarial review of Layer 4 of `Compact.so — Technical Architecture & Solution Blueprint.pdf` and `compact-so-architecture-v2.4.svg`. Review date: 4 Dec 2026.

How to read this: **[F]** = fact checked against a primary source (URL inline). **[S]** = secondary source (press, law-firm or vendor blog). **[M]** = from my own knowledge, not re-fetched today; verify before relying on it. **[O]** = opinion or recommendation.

What I read: the whole blueprint PDF; the SVG text; in `compact-release`: `docs/security/assistant-threat-model.md`, `services/gateway/src/operator_api/approvals.rs` (head), the audit triggers in `services/gateway/src/db.rs`, and the file layout of `services/gateway/src`. I did **not** read the support-module code or its tests in full, so the "reuse" notes below rest on the threat-model document, not on the code.

---

## 1. Executive verdict

1. **The direction is right and the strongest sentence in the blueprint is already there:** "enforce hard programmatic policy checks in Rust so an agent can never bypass approval rules regardless of prompt content" (§6). Layer 4 should be built around that sentence and nothing else. Everything model-based (Compact-Guard-1B, "legal terms" detection) should be demoted to *signals that can only add oversight, never remove it*.
2. **Correction to a first impression: the external agent products are real.** "OpenAI dots", "Claude Duet" and "Meta Muse" all exist and launched in Sep–Oct 2026 (section 2). "Gemini Agents" is not a product name I can verify. The credibility risk is therefore not "made-up products"; it is (a) the diagram treats them as agents that "connect via MCP over SSE/DCR", which is out of date or unverified for each, (b) "OpenAI dots" mis-cases OpenAI's own brand ("dots"), and (c) two of the three are consumer or personal agents with different integration paths and, for Duet, no Enterprise availability yet.
3. **The protocol layer is a revision behind.** MCP's current revision is **2026-07-28**. It is stateless (no `initialize`, no `Mcp-Session-Id`), deprecates HTTP+SSE and Dynamic Client Registration, and makes Client ID Metadata Documents the preferred registration route. The diagram's "SSE/HTTP • OAuth 2.1 Dynamic Client Auth" describes the 2025 world. [F] https://modelcontextprotocol.io/specification/2026-07-28/changelog
4. **SPIFFE/SPIRE for external agents: drop.** It is for workloads you operate. Use OAuth clients, delegated user grants and org-owned agent service principals. Keep SPIFFE (if at all) for Compact's own service mesh in M4.
5. **OPA and Cedar both: drop OPA. Use Cedar**, embedded in the Rust gateway.
6. **Temporal for approvals: not needed for M3.** The existing four-eyes approval model generalises. Add Temporal only if a real multi-step orchestration need appears.
7. **"Neutralizing hidden jailbreaks": challenge.** Classifiers are bypassable by adaptive attackers (12 published defences broken at >90% attack success, USENIX Security 2026). Keep the *deterministic* sanitisation (hidden DOM, zero-width, tag characters); treat the classifier as telemetry. The real boundary is architecture: no send without a human on content the human actually saw, capability-scoped tokens, egress control.
8. **"Immutable ledger of every prompt": two problems.** (a) Compact cannot see the prompts of external agents (MCP shows tool calls, not the model's prompt). (b) Storing prompts and drafts in an immutable store collides with GDPR erasure. Fix: a *tamper-evident hash-chained ledger of metadata and content hashes*, with content in a separate encrypted evidence store that is erased by crypto-shredding.
9. **Provenance headers: no standard exists.** The IETF has an HTTP AI-disclosure draft and one October 2026 email draft about AI-*processing* preferences, neither of which marks AI-*authored* mail. C2PA is a media standard. Build a small namespaced header covered by DKIM, a visible human-readable disclosure line (the part that survives forwarding and the part law actually cares about), and signed receipts. State honestly that header-based provenance does not survive forwarding.
10. **Biggest structural insight:** an MCP server only sees what the client sends it. For *external* agents Compact cannot know what is in the model's context, so it cannot do real taint tracking. The control must sit on the **outcome** (recipients, content, attachments, amounts) and on a **human approval bound to the exact bytes**. Real taint tracking and CaMeL-style control-flow separation are possible only for **Compact-hosted** agents.

---

## 2. External agent names: verification

| Name in blueprint/diagram | Exists? | What it is (source) | Integration path today | Fit for Compact |
|---|---|---|---|---|
| "OpenAI dots" | **Yes** (brand is lowercase "dots", inside ChatGPT) | Always-on agents with their own cloud computer; rollout began 29 Sep 2026 to Pro and Business Premium, Enterprise beta; since expanded to all Business seats and default-on in Enterprise workspaces with an admin opt-out (Nov 2026) [F] https://openai.com/index/introducing-dots/ , https://openai.com/index/bringing-dots-to-more-people-in-chatgpt/ , https://help.openai.com/en/articles/20001530-getting-started-with-your-dot | The launch page says dots "connect to over 4,000 apps" through OpenAI's **plugin ecosystem** and does not mention MCP. ChatGPT **apps** are built with the Apps SDK, which is built on MCP [F] https://openai.com/index/introducing-apps-in-chatgpt/ . Admins can publish custom MCP connectors [S, OpenAI help centre via search snippet] | Strong. Dots have built-in approval rules ("Custom Rules can allow, require approval for, or block specific actions") and enterprise dots get "their own identity, credentials" [F, launch page]. Compact should ship a ChatGPT app/connector and expect dots to reach it through that path. Verify exactly how dots invoke an app's MCP tools before promising it. |
| "Claude Duet" | **Yes** | Anthropic research preview, opened 21 Oct 2026: proactive agent that "takes action in the apps you've connected". Waitlist; Pro/Max/Ultra in US, India, Indonesia, Brazil, Japan; **not on Enterprise yet** [F] https://claude.com/resources/articles/claude-duet , https://support.claude.com/en/articles/17631495-get-started-with-claude-duet | Uses the Claude connector marketplace (Gmail, Slack, HubSpot…). The support page does not say whether custom remote MCP servers work in Duet [F, gap]. Claude (chat, Code, API) does support remote MCP servers / connectors [F] https://claude.com/resources/articles/bringing-mcp-2026-07-28-to-claude | Duet "is designed to ask before it sends a message, makes a payment, signs a document, or deletes anything" [F]. Good: it is a human-in-the-loop client. But do not market "Duet support" until Compact is in the connector directory and Duet can use it. Target "Claude connectors" generally. |
| "Meta Muse" | **Yes** (consumer launch 8 Sep 2026) | Personal agent with its own cloud computer; connects to email, calendar, payments; asks approval before sending email or purchases; announced its **own email address** users can add to threads [S] https://techcrunch.com/2026/09/08/meta-debuts-its-muse-ai-agent-will-consumers-trust-it/ , https://engadget.com/2253133/meta-reveals-its-ai-agent-that-can-shop-send-emails-and-plan-trips-on-your-behalf/ | Meta has a Connector Platform with developer submission and review; Meta help page "How Muse works with Connectors" [F, page exists] https://www.meta.com/help/superintelligence/1687253048996149/ . Whether remote MCP works in the consumer app is **disputed** across vendor blogs [S]; MCP is best supported via "Muse Code" [S] | Weak for a B2B product at launch (consumer focus, US). More important as a **threat and traffic source**: Muse (and dots) may email *your customers' employees* from agent-owned addresses, and your inbound pipeline must treat agent-authored external mail as untrusted. |
| "Gemini Agents" | **Cannot verify as a product name** | Google has "Gemini Enterprise" and an "Agent Platform"; Google publishes managed remote MCP servers for its own services (announced 10 Dec 2025) and Gemini Enterprise can use custom MCP server connectors, with an org-policy that blocks custom MCP by default [S] https://cloud.google.com/blog/products/ai-machine-learning/announcing-official-mcp-support-for-google-services , https://codelabs.developers.google.com/google-workspace-ge | Custom MCP connector in Gemini Enterprise (admin-gated) | Name it "Gemini Enterprise (custom MCP connector)" if that is what is meant. Remove "Gemini Agents". |

Real agent ecosystems that matter today, in rough priority for a business-mail MCP server **[O]**:

1. **Claude** (chat connectors, Claude Code, API MCP connector; Duet later) — https://claude.com/resources/articles/bringing-mcp-2026-07-28-to-claude
2. **ChatGPT apps / Apps SDK / dots / Agents SDK** — https://openai.com/index/introducing-apps-in-chatgpt/
3. **Microsoft Copilot Studio and Agent 365.** Copilot Studio agents get Entra Agent IDs ("service principals with an Agent subtype"); notably MCP servers added to an agent do **not** add API permissions to that Entra Agent ID, so per-call identity at your server is the OAuth token, not the agent's directory identity [S] https://learn.microsoft.com/microsoft-copilot-studio/admin-use-entra-agent-identities , https://learn.microsoft.com/microsoft-agent-365/builder/identity . OpenAI says it is working with Microsoft to govern dots via Agent 365 [F, dots page].
4. **Gemini Enterprise custom MCP connectors; Gemini CLI.**
5. **Developer clients speaking MCP** (IDEs, CLIs, agent frameworks) and **Zapier MCP**, which Meta uses as a built-in Muse connector [S].
6. **Compact-hosted and customer-built agents** (the "internal custom agents") using the same MCP surface with service-principal credentials.

Recommendation: replace the diagram box with "MCP clients: Claude · ChatGPT apps · Gemini Enterprise · Copilot Studio · custom agents", and keep a **client support matrix** (client, transport/revision, registration method, tested date) in the repo instead of marketing names.

---

## 3. Claim-by-claim table

| # | Claim (blueprint / diagram) | Verdict | Evidence | Recommendation |
|---|---|---|---|---|
| 1 | External agents "OpenAI dots, Claude Duet, Meta Muse, Gemini Agents" connect | **MODIFY** | Section 2 | Fix names, drop "Gemini Agents", add support matrix; don't promise Duet/Muse/dots paths until tested. |
| 2 | "MCP Client Connectors (SSE/HTTP)" | **MODIFY** | HTTP+SSE "Deprecated … New implementations SHOULD NOT adopt it" https://modelcontextprotocol.io/specification/draft/basic/transports/streamable-http | Streamable HTTP only; ship a thin legacy shim only if a target client still needs it (and test it). |
| 3 | "OAuth 2.1 Dynamic Client Auth" | **MODIFY** | DCR "deprecated as of protocol version 2026-07-28 … New implementations should use Client ID Metadata Documents" https://modelcontextprotocol.io/specification/2026-07-28/basic/authorization/client-registration | CIMD + pre-registration. DCR only as an org-admin-enabled compatibility flag, because it is also the enabler of the confused-deputy attack in the MCP security guide. Check per client which still require DCR. |
| 4 | Official MCP server, enterprise-grade | **KEEP** | MCP is the correct interop surface; ChatGPT apps, Claude, Gemini Enterprise and Copilot Studio all consume it (section 2) | Build to the 2026-07-28 revision, accept 2025-11-25 clients (the SDK handles both eras). |
| 5 | Agents "must authenticate through Compact to read context or dispatch external mail" | **KEEP** | MCP authorization is OAuth-based: server is an OAuth 2.1 resource server, **MUST** implement RFC 9728 [F] https://modelcontextprotocol.io/specification/2026-07-28/basic/authorization | Section 5. |
| 6 | SPIFFE/SPIRE workload mTLS identities for external agents | **CHALLENGE → DROP for external** | SPIFFE "securely identifying software systems" via SVIDs for workloads, with trust-domain federation [F] https://spiffe.io/docs/latest/spiffe-about/overview/ | Third-party agents will not run your SPIRE and ChatGPT/Claude do not present SVIDs. Use OAuth. Optional internal-only use in M4. |
| 7 | "Ed25519 message provenance signing" | **MODIFY** | DKIM supports Ed25519 (RFC 8463) [M] https://www.rfc-editor.org/rfc/rfc8463 ; a custom Ed25519 signature no recipient can verify has no interoperable value | Sign provenance via DKIM `h=` coverage of the provenance header (dual-sign RSA + Ed25519 for verifier compatibility) and Ed25519-signed *receipts* in the ledger (section 7). |
| 8 | Agent mailboxes with "BIMI cryptographic signing" | **CHALLENGE** | BIMI is a logo-display mechanism keyed to DMARC enforcement and a certificate; it does not sign mail [M] https://bimigroup.org | Remove "BIMI cryptographic signing". BIMI is per brand domain, not per agent mailbox, and does not distinguish agents from humans. |
| 9 | SPF/DKIM/DMARC for agent mailboxes | **KEEP** | Required for deliverability; Gmail/Yahoo bulk-sender rules [M] | Delegate a subdomain (e.g. `agents.company.com`) so agent reputation cannot damage the human domain's DMARC reputation (matches the diagram's `@agents.company.com`). |
| 10 | "Directory presence" for agents | **KEEP** | Gateway has `directory.rs` and `scim.rs` | Agents appear in the directory with `kind=agent`, owner and sponsor. SCIM has no agent resource type; use a custom schema extension [O]. |
| 11 | "Standardized metadata headers … distinguishing human-authored, human-approved, and autonomously generated" | **MODIFY** | No standard exists (section 6). `Auto-Submitted` (RFC 3834) is the only standard "machine-generated" header [M] https://www.rfc-editor.org/rfc/rfc3834 | Namespaced header + visible disclosure line + receipts; say "not a standard" in the doc. |
| 12 | (absent) Legal transparency | **ADD** | EU AI Act Art. 50 applies from 2 Aug 2026 [F, text] https://artificialintelligenceact.eu/article/50/ ; California SB 1001 | Section 6; get a legal memo (issue list). |
| 13 | "Deterministic Policy & Approval Engine" | **KEEP, MODIFY scope** | Matches the strongest claim in §6 | Deterministic only on gateway-computed facts (section 7). |
| 14 | "OPA / Cedar" both (diagram) | **DROP one → Cedar** | Cedar: Rust, Lean-modelled and proved properties [F] https://arxiv.org/pdf/2403.04651 ; AWS reports ~42–60x faster than Rego [S, vendor] https://aws.amazon.com/blogs/security/migrating-from-open-policy-agent-to-amazon-verified-permissions | Two policy languages = two attack surfaces and two skill sets for a ~6-engineer team. |
| 15 | HITL "whenever an agent … modifies legal terms" | **CHALLENGE** | If a model detects "legal terms" it is not deterministic; a miss silently removes oversight | Split: deterministic structural triggers + model flags that only escalate (section 7). |
| 16 | HITL on "spend above a threshold" | **MODIFY** | Amounts in free text are only extractable by model or regex | Require a *declared* structured `commitment` field; scan the body deterministically and escalate on mismatch. |
| 17 | Temporal.io for durable approval workflows | **MODIFY → defer** | Existing `approvals.rs` already implements request/approve/reject/expire/re-check/audit with a 24 h TTL | Extend it (section 7). Temporal adds a cluster to run for a state machine with one timer. |
| 18 | Firewall "neutralizing hidden jailbreaks … before any connected LLM or agent processes the body" | **CHALLENGE** | Adaptive attacks bypassed 12 published defences at >90% ASR [F] https://arxiv.org/abs/2510.09023 (USENIX Security 2026) | Rename "Inbound Content Hardening". Not a security boundary. |
| 19 | "Strip active scripts and hidden DOM elements", zero-width exploits | **KEEP** | Deterministic, cheap, removes known hiding channels | Add bidi controls, Unicode tag block, CSS-hidden text, remote images, HTML comments (section 8). |
| 20 | Compact-Guard-1B "<15ms inline in MTA pipeline" | **MODIFY** | An inline classifier that can reject mail creates false-positive mail loss; in overlay mode (Gmail/Graph) there is no MTA pipeline to sit in | Run asynchronously at ingestion/context assembly; its output is a risk label, never a delivery decision. |
| 21 | "Hard programmatic policy checks in Rust so an agent can never bypass approval" | **KEEP (flagship)** | Same principle as the assistant threat model: "the model is not a security boundary" | Make it testable: obedient-model contract tests (section 8). |
| 22 | "Immutable Compliance & Audit Ledger … every prompt, retrieval, draft, approval, transmission" | **MODIFY** | Current release uses DB triggers (`audit_no_update`, `audit_no_delete`) on `audit_events`/`platform_audit`; no hash chain; a DB admin can drop a trigger | "Tamper-evident", not "immutable". Hash chain + signed checkpoints + external anchor. |
| 23 | Ledger records "every prompt" | **CHALLENGE** | MCP server receives tool calls, not the client model's prompts | Log every tool call, retrieval, draft revision, approval, transmission. Prompts only for Compact-run inference, as hash + encrypted evidence. |
| 24 | Audit logs in Postgres + ClickHouse | **MODIFY** | ClickHouse is not tamper-evident | Source of truth = hash-chained append-only table; ClickHouse only as a query replica. |
| 25 | Roadmap: MCP v1 (read/draft) in Phase 1, firewall and policy gates in Phase 2 | **MODIFY** | Propose/approve needs policy + audit chain before it ships | Sequence in section 9: audit chain and sanitizer ship *with* read-only MCP, policy engine ships *with* propose-send. |
| 26 | MCP "official SDK" | **KEEP** | | Ship a thin client SDK plus a conformance test client, not a custom protocol. |

---

## 4. MCP server design

### 4.1 Protocol facts that drive the design (revision 2026-07-28 unless noted)

- **Transport:** stdio and **Streamable HTTP** only. One MCP endpoint, every message a POST, reply is JSON or a request-scoped SSE stream. Servers **MUST** validate `Origin` (403 if invalid). HTTP+SSE is Deprecated. [F] https://modelcontextprotocol.io/specification/draft/basic/transports/streamable-http
- **Stateless:** no `initialize`, no `Mcp-Session-Id`, no GET stream; each request carries version/capabilities in `_meta`; `server/discover` is mandatory; `Mcp-Method` and `Mcp-Name` headers required and must match the body (`HeaderMismatch`, -32020). A server serving 2025-11-25 clients must also still handle sessions and ignore them from newer clients. [F] https://modelcontextprotocol.io/specification/2026-07-28/changelog
- **Server-to-client interaction** (elicitation, sampling, roots) is now **Multi Round-Trip Requests**: the server returns `resultType: "input_required"`, the client retries with `inputResponses`. [F, changelog]
- **Long-running work** is an **extension** (`io.modelcontextprotocol/tasks`), no longer core. [F, changelog]
- **Authorization** (optional in the spec, mandatory for us): server = OAuth 2.1 resource server; **MUST** implement RFC 9728 Protected Resource Metadata; clients **MUST** send RFC 8707 `resource` in both authorization and token requests; server **MUST** validate token audience and **MUST NOT** accept or transit any other token; 401 with `WWW-Authenticate` `resource_metadata` and `scope`; 403 `insufficient_scope` for step-up; clients validate `iss` per RFC 9207. [F] https://modelcontextprotocol.io/specification/2026-07-28/basic/authorization
- **Client registration priority:** pre-registered → **Client ID Metadata Documents** (HTTPS URL as `client_id`, document must contain `client_id`, `client_name`, `redirect_uris`) → DCR (deprecated, ≥12-month window) → manual. [F] https://modelcontextprotocol.io/specification/2026-07-28/basic/authorization/client-registration
- **Tool annotations:** clients "**MUST** consider tool annotations to be untrusted unless they come from trusted servers". Use them as UX hints only; never as enforcement. Servers **MUST** validate inputs, access-control, rate-limit and sanitise outputs. The "human in the loop" language is a client **SHOULD**; the server cannot rely on it. [F] https://modelcontextprotocol.io/specification/2026-07-28/server/tools
- **Elicitation:** form mode must not request secrets; URL mode is for sensitive/out-of-band interactions and the server **MUST** verify the person who opens the URL is the person who started the request (phishing guard). [F] https://modelcontextprotocol.io/specification/2026-07-28/client/elicitation
- **Security best practices:** confused deputy (static client ID + DCR + consent cookie) needs per-client consent *before* any third-party flow, exact `redirect_uri` match, `__Host-` consent cookies, CSRF, `frame-ancestors`; token passthrough is forbidden; the session-hijacking section is replaced by **state-handle hijacking** (handles are names, not capabilities: bind to the verified user, random, expiring); SSRF controls for any URL the server fetches (CIMD fetch!); scope minimisation (no wildcard scopes, no full catalogue in `scopes_supported`). [F] https://modelcontextprotocol.io/specification/draft/basic/security_best_practices

### 4.2 Compact as authorization server (a new component)

The gateway today is an OIDC *relying party* (SSO) with cookie sessions, CSRF and TOTP. MCP needs it to also be an **OAuth 2.1 authorization server** (or to front one). Do not outsource consent: the consent page is a security-critical, Compact-branded, cookie-session page, which the existing stack already knows how to do.

- Endpoints: `/.well-known/oauth-protected-resource` (RFC 9728), `/.well-known/oauth-authorization-server` (RFC 8414) with `client_id_metadata_document_supported: true`, `authorization_response_iss_parameter_supported: true`, authorize/token/revoke. PKCE (S256) mandatory. No implicit, no password grant.
- **Client trust policy (CIMD):** default-deny. Org admins approve client IDs (e.g. `https://claude.ai/...`, `https://chatgpt.com/...` metadata URLs, once verified) per org; Compact ships a vetted default list for the big clients. CIMD fetcher runs through an egress proxy that blocks private/link-local ranges, pins DNS, disables redirects (SSRF section of the MCP guide).
- **Consent screen** (server-owned, never skipped by a cookie): client name and domain, full redirect URI host, **which organisation** (user picks one org; token is bound to it), scopes in plain language ("Read mail", "Create drafts", "Propose sends — you approve each one"), the fact that sending always needs approval, and a "Revoke" link. Show a warning for `localhost` redirect URIs (localhost impersonation risk in the MCP guide). Anti-clickjacking headers, CSRF token, `state` handling per the guide.
- **Tokens:** access tokens ≤10 min, audience = canonical resource URI, claims: `sub` (user), `org`, `client_id`, `scope`, `act`/delegation marker for agent-on-behalf-of. Rotating refresh tokens bound to client. Optional DPoP (RFC 9449 [M]) for confidential clients. Revocation on user offboarding via the existing SCIM deactivate path.
- **No passthrough, ever:** in overlay mode Compact calls Gmail/Graph with *its own* stored per-user grants. The MCP client's token is never forwarded, and Google/Microsoft tokens never go to the client.
- **Resource URI:** single canonical `https://mcp.compact.so/mcp`, with the org taken from the token (enterprise tenants on custom domains can get their own resource URI and PRM later).

### 4.3 Tool surface (v1 → v3)

All tools: strict `inputSchema` with `additionalProperties: false`; **no tool argument ever carries a tenant ID, user ID or mailbox ID** (identity comes only from the token — the same rule as the support assistant: "Tool arguments never carry ids"); object IDs are opaque, random, org-bound handles verified against the token on every call (state-handle hijacking rule); every result has `outputSchema` and size caps; deterministic ordering.

| Tool | Phase | Scope | Annotations (hints only) | Behaviour and guardrails |
|---|---|---|---|---|
| `search_threads` | M1 | `mail.read` | `readOnlyHint: true`, `openWorldHint: false` | Returns subject, participants, dates, snippet ≤200 chars; filters by label, time, sender; pagination; cap 25. Per-user mailbox ACL honoured (shared/delegated mailboxes only if the user has access). |
| `get_thread` | M1 | `mail.read` | read-only | Returns normalised **text** only (no HTML), each message in an envelope `{origin: "external_untrusted" \| "internal", from_authenticated: bool, sanitizer_flags: [...]}`; attachments as metadata only unless `mail.read.attachments`. |
| `query_org_memory` | M2 | `memory.read` | read-only | Returns **structured** objects (commitments, decisions, owners, due dates) with `provenance` (source message IDs, `claimed_by: internal \| external`, extractor version, confidence) instead of raw prose wherever possible. Prefer structured fields to free-text summaries because free text is an injection carrier. |
| `list_commitments` | M2 | `memory.read` | read-only | Filter by owner/status/overdue. |
| `get_my_capabilities` | M1 | any | read-only | Returns granted scopes, quotas remaining, policy summary ("sends need approval; new domains blocked"). Helps the model behave; changes nothing about enforcement. |
| `create_draft` | M3 | `drafts.write` | `readOnlyHint: false`, `destructiveHint: false`, `idempotentHint: false` | Creates a draft in the **requesting user's** Drafts, flagged `origin=agent`. Cannot send. Body is stored as text; remote images/links are retained but flagged. |
| `propose_email_send` | M3 | `send.propose` | `destructiveHint: false`, `openWorldHint: true` | Takes a draft handle (not free text), optional structured `commitment` (`{kind, amount, currency, counterparty}`). Creates an **Approval Request** and returns `{approval_id, status: "pending", policy_decision, risk_flags}`. **There is no tool in the MCP surface that sends.** |
| `get_approval_status` | M3 | `send.propose` | read-only | Poll by `approval_id` (bound to the requesting principal). Later: the tasks extension. |
| `propose_decision` (replaces `log_decision`) | M2 | `decisions.propose` | write, non-destructive | Writes a **proposed** decision (quarantined, `origin=agent`, not shown as resolved) that a human confirms in Compact. Reason: org memory is a poisoning target; an injected email must not be able to write "Decision: pay vendor X" into the system of record. |
| `propose_commitment_update` | M3 | `commitments.propose` | write | Same quarantine model. |
| (service principals only) `send_approved` | M3 late | `send.execute` | `destructiveHint: true`, `openWorldHint: true` | Exists only for policy-gated autonomy (section 7.5). Takes an `approval_id`/`policy_grant_id`; the gateway re-evaluates policy and checks the content hash at execution. Never granted to delegated user tokens in v1. |

Not exposed: delete, export-all, forward-to-external, rule/filter creation, contact bulk export, anything admin. These are the prime exfiltration and persistence paths.

**How approval reaches the human (do not use MCP elicitation as the approval):** the MCP spec makes client-side confirmation a **SHOULD** and the client's UI is not under Compact's control; a hijacked model can also satisfy a form elicitation. The approval is a **Compact-side act**: the person opens the Compact app (cookie session + CSRF; TOTP step-up for high-risk), sees the final rendered message, recipients with domain classification, diff against the draft, any hidden/stripped content, and clicks Approve. MCP's *URL-mode elicitation* may be used to **deep-link** the person to that page, with the server verifying the person opening the link is the requester (the phishing rule in the elicitation spec). The agent token has no scope that can call approve.

### 4.4 Limits, audit, errors

- **Rate limits** at four levels, reusing `ratelimit.rs` patterns from the assistant: per (org, user, client, tool) token buckets; per-org daily budgets for reads (rows and bytes returned) and proposals; per-client global cap; kill switches at org, client and global level (the assistant already has `FLLARE_ASSISTANT_ENABLED`-style switches). Read-volume anomaly detection matters because "read then exfiltrate through the model's own channel" leaves no send event.
- **Audit per call:** `{ts, org, user, client_id, agent_principal, tool, args_hash, result_hash, result_count, policy_decision_id, scopes_used, request_id, trace_id}` into the chain (section 7). MCP's OpenTelemetry `_meta` keys (`traceparent`) can carry correlation IDs. [F, changelog]
- **Errors:** insufficient scope → 403 `insufficient_scope` with the single scope needed (progressive scopes; the MCP guide says don't publish a wildcard). Policy denial → tool result `isError: true` with a stable machine-readable reason, never leaking other tenants' rules.
- **Caching:** `tools/list` results may vary by granted scopes; mark `cacheScope: "private"`. [F, changelog]

### 4.5 Reuse from the existing gateway

| Existing asset | Reuse in Layer 4 |
|---|---|
| Cookie sessions, CSRF, TOTP, `session.rs`, `security.rs` | Consent and approval pages; step-up for high-risk approvals |
| `oidc.rs`/`sso.rs`/`scim.rs` | User identity for consent; offboarding revokes tokens and agent grants |
| `ratelimit.rs`, kill switch pattern | MCP limits and kill switches |
| `operator_api/approvals.rs` (request, other person approves, 24 h TTL, re-check on approval, audited) | Agent approvals (section 7.4) |
| Assistant: strict tool schemas, no ids in arguments, tools offered per caller, refusals audited as `denied`, output guard (links/emails/ids/secrets), single-use hashed confirmation tokens, adversarial test model | Direct lift for MCP tool design and for the draft/approval output guard |
| `audit.rs` + append-only triggers | Base of the tamper-evident chain |

Flag: the release uses SQLite (`rusqlite`); the blueprint says Postgres 17. A multi-tenant ledger and OAuth token store should move to Postgres before M3 (issue list).

---

## 5. Identity and policy model

### 5.1 Identity: what fits third-party agents

SPIFFE gives short-lived X.509/JWT SVIDs to workloads inside a trust domain you (or a federation partner) run. External agents are other companies' multi-tenant SaaS systems; they will not enrol in your SPIRE, and an mTLS identity of "the ChatGPT backend" would say nothing about *which customer's user* is acting. The identity that matters is **the delegation chain**, which is OAuth's job.

Three principal types:

| Principal | Credential | Represents | Typical clients |
|---|---|---|---|
| **Human user** | SSO/cookie session + TOTP | A person | Compact app |
| **Delegated agent session** `(user, client_id, grant)` | OAuth auth-code + PKCE token for that org, scopes consented by the user and capped by org policy | "Claude/ChatGPT/dots acting for Alice in Org X" | Claude, ChatGPT apps, Gemini Enterprise, Copilot Studio |
| **Agent service principal** `agent:procurement` | OAuth client credentials with `private_key_jwt` (or workload-identity federation: an OIDC token from the customer's cloud/CI exchanged via RFC 7523/8693 [M]) | An org-owned autonomous agent with its own mailbox, owner, quotas | Customer-built agents; Compact-hosted agents |

A service principal is a **directory object**: `kind=agent`, accountable human **owner** and a **sponsor** (an admin), policy bundle, quotas, expiry date (forced re-attestation every 90 days), status, mailbox(es), allowed tools. This mirrors where the industry is going: Microsoft's Entra Agent IDs are service principals with an Agent subtype [S] https://learn.microsoft.com/microsoft-copilot-studio/admin-use-entra-agent-identities , and OpenAI describes enterprise dots with "their own identity, credentials, and system access" [F].

Rules:
- A delegated agent session can never exceed the user's own permissions *and* the org's agent policy (intersection, not union).
- An agent service principal can never approve anything, never change policy, never read another agent's mailbox, and its owner cannot be itself.
- Every audit event carries **both** `actor` (human or agent principal) and `on_behalf_of` (human) plus `client_id`.
- Agent mailboxes: submission **only through the gateway** (no SMTP AUTH credentials exist for them; IMAP/POP disabled; JMAP/SMTP submission is an internal call from the gateway to the mail engine via the `MailEngine` adapter, per the engine-independence rule). This is the control that makes "policy can't be bypassed" true at the transport level, and it is what the blueprint's Phase 3 must preserve.
- Directory visibility: agents appear in the GAL with an "AI agent" badge, owner and sponsor, so humans and other systems can tell.

### 5.2 Policy engine: Cedar, not OPA

| Criterion | Cedar | OPA/Rego | Verdict |
|---|---|---|---|
| Embedding in a Rust gateway | Native Rust crate, in-process, no sidecar | Go; WASM or sidecar | Cedar |
| Safety properties | Default deny; `forbid` overrides `permit`; non-Turing-complete; **formally modelled in Lean with proofs of design properties**; decidable analysis (is policy A stricter than B?) [F] https://arxiv.org/pdf/2403.04651 | Rego is Datalog-like, general-purpose; no decidable general policy-inclusion check [S] https://nvidia.github.io/OpenShell-Research/dev-notes/posts/2026-11-09-cedar-policy-language.md | Cedar |
| Fit to the question asked | Principal/action/resource/context authorisation ("may agent A send this draft to this recipient?") | Great for infra/admission control (K8s, CI) | Cedar |
| Maturity/ecosystem | Younger; AWS-led; fewer tools | OPA is a long-standing CNCF project; huge ecosystem [S] https://styra.com/?p=44737 | OPA |
| Performance | AWS reports 42–60x faster [S, vendor claim] | Slower, but irrelevant at tens of decisions/s | Tie in practice |

Decision **[O]**: Cedar only. Its weakness (no aggregation/arithmetic over history) is handled by computing facts in Rust and passing them in `context`. Keep OPA out unless a customer demands it for *their own* infra policies, which are not Compact's problem.

Cedar entity model sketch:
- `Principal`: `Agent::"procurement"` or `AgentSession::"u123/claude"`, attributes `{org, owner, tier, trust_level}`.
- `Action`: `propose_send`, `send`, `read_thread`, `create_draft`, `write_decision`.
- `Resource`: `Draft::"d_…"` with `{thread_origin, has_attachment, recipients_count}`; `Mailbox`.
- `Context` (computed by the gateway, never by a model): `recipient_domains[]`, `new_domain_for_org`, `new_domain_for_agent`, `recipient_domain_class` (`internal|partner|known|new|freemail|disposable`), `external_recipients`, `declared_commitment_amount`, `scanned_amounts_max`, `amount_mismatch`, `contains_secret_pattern`, `has_attachment`, `attachment_types`, `links_off_allowlist`, `sends_last_hour`, `daily_spend_declared`, `thread_has_untrusted_external_content`, `agent_is_autonomous_tier`, `hour_of_day`.

Illustrative policy (Cedar-style):

```
forbid (principal, action == Action::"send", resource)
  when { context.contains_secret_pattern || context.links_off_allowlist };

permit (principal, action == Action::"propose_send", resource)
  when { principal.org == resource.org };

// autonomy only for the narrow case; everything else needs a human approval
permit (principal in Tier::"autonomous", action == Action::"send", resource)
  when { context.recipient_domain_class == "partner"
         && !context.new_domain_for_agent
         && context.external_recipients <= 3
         && !context.has_attachment
         && context.declared_commitment_amount == 0
         && !context.amount_mismatch
         && resource.template_id != null };   // template-constrained
```

The engine returns `Allow` / `RequireApproval(tier)` / `Deny`. Cedar answers allow/deny; the "requires approval" mapping is a second, tiny Rust table `(action, reason) -> approval tier`. Policies are versioned, signed, shipped from the admin app with a two-person approval to change (reusing four-eyes), and each decision records `policy_set_hash`.

### 5.3 Deterministic rules vs model-assisted flags

The rule that resolves the "modifies legal terms" problem: **a model may only add oversight, never remove it**. Monotonic escalation.

| Tier | Source | Examples | Effect |
|---|---|---|---|
| A. Hard deterministic | Gateway code and Cedar on computed facts | Recipient domain class and first-contact; recipient count; attachment presence/type; off-allowlist links; secret/PII patterns; **declared vs scanned amount mismatch**; quota/rate; kill switch; time window; agent owner expired | Deny or require approval; cannot be overridden by model output |
| B. Deterministic structural proxies for "legal" | Lexical/structural, tuned for recall | Thread has docx/pdf attachment; attachment filename matches `*contract*`, `*MSA*`, `*NDA*`, `*SOW*`; body contains terms such as indemnif*, liabilit*, governing law, terminat*, warrant*, exclusiv*, "binding", "auto-renew"; thread labelled `legal`/`contract` by a human; agent not in the `legal-capable` capability set | Require approval (tier = legal reviewer) |
| C. Model-assisted flags | Compact-Extract / frontier model | "Draft changes a previously agreed price/term", "contradicts commitment X in another thread", "tone/phishing-like", injection suspicion score | **Add** a required approval or a banner; **never** waive a Tier A/B requirement |
| D. Human | Approver | Final decision | Always for send in M3 |

"Spend above a threshold": the agent must pass `commitment.amount`; the gateway also scans the body for currency and number-with-unit tokens (`$ € £ USD EUR`, "per month", etc.) and takes the max. If scanned > declared, or a token is ambiguous, escalate. This turns a model judgement into a deterministic mismatch rule. Caveat: it is not complete (an amount can be spelled out in words or obfuscated); that is why the approver sees the body and why autonomy is restricted to **zero-amount, template-bound** messages (section 9, phase M3c).

### 5.4 Approval workflow: extend four-eyes, skip Temporal (for now)

`approvals.rs` today: a requester with a permission files a request with a reason, a *different* holder of the permission approves within 24 h, the gateway re-checks everything and executes, the requester can cancel, every step is audited. The agent case is the same state machine with these changes:

1. Generalise `KINDS` into data: `agent.send`, `agent.send_legal`, `agent.policy_change`, `agent.autonomy_grant`.
2. **Bind the approval to a content hash** (`sha256` of canonical recipients + subject + body + attachment hashes). Any edit after approval invalidates it; any edit during review restarts it. Without this, a TOCTOU swap (agent edits draft after approval) defeats everything.
3. **Requester ≠ approver** applies where the policy says four-eyes (legal tier, spend tier, autonomy grants). For ordinary delegated-agent sends, the *user themself* is the human in the loop (self-approval is the point). For agent service principals, the approver is the owner or a sponsor, never the agent.
4. **Re-evaluate policy at execution time** (the existing "checks everything again" step), and re-check recipient-domain facts, kill switch and quotas.
5. Single-use execution: approval → exactly-once send with an idempotency key into the `MailEngine` adapter; record the engine's message ID in the ledger.
6. TTL 24 h default (4 h for autonomous-adjacent), expiry sweep reuses the existing hourly-job pattern.
7. Notification: in-app + email/push to the approver **without** one-click approve links (phishable); the assistant's single-use hashed token pattern can protect a deep link that only *opens* the review page.
8. Approver UI is itself an injection target: render text only, no remote content, defanged links, show hidden/stripped content as a diff, highlight recipient domain and class.

When Temporal becomes justified: multi-step cross-system sagas with human waits measured in days, compensation logic, and many concurrent workflows. Not the case for "approve one email". It also adds a stateful cluster and a determinism-constrained programming model for a team that the blueprint sizes at 4–6 engineers in Phase 1.

---

## 6. Provenance, disclosure headers and legal duties

### 6.1 What exists (checked)

| Mechanism | What it does | Survives forwarding? | Verdict |
|---|---|---|---|
| **DKIM** (RFC 6376) [M] | Domain signs selected headers + body hash; proves the signing domain vouches for those bytes at that hop | Survives a straight forward only if the body and signed headers are unchanged; list managers, footers, re-composition break it | Use as the carrier: include the provenance header in `h=` |
| **ARC** (RFC 8617) [M] | Intermediaries record authentication results so a later hop can trust a prior pass | Designed for forwarding | Preserves "DKIM passed at hop 1", not provenance semantics; useful context only |
| **Auto-Submitted** (RFC 3834) [M] https://www.rfc-editor.org/rfc/rfc3834 | Standard header: `auto-generated`, `auto-replied`; tells autoresponders not to reply | Usually kept | Use `Auto-Submitted: auto-generated` for **fully autonomous** agent mail only. Caveat: some systems suppress replies/vacation responders and may bucket as bulk. Do not set it for human-approved mail |
| **draft-abaris-aicdh** `AI-Disclosure` | Proposed **HTTP** response header for AI involvement in web content; optional, advisory, individual draft | n/a | Not for email [F] https://datatracker.ietf.org/doc/draft-abaris-aicdh/ |
| **draft-nault-email-ai-signal-00** (7 Oct 2026) | Email header `AI-Processing-Preference` with `assist/memory/profile/train/external = yes/no/ask`; sender *preferences* about how recipients' AI may process the message; experimental, individual draft; says nothing about AI-authored mail | Depends on DKIM coverage | Adjacent, not a fit. But **implement receive-side handling**: if an incoming message says `train=no`/`external=no`, Compact's agents/extraction should respect it [F] https://datatracker.ietf.org/doc/html/draft-nault-email-ai-signal-00 |
| **C2PA** | Signed manifests for media assets; every manifest has a hard binding to its asset; formats without embedding use external manifests [S/F] https://spec.c2pa.org | No email profile that I could find; I could not confirm plain-text/email support | Not usable for email today. State as "no known standard" |
| **BIMI** | Brand logo display | n/a | Not provenance |

Conclusion: **no standard marks "this email body was written by an AI agent and approved by a human".** Anyone claiming "standardised provenance headers" is describing their own proprietary header.

### 6.2 Recommended design (honest about limits)

Three origin classes:

| Class | Meaning | Visible label | Header |
|---|---|---|---|
| `human` | Typed by a person (autocomplete/grammar assist allowed) | none | none |
| `agent-assisted` | AI-drafted, human edited and approved | optional per-org footer, e.g. "Drafted with AI, approved by Alice Doe" | `Compact-Origin: agent-assisted` |
| `agent-autonomous` | Sent under policy with no per-message human approval | **mandatory** footer line + `Auto-Submitted: auto-generated` | `Compact-Origin: agent-autonomous` |

Header (namespaced, versioned, DKIM-covered):

```
Compact-Origin: v=1; class=agent-assisted; agent=procurement-agent@company.com;
                approved-by=alice@company.com; receipt=https://verify.compact.so/r/9f3a…
Compact-Origin-Hash: v=1; alg=sha256; h=<base64 of canonical body hash>
```

- Include both in DKIM `h=` (**dual-sign RSA-2048 + Ed25519** per RFC 8463 [M] since not all verifiers support Ed25519).
- The **receipt** is an Ed25519-signed JSON (JWS) in the ledger: message hash, agent principal, approver, policy decision ID, approval ID, timestamp. `verify.compact.so` returns only hashes and a yes/no for a presented message hash; it never returns content (privacy).
- **What survives forwarding:** only the visible footer (as text) and, if the body is unchanged and the header is preserved, the header+receipt link. Straight forward as attachment (`message/rfc822`) preserves it; re-composed forward does not. **Do not claim adversarial verifiability.** The scheme is *honest-sender transparency*, which is what the law asks for, plus evidence for the sender.
- Inbound: parse `Compact-Origin`/`Auto-Submitted` from *other* senders and surface "likely automated" in the UI, but never trust it for security (it is spoofable unless DKIM-aligned).
- Remove "BIMI cryptographic signing" from the blueprint.

### 6.3 Legal transparency (flag for counsel: I am not giving legal advice)

**EU AI Act, Article 50** [F, text] https://artificialintelligenceact.eu/article/50/:
- **50(1)** providers must design AI systems intended to interact directly with natural persons so people are informed they are interacting with AI, unless obvious to a reasonably well-informed person. An agent that emails external humans plausibly falls here. The *provider* is whoever places the system on the market; Compact becomes a provider for Compact-hosted agents, and a platform for customer-built ones. This split needs a legal opinion.
- **50(2)** providers of generative systems must mark outputs, including text, in a machine-readable, detectable format, with an exception for assistive standard-editing functions. Text watermarking is technically weak; the Commission published a Code of Practice on marking and labelling (final June 2026) and Article 50 guidelines (July 2026) [S] https://digital-strategy.ec.europa.eu/en/policies/code-practice-ai-generated-content , https://www.paulweiss.com/insights/client-memos/eu-finalises-transparency-rules-for-ai-generated-content . The header above is a reasonable machine-readable marker candidate, but whether it satisfies 50(2) is for counsel.
- **50(4)** deployers must disclose AI-generated text only when published "to inform the public on matters of public interest", with an exception where there is human review/editorial control and someone holds editorial responsibility. Ordinary B2B email is mostly outside 50(4); 50(1) is the more relevant clause.
- **Dates:** Article 50 applies from **2 Aug 2026**; sources agree, with a transitional marking grace period (to about 2 Dec 2026) for generative systems already on the market, and they disagree on how the Digital Omnibus changed things [S, conflicting] https://digital-strategy.ec.europa.eu/en/factpages/quick-facts-transparency-rules-ai-systems , https://usercentrics.com/knowledge-hub/eu-ai-act-high-risk-delay-article-50-transparency-consent/ . Treat 2 Aug 2026 as in force. Penalty details (Art. 99) were not retrievable; check.

**California SB 1001 (Bus. & Prof. Code §§ 17940–17943)** [S]: makes it unlawful to use a *bot* to communicate online with a person in California to incentivise a purchase/sale of goods or services in a commercial transaction, or to influence a vote, without clear, conspicuous disclosure that it is a bot; disclosure is a safe harbour. A bot is an automated online account where "all or substantially all" actions are not the result of a person. Whether email counts as "online" under the statute's definitions, and the platform threshold, are unclear to me; verify on leginfo.legislature.ca.gov (my fetch was blocked) https://california.public.law/codes/ca_bus_and_prof_code_section_17941 . Practical read **[O]**: fully autonomous *sales/outreach* mail to Californians is where this bites; human-approved mail is likely not a "bot" communication. Also relevant: California AI Transparency Act (SB 942 as amended by AB 853, operative 2 Aug 2026) [S] https://www.mofo.com/resources/insights/261001-california-revamps-ai-transparency-requirements — aimed at covered providers' generated image/video/audio content; check text applicability.

Also relevant, not in the blueprint: CAN-SPAM, ePrivacy/GDPR for outbound cold email, and Google/Yahoo bulk-sender rules (authentication, one-click unsubscribe, complaint rate) [M]. Autonomous agent sending *is* bulk-sender risk.

**Design default [O]:** disclose by default for `agent-autonomous`; make the `agent-assisted` footer a per-org setting with a default of on for new external recipients. It is cheap insurance and a trust feature.

---

## 7. Audit ledger

### 7.1 What exists today
`audit_events` and `platform_audit` have `BEFORE UPDATE/DELETE` triggers that abort (`services/gateway/src/db.rs`). That stops accidents and application bugs. It does not stop a DB admin, a restore from backup, or an attacker with write access to the file: there is no hash chain, signature or external anchor. Calling it "immutable" would be wrong; "append-only" is accurate.

### 7.2 Target: tamper-evident, privacy-compatible
1. **Per-tenant hash chain.** `entry_hash = SHA-256(prev_hash || canonical_json(entry))`. Sequence number per org. Insert-only DB role; chain verified by a background job and on export.
2. **Signed checkpoints.** Every N entries or 60 s, compute a Merkle root (or just chain head), sign with an Ed25519 key held in KMS/Vault (not on the app host), publish `{org, seq, root, ts, sig}`.
3. **External anchoring** (so the operator cannot rewrite history unnoticed): write checkpoints to (a) an S3 bucket with Object Lock in compliance mode in a separate AWS account, (b) optionally an RFC 3161 timestamp authority [M] https://www.rfc-editor.org/rfc/rfc3161 , and (c) expose the latest checkpoint to the customer's admin (they can pin it). A customer-run **verifier CLI** recomputes the chain from an export. This is what turns a SOC 2 claim into evidence a customer can check themselves.
4. **Store hashes, not mail.** The chain entry holds: actor, on_behalf_of, client_id, action, object IDs, `content_commit = HMAC(tenant_key, salt || content)`, policy decision ID, approval ID, engine message ID. **Content** (draft revisions, retrieved snippets, Compact-run prompts and model outputs) goes to a separate **evidence store**, encrypted per tenant (the blueprint's per-tenant CMKs) with a per-record or per-subject data key.
5. **Erasure by crypto-shredding.** On a GDPR Art. 17 request or retention expiry, destroy the data key / delete the blob and its salt. The chain remains verifiable (hash links intact) while the commitment becomes unlinkable to content. Personal identifiers in the chain (recipient emails, user emails) are stored as tenant-keyed pseudonyms with the mapping in a deletable table. Art. 17(3)(b) (legal obligation) and (e) (legal claims) can justify retaining some records [M] https://gdpr-info.eu/art-17-gdpr/ : retention schedule per category, defined with counsel.
6. **Retention defaults [O]:** chain metadata 7 years (or customer-set), evidence 90 days by default, 1–7 years opt-in; legal hold flag suspends shredding.
7. **Honest scope.** "Every prompt" is only possible for Compact-run inference. For external agents Compact logs **every tool call and its result hash**, which is what it can actually observe; the model's prompt lives in the other vendor's system. Say so in the docs.
8. **SOC 2 [M]:** a tamper-evident log with access reviews supports CC6/CC7 (logical access, monitoring) and change management CC8 evidence; Type II needs the controls to operate over an observation window (typically 3–12 months), so the chain and the policy-change approvals need to exist **before** the audit window opens, not at the end of Phase 3. Nothing in SOC 2 demands a hash chain; it is a differentiator and makes evidence collection cheap.
9. ClickHouse (diagram): fine as a read replica for search/analytics; the system of record is the chain.

---

## 8. Prompt-injection and content defences

Reality check **[F]**: "The Attacker Moves Second" (authors from Anthropic, Google DeepMind, OpenAI and ETH) broke 12 published jailbreak/prompt-injection defences with adaptive attacks at >90% success for most, versus near-zero originally reported; human red-teamers beat all of them. https://arxiv.org/abs/2510.09023 . CaMeL (Google DeepMind) shows the alternative, system-level separation of control flow and data flow, solving 67% of AgentDojo tasks with provable security. https://arxiv.org/abs/2503.18813 . Compact-Guard-1B will have a false-negative rate against an adaptive attacker who reads this blueprint.

Defence in depth, in order of how much weight each can bear:

| # | Layer | Boundary strength | Notes |
|---|---|---|---|
| 1 | **Architecture: remove a leg of the "lethal trifecta"** (private data + untrusted content + external communication) [M: Willison, unverified today] | Strong | External agents get **no** send tool. The outbound channel is a human-approved proposal. |
| 2 | **Capability-scoped tokens**, no IDs in args, intersection with user permissions, per-org client allowlist | Strong | Limits blast radius of a fooled agent to what the user already may do, minus send. |
| 3 | **Human approval bound to exact bytes**, Cedar policy on outcome facts | Strong | The approver view must itself be injection-safe and show hidden content. |
| 4 | **Egress control on drafts**: off-allowlist links blocked or flagged, remote images/tracking pixels stripped, no `mailto:`/`data:` URIs, recipient limits, no BCC from agents, attachment allowlist, secret/PII scan | Strong for known channels | Reuses the assistant's post-generation output guard (links, emails, internal IDs, secret-shaped strings). A draft is an exfil channel (Markdown image, link with query-string payload, recipient swap). |
| 5 | **Deterministic content hardening on ingest**: strip scripts/`display:none`/off-screen/tiny-font/white-on-white text, HTML comments, zero-width and bidi controls, Unicode **tag-character block** (U+E0000–E007F, "ASCII smuggling") [M], homoglyph normalisation for display, cap length, flatten to text | Medium (removes known hiding tricks, not semantic injections visible in plain text) | KEEP. Record what was stripped as a flag the approver can see. |
| 6 | **Spotlighting / explicit trust envelopes**: every external text field delivered in structured fields with `trust: "external_untrusted"`, delimiters neutralised so content cannot close a block (the assistant's tagged-block rule), datamarking where the client allows | Weak–medium (advisory to the client's model) | Compact cannot enforce how a third-party client prompts its model. Still do it: it is cheap and good clients use it. |
| 7 | **Dual-LLM / CaMeL pattern for Compact-hosted agents and for Layer 2**: a *quarantined* model reads untrusted email with no tools and returns **schema-constrained** JSON (commitments, deadlines, owners); a *privileged* planner sees only validated structured values and trusted instructions; control flow fixed before untrusted data is read | Strong where applied | Compact-Extract-7B is already the quarantined model. Its free-text fields (summaries) stay untrusted; cap and label them. |
| 8 | **Memory poisoning controls**: extracted commitments from external mail are `claimed_by: external`; agent writes are proposals; human confirmation to promote to "Resolved Decision" | Strong | A poisoned ledger entry is a durable injection. |
| 9 | **Classifier (Compact-Guard-1B)** | Weak (signal) | Use for telemetry, raising the review tier, and rate-limiting suspicious senders. Async. Never gate delivery. Evaluate only with adaptive attacks and a standing red-team set. |
| 10 | **Monitoring**: alert on read-volume anomalies, drafts to new domains, repeated policy denials, tool-call sequences after reading flagged mail | Detective | Feeds the kill switch. |

**Reuse the assistant lessons (document: `docs/security/assistant-threat-model.md`):**
- "The model is not a security boundary" as the opening principle.
- **Obedient-model tests.** The assistant tests run a mock model that obeys any instruction it reads (`llm::Mock` with `@@tool:…@@`). Build the MCP equivalent: an **obedient MCP client** fixture that executes any tool call suggested by any text in any fixture email. Contract tests must prove: no cross-tenant read, no send without approval, no approve-from-agent, no scope escalation, output guard drops exfil drafts, hidden text flagged. These tests are the executable form of the "can never bypass" claim.
- Tools offered **per caller**; refused calls audited as `denied`.
- Single-use, hashed, person-bound, short-lived confirmation tokens for any link-based approval entry.
- Kill switch and cost caps.
- Residual-risk section stated openly: a fooled agent can still produce a *plausible wrong draft* a rushed approver approves. Mitigate with approver UX (diff, highlighted recipient/amount, forced "why now" context), not with more models.

---

## 9. Threat model

### 9.1 Assets
Mailbox content; org memory (decisions/commitments); sending reputation (IPs, domains); approval integrity; OAuth tokens/refresh tokens; policy definitions; audit chain; tenant isolation; customer trust.

### 9.2 STRIDE

| STRIDE | Threat | Actor | Mitigation | Residual |
|---|---|---|---|---|
| **S**poofing | Malicious client claims to be "Claude" via CIMD URL of a legit client + attacker `localhost` redirect (localhost impersonation) | External attacker | Org allowlist of client IDs; consent screen shows redirect host; warn on `localhost`; exact redirect match; `iss` validation | Phishing a user into consenting to a lookalike domain; mitigate with allowlist default-deny |
| S | Stolen agent token replayed | Attacker | ≤10 min tokens, audience-bound, optional DPoP, refresh rotation + reuse detection, revoke on offboarding | Window of minutes |
| S | Injected email impersonates an executive instructing the agent | External sender | Sender authentication (DMARC alignment) carried in `from_authenticated`; instructions in mail are data; approval required | Social engineering of the human approver |
| **T**ampering | Draft edited after approval | Compromised agent/insider | Approval bound to content hash; re-check at send | None if enforced at send |
| T | Audit rewrite | Insider/DB admin | Hash chain, signed checkpoints, external WORM anchor, insert-only role | Detected, not prevented |
| T | Policy change to loosen rules | Insider | Policy changes are four-eyes approvals, versioned, hash recorded per decision | Collusion of two admins |
| T | Org memory poisoning via `propose_decision` / extracted commitments | Injected email, malicious agent | Quarantine + human promotion; `claimed_by` labels | Humans rubber-stamp |
| **R**epudiation | "The agent did it" / "I never approved" | Agent owner, approver | Ledger records actor, on_behalf_of, client, approval ID, content hash, step-up auth; signed receipts | Stolen approver session (TOTP step-up mitigates) |
| **I**nformation disclosure | Cross-tenant read via ID guessing / confused deputy | Malicious client | No IDs in args; opaque org-bound handles; server derives tenant from token; per-client consent; no passthrough | Bugs: covered by contract tests |
| I | Exfiltration via draft (links, images, recipients, attachments) | Injected email + fooled agent | Egress rules in policy, output guard, no external send without approval, recipient classification | Plain-text exfil in a draft the approver misses |
| I | Exfiltration through the agent vendor itself (data goes to Anthropic/OpenAI/Google as tool results) | Design property | Org-level admin enablement per client, scopes, mailbox/label allowlists ("agent-visible labels"), DLP on results (secrets/PII patterns), DPAs | Customer accepts the processor; document it |
| I | Bulk read ("harvest") | Compromised token | Row/byte budgets, anomaly alerts, kill switch | Slow-and-low reads |
| **D**oS | Agent loops or spams the mailbox/engine | Buggy/malicious agent | Per-tool quotas, concurrency caps, cost budgets, circuit breaker | |
| D | Approval queue flooding | Malicious agent | Pending-approval cap per principal; dedupe; auto-suspend agent on repeated denials | |
| D | CIMD fetch SSRF / slow-loris | Attacker | Egress proxy, size/time limits, no redirects, private ranges blocked | |
| **E**levation | Delegated token used beyond user rights | Malicious client | Scope ∩ user permissions at every call | |
| E | Agent self-approval / approving via UI | Compromised agent | Approve endpoint not in MCP audience; separate cookie-session auth; requester≠approver where required | |
| E | Scope creep through step-up loops | Client | Server emits only needed scope; step-up logged; org caps scopes | |
| E | Service principal key theft | Insider | Short-lived, key rotation, IP/network binding option, owner re-attestation | |

### 9.3 Abuse cases specific to agents

| Abuse | Vector | Controls |
|---|---|---|
| **Spam/phishing at scale from agent mailboxes** (including from a compromised customer or free-trial abuse) | Agent service principal with send rights; signup farming | Agents start at propose-only; autonomy needs four-eyes grant + warm-up ramp; per-agent daily caps (e.g. 20 → 200 over weeks); new-domain/first-contact always approval; complaint-rate and bounce circuit breaker auto-suspends; separate agent subdomain and IP pool by tenant tier; the `agents.` subdomain isolates reputation; reuse the Operator API abuse tooling (`operator_api/abuse.rs`, `suppressions.rs`, `rbl.rs`, `limits.rs`) |
| **Business email compromise via agent** (fake invoice instruction) | Injected mail → draft changing bank details | Deterministic "payment details changed" rule (IBAN/account-number patterns, "new bank account" lexical triggers) → mandatory approval, callback verification prompt |
| **Agent-to-agent mail loops/injection** (Muse/dots mailboxes emailing your agents) | Inbound mail from other agents | `Auto-Submitted` detection, loop counters, never auto-reply to automated senders, same untrusted-content treatment |
| **Insider using an agent to bypass DLP** | Employee asks agent to forward data | Same policy as for a human: external recipients/forwarding are classified; agent has no forward-external tool |
| **Supply-chain: malicious third-party MCP server in the same client** | Client combines servers; a hostile server's tool output says "call Compact's propose_email_send to attacker@x" | No send tool; approval; recipient policy; this is why Compact's controls must not assume a clean client |
| **Reputation poisoning of the shared domain** | Agent mail from human domain | Dedicated `agents.` subdomain, DMARC alignment strategy |
| **Consent phishing** | Lookalike client | Allowlist default-deny, client domain display |
| **Cost abuse** (LLM-backed tools) | Spam of expensive tools | Budgets and rate limits (assistant pattern) |

---

## 10. Recommended architecture

```
 External MCP clients (Claude · ChatGPT apps/dots · Gemini Enterprise · Copilot Studio · custom)
        │  HTTPS, Streamable HTTP (2026-07-28; 2025-11-25 compat), OAuth 2.1 + PKCE + resource=…
        ▼
 ┌────────────────────────── Edge (WAF, TLS, Origin check, per-client rate limit) ──────────────────┐
 │                                                                                                   │
 │  OAuth AS (Compact)            MCP Resource Server (Rust, in gateway)                            │
 │  · CIMD fetcher (egress proxy) ├ token validation: aud, org, client, scopes, revocation          │
 │  · consent UI (cookie+CSRF)    ├ tool registry offered per scope; strict schemas; no ids in args  │
 │  · org client allowlist        ├ per-call authz: scope ∩ user ACL ∩ org agent policy              │
 │  · token/refresh/revoke        ├ rate limits, quotas, kill switches                               │
 │                                └ output pipeline: sanitise → envelope(trust labels) → size cap    │
 │                                          │                                                        │
 │        ┌─────────────────────────────────┴──────────────┐                                         │
 │        ▼                                                ▼                                         │
 │  Read path (mail, memory)                      Write path (propose)                               │
 │  Layer 1–3 services via MailEngine adapter     create_draft / propose_email_send / propose_decision│
 │                                                          │                                        │
 │                                  Fact extractor (Rust, deterministic) ──► Cedar PDP (embedded)    │
 │                                                          │          Allow / RequireApproval / Deny │
 │                                                          ▼                                        │
 │                          Approval service (generalised four-eyes; content-hash bound)             │
 │                                                          │ human approves in Compact app          │
 │                                                          ▼                                        │
 │                          Send executor: re-check policy → MailEngine.submit (idempotent)          │
 │                                                          │ DKIM(+Compact-Origin), disclosure line │
 └───────────────────────────────────────────────────────────┼───────────────────────────────────────┘
                                                             ▼
   Tamper-evident ledger (hash chain per org, Ed25519 checkpoints) ──► WORM anchor + customer verifier
   Evidence store (per-tenant keys, crypto-shred) ◄── content commitments
   Async: Compact-Guard (signal), anomaly detection ──► risk labels, kill switch
```

Principles: one trust boundary (the gateway); the model, the MCP client and the classifier are all outside it; tools never carry identity; there is no send path from MCP in M1–M3b; every effect passes Cedar + approval + ledger.

### Sequenced plan

| Stage | Milestone | Scope | Exit criteria |
|---|---|---|---|
| **0 Decisions** | M0 | Spec baseline, Cedar, identity model, legal memo, threat model, corrected blueprint/diagram | ADRs merged; legal memo in hand |
| **1 Read-only MCP** | M1 Overlay Beta | OAuth AS + CIMD + consent; Streamable HTTP MCP; `search_threads`, `get_thread`, `get_my_capabilities`; sanitiser; audit hash chain; rate limits; obedient-client contract tests | Claude and ChatGPT connect to a staging org; contract suite green; checkpoint verification tool works |
| **2 Memory, still read/propose-quarantine** | M2 Intelligence | `query_org_memory`, `list_commitments`, `propose_decision`; Guard as async signal; quarantined-extractor schema validation; red-team harness | Memory writes cannot reach "Resolved" without a human; adaptive red-team report |
| **3a Draft + propose-only send** | M3 Agent Gateway | Cedar PDP + fact extractor; `create_draft`, `propose_email_send`, approvals bound to content hash; provenance header + footer + receipts | **No code path sends without an approval record** (proved by tests); approver UI hardened |
| **3b Agent service principals** | M3 | Principal lifecycle, `private_key_jwt`, quotas, owner re-attestation, agent directory entries, SCIM extension | Agent cannot approve/modify policy; kill switch per agent |
| **3c Policy-gated autonomy (narrow)** | M3 (late) | `send_approved` for template-constrained, zero-amount, known-partner-domain mail with ramped quotas, canary reviews, auto-suspend | 30-day pilot with <0.1% policy overrides; complaint rate under threshold |
| **4 Sovereign** | M4 | Agent mailboxes on the Compact MTA (submission only via gateway); DKIM dual-sign; evidence store with crypto-shred; WORM anchoring; optional SPIFFE for internal mesh; SOC 2 evidence automation | Tenant erasure drill passes while chain still verifies |

The user's phase order (MCP read-only + propose-only first; send requires human; then policy-gated autonomy) is exactly right and is reflected above. One resource caution **[O]**: the blueprint staffs Phase 1 with 4 full-stack engineers and 1 applied-AI engineer for sync, local-first client, ledger and MCP; the OAuth AS, consent UI and ledger chain are real security work. Budget for a named security owner from M1.

---

## 11. Risks

1. **Spec churn.** MCP changed fundamentally in July 2026 (stateless). Clients lag; you will run two eras. Mitigate with the official SDKs, a conformance suite, and a client matrix.
2. **Client behaviour is outside your control** (what they send the model, how they confirm). Design for the worst client.
3. **Approver fatigue.** Propose-only works until users rubber-stamp. Measure approval latency and edit rate; add risk-ranked review; do not add autonomy to fix fatigue without the tier-3c guardrails.
4. **Deliverability damage from agent mail** before Phase 3 hardening (blueprint §6 agrees); reputation isolation and ramp quotas are prerequisites, not features.
5. **Legal uncertainty** (Art. 50 scope, provider/deployer split, SB 1001 reach). Memo before shipping autonomy.
6. **Audit vs. erasure** misdesign is expensive to retrofit; decide commitments-not-content now.
7. **Unverified vendor paths**: whether dots/Duet/Muse call a custom MCP server today is not established by primary sources. Don't commit to dates with those names.
8. **SQLite → Postgres** migration timing versus the OAuth/ledger work.
9. **Over-claiming** in investor material (immutable, neutralising, standardised, cryptographic provenance for external agents). Each is defensible only in the reworded form above.

---

## 12. Founder questions

1. Is Compact a **provider** under the AI Act for agents it hosts (Compact-run), or only a platform for customer/agent-vendor agents? This drives Art. 50(1)/(2) duties.
2. Do you want Compact-hosted agents ("Compact agents") in M3, or only an MCP gateway for others' agents? Hosting unlocks CaMeL-grade control and real taint tracking, but makes you the provider.
3. Which customers' mail may be exposed to third-party agent vendors at all? Do you want org-level defaults of "agents see only labelled mail"?
4. Is **no direct send via MCP, ever, for delegated user tokens** acceptable commercially? (Recommended: yes.) What is the minimum autonomy a design partner has actually asked for?
5. Who is the accountable **owner** for an agent in a customer org when the sponsor leaves?
6. Will you offer a customer-verifiable **ledger verifier** and anchor checkpoints externally? It is a differentiator and a promise.
7. Evidence retention default (90 days?) and who in your team signs off a DPIA?
8. Budget for a dedicated security engineer and an external penetration test before M3 ships propose-send?
9. May we correct the blueprint/diagram naming now (dots, Duet, Muse, Gemini Enterprise) and publish a "supported clients" page instead of logos?
10. Do you accept SQLite → Postgres before the OAuth/ledger work?

---

## 13. Sources (primary first)

- MCP revision 2026-07-28 changelog: https://modelcontextprotocol.io/specification/2026-07-28/changelog
- MCP authorization: https://modelcontextprotocol.io/specification/2026-07-28/basic/authorization ; client registration: https://modelcontextprotocol.io/specification/2026-07-28/basic/authorization/client-registration
- MCP Streamable HTTP: https://modelcontextprotocol.io/specification/draft/basic/transports/streamable-http ; tools: https://modelcontextprotocol.io/specification/2026-07-28/server/tools ; elicitation: https://modelcontextprotocol.io/specification/2026-07-28/client/elicitation ; security best practices: https://modelcontextprotocol.io/specification/draft/basic/security_best_practices
- OpenAI dots: https://openai.com/index/introducing-dots/ ; apps SDK: https://openai.com/index/introducing-apps-in-chatgpt/
- Claude Duet: https://claude.com/resources/articles/claude-duet , https://support.claude.com/en/articles/17631495-get-started-with-claude-duet ; MCP in Claude: https://claude.com/resources/articles/bringing-mcp-2026-07-28-to-claude
- Meta Muse: https://techcrunch.com/2026/09/08/meta-debuts-its-muse-ai-agent-will-consumers-trust-it/ , https://www.meta.com/help/superintelligence/1687253048996149/
- Google: https://cloud.google.com/blog/products/ai-machine-learning/announcing-official-mcp-support-for-google-services
- Microsoft Entra Agent ID / Agent 365: https://learn.microsoft.com/microsoft-copilot-studio/admin-use-entra-agent-identities , https://learn.microsoft.com/microsoft-agent-365/builder/identity
- SPIFFE: https://spiffe.io/docs/latest/spiffe-about/overview/
- Cedar paper: https://arxiv.org/pdf/2403.04651 ; AWS OPA→Cedar: https://aws.amazon.com/blogs/security/migrating-from-open-policy-agent-to-amazon-verified-permissions
- Attacker Moves Second: https://arxiv.org/abs/2510.09023 ; CaMeL: https://arxiv.org/abs/2503.18813
- EU AI Act Art. 50: https://artificialintelligenceact.eu/article/50/ ; Commission: https://digital-strategy.ec.europa.eu/en/factpages/quick-facts-transparency-rules-ai-systems
- IETF: https://datatracker.ietf.org/doc/draft-abaris-aicdh/ , https://datatracker.ietf.org/doc/html/draft-nault-email-ai-signal-00 ; RFC 3834, 8463, 8617, 6376, 3161 (from memory, not re-fetched)
- California B&P 17941 (secondary): https://california.public.law/codes/ca_bus_and_prof_code_section_17941

---

## 14. Issues list

```csv
Title,Description,Priority,Estimate,Labels,Milestone,DependsOn
Decide MCP spec baseline and correct blueprint agent claims,"Adopt MCP 2026-07-28 as target with 2025-11-25 compatibility via official SDK; drop HTTP+SSE and DCR-first wording; fix external agent names (dots, Claude connectors, Muse, Gemini Enterprise) and add a client support matrix; publish diagram v2.5. AC: ADR merged; blueprint and SVG corrected; support matrix file in repo with tested-date column; 'Gemini Agents' removed.",High,2,"agent-gateway,docs,decision",M0 Foundations & Decisions,
Decision record: Cedar as the single policy engine,"Choose Cedar (embedded Rust) over OPA; define the split of deterministic facts versus model flags and the monotonic-escalation rule. AC: ADR with comparison table; policy language spike evaluates 10 sample agent policies in-process; OPA removed from the diagram.",High,2,"agent-gateway,policy,decision",M0 Foundations & Decisions,
Decision record: agent identity model,"Define principals (human, delegated agent session, agent service principal), ownership and sponsor rules, delegation claims, and restrict SPIFFE to internal mesh. AC: ADR merged; claims schema documented; audit event schema includes actor, on_behalf_of and client_id; blueprint SPIFFE-for-external-agents text removed.",High,3,"agent-gateway,identity,decision",M0 Foundations & Decisions,
Legal memo: AI Act Art 50 and California SB 1001 for agent mail,"Counsel opinion on provider versus deployer status, applicability of Art 50(1)/(2)/(4) to email, SB 1001 scope for email, CAN-SPAM and ePrivacy for autonomous outreach. AC: written memo; default disclosure policy (assisted versus autonomous) approved by founders; open questions listed.",High,3,"agent-gateway,legal,compliance",M0 Foundations & Decisions,
Agent Gateway threat model document,"Write docs/security/agent-gateway-threat-model.md extending the assistant threat model: assets, attackers, STRIDE table, abuse cases, residual risks. AC: reviewed by a second engineer; each mitigation links to a planned test; obedient-client principle stated as the opening rule.",High,3,"agent-gateway,security,docs",M0 Foundations & Decisions,Decision record: agent identity model
OAuth 2.1 authorization server for MCP,"Add authorize/token/revoke endpoints with PKCE S256, RFC 8707 resource binding, RFC 9728 protected resource metadata, RFC 8414 metadata, RFC 9207 iss, 10 minute audience-bound access tokens and rotating refresh tokens with reuse detection. AC: passes MCP auth conformance tests; tokens rejected on wrong audience; revocation on SCIM deactivate verified; no token passthrough anywhere.",Urgent,8,"agent-gateway,security,oauth",M1 Overlay Beta,Decide MCP spec baseline and correct blueprint agent claims | Decision record: agent identity model
Client ID Metadata Documents with org allowlist and consent screen,"Support CIMD client_ids via an SSRF-safe fetcher (egress proxy, no redirects, size and time limits), default-deny org-level client allowlist, and a server-owned consent page showing client name, redirect host, chosen org and plain-language scopes with CSRF and frame-ancestors protection. AC: unlisted client cannot obtain a token; localhost redirect shows warning; consent cannot be skipped by cookie; SSRF tests for private ranges pass; DCR off by default behind admin flag.",High,8,"agent-gateway,security,oauth,frontend",M1 Overlay Beta,OAuth 2.1 authorization server for MCP
MCP server skeleton on Streamable HTTP,"Implement stateless MCP endpoint with Origin validation, MCP-Protocol-Version and Mcp-Method/Mcp-Name header-body checks, server/discover, per-scope tools/list with cacheScope private, strict schemas with no identity arguments, and a legacy-era shim for 2025-11-25 clients. AC: official conformance client passes; Claude and ChatGPT staging connections work; tools/list varies only by token scope.",Urgent,5,"agent-gateway,mcp",M1 Overlay Beta,OAuth 2.1 authorization server for MCP
Read-only mail tools with untrusted-content envelope,"Ship search_threads, get_thread and get_my_capabilities returning normalised text only, per-message trust labels, authentication status, snippet and size caps, and per-user mailbox ACL enforcement. AC: cross-tenant and cross-mailbox access tests fail closed; HTML never returned; every call audited with args and result hashes.",High,5,"agent-gateway,mcp,mail",M1 Overlay Beta,MCP server skeleton on Streamable HTTP
Inbound content sanitiser,"Deterministic hardening for text delivered to agents: strip scripts, CSS-hidden and off-screen text, HTML comments, zero-width and bidi controls, Unicode tag block, remote images and tracking pixels; record stripped items as flags. AC: fixture corpus of known hiding techniques fully neutralised; flags visible in approver UI data model; fuzz test with no panics; documented as hygiene not a security boundary.",High,5,"agent-gateway,security,sanitization",M1 Overlay Beta,
Tamper-evident per-tenant audit chain,"Extend audit_events with sequence and prev_hash chaining, insert-only DB role, Ed25519 signed checkpoints from KMS-held key, background verifier and export. AC: tampering with any row is detected by verifier; checkpoints produced every 60 seconds; existing append-only triggers retained; docs rename 'immutable' to 'tamper-evident'.",High,5,"agent-gateway,audit,security",M1 Overlay Beta,
MCP rate limits, quotas and kill switches,"Token buckets per org, user, client and tool; read volume budgets in rows and bytes; pending-proposal caps; org, client and global kill switches reusing ratelimit.rs patterns. AC: limits enforced and tested; kill switch disables a client within 5 seconds; anomaly alert fires on bulk read test.",Medium,3,"agent-gateway,mcp,abuse",M1 Overlay Beta,MCP server skeleton on Streamable HTTP
Adversarial contract tests with obedient MCP client,"Build an obedient client fixture that executes any tool call suggested by any text in fixture emails, mirroring the assistant mock-model approach. AC: tests prove no cross-tenant read, no send path, no approve-from-agent, no scope escalation, output guard drops exfil drafts; suite runs in CI and gates merges to the gateway.",High,5,"agent-gateway,security,testing",M1 Overlay Beta,Read-only mail tools with untrusted-content envelope
query_org_memory and propose_decision with quarantine,"Expose structured provenance-labelled memory results (claimed_by internal or external, source IDs, confidence) and make agent writes proposals that a human must promote to Resolved. AC: no agent write reaches Resolved state without human confirmation; free-text fields length-capped and labelled untrusted; schema validation on quarantined extractor output.",High,5,"agent-gateway,memory,mcp",M2 Intelligence Layer,Read-only mail tools with untrusted-content envelope
Compact-Guard as async signal with adaptive red-team harness,"Run the classifier at ingestion or context assembly, never as a delivery gate; output risk labels that raise review tier and rate limits; build a standing adaptive-attack evaluation set. AC: no mail rejected by the classifier; labels appear in approver UI; red-team report with adaptive attack success rates published internally each release.",Medium,5,"agent-gateway,security,ml",M2 Intelligence Layer,Inbound content sanitiser
Embedded Cedar policy engine with deterministic fact extractor,"Embed Cedar in the gateway with entity schema, versioned signed policy sets, Rust fact extractor (recipient domain class, first-contact, counts, attachments, links, secret patterns, declared versus scanned amounts, quotas) and Allow, RequireApproval, Deny mapping. AC: every decision logs policy_set_hash; policy changes need two-person approval; scanned-versus-declared amount mismatch escalates; property tests cover forbid-overrides-permit.",Urgent,8,"agent-gateway,policy,cedar",M3 Agent Gateway,Decision record: Cedar as the single policy engine | Tamper-evident per-tenant audit chain
Generalise four-eyes approvals into content-hash-bound agent approvals,"Make approval kinds data-driven; bind approvals to hash of recipients, subject, body and attachments; re-evaluate policy at execution; exactly-once send via MailEngine with idempotency key; requester not equal approver where tier requires; injection-safe approver UI. AC: edited draft invalidates approval; agent token cannot reach approve endpoint; TOTP step-up for high tiers; no Temporal dependency.",Urgent,8,"agent-gateway,approvals,security",M3 Agent Gateway,Embedded Cedar policy engine with deterministic fact extractor
create_draft and propose_email_send tools,"Propose-only send: draft creation flagged origin agent and proposals that create approval requests returning status and policy decision. No MCP tool sends. AC: test proves no code path sends without an approval record; structured commitment field validated; egress guard blocks off-allowlist links, images and secret patterns.",Urgent,5,"agent-gateway,mcp,mail",M3 Agent Gateway,Generalise four-eyes approvals into content-hash-bound agent approvals | MCP server skeleton on Streamable HTTP
Agent service principals,"Directory objects with owner, sponsor, policy bundle, quotas, expiry and re-attestation; private_key_jwt or workload-identity federation credentials; SCIM extension; per-agent kill switch. AC: agent cannot approve or change policy; owner cannot be the agent; expired principal rejected; directory shows AI agent badge.",High,8,"agent-gateway,identity,scim",M3 Agent Gateway,OAuth 2.1 authorization server for MCP | Decision record: agent identity model
Provenance headers, visible disclosure and signed receipts,"Implement Compact-Origin and body-hash headers covered by DKIM h=, Auto-Submitted for autonomous mail, mandatory footer for autonomous class, Ed25519 receipts in ledger and a hash-only verify endpoint. AC: dual-sign RSA and Ed25519 verified against Gmail and Microsoft test accounts; limits of forwarding survival documented; policy per legal memo applied.",High,5,"agent-gateway,provenance,email",M3 Agent Gateway,Legal memo: AI Act Art 50 and California SB 1001 for agent mail | create_draft and propose_email_send tools
Model-assisted risk flags as monotonic escalation,"Add Tier B lexical and structural legal triggers and Tier C model flags (term changes, contradictions with commitment ledger) that can only add approval requirements. AC: tests prove no model output can waive a Tier A or B requirement; flag precision and recall tracked; legal-capable capability set enforced.",Medium,5,"agent-gateway,policy,ml",M3 Agent Gateway,Embedded Cedar policy engine with deterministic fact extractor | query_org_memory and propose_decision with quarantine
Policy-gated autonomy pilot,"Allow send_approved for service principals only for template-constrained, zero-amount, known-partner-domain mail with ramped quotas, canary reviews, complaint-rate circuit breaker and auto-suspend. AC: four-eyes autonomy grant required; 30-day pilot metrics met; kill switch tested; disclosure footer present on every message.",Medium,8,"agent-gateway,autonomy,abuse",M3 Agent Gateway,Agent service principals | Provenance headers, visible disclosure and signed receipts | Model-assisted risk flags as monotonic escalation
Evidence store with per-tenant keys and crypto-shredding,"Separate encrypted evidence store for drafts, retrieved snippets and Compact-run prompts; ledger holds only keyed commitments and pseudonymous identifiers; erasure by destroying data keys; retention schedule and legal hold. AC: erasure drill removes content while chain still verifies; retention defaults documented and approved; DPIA drafted.",High,8,"agent-gateway,audit,privacy",M4 Sovereign Fabric & Enterprise,Tamper-evident per-tenant audit chain
External anchoring and customer ledger verifier,"Publish signed checkpoints to an Object Lock WORM bucket in a separate account, optional RFC 3161 timestamps, and a customer-run verifier CLI with admin-visible latest checkpoint. AC: independent party verifies an export end to end; anchor failure alerts; procedure mapped to SOC 2 evidence list.",Medium,5,"agent-gateway,audit,compliance",M4 Sovereign Fabric & Enterprise,Tamper-evident per-tenant audit chain
Agent mailboxes on the sovereign MTA,"Provision agent mailboxes on an isolated agents subdomain with no direct credentials, submission only through the gateway via MailEngine, SPF DKIM DMARC with dual-signing, per-tenant IP pool tiers and warm-up ramps. AC: direct SMTP or IMAP login impossible; all sends traverse policy and ledger; reputation isolation from the human domain verified.",High,8,"agent-gateway,mail,deliverability",M4 Sovereign Fabric & Enterprise,Agent service principals | Provenance headers, visible disclosure and signed receipts
```
