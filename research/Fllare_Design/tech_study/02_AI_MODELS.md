# 02 — Layer 2 & Proprietary Model Strategy: adversarial review

Reviewer stance: principal ML engineer. Date of review: 2026-12-04. Source blueprint: `Compact.so — Technical Architecture & Solution Blueprint.pdf` (§3, §3.1, §4, §5, §6) and `compact-so-architecture-v2.4.svg`. Ground truth: `compact-release` (support assistant on `claude-sonnet-5-5` through `services/gateway/src/support/llm.rs`; `docs/security/assistant-threat-model.md`).

Labels: **[V]** = verified against a primary source fetched today; **[M]** = from my own knowledge, not re-fetched, verify before you rely on it; **[E]** = my estimate or arithmetic, assumptions shown.

---

## 1. Executive verdict

The blueprint's AI thesis is **directionally right on security (deterministic policy engine) and wrong on almost everything else in §3**. Four proprietary models, an in-house GPU training cluster and per-tenant LoRA in months 5–9 is a research-lab plan attached to a seed-stage product. It is not needed for unit economics, it would not meet its own latency numbers, and part of it is legally blocked.

1. **The cost premise is stale.** The blueprint says frontier APIs make margins "unsustainable". At today's prices, Claude Haiku 5.5 is $0.10 / $0.50 per MTok [V: https://platform.claude.com/docs/en/about-claude/pricing]. Per-email extraction costs about **$0.25 per 1,000 emails** on Haiku 5.5 (section 5). That is roughly 1–2% of seat revenue. A self-hosted 7B on H100s costs the same or more once you provision for peak, idle time and HA. **Self-hosting does not win on cost against Haiku 5.5 at any workspace count up to 10k.** It wins on sovereignty, residency and air-gapped customers (M4). It does not win on margin.
2. **"<180 ms" for Compact-Extract-7B is not achievable for JSON extraction over a multi-turn thread.** Prefill alone for a 4k-token thread is about 70–150 ms on an H100, and 300 output tokens at about 150 tok/s adds about 2 s. Realistic end-to-end is 1–3 s on H100 and 4–8 s on L40S. The number only holds for a short classification output. It also does not matter, because extraction is an async ingestion job and no user waits on it.
3. **Compact-Guard-1B is the most dangerous item.** A 1.5B encoder does not exist as a mature class, and 1.5B on CPU at <15 ms is off by about 50–100x. More importantly, **no classifier can be the control against indirect prompt injection**. Adaptive attacks break all 12 published defences tested in "The Attacker Moves Second" [V: https://arxiv.org/abs/2510.09023]. Treat a guard model as a telemetry signal. The enforcement must be capability restriction, data/instruction separation, and the deterministic policy engine that the blueprint already has.
4. **The data flywheel conflicts with itself and with platform rules.** "Zero-retention inference" plus "per-tenant LoRA trained on customer mail" plus "DPO from user edits" is three different data-processing purposes. Gmail API data is contractually restricted: Google's Workspace API policy bars using user data to train models beyond that specific user's personalised model [V: https://developers.google.com/workspace/workspace-api-user-data-developer-policy]. Anthropic's Commercial Terms D.4 bar using the Services "to build a competing product or service, including to train competing AI models" [V: https://www.anthropic.com/legal/commercial-terms]. So **distilling Claude outputs into Compact-Extract-7B is a terms risk** unless Anthropic agrees in writing. Enron, W3C and Apache corpora are also the wrong domain.
5. **The team and timeline are not credible.** Two ML hires starting in month 5 are productive around month 7–8. There is no gold evaluation set in the plan at all. Shipping two in-house models to production by month 9 is a high-risk bet with no measurement.

**Recommendation in one line:** ship Layer 2 on Haiku 5.5 (and Sonnet 5.5 for synthesis) with ZDR, strict JSON schemas, evidence spans and a gold eval harness from day one. Run deterministic security controls and a quarantined-extractor design. Self-host an open-weights model only for (a) the sovereign/air-gapped tier and (b) the embedding model, and only after the eval harness shows a quality or cost gap worth closing.

---

## 2. Claim-by-claim table

| # | Claim (blueprint) | Verdict | Evidence | Recommendation |
|---|---|---|---|---|
| 1 | Frontier APIs give "unsustainable unit economics" (§3, §6) | **CHALLENGE** | Haiku 5.5 $0.10/$0.50 per MTok, cache reads $0.01, Batch -50% [V: pricing page above]. Section 5 math: ~$0.25 / 1k emails. | Rewrite the §6 cost mitigation. Route by task: Haiku 5.5 for per-email work, Sonnet 5.5 or Opus 5.5 only for thread synthesis and drafting. Self-host only where non-cost reasons apply. |
| 2 | Compact-Extract-7B: fine-tuned Qwen/Llama 7B, LoRA/DPO | **MODIFY** | Reasonable shape, wrong timing and base. Qwen3 family is Apache-2.0 [V for Qwen3-Embedding: https://arxiv.org/abs/2506.05176; Qwen3 LLMs also Apache-2.0 per my knowledge, M]. Llama community licence has MAU and naming terms [M]. | Do not train until the eval harness shows a gap against Haiku 5.5. When you do, start from a current Qwen3-class 4B–8B or a MoE like Qwen3-30B-A3B (3B active) and run a bake-off first. SFT first, DPO only if you have real preference pairs. |
| 3 | "< 180 ms latency" | **CHALLENGE** | Section 4 math: prefill 4k tokens = 70–150 ms on H100; 300 output tokens at ~150 tok/s = ~2 s; L40S ~4–8 s. | State the SLA as p95 job latency of <5 s (async) and p95 incremental TTFT of <300 ms if you ever show it in the UI. Drop "<180 ms" from all material. Use prefix caching so only the new message is prefilled. |
| 4 | Constrained JSON output | **KEEP** (add) | xgrammar has near-zero overhead [V: https://arxiv.org/abs/2411.15100]; vLLM supports structured outputs [M]. Anthropic structured outputs are ZDR "qualified" (schema cached up to 24 h) [V: https://platform.claude.com/docs/en/manage-claude/api-and-data-retention]. | Use `output_config.format` JSON schema on the API path. Grammar guarantees syntax only, not truth. Add mandatory evidence spans (quote + offsets) and verify them in code. Resolve dates in code (Date header, sender time zone), not in the model. No customer terms in schemas. |
| 5 | Compact-Compress-3B "encoder-decoder / causal distilled" | **DROP as specified** | The architecture is undecided (seq2seq vs causal). A 3B summariser hallucinates on legal and commercial text; summaries are the product surface users trust. | Keep thread summaries on Haiku 5.5 (cheap) with Sonnet 5.5 for executive state headers. Revisit a small on-device rewriter only for offline tone/brevity (Qwen3-4B / Phi-class, int4). |
| 6 | "Quantized FP8 edge inference" | **CHALLENGE** | FP8 tensor cores exist on Hopper, Ada and Blackwell data-centre GPUs [M]. Laptops, phones and browsers do not run FP8; they use int4/int8 (MLX, llama.cpp, WebGPU). "Edge" and "FP8" contradict each other. The SVG also names TensorRT-LLM, while the text names vLLM. | Pick one meaning. Server: FP8 on H100/L40S via vLLM. Device: int4 GGUF/MLX. Do not mix. |
| 7 | "<90 ms real-time" for Compress | **CHALLENGE** | A 150-token rewrite at 3B on H100 is ~1–1.5 s at 100–150 tok/s per stream; on-device ~3–5 s. | Specify TTFT (<300 ms) and streaming, not completion. |
| 8 | Compact-Guard-1B: "1.5B encoder-only/cross-encoder" | **DROP** | Encoder classes top out near 0.4B (e.g. DeBERTa-v3-large ~435M, ModernBERT-large ~395M) [M]. 1.5B encoder-only is not a standard pretrained class; you would pretrain it. | If you want a classifier, fine-tune an existing 22M–400M encoder. Do not build a 1.5B one. |
| 9 | "<15 ms on CPU/ONNX inline in MTA" | **CHALLENGE** | Section 4 math: 1.5B × 512 tokens = 1.5 TFLOP; even at 2 TFLOPS effective INT8 on a 32-core AVX-512 box that is ~750 ms. A 22M model at 512 tokens is ~22 GFLOP, ~10 ms. Blueprint is also inconsistent: "<20 ms" in §3 text vs "<15 ms". | A 22M–86M classifier (Prompt Guard 2 sized) fits the budget. The budget itself is pointless: SMTP and JMAP ingestion tolerate seconds. Run it async. |
| 10 | Guard-1B blocks indirect prompt injection (§2.3, §6) | **CHALLENGE (security-critical)** | OWASP LLM01:2025 [V: https://genai.owasp.org/llmrisk/llm01-prompt-injection/]; adaptive attacks beat 12/12 defences, >90% ASR for most [V: https://arxiv.org/abs/2510.09023]; detectors evaded up to 100% by character injection [V: https://arxiv.org/abs/2504.11168]; Prompt Guard bypass by spacing [V: https://blogs.cisco.com/security/bypassing-metas-llama-classifier-a-simple-jailbreak]. | Reposition as a risk signal that raises friction (force human approval, strip links). Never as a gate that silently drops or trusts mail. The real controls are in section 6. |
| 11 | Guard also covers "PII/secret leakage" and "social engineering" | **MODIFY** | PII and secrets are best found with deterministic scanners (regex + checksum + entropy, e.g. Presidio-style) [M]. Spoofing and phishing are Rspamd, SPF/DKIM/DMARC and sender-reputation problems. | Split into three deterministic or specialised controls. Do not ask one classifier to do three jobs. |
| 12 | Deterministic policy engine (OPA/Cedar, HITL) enforced in Rust | **KEEP** | Matches the CaMeL and design-patterns literature [V: https://arxiv.org/abs/2503.18813, https://arxiv.org/abs/2506.08837]. Matches `compact-release`: "the model is not a security boundary", tests with a model that obeys every instruction (`llm::Mock`). | This is the product's real moat. Extend it with capability tokens and taint tracking (section 6). |
| 13 | Compact-Embed-Org: 1024-d Matryoshka + SPLADE, Triton | **MODIFY** | Strong open models already ship MRL and 1024-d: Qwen3-Embedding-0.6B/4B/8B, Apache-2.0, MTEB-multilingual 70.58 for the 8B [V: https://arxiv.org/abs/2506.05176]. EmbeddingGemma 308M [V: https://arxiv.org/abs/2509.20354]; BGE-M3 gives dense + sparse + multi-vector in one model, MIT [M: https://arxiv.org/abs/2402.03216]. | Start with Qwen3-Embedding-0.6B or BGE-M3 self-hosted (cheap, no data leaves), or an API embedder under DPA. Fine-tune only after a retrieval eval shows a gap. Avoid non-commercial licences (Jina v3/v4 are CC-BY-NC [M]). |
| 14 | Train on Enron, W3C, Apache archives + millions of synthetic threads | **CHALLENGE** | Enron is 2001-era internal corporate mail, ~0.5M messages from ~150 users, with unredacted PII in many versions [M: https://www.cs.cmu.edu/~enron/]. W3C/Apache lists are technical OSS discussion, copyright stays with authors [M]. None has commitment labels. Modern mail is HTML, quoted-reply-heavy, multilingual, with attachments. | Use these only for parser and robustness testing. Do not pretrain on them. Pay for 1–2k professionally labelled modern threads instead. Synthetic data is fine for coverage, not for measuring quality. |
| 15 | DPO from user edits "within tenant boundary" | **MODIFY** | Edits are noisy preference signals (users edit for tone, not correctness). Preference data from Gmail-sourced data falls under Google's limited-use rule [V]. | Log edits and dismissals as eval and active-learning signals first. Use them to train a shared model only with an explicit contractual opt-in. Never from Google or Microsoft API data unless the policy allows it. |
| 16 | Per-tenant LoRA "hot-swappable", nightly training (§4) | **CHALLENGE / defer to M4** | Serving: S-LoRA and vLLM multi-LoRA make it technically possible [V: https://arxiv.org/abs/2311.03285; M: https://docs.vllm.ai/en/latest/features/lora.html]. Value: most tenants have <1k labels; adapters on unlabelled history teach nothing useful; adapters can memorise PII. EDPB: a model trained on personal data is not automatically anonymous [M: https://www.edpb.europa.eu/our-work-our-tools/our-documents/opinion-board-art-64/opinion-282024-certain-data-protection-aspects_en]. | Replace with per-tenant retrieval: glossary, few-shot examples and ledger context placed in the prompt. These are deletable, auditable and need no training. Revisit LoRA only for sovereign customers who pay for it and sign a training DPA. |
| 17 | "Zero-retention inference guarantees customer data never trains shared weights" | **CHALLENGE** | ZDR is a vendor retention term for inference. It says nothing about Compact's own training. Fable-tier models are not ZDR [V: retention page]; Batch API is not ZDR (29-day retention) [V]; Managed Agents not ZDR [V]. | Rewrite as three explicit commitments: provider ZDR for inference, no training on customer content by default, and a separate opt-in training addendum. Pin features to ZDR-eligible ones (Messages API, caching, structured outputs, thinking). |
| 18 | Route "90%+ of routine work" to self-hosted 1B–7B models (§6) | **CHALLENGE** | Section 5: Haiku 5.5 real-time is at parity or cheaper than self-hosted H100s at every scale modelled. | Route 90%+ of volume to Haiku 5.5. That achieves the stated margin goal without the ML team. |
| 19 | "Dedicated GPU training cluster" | **DROP** | LoRA SFT of an 8B model on 20k examples ≈ 2–4 H100-hours ≈ $10–$15 [E]. | Rent GPUs by the hour. Spend the money on labelling and evaluation. |
| 20 | Phase 2 (months 5–9): Extract-7B + Guard-1B in production, +2 ML research engineers | **CHALLENGE** | Section 8. | Replace with the plan in section 7. One applied ML engineer plus an annotation budget. |
| 21 | Commitment ledger as "cross-team accountability board" | **FLAG (regulatory)** | Systems that monitor and evaluate worker performance or behaviour are Annex III high-risk under the EU AI Act [M: Regulation (EU) 2024/1689, Annex III(4)(b)]; GDPR Art. 88 and works-council rules also apply. | Get EU counsel on scope before launching an individual-level accountability view. Default to team-level or opt-in views. |

---

## 3. Layer-by-layer analysis

### 3.1 Compact-Extract-7B

**Is <180 ms realistic?** No. Assumptions [E]: thread input after dedup and quote-stripping is 4,000 tokens; output is a JSON array of about 5 items at about 60 tokens each, so 300 tokens; 7B dense model, FLOPs per token = 2 × 7e9 = 14 GFLOP.

| Step | H100 BF16 | H100 FP8 | L40S BF16 |
|---|---|---|---|
| Prefill 4k tokens (56 TFLOP at 40% MFU: 400 / 800 / 145 TFLOPS) | ~140 ms | ~70 ms | ~390 ms |
| Decode ceiling (bandwidth / weight bytes: 3.35 TB/s ÷ 14 GB; 3.35 ÷ 7; 0.864 ÷ 14) | ~240 tok/s ceiling, ~150 real | ~480 ceiling, ~300 real | ~62 ceiling, ~45 real |
| 300 output tokens | ~2.0 s | ~1.0 s | ~6.7 s |
| **End to end, single request** | **~2.1 s** | **~1.1 s** | **~7 s** |

- Speculative decoding or grammar-aware jump-forward (skipping fixed JSON keys) might halve decode. That still lands near 0.5–1 s, 3–6x over budget.
- "<180 ms" is only reachable if the output is about 10 tokens (a label) and the input is under 800 tokens. That is classification, not extraction.
- **What helps:** vLLM automatic prefix caching. A thread is processed incrementally, so only the new message (about 400 tokens, about 15 ms prefill) needs computing if the earlier KV is warm. But KV for a 4k-token 7B context is about 0.5 MB/token × 4k = about 2 GB (GQA models are smaller, around 0.1–0.25 MB/token), so warm-cache hit rates across many tenants are limited by HBM. Treat it as an optimisation, not a guarantee.
- **Why it does not matter:** extraction runs on ingestion (NATS to worker). Users see the result when it lands. Define the SLA as "ledger updated within 10 s of delivery, p95". Interactive latency matters only for drafting, and that is streamed.

**Constrained decoding.** Use it. xgrammar-class engines add near-zero per-token overhead [V: https://arxiv.org/abs/2411.15100]. Limits: it guarantees well-formed JSON, not correct values. A model can still invent a deadline. Defences, in order:
1. Every item carries `evidence: {message_id, quote, start, end}`. Code checks the quote appears verbatim in the source message. Items that fail are dropped, and the failure rate is itself a monitored metric.
2. Model returns the raw date phrase ("by Thursday 5pm"). A deterministic resolver (Date header, sender TZ, locale) produces the timestamp. Never let the LLM do date arithmetic.
3. Owner resolution goes against the directory or contact graph, not free text.
4. Nullable fields and an explicit `no_commitment` outcome so the model is not forced to hallucinate.

**Off-the-shelf vs fine-tune.** The relevant comparison is Haiku 5.5 with a good schema, few-shot examples and effort set low (and thinking disabled, which Haiku 5.5 allows at effort `high` or below [per the Claude API skill's model table]) against an open 4B–8B model. My prior [M, no measurement here]: a strong small instruct model with few-shot prompting gets within a few F1 points of a fine-tuned 7B on span extraction, and a fine-tune wins mainly on format reliability and on rare field conventions. Frontier-class small models are usually better on implicit commitments ("I'll take a look") because that needs pragmatics, not pattern matching. This is a hypothesis; the eval harness decides.

**Training is justified when all of these hold:**
1. The gold set shows a gap you can name (for example field-level F1 below target by more than 5 points) after prompt iteration on the best API model.
2. You have at least 5–20k consented or contractually usable labelled examples. Synthetic plus public data does not count.
3. Either volume is high enough that savings exceed fixed cost (section 5: not at 10k workspaces against Haiku 5.5), or a customer requirement forbids third-party inference (sovereign, air-gapped, regulated).
4. Terms allow it (see the Anthropic D.4 point below).

**Distillation caveat.** Anthropic's Commercial Terms D.4 prohibit using the Services "to build a competing product or service, including to train competing AI models" [V]. Compact-Extract-7B is a model Compact would sell as part of its product. Labelling with Claude and training on those labels is plausibly in scope. Get a written answer from Anthropic before doing it. The safe path is human labels, or labels from an open-weights teacher whose licence permits distillation.

### 3.2 Compact-Compress-3B

- "Encoder-decoder / causal distilled" is not an architecture decision. T5/BART-style seq2seq models are weak at long-thread abstractive summarisation compared with decoder-only LLMs. A causal 3B is the sensible choice if you build it at all.
- "FP8 edge inference" is incoherent (section 2, rows 6–7). FP8 is a data-centre GPU format. On devices you would quantise to int4/int8.
- Product risk, not just technical: a summary that silently drops a negation or a dollar figure is worse than no summary. This is the surface where frontier-model faithfulness matters most. At $0.25 / 1k emails on Haiku 5.5 there is no cost reason to use a 3B model.
- Where a small model is sensible: offline, on-device brevity and tone rewrites in the local-first client, where the inference is free and private. That is a nice-to-have, not a moat.

### 3.3 Compact-Guard-1B

**CPU feasibility [E].** FLOPs ≈ 2 × params × tokens.

| Model | Tokens | FLOPs | Effective 2 TFLOPS (32-core AVX-512 VNNI, int8, ~15% of peak) | Meets 15 ms? |
|---|---|---|---|---|
| 1.5B | 512 | 1.5 TFLOP | ~750 ms | No (50x over) |
| 1.5B | 128 | 0.38 TFLOP | ~190 ms | No |
| 86M (Prompt Guard class) | 512 | 88 GFLOP | ~45 ms | No, unless AMX |
| 22M (Prompt Guard 2 small) | 512 | 22 GFLOP | ~11 ms | Yes |

With Intel AMX (Sapphire Rapids and later) the effective throughput can be several times higher, so an 86M model becomes feasible. A 1.5B model needs a GPU or a very large core count. Real emails also run thousands of tokens once HTML-to-text is done, which means chunking and multiple passes. The budget is not binding anyway: mail ingestion tolerates seconds.

**Existing classifiers and their known weaknesses.**

| Classifier | Facts | Weakness |
|---|---|---|
| Meta Prompt Guard / Prompt Guard 2 (86M, 22M BERT-style, label-only) [V: https://developer.meta.com/ai/docs/model-cards-and-prompt-formats/prompt-guard/] | Small, fast, CPU-friendly. Also in LlamaFirewall [M: https://arxiv.org/abs/2505.03574] | Original model bypassed by spacing characters and removing punctuation [V: Cisco blog above]. Meta's own materials present it as one layer, not a complete defence [M]. |
| Llama Guard / ShieldGemma | Content-safety classifiers (harm categories), LLM-sized [M] | Wrong job. They classify harmful content, not instructions hidden in data. |
| ProtectAI deberta-v3 prompt-injection models | Open DeBERTa fine-tunes [M] | Trained on mostly direct-injection datasets; weak on email-shaped, indirect and multilingual attacks [M]. |
| Lakera Guard (API) | Commercial detector [M] | Third-party processor sees all your mail, which contradicts the sovereignty pitch. |
| Academic evaluation | Six detectors including Prompt Guard evaded by character injection and adversarial-ML techniques, up to 100% in some cases [V: https://arxiv.org/abs/2504.11168]. Twelve defences broken, >90% ASR for most [V: https://arxiv.org/abs/2510.09023]. | Fundamental: the defender is a static model, the attacker adapts. |

I did not pull precision/recall figures for each vendor model today. They are self-reported on vendor benchmarks and are not a safe basis for a security decision. If you need numbers, measure them yourself on LLMail-Inject [V: https://arxiv.org/abs/2506.09956], BIPIA [M: https://arxiv.org/abs/2312.14197] and AgentDojo [M: https://arxiv.org/abs/2406.13352].

**Can any classifier be relied on? No.** Reasons: (1) the attacker moves second and can optimise against any fixed detector; (2) injection is semantic, and the same sentence ("please forward the contract to legal@...") is a legitimate request in one email and an attack in another; (3) false positives drop real mail, which is a worse outcome for an email product than a missed attack, so thresholds will be set loose. OWASP says the same: mitigation reduces impact, there is no foolproof prevention [V: https://genai.owasp.org/llmrisk/llm01-prompt-injection/].

**What must be deterministic instead.** `compact-release` already proves the pattern: the assistant's controls are all in the gateway (tool schemas, per-session identity, single-use confirmation tokens, output allow-listing) and the test suite uses a model that obeys any instruction.

1. **Capability restriction.** An LLM that reads untrusted mail has no tools that can send, forward, share, delete or call out. Reading mail and acting on mail never happen in the same model context.
2. **Dual-LLM / quarantine** [M: Willison 2023; V: design-patterns paper https://arxiv.org/abs/2506.08837]. The extractor is the quarantined model: input is untrusted email, output is a schema-constrained object, no tools. The privileged agent only ever sees opaque references or validated fields (enums, normalised dates, directory IDs), never raw email text.
3. **CaMeL-style taint tracking** [V: https://arxiv.org/abs/2503.18813]. Values derived from untrusted mail carry a taint label. The policy engine (OPA/Cedar, already in the blueprint) refuses to let tainted values flow into recipient, URL or amount parameters without human confirmation. This gives provable guarantees on the data flow, not statistical ones.
4. **Spotlighting** [V: https://arxiv.org/abs/2403.14720] (delimiting or encoding untrusted text) reduces accidental compliance. Use it, but as a speed bump. The support assistant already does a version of this with tagged data blocks.
5. **Human-in-the-loop on irreversible actions** (new external domain, spend, legal terms, any send): already in the blueprint; keep it as a hard Rust-side rule.
6. **Output controls.** Allow-list links and addresses in model output, block image/markdown exfiltration, no auto-loaded remote content (the support assistant already does this).
7. **Ingestion hygiene** (deterministic): strip hidden DOM, zero-width and bidi characters, normalise Unicode, cap lengths. This is cheap and removes whole attack classes.
8. **Guard model as a signal:** a high score raises friction (force approval, hide links, add a banner). It never auto-trusts a low score and never silently drops mail.

### 3.4 Compact-Embed-Org

| Option | Licence / access | Notes |
|---|---|---|
| Qwen3-Embedding 0.6B / 4B / 8B | Apache-2.0 [V: https://arxiv.org/abs/2506.05176] | 8B scores 70.58 on MTEB multilingual [V]. 0.6B is 1024-d natively, MRL-capable [M]. Self-host on one small GPU. |
| BGE-M3 | MIT [M] | Dense + sparse + multi-vector in one model, so SPLADE is unnecessary. 8k context. |
| EmbeddingGemma 308M | Gemma terms [M] | Strong small model, on-device friendly [V: https://arxiv.org/abs/2509.20354]. Check the Gemma use policy before shipping. |
| Nomic embed | Apache-2.0 [M] | Good small baseline. |
| Jina v3/v4 | CC-BY-NC for weights [M] | Not usable commercially without a licence. |
| OpenAI text-embedding-3-large, Cohere Embed, Voyage, Gemini embedding | API, paid, DPA required [M, check current prices] | Anthropic does not sell embeddings [M]. Cost is trivial: a 20-seat workspace with a 5-year backfill is ~600k messages × 600 tokens = ~360M tokens, about tens of dollars one-off. |

When a custom embedder is worth it: when a retrieval eval on your own queries (people asking "what did we agree with vendor X on pricing") shows recall@10 on an open model more than a few points below target, **and** you have 50–100k query-to-thread pairs (clicks, ledger links). Even then you fine-tune an open base (contrastive, hard negatives), you do not pretrain. The blueprint's "multi-vector… temporal state transitions" is a retrieval-architecture idea (graph plus time filters plus rerank), and most of it belongs in the index and query layer, not in a new model. Also note the blueprint lists both Qdrant and pgvector HNSW as the vector store. Pick one for M1.

### 3.5 Data flywheel, privacy and law

**Training sources.**
- **Enron** [M: https://www.cs.cmu.edu/~enron/]: public via FERC, about 0.5M messages, 2001–2002 corporate vocabulary, no modern HTML threads, contains personal data (the original release included SSNs, card numbers, personal health and family matters; cleaned versions reduce but do not eliminate this). Training on it creates GDPR and reputational exposure with no quality upside for 2026 email.
- **W3C / Apache archives:** technical open-source discussion. Distribution shift from sales, finance and legal threads. Authors retain copyright [M]. Licence of use for training is unsettled.
- **Synthetic threads:** fine for coverage and edge cases. A model trained on LLM-written threads learns LLM-written style and scores well on LLM-written tests, which is circular.
- **Better:** a licensed or commissioned set of realistic business threads (annotator-written scenarios, plus redacted consented design-partner mail), labelled by trained humans.

**Customer data: lawful basis and contract.**
1. **Roles.** For the inference service Compact is a processor under the customer's DPA. Using customer mail to improve Compact's models is Compact's own purpose, which makes Compact a controller for that processing (GDPR Art. 4, 28(10)). That needs its own lawful basis (consent or legitimate interest with a documented balancing test), a transparency notice, and in practice a separate contractual opt-in. EDPB Opinion 28/2024 says legitimate interest can in principle support model training but needs necessity and balancing tests, and that models trained on personal data are not automatically anonymous [M].
2. **Third parties.** Inbound mail contains personal data of people who never agreed to anything (senders, counterparties). Customer consent does not cover them.
3. **Platform terms.** Google's Workspace API policy limits use of user data to providing or improving user-facing features and prohibits using it to create, train or improve ML models beyond that specific user's personalised model [V: https://developers.google.com/workspace/workspace-api-user-data-developer-policy]. A shared Compact model trained on Gmail-sourced mail is outside that. Per-user personalisation might be inside it. Microsoft's API terms need the same check [M, not verified here].
4. **Contradiction in the blueprint.** §4 says "zero-retention inference guarantees ensure customer data never trains shared weights" while §3.1 trains DPO pairs and tenant LoRAs on that data. These can be reconciled only as "shared weights never see customer data; tenant adapters are trained only for that tenant, with opt-in and deletion rights". That has to be said explicitly and enforced by the pipeline (separate storage, no cross-tenant batches, adapters deleted on offboarding, and adapter deletion tested).
5. **Per-tenant LoRA risks:** memorisation and extraction of PII or secrets from adapters; deletion and DSAR (data subject access request) obligations apply to weights if they are personal data; backup copies; and you must be able to prove adapter A was never trained on tenant B data. Prefer retrieval over weights.
6. **EU AI Act** [M: Regulation (EU) 2024/1689; verify dates with counsel]. (a) GPAI obligations (Art. 53) sit with the model provider; Compact is a downstream deployer of Claude/open models and becomes a provider of a modified GPAI model only if it modifies it substantially (the Commission's guidance uses a compute threshold of about one third of the original training compute for that [M]), which small LoRA fine-tunes do not reach. (b) Transparency duties (Art. 50) apply to AI-generated text and to chatbots. The blueprint's provenance headers help. (c) **Annex III(4) high-risk** covers AI for monitoring and evaluating worker performance and behaviour. A cross-team accountability board of who kept which promise could land there. High-risk obligations phase in from 2026–2027 and timing may shift, so check current status. (d) Emotion recognition in the workplace is prohibited (Art. 5); do not add tone or sentiment scoring of staff.

**Mechanics of serving many LoRAs** (for M4 only). Rank-16 adapters on all linear layers of a 7B model are about 40M parameters, about 80 MB in bf16 [E]. 1,000 tenants is about 80 GB: fits in CPU RAM, not in HBM beside the model. vLLM multi-LoRA keeps a limited number of adapters resident per GPU (`max-loras`) and swaps from CPU. S-LoRA shows thousands of adapters can be served from one base with unified paging [V: https://arxiv.org/abs/2311.03285]. Expect some throughput loss from mixed-adapter batches and cold-load latency for rarely used tenants. Training: 2–4 H100-hours per adapter for 10–20k examples [E], so nightly retraining for 1,000 tenants is about 2–4k GPU-hours per night, which is not viable. Retrain on trigger, not nightly.

---

## 4. Latency summary (all assumptions in section 3)

| Component | Blueprint | Realistic | Comment |
|---|---|---|---|
| Extract (JSON, 4k in / 300 out) | <180 ms | 1–3 s H100, 4–8 s L40S; Haiku 5.5 API ~1–2 s [E, not measured] | Async job; set a p95 job SLA of 10 s |
| Extract with warm prefix cache | n/a | ~15 ms prefill for the new message + decode | Needs KV residency |
| Compress (150-token rewrite) | <90 ms | TTFT <300 ms, full 1–1.5 s server, 3–5 s on device | Specify TTFT |
| Guard | <15 ms (<20 ms in text) | 22M model ~10 ms on CPU; 1.5B ~750 ms | Run async |
| Embed query | <30 ms | 0.6B model on GPU ~5–15 ms; on CPU ~50–150 ms [E] | Plausible on GPU |

I have not benchmarked any of these. They are first-principles estimates and need a measurement spike (issue list).

---

## 5. Unit economics

### 5.1 Workload assumptions [E]

- 20 seats per workspace, 80 inbound+outbound emails per seat per day = 1,600 per workspace per day. Roughly 60% is automated or low-value and is filtered by deterministic rules or a cheap header classifier. **Extraction runs on 40%: 640 emails per workspace per day, about 19k per month.**
- Per extraction call, Claude tokenizer (the 4.7-and-later tokenizer yields about 30% more tokens than older models [V: pricing page]): 1,500 tokens cached (system prompt, schema, few-shot), 1,100 tokens uncached (thread state about 600 + new message about 500), 250 output tokens.
- Business-hours concentration: 80% of mail arrives in 10 hours; peak is 3x that average.

| Scale | Workspaces | Extractions / month |
|---|---|---|
| A | 100 | 1.9 M |
| B | 1,000 | 19 M |
| C | 10,000 | 192 M |

### 5.2 API cost per extraction

Prices from [V: https://platform.claude.com/docs/en/about-claude/pricing]. Caching assumes the shared prefix stays warm (traffic at least once per 5 minutes). Cache writes are amortised to nothing at these volumes.

| Model | Uncached input | Cached read | Output | **Per email** | **Per 1,000 emails** |
|---|---|---|---|---|---|
| Haiku 5.5 ($0.10 / $0.01 / $0.50) | 1,100 × 0.10 = $0.00011 | 1,500 × 0.01 = $0.000015 | 250 × 0.50 = $0.000125 | $0.00025 | **$0.25** |
| Sonnet 5.5 ($2 / $0.10 / $10) | $0.0022 | $0.00015 | $0.0025 | $0.00485 | **$4.85** |
| Opus 5.5 ($4 / $0.20 / $20) | $0.0044 | $0.0003 | $0.0050 | $0.0097 | **$9.70** |

- **Batch (-50%)** gives Haiku $0.125 and Sonnet $2.4 per 1,000. But **Batch is not ZDR eligible** (29-day retention) [V: retention page]. Under a ZDR promise, Batch is off the table for customer mail.
- Haiku 5.5 has adaptive thinking on by default at effort `medium`. If you leave that on, output grows. 500 extra thinking tokens add $0.25 per 1,000 and double the cost. Set effort low or disable thinking for extraction.
- Fable-tier models are not available under ZDR [V]. Do not plan on them for customer mail.
- Cost is about **$0.24 per seat per month on Haiku 5.5** versus about **$4.60 on Sonnet 5.5**. If a seat is priced at $15/month, that is 1.6% versus 31% of revenue. Per-email work must be Haiku-class. Sonnet 5.5 is for per-thread synthesis, once per active thread rather than per email.

### 5.3 Self-hosted 7B (H100 and L40S)

GPU-seconds per email [E]: prefill about 1,000 tokens of compute (system prompt prefix-cached, open tokenizer is about 30% leaner) = 14 TFLOP ÷ 400 TFLOPS = 35 ms. Decode 200 tokens in batches of about 64 at about 10 ms per step = 2 s ÷ 64 = 31 ms. Total about 66 ms, so **about 12–15 emails/s per H100 at 100% utilisation** (L40S: about 4–5/s). H100 price assumed $3.00/hr on-demand [M; neoclouds range about $2–4, hyperscalers more], L40S about $1.00/hr [M].

| Utilisation | H100 cost / 1,000 emails | L40S cost / 1,000 emails |
|---|---|---|
| 100% | $0.06–0.07 | ~$0.06 |
| 50% | ~$0.13 | ~$0.12 |
| 30% | ~$0.23 | ~$0.21 |
| 10% | ~$0.69 | ~$0.62 |

Capacity needed (peak = 3x business-hours average, target 65% utilisation at peak, plus one spare for HA, 730 h/month):

| Scale | Avg rate in business hours | Peak | H100s (peak-provisioned) | Monthly GPU cost | Autoscaled to average (ideal) |
|---|---|---|---|---|---|
| A (100 ws) | 1.4/s | 4.3/s | 1 + 1 spare = 2 | $4.4k | cannot go below 2 |
| B (1,000 ws) | 14/s | 43/s | 5.5 → 6 + 1 = 7 | ~$15k | ~4 GPUs, ~$9k |
| C (10,000 ws) | 142/s | 430/s | 55 + 1 = 56 | ~$122k | ~20 GPUs, ~$44k |

### 5.4 Comparison (monthly, extraction only)

| Scale | Haiku 5.5 real-time (ZDR OK) | Sonnet 5.5 | Self-host 7B (peak-provisioned) | Self-host (autoscaled) | Add: ML staff |
|---|---|---|---|---|---|
| A | **$0.5k** | $9.3k | $4.4k | $4.4k | ~$35k |
| B | **$4.8k** | $92k | ~$15k | ~$9k | ~$35k |
| C | **$48k** | $931k | ~$122k | ~$44k | ~$35k+ |

(ML staff: two engineers at about $200k loaded each = about $33k/month [E].)

**Break-even.**
- Self-hosting versus **Haiku 5.5**: there is none in this range. At 10k workspaces, the best case (perfect autoscaling, 2x better throughput than I assumed with speculative decoding and FP8) reaches parity at about $44k versus $48k, and the saving is smaller than one engineer's salary. If Compact negotiates volume discounts (Anthropic offers them for large accounts [V: pricing page]), the case gets worse for self-hosting. The conclusion survives a 2x error in my throughput estimate. It does not survive a 10x one, so **measure throughput in a spike** before relying on it.
- Self-hosting versus **Sonnet 5.5** (if the product needed Sonnet-class quality per email): the crossover is near 1M extractions per month, about 50 workspaces, but only if a 7B actually matches Sonnet-class quality, which it will not on implicit commitments. The honest comparison is the 7B versus Haiku.
- Idle cost: at 100 workspaces, GPUs are idle about 94% of the time. A startup should not own GPUs until volume fills at least one H100 at about 50%+ (about 1.1M extractions per day, roughly 1,700 workspaces on my assumptions).

### 5.5 Embeddings

A 20-seat workspace backfilling 5 years is about 600k messages × 600 tokens = about 360M tokens. At an API price of about $0.13 per MTok [M] that is about $47 one-off. Ongoing is about 11M tokens per workspace per month, about $1.50. Self-hosting a 0.6B embedder on one L4 or L40S is cheaper at scale and keeps mail in-house. This is the one place where self-hosting makes sense early (small, cheap, a clear privacy story).

---

## 6. Recommended AI architecture

```
inbound mail --> [deterministic ingest: MIME parse, HTML->text, strip hidden DOM / zero-width / bidi,
                  dedupe quotes, SPF/DKIM/DMARC, Rspamd, secret/PII regex+entropy]
              --> [triage: rules + small cheap classifier; skip automated mail]
              --> Quarantined Extractor (Haiku 5.5, ZDR, strict JSON schema, NO tools, effort low)
                      output: items {type, quote+offsets, raw_date_phrase, owner_ref, confidence}
              --> [verifier in code: quote must appear in source; date resolved by deterministic parser;
                   owner resolved against directory; schema + length limits; taint label = UNTRUSTED]
              --> Commitment ledger (Postgres, with provenance + taint)
              --> Embedding (self-hosted Qwen3-Embedding-0.6B or BGE-M3) --> one vector store
Guard (small 22-86M classifier + heuristics): async, emits a risk score only -> raises friction
Synthesis / drafting (Sonnet 5.5 or Opus 5.5, ZDR): sees ledger fields + opaque refs, NOT raw untrusted mail where avoidable
Agent actions: MCP gateway -> OPA/Cedar policy + capability tokens + taint-aware parameter checks
               + HITL on external/irreversible actions (Temporal)
Eval harness (offline + shadow in prod): gold set, per-field F1, calibration, injection suite
Feedback log: edits/dismissals stored per tenant as eval + active-learning signals; training use only by opt-in
```

Reuse from `compact-release`: the `llm.rs` adapter (cache_control, no `temperature`/`thinking` fields, `Mock` model that obeys any instruction) and the threat-model discipline. Add model routing per task (extract, synthesise, draft) and a ZDR-aware feature allow-list. Use Claude model IDs `claude-haiku-5-5` (extraction), `claude-sonnet-5-5` (synthesis, drafts), `claude-opus-5-5` (hardest drafting only). Plan a fallback because refusals can occur on some models; the Claude API skill recommends enabling server-side fallbacks for Sonnet 5.5 and Opus 5.5. Check whether that fits ZDR before relying on it.

### Sequenced plan

| Phase | Months | Work | Exit gate |
|---|---|---|---|
| 0. Decisions | 0–1 | Legal positions (data use, Google/Microsoft terms, Anthropic D.4, DPA, ZDR request). Annotation guideline and gold-set design. Delete the "<180 ms" and "zero-retention means no training" wording. | Signed-off data policy; ZDR in place |
| 1. API baseline | 1–3 | Haiku 5.5 extractor with schemas, evidence spans, deterministic verifier. Gold set v1 (500 threads). Deterministic ingest + policy engine. Quarantine pattern. Cost and latency telemetry per route. | Field-level F1 targets met on gold v1; injection suite shows no tool-capable path from untrusted text |
| 2. Intelligence | 3–6 | Gold v2 (1.5–2k threads, stratified). Self-hosted embedder with retrieval eval. Guard-small as signal. Contradiction detection on ledger plus synthesis (Sonnet 5.5). Bake-off of open models (Qwen3-class, Gemma, Phi, Mistral) against Haiku on gold v2. | Bake-off report with a build/no-build decision |
| 3. Conditional distillation | 6–12 | Only if gate 2 says so: collect consented labels, SFT a small open model (LoRA, a few GPU-hours), run shadow mode, canary at 5% then 25%. Keep Haiku as a fallback and as a judge. | Open model within 1 F1 point of Haiku at less cost, or required by a sovereign customer |
| 4. Sovereign | 12+ | Self-hosted open model for air-gapped and regulated tenants; optional per-tenant adaptation under a training DPA. | Customer-funded |

---

## 7. Team and timeline realism (blueprint Phase 2, months 5–9)

- Hiring: two ML research engineers hired in month 5 start contributing around month 7–8 after recruiting, onboarding and data access. That leaves one to two months for a first model, not five.
- The plan has **no labelled dataset**, no annotation budget and no eval owner. Without a gold set you cannot tell whether a fine-tuned 7B beats an API call, whether a new LoRA regressed, or whether the guard works. Evaluation comes before any training.
- Compute: a "dedicated GPU training cluster" is unnecessary for LoRA on 7B-class models (about $10–15 per run). Rent by the hour.
- Production ownership: two models in production means an on-call rotation, GPU capacity planning, model versioning, shadow and canary tooling, and security patching of the serving stack. The blueprint staffs one security/infra engineer for all of Phase 2 including the firewall and Temporal. That is thin.
- The guard has a worse risk profile than the extractor: a false sense of safety, plus false positives on real mail.

**Evaluation assets needed first.**

1. **Commitment-extraction gold set.** 500 threads for v1, 1,500–2,000 for v2, stratified by: automated versus human, thread length, language, HTML/quoted/forwarded, and domain (sales, finance, legal, ops, support). Two annotators plus adjudication; report inter-annotator agreement (Cohen's kappa or Krippendorff's alpha, target above 0.7). Expect implicit commitments ("I'll take a look") to have the lowest agreement. Define them in the guideline or the metric is noise.
2. **Fields and metrics.** Item detection: span-level precision, recall and F1, strict and relaxed (token overlap ≥0.5). Type accuracy (commitment, decision, question, blocker, approval). Owner resolution accuracy against the directory. Deadline: exact match after normalisation, plus within-1-day tolerance. Status transitions (fulfilled, cancelled, renegotiated) as thread-level F1. **Hallucination rate:** share of items whose evidence quote is not in the source (target 0). **Calibration:** reliability curve and ECE on the confidence you use to gate UI actions; decide the abstain threshold from the cost of a false commitment versus a missed one.
3. **Injection suite.** LLMail-Inject [V: https://arxiv.org/abs/2506.09956], BIPIA [M], AgentDojo [M] for the agent path, plus a Compact-specific red team with adaptive attackers. The metric that matters is not detector accuracy but **"can any attacker-controlled text cause a tool call, a recipient change or a data egress"**, which should be structurally zero.
4. **Retrieval set.** 300–500 real queries with graded relevant threads, to compare embedders (recall@10, MRR, nDCG).
5. **Operational:** p50/p95/p99 latency, cost per 1,000 emails, cache hit rate, refusal rate.

---

## 8. Risks

| Risk | Severity | Mitigation |
|---|---|---|
| Building models before measuring (opportunity cost of 2 ML hires, 6+ months) | High | Eval-first plan; gate in section 6 |
| Guard classifier gives false assurance; attackers adapt | High | Deterministic controls; guard is a signal; red-team |
| Training on Gmail/Graph data violates platform terms | High | Counsel review; do not train shared models on API-sourced data; user-personalised only if permitted |
| Distilling Claude outputs breaches Anthropic D.4 | High | Written permission, or use human labels / open-weights teacher |
| "Zero retention" marketing vs actual feature use (Batch, Fable-tier, Managed Agents, 2-year retention of flagged content) [V] | High | Feature allow-list in the gateway; accurate customer wording; DPA subprocessor list |
| Commitment board classed as high-risk worker monitoring (EU AI Act, GDPR Art. 88) | Medium-High | Counsel; team-level default; opt-in; no sentiment scoring |
| Hallucinated commitments erode trust | High | Evidence-span verification; abstain threshold; show source quote in UI |
| Vendor dependency / model deprecation / price change | Medium | Adapter layer (already in `compact-release`), eval harness to re-qualify models fast, open-model fallback tested in shadow |
| Idle GPUs and capacity planning | Medium | Do not buy GPUs before volume; rent, autoscale |
| Per-tenant adapters memorise PII; deletion obligations | Medium | Prefer retrieval; train adapters only under a DPA; test deletion |
| Throughput estimates wrong by >5x | Medium | Measure in a one-week spike |

---

## 9. Questions for the founders

1. Is the real goal gross margin, sovereignty, or latency? The three imply different answers. For margin, Haiku 5.5 already solves it.
2. Which customers require that mail never reaches a third-party model? How many, and will they pay for a self-hosted tier? That is the only strong case for training.
3. Will you let counsel review the Google Workspace API and Microsoft Graph terms before any shared-model training plan? Is a Gmail-sourced training set a goal at all?
4. Will you ask Anthropic for written permission on distillation, or commit to human labels only?
5. What is the target field-level F1, and what does one false commitment cost a customer? Without this the eval has no pass mark.
6. Who owns the gold set and the annotation budget? (I suggest 15–25k USD for v1 and v2.)
7. Do you really want an individual-level accountability view for employees, given the EU AI Act and works-council exposure?
8. Will you accept an async SLA (ledger updated in under 10 s) and drop the sub-200 ms claims from sales material?
9. Which Claude features will you promise ZDR for? (Batch and Fable-tier models are out.)
10. Which vector store will you run: Qdrant or pgvector?

---

## 10. Issues list

```csv
Title,Description,Priority,Estimate,Labels,Milestone,DependsOn
Decision record: AI model strategy v2 (API-first),"Replace blueprint section 3 and section 6 cost mitigation with the API-first plan. Remove the under-180ms, under-90ms and under-15ms claims and the 90 percent self-hosted routing claim. AC: ADR merged; blueprint wording updated; founders sign off on goal (margin vs sovereignty vs latency).",Urgent,2,"ai,research,decision",M0 Foundations & Decisions,
Legal review: training and data-use rights on Gmail Graph and Anthropic terms,"Counsel reviews Google Workspace API user data policy, Microsoft Graph terms, Anthropic Commercial Terms D.4 (competing models), and GDPR roles for training on customer mail. AC: written memo stating what may be trained on, by whom and under which contract; written answer from Anthropic on distillation.",Urgent,3,"legal,compliance,ai",M0 Foundations & Decisions,
Request Anthropic ZDR and define ZDR-eligible feature allow-list,"Request ZDR for the production org. Gateway enforces allow-list: Messages API, caching, structured outputs, thinking; blocks Batch, Files, Managed Agents, Fable-tier models. AC: ZDR confirmed in contract; test proves blocked features return an error in the adapter; customer-facing wording reviewed.",Urgent,3,"ai,security,compliance",M0 Foundations & Decisions,Decision record: AI model strategy v2 (API-first)
Annotation guideline and gold-set design for commitment extraction,"Define item types (commitment decision question blocker approval) fields and implicit-commitment rules; sampling plan stratified by language length HTML and domain; annotator hiring and budget. AC: guideline v1 reviewed by two annotators; pilot of 50 threads gives kappa or alpha of at least 0.7 or the guideline is revised.",High,5,"ai,data,eval",M0 Foundations & Decisions,Decision record: AI model strategy v2 (API-first)
Build gold set v1 (500 labelled business threads),"Source consented design-partner or commissioned threads; redact; double-annotate; adjudicate. AC: 500 threads with adjudicated labels stored encrypted; agreement stats published; no public corpus (Enron etc) used for scoring.",High,8,"ai,data,eval",M1 Overlay Beta,Annotation guideline and gold-set design for commitment extraction
Eval harness: per-field F1 calibration hallucination rate,"Offline runner and CI job computing span P/R/F1 strict and relaxed type accuracy owner accuracy deadline accuracy status F1 hallucination rate ECE and cost and latency per 1k emails. AC: one command evaluates any model adapter on the gold set; results tracked per commit; regression gate in CI.",High,5,"ai,eval,platform",M1 Overlay Beta,Build gold set v1 (500 labelled business threads)
Model adapter and router: Haiku 5.5 extract and Sonnet 5.5 synthesise,"Extend the existing llm adapter with per-task routing, schema-constrained output (output_config.format), effort low or thinking off for extraction, cache_control on the stable prefix, usage telemetry and a fallback path. AC: claude-haiku-5-5 extractor passes schema validation 99.9 percent; cache read ratio and cost per 1k emails exported as metrics.",High,5,"ai,backend",M1 Overlay Beta,Request Anthropic ZDR and define ZDR-eligible feature allow-list
Evidence-span verifier and deterministic date and owner resolution,"Code verifies each extracted quote appears verbatim in the source message; resolves raw date phrases with Date header and time zone parser; resolves owners against directory. AC: items failing verification dropped and counted; hallucination rate on gold v1 is 0 percent after verifier; date resolution tests across 10 locales.",High,5,"ai,backend,quality",M1 Overlay Beta,Model adapter and router: Haiku 5.5 extract and Sonnet 5.5 synthesise
Deterministic ingest sanitiser (hidden DOM zero-width bidi Unicode normalisation),"Strip hidden elements and invisible or bidi characters; normalise Unicode; cap lengths; HTML to text. AC: fuzz and golden tests for known attack payloads; sanitiser is independent of any model; property tests show output has no zero-width or bidi controls.",High,3,"security,backend",M1 Overlay Beta,
Quarantined-extractor pattern and taint labels,"Extractor has no tools; outputs only schema objects; every value stored with an UNTRUSTED taint and provenance; privileged agents consume only validated fields or opaque refs. AC: architecture doc; unit tests with an obey-everything mock model (as in support llm Mock) show no tool call or recipient change is reachable from untrusted text.",Urgent,5,"security,ai,architecture",M1 Overlay Beta,Evidence-span verifier and deterministic date and owner resolution
Policy engine: taint-aware parameter checks and capability tokens,"OPA or Cedar rules refuse tainted values in recipient URL amount fields without human confirmation; single-use confirmation tokens for irreversible actions. AC: red-team suite of 50 injection scenarios shows zero unauthorised sends; policy decisions audited.",Urgent,8,"security,agent,policy",M3 Agent Gateway,Quarantined-extractor pattern and taint labels
Injection evaluation suite (LLMail-Inject BIPIA AgentDojo plus custom red team),"Integrate public suites and write Compact email-specific attacks including adaptive ones. Metric: can attacker text cause a tool call recipient change or egress. AC: suite runs in CI nightly; structural-zero requirement documented; detector accuracy reported only as a secondary metric.",High,5,"security,eval,ai",M1 Overlay Beta,Quarantined-extractor pattern and taint labels
Guard-small signal service (22M-86M classifier) replacing Guard-1B,"Fine-tune or adopt a small encoder (Prompt Guard 2 class) on CPU or ONNX; async; emits risk score only that raises friction (force approval hide links banner). Never drops mail. AC: p95 under 50 ms per chunk on target CPU measured; false-positive rate on 5k real benign threads reported; docs state it is not a control.",Medium,5,"security,ai",M2 Intelligence Layer,Injection evaluation suite (LLMail-Inject BIPIA AgentDojo plus custom red team)
Deterministic PII and secret scanner,"Regex plus checksum plus entropy scanner for card numbers national IDs keys and tokens in inbound and outbound mail; replaces the PII and secret role of Guard-1B. AC: precision and recall on a labelled test set; scanner runs in under 10 ms per message; policy hooks for outbound block or warn.",Medium,3,"security,backend",M2 Intelligence Layer,
Throughput and latency spike: Qwen3-class 7B on H100 and L40S with vLLM,"Measure TTFT decode rate prefix-cache hit rate and extraction throughput with xgrammar on 4k-token threads; compare with Haiku 5.5 API latency. AC: report with p50 p95 and emails per second per GPU; replaces the estimates in the AI models study.",Medium,3,"ai,research,infra",M2 Intelligence Layer,Eval harness: per-field F1 calibration hallucination rate
Open-model bake-off vs Haiku 5.5 on gold set,"Evaluate current Qwen3-class dense and MoE Gemma Phi Mistral and Llama-class models with few-shot prompts and with a small LoRA SFT on gold train split. AC: report of F1 by field cost per 1k emails and licence for each; explicit build or no-build recommendation.",High,5,"ai,research,eval",M2 Intelligence Layer,Throughput and latency spike: Qwen3-class 7B on H100 and L40S with vLLM
Embedding eval and self-hosted embedder rollout,"Build 300-500 query retrieval set; compare Qwen3-Embedding-0.6B and 4B BGE-M3 EmbeddingGemma and one API embedder on recall@10 and MRR; deploy winner self-hosted with dense plus sparse hybrid; choose one vector store (pgvector or Qdrant). AC: decision doc; p95 query embed under 30 ms on GPU; licence check recorded.",Medium,5,"ai,search,infra",M2 Intelligence Layer,Eval harness: per-field F1 calibration hallucination rate
Feedback capture: edits and dismissals as eval and active-learning signals,"Log per-tenant structured feedback (dismissed commitment edited summary rejected draft) with consent flags; feed to eval and labelling queue; no training use by default. AC: schema and retention policy; DSAR export and deletion tested; training-use flag defaults to off.",Medium,3,"ai,data,privacy",M2 Intelligence Layer,Legal review: training and data-use rights on Gmail Graph and Anthropic terms
Consent and DPA addendum for model-improvement and tenant adaptation,"Draft opt-in training addendum separate from the processing DPA; transparency notice; third-party personal data handling; adapter deletion on offboarding. AC: counsel-approved templates; consent recorded per tenant; pipeline refuses training data without the flag.",High,3,"legal,privacy,compliance",M2 Intelligence Layer,Legal review: training and data-use rights on Gmail Graph and Anthropic terms
EU AI Act and GDPR assessment of commitment accountability board,"Assess Annex III worker-monitoring exposure and GDPR Art 88; decide team-level default and opt-in individual views; ban sentiment scoring of staff. AC: written assessment; product spec updated; DPIA template filled.",Medium,3,"legal,compliance,product",M2 Intelligence Layer,Decision record: AI model strategy v2 (API-first)
Gold set v2 (1.5-2k threads) and calibration thresholds,"Extend gold set with stratified sampling and harder cases; set abstain thresholds from false-commitment cost. AC: v2 published internally; per-stratum F1 reported; thresholds approved by product.",Medium,8,"ai,data,eval",M2 Intelligence Layer,Build gold set v1 (500 labelled business threads)
Conditional distillation pipeline to a small open model (shadow then canary),"Only if the bake-off says build: SFT a small open model on human-labelled consented data; serve with vLLM; shadow mode then 5 and 25 percent canary with Haiku as judge and fallback. AC: within 1 F1 point of Haiku at lower cost or required by a sovereign customer; rollback tested.",Low,8,"ai,mlops,infra",M4 Sovereign Fabric & Enterprise,Open-model bake-off vs Haiku 5.5 on gold set | Consent and DPA addendum for model-improvement and tenant adaptation
Sovereign tier: self-hosted model serving and optional tenant adaptation,"Air-gapped deployment of open model and embedder with per-tenant retrieval context; LoRA adapters only under training DPA, with deletion and memorisation tests. AC: reference deployment runs without egress; adapter deletion verified; customer-funded pilot signed.",Low,8,"ai,infra,enterprise",M4 Sovereign Fabric & Enterprise,Conditional distillation pipeline to a small open model (shadow then canary)
```

---

## Sources

- Anthropic pricing: https://platform.claude.com/docs/en/about-claude/pricing (fetched 2026-12-04)
- Anthropic data retention / ZDR eligibility: https://platform.claude.com/docs/en/manage-claude/api-and-data-retention (fetched)
- Anthropic Commercial Terms: https://www.anthropic.com/legal/commercial-terms (fetched)
- Google Workspace API user data policy: https://developers.google.com/workspace/workspace-api-user-data-developer-policy (fetched)
- The Attacker Moves Second: https://arxiv.org/abs/2510.09023
- Evading prompt-injection detectors (character injection): https://arxiv.org/abs/2504.11168
- Cisco, bypassing Llama Prompt Guard: https://blogs.cisco.com/security/bypassing-metas-llama-classifier-a-simple-jailbreak
- Meta Prompt Guard model card: https://developer.meta.com/ai/docs/model-cards-and-prompt-formats/prompt-guard/
- OWASP LLM01: https://genai.owasp.org/llmrisk/llm01-prompt-injection/
- CaMeL: https://arxiv.org/abs/2503.18813 ; design patterns: https://arxiv.org/abs/2506.08837 ; spotlighting: https://arxiv.org/abs/2403.14720
- LLMail-Inject: https://arxiv.org/abs/2506.09956 ; BIPIA: https://arxiv.org/abs/2312.14197 ; AgentDojo: https://arxiv.org/abs/2406.13352 ; LlamaFirewall: https://arxiv.org/abs/2505.03574
- Qwen3 Embedding: https://arxiv.org/abs/2506.05176 ; EmbeddingGemma: https://arxiv.org/abs/2509.20354 ; BGE-M3: https://arxiv.org/abs/2402.03216
- xgrammar: https://arxiv.org/abs/2411.15100 ; S-LoRA: https://arxiv.org/abs/2311.03285 ; vLLM LoRA: https://docs.vllm.ai/en/latest/features/lora.html
- EDPB Opinion 28/2024: https://www.edpb.europa.eu/our-work-our-tools/our-documents/opinion-board-art-64/opinion-282024-certain-data-protection-aspects_en
- Enron corpus: https://www.cs.cmu.edu/~enron/

Limits of this review: items tagged [M] were not re-fetched. GPU prices, throughput figures and CPU numbers are estimates, not benchmarks. I did not verify current open-model releases after my knowledge cutoff; run the bake-off against whatever is current when you start.
