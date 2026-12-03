# Fllare "Need a hand?" assistant: research study

Date: 1 Dec 2026. Scope: an in-product help chat with an AI assistant, linked to the Fllare Admin app and to email.
Method: vendor pages, docs and pricing read on 1 Dec 2026 (URL beside every claim). Anything marked **(estimate)** or **(inference)** is my own reasoning, not a sourced fact. Section 7 lists what I could not verify.

---

## 0. Summary and recommendation

**Recommendation: hybrid (option c). Our own widget and conversation store, Claude behind a thin adapter, retrieval over our own help content, a small set of permissioned read-only tools, and human handoff into a new Support area in Fllare Admin. Email is a transport for the same conversation, not the system of record.**

Why, in five lines:

1. **Cost is a non-issue for build, a real line item for buy.** Our model cost is about $0.04-$0.08 per conversation **(estimate, section 3.3)**. Fin charges $0.99 per outcome ([Intercom pricing](https://www.intercom.com/pricing)), Zendesk $1.50-$2.00 ([Zendesk pricing](https://www.zendesk.com/pricing/)). At 10k workspaces that is roughly $0.8k-$1.6k per month versus about $12k-$18k **(estimate)**. Human time dominates either way.
2. **The valuable part is context nobody else has.** The assistant is only "top notch" if it knows the workspace's setup state, domain, DNS and errors. That data lives behind our Operator API and gateway. Buying means piping it to a third party through custom connectors (Fin supports this via APIs, Data Connectors or MCP: [fin.ai](https://fin.ai/)), and still needing our own admin screen.
3. **Privacy fits an email company.** We can promise the assistant never reads mail, with one subprocessor (the LLM provider) instead of two or three. Anthropic's commercial terms say it may not train on customer content, with a DPA that incorporates SCCs ([Commercial Terms](https://www.anthropic.com/legal/commercial-terms), [DPA](https://www.anthropic.com/legal/data-processing-addendum)).
4. **Control of the UI.** Our design rules (flat, no shadows, paper plus ink blue) cannot be met by a vendor widget. The widgets I captured use shadows and gradients (screenshots 17, 19).
5. **The 2-week MVP is real** if scoped to: widget, answers with sources, 3 read-only tools, handoff into an admin inbox, email notification of replies. Email-reply-in and SLA come in phase 2.

**Do not** make the conversation literally an email thread in a customer-style shared inbox. Use a conversation store (section 2.3 explains why), and mirror to `support@` for visibility.

---

## 1. How the best do it

### 1.1 Comparison of the field

| Product | Entry point | AI | Handoff and continuity | Pricing (verified) | Source |
|---|---|---|---|---|---|
| **Intercom Messenger + Fin** | Launcher; Messenger home; help center search with a cmd-K hint (observed on intercom.com/help) | Fin: RAG over help center, PDFs, web pages; "Procedures" with code and data connectors; answer inspection shows which sources shaped a reply; auto-handoff for high-risk content (self-harm, minors, jailbreaks, medical/legal/financial advice) | Configurable triage and handoff; office hours and reply-time display, with an optional **dynamic reply time = team median first reply over 7 days**; shows "replies as soon as they can" below 5 conversations in 7 days; outside hours shows when the team is back | Fin $0.99 per outcome, charged once per conversation, nothing if unresolved or human requested; seats $19-$29 (Essential), $85 (Advanced), $132 (Expert) | [Fin explained](https://www.intercom.com/help/en/articles/7120684-fin-ai-agent-explained), [pricing](https://www.intercom.com/pricing), [reply times](https://www.intercom.com/help/en/articles/732436-share-your-expected-response-time), [office hours](https://www.intercom.com/help/en/articles/3305941-define-office-hours-and-reply-times-for-your-teams) |
| **Zendesk messaging + AI agents** | Web/mobile messaging widget (screenshot 22 shows launcher bottom right) | AI agents answer, run procedures, orchestrate actions across systems; "recommendations" propose automations from past tickets | Escalation to human; AI agents require the messaging plans | Seats $19 (Support Team, no messaging), $55 (Suite Team), $115 (Suite Pro); **$1.50 committed or $2.00 pay-as-you-go per automated resolution**, only when not escalated | [pricing](https://www.zendesk.com/pricing/), [AI agents](https://www.zendesk.com/service/ai/ai-agents/) |
| **Help Scout Beacon + AI Answers** | Beacon launcher; AI Answers is on per Beacon, off by default; suggested questions as buttons | AI answers from Docs, always disclosed as AI; optional satisfaction ratings and visitor email collection | "Customers who aren't satisfied can be sent to your support team"; Beacon is the embeddable hub | AI Answers (Envoy) $0.75 per resolution, spending cap, plans $25/$45/$75 per user | [AI Answers and Beacon](https://docs.helpscout.com/article/1772-about-ai-answers-beacons-and-ai-agents), [AI transparency](https://www.helpscout.com/company/legal/ai-transparency/), [pricing](https://www.helpscout.com/pricing/) |
| **Crisp (Hugo AI)** | Chat widget, omnichannel inbox | AI agent handles conversations end to end from the knowledge base; AI draws on per-plan credits | Shared inbox, routing rules, private notes and visitor panel (screenshot 05) | Free; $45; $95 (≈450 automated conversations); $295 (≈1,350). So ≈$0.055 per automated conversation **(derived from their table)** | [Crisp pricing](https://crisp.chat/en/pricing/) |
| **Plain** | In-product chat, Slack, Teams, email, Discord in one queue; headless: you build the UI, Plain runs the backend | Sidekick (investigates a thread against logs, trackers, KB; leaves cited notes, "2 sources" visible in screenshot 17); Customer Agent has a **Test Mode** to review drafts on live traffic; bring-your-own agent via API | Humans and agents work in the same thread; customer record and thread details in a side panel (screenshot 20) | $45/$99/custom per user; Customer Agent 100 credits per resolution at $10 per 1,000 credits ≈ **$1.00 per resolution** | [plain.com](https://www.plain.com/), [plain.com/pricing](https://plain.com/pricing) |
| **Pylon** | All tiers include chat widget, mobile chat SDKs, embedded KB and ticket forms | Support agent, Assist agent, automations; credits per automated resolution, light assist or deep investigation | Account-centric B2B queue | $89/$139 per seat; AI is credits-only; Account Intelligence $10 per account per month | [Pylon pricing](https://www.usepylon.com/pricing) |
| **HubSpot chat** | Website chat; free no-code chatbot | Chatbot qualifies, books meetings, answers FAQs | Routing to team; **chat office hours** shown to visitors; **email capture to follow up on missed chats** | Free to start | [HubSpot live chat](https://www.hubspot.com/products/service/live-chat) |
| **Front chat** | Not verified (the product page returned 404) | n/a | n/a | n/a | n/a |

Vendor claims worth knowing but not to be trusted at face value: Fin advertises a 76% average resolution rate across 12,000+ customers and does not say how resolution is measured ([fin.ai](https://fin.ai/)). Plan on far less at launch, since our content is new.

### 1.2 In-product assistants in the work app

| Product | What it does | Privacy stance | Source |
|---|---|---|---|
| **Gemini in Gmail/Workspace** | "Ask Gemini" button top right opens a **side panel**; suggested prompts such as "What's this email about?"; summarise threads; history clears when you switch emails, reload or close Gmail | Workspace FAQ: submissions are not reviewed by human reviewers or used to train generative AI models; existing DLP and data-region policies apply; Gemini checks emails and documents for threats before summarising and excludes flagged content | [Gmail help](https://support.google.com/mail/answer/14355636), [Workspace FAQ](https://knowledge.workspace.google.com/admin/gemini/gemini-for-google-workspace-faq) |
| **Microsoft 365 Copilot (Outlook)** | Chat side panel; capabilities depend on licence (unlicensed Copilot Chat is web-grounded; licensed reads mail, calendar, files through Graph) | Microsoft states chat prompts are not used to train underlying models; EU Data Boundary applies with exceptions (web search queries, optional Bing experiences, Anthropic models currently excluded) | [Microsoft privacy](https://learn.microsoft.com/copilot/privacy-and-protections), [EDP](https://learn.microsoft.com/en-us/copilot/microsoft-365/enterprise-data-protection) (via search results, sources partly conflict) |
| **Shortwave** | AI assistant inside the mail client | Says customer data is never used to train third-party LLMs; subprocessors are Google Cloud, OpenAI, Anthropic, Pinecone; much runs on open models on its own hardware | [Shortwave security](https://www.shortwave.com/security/) |
| **Superhuman** | AI-native mail client (home page captured, screenshot 13) | Not verified; no training policy found | n/a |

Lesson for Fllare: the Gemini model of a **right-hand side panel that is explicitly opt-in per task** is the proven pattern for "AI near mail". Our support assistant is a different job (help about Fllare, not about your mail), so it must be visibly separate from any future mail-content AI, with a different consent model (section 4).

### 1.3 Patterns that recur and what builds trust

| Pattern | Evidence | Fllare take |
|---|---|---|
| Entry via launcher plus contextual prompt plus help search | Intercom/Plain/Help Scout widgets (screenshots 17, 19); Plain's home offers "Ask a question / Share feedback / Talk to sales" | Contextual "Need a hand?" (upgrade of "Stuck?"), a Help item in the account menu, and a cmd-K action "Ask Fllare" |
| Suggested questions as buttons | Help Scout AI Answers setting | Seed 3 per surface from the step the user is on |
| Disclose it is AI | Help Scout: "always disclosed as AI"; Scout panel labels "AI assistant" (screenshot 19) | Always label; never give the bot a human name or avatar |
| Show sources | Plain Sidekick notes show "2 sources" (screenshot 17); Intercom answer inspection for admins | Cite help articles inline for users; log full retrieval for staff |
| Handoff is one click and automatic for risky topics | Fin hands off automatically for high-risk content; HubSpot/Intercom routing | "Talk to a person" always visible; auto-handoff on billing disputes, data loss, security, abuse, repeated failure |
| Honest availability | Intercom office hours, dynamic reply time; HubSpot office hours | Show "We usually reply within N hours" from the median, and the next opening if outside hours |
| Continues by email | HubSpot email capture for missed chats; Help Scout optional email collection | Required for any anonymous conversation that is handed off |
| Pay only for resolved outcomes, with caps | Fin, Zendesk, Help Scout (spending cap) | We should adopt the same metric internally (a "resolved" definition, section 5.6) and a hard daily token cap |
| Test before going live | Plain Customer Agent Test Mode | Shadow mode: the assistant drafts, staff see it, nothing is sent (phase 2) |

---

## 2. Architecture options

### 2.1 The three options

| | (a) Build own | (b) Buy | (c) Hybrid (recommended) |
|---|---|---|---|
| Widget UI | Own React | Vendor JS (iframe) | Own React |
| LLM | Claude via API | Vendor's models | Claude via API, behind a provider adapter |
| Knowledge | Our retrieval | Vendor ingests our help site | Our retrieval |
| Actions on our platform | Tools in our gateway | Vendor Data Connectors/MCP calling our API | Tools in our gateway |
| Human inbox | Build in Admin | Vendor inbox (staff seats) | Build in Admin |
| Email | Build | Vendor | Build (small, see 3.3) |
| Customer data to third parties | LLM provider only | Vendor plus its LLM subprocessors | LLM provider only |
| Speed to first version | Weeks | Days | About 2 weeks for MVP |

(a) and (c) are the same architecture. The difference I mean by "hybrid" is the discipline: a **conversation store of our own** (so staff and email are first class), an **LLM adapter** so the model can change (mirrors the engine-independence principle already adopted for the mail engine), and the option to put a vendor in front only if build slips.

### 2.2 The model lineup (checked 1 Dec 2026)

Prices from [Claude pricing](https://platform.claude.com/docs/en/about-claude/pricing); behaviours from the Claude API reference notes used in this session (model migration guide on docs.anthropic.com / platform.claude.com).

| Model | Input / output per MTok | Cache read per MTok | Fit |
|---|---|---|---|
| Claude Haiku 5.5 | $0.10 / $0.50 (prompts up to 100k; $0.50 / $2.50 above) | $0.01 | Triage, intent, redaction check, quick FAQ answers |
| Claude Sonnet 5.5 | $2 / $10 | $0.10 | **Main answering model with tools** |
| Claude Opus 5.5 | $4 / $20 | $0.20 | Escalation only (hard diagnosis); probably unneeded at launch |
| Claude Fable 5.2 | $8 / $40 | $0.20 | Overkill; also requires 30-day retention, no zero-data-retention unless authorised |

Practical API notes that affect the design:
- Forced tool choice (`any`/`tool`) returns a 400 on Sonnet 5.5 and Opus 5.5; use `auto` with `strict: true` tools and steer in the prompt.
- Set effort explicitly (Sonnet 5.5 defaults to high; chat usually does well at low or medium; measure).
- Handle the `refusal` stop reason and enable the server-side fallbacks, and check `stop_reason` before reading content.
- Prompt caching: system prompt, tool definitions and retrieved help pack are stable, so most input is cache-read at $0.10 per MTok on Sonnet 5.5.
- Anthropic's API retains inputs and outputs for 30 days by default ([retention](https://privacy.claude.com/en/articles/7996866-how-long-do-you-store-my-organization-s-data)); flagged content may be kept up to 2 years. Zero retention is a negotiated exception.

### 2.3 Is the conversation an email thread in `support@`, or a separate store?

Fllare already has shared inboxes with assignment, Open/Done and notes. From `CONTRACT.md`: a shared inbox is a Stalwart Group principal, members read and send through JMAP, and **assignments and notes live in the gateway's own store, not in the engine**. So the pieces exist. I still recommend a separate conversation store.

| Criterion | Thread = email in `support@` shared inbox | Separate conversation store (recommended) |
|---|---|---|
| Dogfooding value | High, proves the product | Medium; we still send and receive real email through Fllare |
| Staff identity | Agents must be members of a customer-style workspace and use the Mail app | Agents use Admin (separate app, separate session, internal network) |
| Customer context (setup state, DNS, errors) | Not available in Mail | Right panel from Operator API, like Workspaces detail |
| Realtime in-app chat | Poor: needs polling of mail, typing, presence | Native (websocket/SSE) |
| Structured data (page, step, tool calls, sources, rating, consent) | Has to be encoded in headers or bodies | First-class columns |
| SLA, assignment, status, tags, metrics | Reuse Open/Done and assign, but no SLA timers or first-response metrics | Built for it |
| Outage independence | If Fllare mail is down, the support channel is down exactly when users most need it | Chat works without mail; email degrades gracefully |
| Security boundary | Mixes customer-facing product with internal support ops | Clean |
| Cost to build | Lowest for the email part | Moderate; but email part is only a transport |

**Design:** conversation store is the source of truth. Email is a **channel**:
- Outbound: agent or AI reply while user is away goes out from `support@` with `Message-ID`, `In-Reply-To` and `References` set, and a `Reply-To: reply+<conversation-id>.<hmac>@` address.
- Inbound: a JMAP ingest on the support mailbox matches the reply token and appends a message to the conversation; quoted text is stripped.
- Mirror every conversation as a threaded copy into the `support@` shared inbox (read-mostly), so the team gets email-style visibility and our own product is exercised. If a staff member replies from Mail instead of Admin, the same ingest picks it up.
- Fallback: an external address on a different provider for "Fllare mail is down", linked from the status page. **(inference)** A support channel that depends entirely on the product it supports needs one escape hatch.

### 2.4 Cost at 100 / 1,000 / 10,000 workspaces

Assumptions **(estimate, all adjustable)**: 2 assistant conversations per workspace per month, 6 turns each; about 6k tokens of stable cached context per turn (system, tools, retrieved articles), about 3k fresh input and 400 output per turn; 40% of conversations reach a human; 60% are resolved by the AI; 8 minutes of human time per escalated conversation.

Per-conversation model cost, Sonnet 5.5 for everything: about $0.08. With Haiku 5.5 doing triage and simple FAQ and Sonnet 5.5 only for tool use: about $0.04. Calculation: per turn, 6k cache-read at $0.10/M ≈ $0.0006; 3k fresh at $2/M = $0.006; 400 output at $10/M = $0.004; about $0.011 per turn, so about $0.065 for six turns plus cache writes.

| Workspaces | Conversations / month | Human conversations (40%) | Human hours (8 min) | Build: LLM cost | Intercom (Fin $0.99 x 60% + seats) | Zendesk ($1.50 committed x 60% + Suite Team seats) |
|---|---|---|---|---|---|---|
| 100 | 200 | 80 | ≈11 h | **$8-$16** | ≈$157 (120 outcomes = $119, 2 Essential seats at $19) | ≈$290 (120 x $1.50 = $180, 2 seats x $55) |
| 1,000 | 2,000 | 800 | ≈107 h | **$80-$160** | ≈$1,530 (1,200 outcomes = $1,188, 4 Advanced seats = $340) | ≈$2,020 ($1,800 + 4 x $55) |
| 10,000 | 20,000 | 8,000 | ≈1,067 h (≈6.7 FTE) | **$800-$1,600** | ≈$12,700 (12,000 = $11,880, 10 seats = $850) | ≈$18,550 ($18,000 + 10 x $55) |

Notes:
- Vendor figures use list prices from the pages cited in 1.1. Fin's $19 seat is a new-customer annual price, list $29. Early-stage discounts of up to 96% exist for startups under $10M raised with 15 or fewer employees ([Intercom pricing](https://www.intercom.com/pricing)), which would make buying at 100 workspaces nearly free. Worth applying for, but it does not change the architecture argument.
- Help Scout (Envoy $0.75, 3 months free) and Crisp (about $0.055 per automated conversation) are cheaper per resolution. Crisp at 10k workspaces would be roughly $1.4k per month by its credit table **(derived)**. Neither offers what we need on actions against our own platform, and Crisp's AI is more FAQ-style.
- Human time dominates everything above 1,000 workspaces. Cheaper per-resolution only matters if resolution rate is high, so **content quality and tools matter more than vendor choice**.
- Not counted: engineering time to build (about 2 engineers for 2 weeks MVP, then about 1 for 4-6 weeks for email-in, SLA and metrics **(estimate)**), embedding or search infra (Postgres full-text is enough for a small help corpus; vector search can wait), and vendor integration time if buying.

### 2.5 Decision matrix

| Criterion (weight) | Build/hybrid | Intercom Fin | Zendesk | Plain | Help Scout | Crisp |
|---|---|---|---|---|---|---|
| Uses our setup/DNS context with tools (high) | Best | Good via connectors | Good via connectors | Good (API-first) | Weak | Weak |
| Privacy: no extra processors (high) | Best | Weaker | Weaker | Weaker | Weaker | Weaker |
| UI control, design rules (high) | Best | Limited | Limited | Headless (good) | Limited | Limited |
| Time to ship (medium) | 2 weeks MVP | Days | Days | 1-2 weeks | Days | Days |
| Cost at 10k (medium) | Lowest | High | Highest | High | Low-mid | Low |
| Admin integration (high) | Native | Separate inbox | Separate inbox | Separate inbox, API | Separate | Separate |
| Ongoing engineering (medium) | Highest | Low | Low | Medium | Low | Low |

Plain is the only vendor whose model (headless, bring your own UI and agent, API) matches our intent; it is the best "buy" fallback if build slips. Still a separate inbox for staff with our context shown via API links.

---

## 3. Linking to Fllare Admin and to email

### 3.1 Data flow

```
 Customer app (React) widget ──────────────┐
 Signup/onboarding (anonymous session) ────┤        ┌────────────────────┐
                                           ▼        │ LLM adapter (Claude)│
                              Gateway: /assistant  ─┤ tools: read-only    │
                              conversation store    └────────────────────┘
                              (Postgres: conversations, messages,
                               context snapshots, consents, audit)
                                  │            ▲
            realtime SSE ◄────────┘            │ agent reply / AI reply
                                  │            │
      Admin Support inbox ◄───────┤            ├──► email via support@ (Fllare engine)
      (Operator API, staff auth)  │            └──◄ inbound reply+token → JMAP ingest
                                  └──► mirror to support@ shared inbox (read-mostly)
```

### 3.2 Handoff: where it lands

- **Admin > Support > Inbox** is the one place staff work. Reuse the existing admin conventions: dense table, drawer, saved views, cmd-K, audit log, mandatory TOTP sign-in.
- The **customer context panel** (right side) reuses the Workspace detail data from the Operator API (`/op/v1/workspaces/{id}`, timeline, notes, system errors per `docs/operator-api.yaml`): plan, domains and DNS/deliverability status, signup step reached, recent client errors by fingerprint, previous conversations. Panel is read-only; actions (resend verification, extend claim) deep-link to the existing Workspace actions so the existing confirmations and audit apply.
- Handoff creates a **context snapshot** at that moment (page, step, error codes, domain state) so the agent never asks "which domain?". The AI also writes a 3-line summary for the agent.
- Anonymous visitors (signup) hand off only after they give an email address; otherwise the assistant stays in AI-only mode.

### 3.3 Replies reach the user in app and by email

| Situation | Behaviour |
|---|---|
| User is in the app | Realtime in the widget (SSE), agent shown by role ("Fllare support") with the person's first name only if the team wants it |
| User left | Email via `support@` with the reply, a link back to the conversation and the thread headers above; replying by email appends to the conversation |
| Outside support hours | Widget states the next opening and typical reply time (Intercom pattern); conversation is stored and emailed |
| User never opened chat, only emailed `support@` | Ingest creates a conversation with channel `email`; same inbox |
| Transcript | "Email me this conversation" button; automatic transcript on close if user opted in |

### 3.4 Staff roles in Admin

`support_agent` (see and reply to conversations, read the context panel), `support_lead` (assign, SLA settings, canned replies, view metrics, see AI traces), `admin` (existing operators). No role reads mail content. Revealing anything beyond the panel needs a typed reason, which writes to the existing platform audit log.

---

## 4. Safety and privacy

### 4.1 Hard rules

1. **The assistant never reads mail content.** It has no mail tool. Not even for "why didn't my email arrive?": it uses delivery metadata only (accept/defer/bounce, SMTP code, recipient domain) and only for messages the user explicitly selects.
2. **Explicit, scoped consent to share a message.** Entry point is a deliberate action ("Share this message with support"), shows exactly what will be sent (headers only by default, body only if ticked), is recorded (who, what, when), expires with the conversation, is visible to staff in the panel, and can be revoked.
3. **Context allow-list**: page/route, setup step and status, domain names and DNS check results, error codes and fingerprints, plan, workspace id, locale. No message subjects, addresses of correspondents, contacts, calendar, files.
4. **Authority comes from the session, not the model.** Tool arguments never contain a user or workspace id; the gateway injects them from the authenticated session. A prompt-injected "resend verification to attacker@" is impossible because the tool takes no address.
5. **Confirmation is a UI button, not model text.** The model proposes an action; the widget shows a confirmation card; the server executes on the click with the user's session and records it.
6. No destructive tools at all in v1 (no delete, suspend, DNS edits, member changes, billing changes). Those hand off to a human.

### 4.2 Tool catalogue (v1)

| Tool | Reads/writes | Permission | Confirmation |
|---|---|---|---|
| `search_help(query)` | Reads our help corpus | Any visitor | No |
| `get_setup_state()` | Reads onboarding/domain status for caller's workspace | Signed-in member | No |
| `check_domain_dns(domain)` | Public DNS lookups on a domain the workspace has claimed; returns expected vs found, structured | Signed-in member | No |
| `explain_step(step_id)` | Reads step definition | Any | No |
| `resend_verification()` | Sends to the caller's own address only; rate-limited | Signed-in or pending signup session | Yes (button) |
| `get_service_status()` | Reads status page | Any | No |
| `handoff_to_human(reason)` | Creates/escalates a conversation | Any (email required if anonymous) | Visible banner |

### 4.3 Prompt injection

OWASP defines indirect prompt injection as external content, such as websites or files, containing instructions that alter model behaviour, and recommends constraining behaviour, validating outputs, filtering inputs and outputs, least privilege, human approval for high-risk actions, segregating untrusted content and adversarial testing ([OWASP LLM01](https://genai.owasp.org/llmrisk/llm01-prompt-injection/)).

Fllare-specific untrusted inputs **(inference)**:

| Source | Why it is attacker-controlled | Control |
|---|---|---|
| DNS TXT/MX/CNAME values returned by `check_domain_dns` | Anyone who controls a domain controls these strings | Return structured fields (record type, matched boolean, truncated and escaped value up to a small length), never raw free text to the model; wrap in a labelled data block |
| SMTP error strings from remote servers in bounce data | Remote server text | Map to our own code list; show raw text only to staff, never to the model |
| Email subjects/bodies, if ever shared | Third-party mail | Shared only with consent, passed as quoted data, with tools disabled for that turn |
| User chat input | Direct injection | System prompt constraints; output validation; least privilege (section 4.1 makes most attacks harmless) |
| Help articles | Ours | Reviewed and versioned; still delimited |
| Agent notes | Internal | Not sent to the model by default |

Also: output filter that strips links to non-allow-listed domains and any HTML, so an injected reply cannot phish; adversarial test suite (200+ cases) run in CI before each prompt or model change; rate and token caps per session and per IP to stop cost abuse from unauthenticated signup pages.

### 4.4 Logging, retention, audit

- Redact before logging: emails, phone numbers, IPs, tokens, verification codes, anything matching secret patterns. Keep the unredacted transcript only in the conversation store (access-controlled), never in app logs or LLM traces.
- Retention **(proposal)**: conversations 24 months then anonymise; LLM traces (redacted) 30 days, aligning with the provider's default 30-day retention; consent records as long as the conversation.
- Audit: every tool call (name, caller, result status, confirmation event), every staff view/reveal, every export, in the platform audit log.
- Provider options: ask for zero data retention for the support workload; note some models are not available under ZDR (Fable 5.2 explicitly requires 30-day retention), so choose the model with ZDR in mind.

### 4.5 GDPR and DPA

- Anthropic's commercial terms: no training on customer content, data processed under its DPA, deletion on request ([Commercial Terms](https://www.anthropic.com/legal/commercial-terms)). The DPA incorporates SCCs (Modules Two and Three) and lists sub-processors ([DPA](https://www.anthropic.com/legal/data-processing-addendum), [subprocessors](https://www.anthropic.com/subprocessors), the list itself could not be read by me).
- We are the processor for customer workspace data, so **Anthropic becomes our sub-processor**: add it to Fllare's published sub-processor list, give customers notice per our DPA before launch, and describe purpose ("support assistant, no mail content").
- Lawful basis for visitor/support chats: legitimate interest or contract performance for existing customers; for anonymous signup visitors, a short notice in the widget and a link to the policy. Have counsel confirm; the EDPB's Opinion 28/2024 on AI models and personal data is the reference to review ([EDPB](https://www.edpb.europa.eu/our-work-tools/our-documents/opinion-board-art-64/opinion-282024-certain-data-protection-aspects_en); I could only read its metadata page, not the conclusions).
- Data location: the pricing page offers a US-only inference option at a 1.1x price multiplier and global by default ([pricing](https://platform.claude.com/docs/en/about-claude/pricing)). Confirm any EU-only processing option on the data-residency page before making a commitment. Per the product rule, do not surface location or residency in the UI; keep it in the DPA and sub-processor list.
- **Opt-out**: workspace owner setting "Use AI assistant" (default on for onboarding, owners can turn off) and a per-conversation "Talk to a person" that stops all LLM calls. When off, the widget goes straight to human or email.
- Staff access: section 3.4. Data subject requests: conversation export and delete by workspace and by user email, from Admin.

---

## 5. Proposed product spec

### 5.1 Entry points per surface

| Surface | Entry | Behaviour |
|---|---|---|
| **Signup** (anonymous) | Existing "Stuck?" card becomes "Need a hand?" opening the panel; no floating launcher on the form itself to avoid clutter | AI-only; knows the step and error code; no account tools except `resend_verification` for the pending signup; handoff requires email |
| **Onboarding steps** | Same card on each step, pre-seeded with the step's top 3 questions | Can run `explain_step`, `get_setup_state` |
| **Domain step** | "Check my DNS" primary button inside the step that calls `check_domain_dns` directly (no chat needed), and "Need a hand?" beside it | Result card with found vs expected, per-record copy buttons; chat only for unclear cases |
| **Mail app** | "Help" in the account menu, cmd-K command "Ask Fllare for help", keyboard `?` opens shortcuts and offers Help; **no floating launcher over the message list** | Panel on the right, like Gmail's Ask Gemini panel; never reads mail; "Share this message with support" is an explicit message-menu action |
| **Settings > Domains / Members** | Contextual "Need a hand?" link in empty and error states | Same panel, pre-seeded with the setting |
| **Admin app** | cmd-K "Help" and internal runbook search for operators (v2) | Internal only; separate from customer assistant |

### 5.2 Widget UX

Follows the design system: paper surface, ink blue accent, hairline borders, **no shadows or gradients** (the Plain and Help Scout widgets in screenshots 17 and 19 use them; we deliberately differ).

| State | Content |
|---|---|
| Closed | Entry per surface above; no unsolicited pop-ups; unread badge only for human replies |
| Empty/home | "Need a hand?" heading, three suggested questions from the current step, search box, "Talk to a person", status line "Typically replies in about 2 hours" or "Back Monday 09:00" |
| Typing | Streaming answer; "Looking at your domain's DNS records" tool-status line while a tool runs |
| Answer | Text, then **Sources** list (article titles linked), then optional **suggested actions** as buttons |
| Action | Confirmation card: what will happen, to what, button "Do it" / "Cancel"; result card |
| Unsure | "I'm not sure. Want me to ask the team?" with one button; never guess about billing, security, deletion |
| Handoff | Banner "A person from Fllare will reply here and by email to a***@example.com"; shows context shared with a "What did we share?" link; email field if anonymous |
| Human live | Clearly labelled "Fllare support", expected reply time |
| Offline | Same panel, explicit next opening, email continuation notice |
| Rating | After resolve or inactivity: "Did this solve it?" Yes / No; No offers handoff; optional comment |
| Transcript | "Email me this conversation"; sent by `support@` with link to continue |
| Error | Assistant unavailable: fall back to search plus "Email support" with the conversation draft kept |

### 5.3 Admin Support area (IA)

| Page | Contents |
|---|---|
| Inbox | Table: status (Open/Pending/Done), customer or visitor, workspace, subject (AI summary), surface/step, assignee, SLA timer, last activity; filters and saved views; keyboard triage |
| Conversation | Transcript with AI messages marked, tool calls and sources expandable, internal notes, reply box with canned replies, assign/status/tag, "AI draft" suggestion in phase 2 |
| Context panel | Workspace plan, domains and DNS/deliverability, signup step, recent error fingerprints, previous conversations, link to Workspace page; read-only |
| Knowledge gaps | Questions the AI could not answer or got thumbs-down, grouped by topic, one click to draft a help article |
| Metrics | Resolution rate, time to first response, deflection, CSAT, volume by surface/step |
| Settings | Support hours, expected reply time rules, SLA policies, canned replies, AI enable and kill-switch, daily token budget, allow-listed tools, consent log |

### 5.4 Metrics

| Metric | Definition |
|---|---|
| AI resolution rate | Conversations with AI involvement, no handoff and no "No" rating, and no new conversation on same topic within 72 hours / all AI-involved conversations |
| Handoff rate | Conversations handed to a human / all |
| Deflection | Assistant sessions on a step that then complete the step without any ticket, versus sessions that do not (compare with baseline "Stuck?" card clicks) |
| Time to first response (human) | First agent message minus handoff time, in business hours, with P50 and P90 |
| Time to resolution | Handoff to Done |
| CSAT | Share of "Yes" ratings; post-human survey on Done |
| Containment safety | Rate of wrong-answer reports, rate of auto-handoff for risk topics, number of blocked injections |
| Cost | LLM $ per conversation and per resolution; tokens by surface |
| Onboarding impact | Completion rate of signup and domain verification for users who opened help vs those who did not |

### 5.5 Phased plan

| Phase | Scope | Time |
|---|---|---|
| **MVP** | Widget (React) with streaming; help corpus (the existing help content, full-text search) with cited answers; tools `search_help`, `explain_step`, `get_setup_state`, `check_domain_dns`, `resend_verification` with confirm; "Talk to a person" creating a conversation; **Admin > Support inbox v0** (list, conversation, reply, assign, status, context panel); email notification of agent replies (no reply-in yet); consent and redaction basics; kill-switch and token caps; metrics events | ~2 weeks, 2 engineers |
| **Phase 2** | Reply-by-email ingest with token, mirror to `support@` shared inbox, SLA timers and business hours, canned replies, transcript email, ratings, knowledge-gaps page, adversarial test suite in CI, shadow mode (AI drafts for agents), per-workspace AI opt-out | +4-6 weeks |
| **Phase 3** | Haiku triage and routing, richer tools (delivery metadata lookup for a message the user shares), in-Admin operator assistant, multi-language answers, proactive nudges on stalled onboarding (with consent), optional Plain/Intercom evaluation only if volume outgrows staff capacity | Later |

### 5.6 Decisions for the founder

| # | Decision | My recommendation |
|---|---|---|
| 1 | Build vs buy | Hybrid build (section 0). Revisit buy (Plain first) only if the 2-week MVP slips by more than a week |
| 2 | LLM provider | Claude: Sonnet 5.5 as the main model, Haiku 5.5 later for triage. Keep the adapter so we can switch. Ask Anthropic about zero data retention for this workload |
| 3 | Support hours | Say them honestly in the widget. Start with business hours in one time zone, async-first, with a stated typical reply time (Intercom's dynamic reply-time approach); do not promise live chat |
| 4 | Staffing | At 100 workspaces about 11 human hours a month **(estimate)**: founders plus one part-time support person. At 1,000 about 107 hours: one dedicated person. At 10,000 about 6-7 FTE, which is where deflection and content quality pay for themselves |
| 5 | Budget | LLM spend under $200 a month through 1,000 workspaces. Set a hard daily cap. Engineering is the real cost |
| 6 | Positioning | "Fllare assistant" labelled as AI, never a fake human. Decide the brand voice (short, plain, no emoji) |
| 7 | Privacy promise | "The assistant never reads your mail" as a published, testable statement, plus the consent flow for sharing a message |
| 8 | Dogfooding scope | Conversation store as truth; `support@` shared inbox as a mirror and email channel; external fallback address for outages |
| 9 | Startup discount | Apply anyway to vendor early-stage programmes (for example Intercom up to 96% off) to keep a "buy" benchmark alive |

---

## 6. Reference screenshots (in this folder)

All captured 1 Dec 2026 with Playwright (Chrome), 1440x900, from public pages. Items marked "inspected" were looked at closely; the others are marketing pages captured for the record.

| File | What it shows |
|---|---|
| `05-crisp-home.png` (inspected) | Crisp shared inbox with conversation list, thread and right-hand customer panel (location, time, routing, private note with @mention) |
| `17-plain-live-chat-widget.png` (inspected) | Plain's own live widget: "Hey there, how can we help?" with Ask a question, Share feedback, Talk to sales, "Powered by Plain"; behind it a thread with an AI-agent note showing "2 sources" |
| `19-helpscout-docs-beacon.png` (inspected) | Help Scout "Scout" AI assistant panel: labelled "AI assistant", intro message, suggested prompts absent, input "Ask a question...", Close button |
| `20-plain-thread-ui.png` (inspected) | Plain thread view: thread details panel (company, customer, status, assignee, priority, labels, tier), agent sessions, account data (ARR, balance), reply / add note / Ask Sidekick bar |
| `21-pylon-console.png` (inspected) | Pylon natural-language setup: "Route all emails about payments to the finance team", "Turn on AI summaries" |
| `22-zendesk-ai-agents-scroll.png` (inspected) | Zendesk AI agents "Recommendations" (topics identified, estimated automation, generate procedure); chat launcher bottom right |
| `01-intercom-home.png`, `02-fin-ai.png` | Intercom and Fin marketing pages |
| `03-helpscout-beacon.png`, `16-helpscout-ai.png` | Help Scout Beacon (cookie banner overlaps) and AI features pages |
| `04-zendesk-messaging.png`, `15-zendesk-ai-agents.png` | Zendesk messaging and AI agents pages |
| `06-plain-home.png`, `07-pylon-home.png` | Plain and Pylon home pages |
| `09-hubspot-livechat.png` | HubSpot live chat page |
| `10-workspace-gemini.png` | Google Workspace AI page |
| `12-shortwave-ai.png`, `13-superhuman-ai.png` | Shortwave and Superhuman home pages |

Not captured: Front chat and the Microsoft 365 Copilot page returned 404 (removed). Intercom's Messenger and Crisp's widget did not load in the headless browser (no screenshot kept).

---

## 7. Gaps and caveats

- I could not read the live Anthropic sub-processor list or trust centre (JavaScript-rendered); confirm directly before updating our list.
- EDPB Opinion 28/2024: only the metadata page was readable; conclusions not reviewed.
- Front chat, Zendesk messaging UX details, Superhuman AI privacy and Microsoft Copilot-in-Outlook specifics were not verified from primary pages (Microsoft points come from search results that partly conflict on what Chat can access).
- Whether Intercom Messenger continues a conversation by email was not found in official docs; the email-continuation pattern here is supported by HubSpot's email capture and Help Scout's email collection, plus my design.
- All cost numbers for build and vendor totals depend on the stated assumptions (2 conversations per workspace per month, 60% AI resolution, 40% handoff). Real onboarding-month volume will be higher. Re-run once we have two weeks of data.
- I read the admin repo README, `docs/operator-api.yaml` and `CONTRACT.md` only to ground the integration points. No code was changed.

## Source list

Intercom: [pricing](https://www.intercom.com/pricing), [Fin explained](https://www.intercom.com/help/en/articles/7120684-fin-ai-agent-explained), [reply times](https://www.intercom.com/help/en/articles/732436-share-your-expected-response-time), [office hours](https://www.intercom.com/help/en/articles/3305941-define-office-hours-and-reply-times-for-your-teams), [fin.ai](https://fin.ai/). Zendesk: [pricing](https://www.zendesk.com/pricing/), [AI agents](https://www.zendesk.com/service/ai/ai-agents/). Help Scout: [pricing](https://www.helpscout.com/pricing/), [AI Answers and Beacons](https://docs.helpscout.com/article/1772-about-ai-answers-beacons-and-ai-agents), [AI transparency](https://www.helpscout.com/company/legal/ai-transparency/). Crisp: [pricing](https://crisp.chat/en/pricing/). Plain: [home](https://www.plain.com/), [pricing](https://plain.com/pricing). Pylon: [pricing](https://www.usepylon.com/pricing). HubSpot: [live chat](https://www.hubspot.com/products/service/live-chat). Google: [Gmail Gemini help](https://support.google.com/mail/answer/14355636), [Workspace FAQ](https://knowledge.workspace.google.com/admin/gemini/gemini-for-google-workspace-faq). Microsoft: [Copilot privacy](https://learn.microsoft.com/copilot/privacy-and-protections), [enterprise data protection](https://learn.microsoft.com/en-us/copilot/microsoft-365/enterprise-data-protection). Shortwave: [security](https://www.shortwave.com/security/). Anthropic: [pricing](https://platform.claude.com/docs/en/about-claude/pricing), [commercial terms](https://www.anthropic.com/legal/commercial-terms), [DPA](https://www.anthropic.com/legal/data-processing-addendum), [subprocessors](https://www.anthropic.com/subprocessors), [retention](https://privacy.claude.com/en/articles/7996866-how-long-do-you-store-my-organization-s-data). OWASP: [LLM01 prompt injection](https://genai.owasp.org/llmrisk/llm01-prompt-injection/). EDPB: [Opinion 28/2024](https://www.edpb.europa.eu/our-work-tools/our-documents/opinion-board-art-64/opinion-282024-certain-data-protection-aspects_en).
