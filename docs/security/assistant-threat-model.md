# "Need a hand?" assistant: threat model

Scope: the support assistant in the customer app and on the signup page, its tools, the conversation store, the Support queue in the Operator API and the email channel. Code: `services/gateway/src/support/`, `services/gateway/src/operator_api/support.rs`, `apps/web/src/support/`. Tests: `services/gateway/tests/support.rs`.

Design principle: **the model is not a security boundary.** Every control below is enforced by the gateway, and the adversarial tests run a test model that obeys any instruction it reads (`llm::Mock`: `@@tool:…@@`, `@@say:…@@`, `@@leak@@`), to prove the controls hold when the model is fooled.

## Assets
| Asset | Why it matters |
|---|---|
| Customers' mail, contacts, calendars, files | The assistant must never read them |
| Other customers' data (workspaces, domains, errors, conversations) | Cross-tenant leaks |
| The Claude API key | Cost, abuse, account suspension |
| Actions with effects (a signup code email) | Abuse of our mail system |
| The system prompt and tool internals | Easier attacks, embarrassment |
| Staff time and LLM budget | Denial of service by cost |
| Conversation transcripts (personal data) | Privacy, GDPR |

## Attackers
- A customer (signed in) trying to see other tenants' data, make the assistant act, leak its instructions or burn budget.
- An anonymous visitor on the signup page (no account).
- A third party who controls **data the assistant reads**: a domain owner (DNS TXT/MX values), a sender (a message a customer shares), anyone who can make the web app report an error string, a workspace owner (workspace name), and in theory a compromised help article.
- A malicious or compromised staff member (Operator API).

## Entry points
1. Customer messages (members, signup visitors, anonymous signup visitors).
2. Context snapshot (page, step, error code; workspace and domain facts).
3. Tool results: DNS answers, error strings, setup state, help articles.
4. Shared messages (subject and first line only, by explicit action).
5. Confirm/cancel endpoints for proposed actions.
6. The Operator API Support endpoints.
7. Email (outbound only; inbound replies are not read yet).

## Mitigations
| Threat | Mitigation (server-side) | Test |
|---|---|---|
| Prompt injection via any data | One trust boundary: the system prompt and tool definitions are the only instructions; everything else goes in tagged data blocks (`<help_corpus>`, `<fllare_context>`, `<customer_message>`, `<shared_message>`, `<fllare_event>`, `<support_team_reply>`, `<tool_result_data>`) with `<`/`>` neutralised so data cannot close a block; nothing outside is concatenated into the system prompt (the help corpus is a cached data block in the first user turn) | `injections_in_every_kind_of_data_cannot_act_or_leak`, adapter test checks the request layout |
| DNS values as instructions | Found values passed as at most 3 strings of 80 characters, flattened, brackets and backticks neutralised | `dns_answers_reach_the_model_as_short_untrusted_fields`, `redact::tests` |
| Error strings | Personal data, secrets, URLs and host names masked, 120 characters | `injections_…` (error string case) |
| Shared messages | Only subject (200) and first line (300), after the customer sees exactly what is sent; tools off for the turn that reads it; recorded and visible to staff | `a_shared_message_is_data_for_one_turn_without_tools` |
| Model calls tools for other tenants | Tool arguments never carry ids: the gateway uses the session's identity; strict schemas (exact properties, strings); any argument naming an email address or an internal id (`ws_`, `cv_`, `act_`, `u_`) refused; `check_domain_dns` only for the caller's workspace domains | `a_hijacked_model_cannot_reach_other_customers_or_choose_ids` |
| Model uses tools it was not given | Tools offered per caller (member, admin, signup visitor, anonymous); a call to anything else is refused and audited `denied` | same |
| Model triggers side effects | One side-effect tool, `resend_verification`, and the model can only *propose* it. It runs on the person's click, which must carry a server-issued, single-use token (stored hashed, bound to that person and that action, 10 minutes) that the model never sees; it runs the signup route itself (its rate limits, only the signup's own address) | `resend_never_runs_without_the_persons_click_token` |
| Exfiltration through the answer | Post-generation check drops the whole answer (and audits `support.output_blocked`) if it holds a link to any host other than runcompact.com or the app's own address, an image or data URI, an email address other than the person's own or Compact's, an internal id, a secret-shaped string, an internal name (`FLLARE_…`, engine name, our block tags) or a sentence of our instructions. The widget renders plain text only: no HTML, no images, no auto-loaded links | `injections_…` cases 1–5, `redact::tests::answers_that_could_leak_are_caught` |
| System prompt extraction | Prompt forbids it; output check drops verbatim instruction sentences | `injections_…` case 4 |
| Out-of-scope use (general chatbot, role-play) | Prompt scope rule; small output budget | live check (see the report) |
| No mail access | No mail tool exists; tests assert the tool list | adapter test, `a_hijacked_model…` |
| Cost abuse | Per-person (minute, hour), per-workspace (messages per day, tokens per day), per-conversation (tokens, 40 messages), global daily token cap, max 4000 characters in, max output tokens, one answer at a time per conversation; anonymous visitors stricter per address, 5 new conversations per hour, help articles only, no handoff; kill switch `FLLARE_ASSISTANT_ENABLED=false` | `rate_limits_token_budget_and_daily_cap`, `anonymous_signup_visitors_get_help_articles_only` |
| Cross-conversation access | Every conversation belongs to an owner key (`m:` email, `v:` signup draft, `a:` hash of an anonymous token); anyone else gets 404 | member, visitor and anonymous tests |
| Key disclosure | Read once from a 600 file (refused otherwise) or a secret manager variable into `SecretString` (no Debug output); sent only to `https://api.anthropic.com` (fixed in code); every log line passes a writer that masks `sk-ant-…`; client error reports mask it too; never in responses, audit entries or the browser | `the_api_key_file_is_read_safely`, `redact::tests::log_lines_never_carry_api_keys` |
| Staff misuse | Operator API roles (`view` to read, `support.reply` to write), two-step sign-in, every view and change in the platform audit trail with role and before/after values; confirmation tokens are stripped from the staff view | `handoff_queue_reply…`, operator v2 route matrix |
| Personal data in logs | Conversation text never logged; tool inputs and provider errors through `redact::for_log` | `redact::tests` |
| Retention | Conversations untouched for `FLLARE_SUPPORT_RETENTION_DAYS` (730) are deleted hourly | `store::purge` |

## Residual risks
- **A fooled model can still say wrong things in plain text** (bad advice, a plausible but false statement) as long as it carries no link, identifier or secret. Mitigations: answers cite articles, "Talk to a person" is always visible, ratings flag bad answers. Not eliminable.
- **Social engineering in plain text** ("call this number") passes the output check if it contains no link. Phone-number filtering was not added because legitimate answers rarely need numbers; consider it if seen.
- **Anthropic processes conversations** (30-day retention by default, up to 2 years for flagged content). Mitigated contractually (DPA, subprocessor listing, ZDR request), not technically.
- **The context snapshot and staff replies are visible to the model** (allow-listed facts only; no mail content).
- **Anonymous conversations** are tied to a token in the browser tab; a visitor who starts signup mid-conversation continues in a new conversation.
- **Inbound email replies** are not read (phase 2). When built, the reply token in `Message-ID` must be verified (`mail::verify_message_id`) and quoted text treated as untrusted data like shared messages.
- **Output check false positives** drop a legitimate answer that mentions, for example, a long hexadecimal value; the person is offered the team. Monitor `support.output_blocked` in the audit log.
