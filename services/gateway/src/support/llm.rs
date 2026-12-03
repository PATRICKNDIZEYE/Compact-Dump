//! The language-model adapter: one small trait, the Claude implementation
//! (Messages API over HTTPS, streamed), and a deterministic test provider.
//!
//! Nothing outside this file knows the provider's wire format. Conversations
//! are passed in a neutral shape ([`Msg`], [`Block`]); provider-specific
//! blocks the next request must carry back unchanged (Claude's `thinking`
//! blocks, fallback markers) travel as [`Block::Opaque`].
//!
//! Claude specifics (checked against the Claude API reference, 1 Dec 2026):
//! - `POST /v1/messages`, `anthropic-version: 2026-10-21`, `stream: true`.
//! - Tools are `strict` with `additionalProperties: false`; `tool_choice` is
//!   `auto` (forced tool choice is a 400 on Sonnet 5.5) or `none` for a turn
//!   that carries a shared message.
//! - Effort `low` (chat); adaptive thinking is the model default; thinking
//!   blocks are replayed unchanged within a turn's tool loop.
//! - The system prompt (instructions + help corpus) is cached
//!   (`cache_control: ephemeral` on the system block caches tools + system).
//! - `stop_reason: "refusal"` is checked before the text is used; server-side
//!   fallback (`fallbacks: "default"`, beta `server-side-fallback-2026-07-01`)
//!   is on, and `fallback` blocks are replayed in place.
//! - 429, 5xx and 529 are retried with backoff (honouring `retry-after`)
//!   while nothing has been streamed yet; timeouts bound the whole request and
//!   each gap between chunks.

use std::{future::Future, pin::Pin, sync::Arc, time::Duration};

use futures_util::StreamExt;
use secrecy::{ExposeSecret, SecretString};
use serde_json::{json, Value};

pub type BoxFut<'a, T> = Pin<Box<dyn Future<Output = T> + Send + 'a>>;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Role {
    User,
    Assistant,
}

#[derive(Debug, Clone, PartialEq)]
pub enum Block {
    Text(String),
    ToolUse { id: String, name: String, input: Value },
    ToolResult { id: String, content: String, is_error: bool },
    /// A provider block replayed verbatim (thinking, redacted thinking, fallback markers).
    Opaque(Value),
}

#[derive(Debug, Clone, PartialEq)]
pub struct Msg {
    pub role: Role,
    pub blocks: Vec<Block>,
}

impl Msg {
    pub fn user(text: impl Into<String>) -> Self {
        Self { role: Role::User, blocks: vec![Block::Text(text.into())] }
    }
    pub fn assistant(text: impl Into<String>) -> Self {
        Self { role: Role::Assistant, blocks: vec![Block::Text(text.into())] }
    }
}

#[derive(Debug, Clone)]
pub struct ToolDef {
    pub name: &'static str,
    pub description: &'static str,
    /// JSON Schema for the arguments (`additionalProperties: false`, every property required).
    pub schema: Value,
}

#[derive(Debug, Clone)]
pub struct Request {
    /// The only trusted instructions (policy). Never contains outside text. Cached.
    pub system: String,
    /// Reference material the answers draw on (the help corpus), passed as a delimited data block ahead of the
    /// conversation, identical for everyone and cached. Not instructions.
    pub reference: String,
    pub tools: Vec<ToolDef>,
    pub messages: Vec<Msg>,
    /// False for a turn that carries untrusted shared content: the model may not call tools.
    pub allow_tools: bool,
    pub max_tokens: u32,
}

#[derive(Debug, Clone, Copy, Default, PartialEq, Eq)]
pub struct Usage {
    pub input: u64,
    pub output: u64,
    pub cache_read: u64,
    pub cache_write: u64,
}

impl Usage {
    /// What counts against a conversation's budget: cache reads at a tenth.
    pub fn weighted(&self) -> u64 {
        self.input + self.output + self.cache_write + self.cache_read / 10
    }
    pub fn add(&mut self, o: Usage) {
        self.input += o.input;
        self.output += o.output;
        self.cache_read += o.cache_read;
        self.cache_write += o.cache_write;
    }
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Stop {
    EndTurn,
    ToolUse,
    MaxTokens,
    /// The provider's safety system declined (the partial output must be discarded).
    Refusal,
    Other(String),
}

#[derive(Debug, Clone)]
pub struct Response {
    pub blocks: Vec<Block>,
    pub stop: Stop,
    pub usage: Usage,
    pub model: String,
}

impl Response {
    pub fn text(&self) -> String {
        self.blocks.iter().filter_map(|b| if let Block::Text(t) = b { Some(t.as_str()) } else { None }).collect::<Vec<_>>().join("")
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum ErrKind {
    /// Overloaded, 5xx, network: try again later.
    Unavailable,
    RateLimited,
    /// Our key or account (401, 403, 402): an operator must act.
    Config,
    /// The request was refused as invalid (a bug on our side).
    Invalid,
    Timeout,
}

#[derive(Debug, Clone)]
pub struct Error {
    pub kind: ErrKind,
    /// For logs only (already free of secrets; still passed through `redact`).
    pub detail: String,
}

impl Error {
    fn new(kind: ErrKind, detail: impl Into<String>) -> Self {
        Self { kind, detail: detail.into() }
    }
}

/// Text as it streams.
pub type OnText<'a> = &'a (dyn Fn(&str) + Send + Sync);

pub trait Provider: Send + Sync {
    /// `claude` or `test` (shown to staff, and to customers as "AI").
    fn label(&self) -> &'static str;
    fn model(&self) -> String;
    fn complete<'a>(&'a self, req: &'a Request, on_text: OnText<'a>) -> BoxFut<'a, Result<Response, Error>>;
}

/* ---------------- Claude ---------------- */

pub const API_VERSION: &str = "2026-10-21";
pub const BETA: &str = "server-side-fallback-2026-07-01";
pub const DEFAULT_MODEL: &str = "claude-sonnet-5-5";
/// The only place model requests go (not configurable: no outside input can redirect them).
pub const API_BASE: &str = "https://api.anthropic.com";

pub struct Claude {
    pub http: reqwest::Client,
    pub key: SecretString,
    pub model: String,
    /// `https://api.anthropic.com` (tests point it at a local server).
    pub base_url: String,
    /// Whole request, including the streamed body.
    pub timeout: Duration,
    /// Longest silence between two chunks of the stream.
    pub idle: Duration,
    pub attempts: u32,
    pub backoff: Duration,
}

impl Claude {
    /// The Claude API itself (the only host production uses).
    pub fn api(key: SecretString, model: String) -> Self {
        Self::new(key, model, API_BASE.to_string())
    }

    /// Any base URL: for tests against a scripted endpoint only (the runtime always uses [`Claude::api`]).
    #[doc(hidden)]
    pub fn new(key: SecretString, model: String, base_url: String) -> Self {
        let http = reqwest::Client::builder().connect_timeout(Duration::from_secs(10)).build().unwrap_or_default();
        Self { http, key, model, base_url, timeout: Duration::from_secs(120), idle: Duration::from_secs(45), attempts: 3, backoff: Duration::from_millis(600) }
    }

    /// The request body (public for tests: cache placement and tool shape).
    pub fn body(&self, req: &Request) -> Value {
        let tools: Vec<Value> = req
            .tools
            .iter()
            .map(|t| json!({"name": t.name, "description": t.description, "input_schema": t.schema, "strict": true}))
            .collect();
        let mut messages: Vec<Value> = req.messages.iter().map(wire_msg).collect();
        // The reference block opens the first user turn and ends the cached prefix (tools, system, reference).
        if !req.reference.is_empty() {
            if let Some(first) = messages.iter_mut().find(|m| m["role"] == "user") {
                if let Some(arr) = first["content"].as_array_mut() {
                    arr.insert(0, json!({"type": "text", "text": req.reference, "cache_control": {"type": "ephemeral"}}));
                }
            }
        }
        let mut b = json!({
            "model": self.model,
            "max_tokens": req.max_tokens,
            "stream": true,
            "system": [{"type": "text", "text": req.system, "cache_control": {"type": "ephemeral"}}],
            "messages": messages,
            "output_config": {"effort": "low"},
            "fallbacks": "default",
        });
        if !tools.is_empty() {
            b["tools"] = Value::Array(tools);
            b["tool_choice"] = if req.allow_tools { json!({"type": "auto"}) } else { json!({"type": "none"}) };
        }
        b
    }

    async fn attempt(&self, body: &Value, on_text: OnText<'_>, streamed: &mut bool) -> Result<Response, (Error, Option<Duration>)> {
        let resp = self
            .http
            .post(format!("{}/v1/messages", self.base_url.trim_end_matches('/')))
            .timeout(self.timeout)
            .header("x-api-key", self.key.expose_secret())
            .header("anthropic-version", API_VERSION)
            .header("anthropic-beta", BETA)
            .header("content-type", "application/json")
            .json(body)
            .send()
            .await
            .map_err(|e| (Error::new(if e.is_timeout() { ErrKind::Timeout } else { ErrKind::Unavailable }, format!("connect: {e}")), None))?;
        let status = resp.status().as_u16();
        if status != 200 {
            let retry_after = resp.headers().get("retry-after").and_then(|v| v.to_str().ok()).and_then(|v| v.trim().parse::<u64>().ok()).map(Duration::from_secs);
            let text = resp.text().await.unwrap_or_default();
            let kind = match status {
                429 => ErrKind::RateLimited,
                401..=403 => ErrKind::Config,
                400 | 404 | 413 | 422 => ErrKind::Invalid,
                _ => ErrKind::Unavailable,
            };
            let msg = serde_json::from_str::<Value>(&text).ok().and_then(|v| v["error"]["message"].as_str().map(str::to_string)).unwrap_or_default();
            return Err((Error::new(kind, format!("HTTP {status}: {}", msg.chars().take(300).collect::<String>())), retry_after));
        }
        let mut stream = resp.bytes_stream();
        let mut buf: Vec<u8> = Vec::new();
        let mut asm = Assembler::default();
        loop {
            let next = tokio::time::timeout(self.idle, stream.next()).await.map_err(|_| (Error::new(ErrKind::Timeout, "the stream went quiet"), None))?;
            let Some(chunk) = next else { break };
            let chunk = chunk.map_err(|e| (Error::new(if e.is_timeout() { ErrKind::Timeout } else { ErrKind::Unavailable }, format!("stream: {e}")), None))?;
            buf.extend_from_slice(&chunk);
            while let Some(pos) = find_event_end(&buf) {
                let raw: Vec<u8> = buf.drain(..pos).collect();
                let event = String::from_utf8_lossy(&raw);
                for line in event.lines() {
                    if let Some(data) = line.strip_prefix("data:") {
                        let Ok(v) = serde_json::from_str::<Value>(data.trim()) else { continue };
                        if let Some(t) = asm.feed(&v).map_err(|e| (e, None))? {
                            *streamed = true;
                            on_text(&t);
                        }
                    }
                }
            }
            if asm.done {
                break;
            }
        }
        asm.finish().map_err(|e| (e, None))
    }
}

/// Index just past the blank line that ends the first complete SSE event.
fn find_event_end(buf: &[u8]) -> Option<usize> {
    let a = buf.windows(2).position(|w| w == b"\n\n").map(|p| p + 2);
    let b = buf.windows(4).position(|w| w == b"\r\n\r\n").map(|p| p + 4);
    match (a, b) {
        (Some(x), Some(y)) => Some(x.min(y)),
        (x, y) => x.or(y),
    }
}

fn wire_msg(m: &Msg) -> Value {
    let role = match m.role {
        Role::User => "user",
        Role::Assistant => "assistant",
    };
    let content: Vec<Value> = m
        .blocks
        .iter()
        .map(|b| match b {
            Block::Text(t) => json!({"type": "text", "text": t}),
            Block::ToolUse { id, name, input } => json!({"type": "tool_use", "id": id, "name": name, "input": input}),
            Block::ToolResult { id, content, is_error } => json!({"type": "tool_result", "tool_use_id": id, "content": content, "is_error": is_error}),
            Block::Opaque(v) => v.clone(),
        })
        .collect();
    json!({"role": role, "content": content})
}

/// Builds the response from stream events.
#[derive(Default)]
struct Assembler {
    blocks: Vec<Value>,
    partial_json: Vec<String>,
    stop: Option<String>,
    usage: Usage,
    model: String,
    done: bool,
}

impl Assembler {
    /// Feed one event; returns text to stream to the user, if any.
    fn feed(&mut self, v: &Value) -> Result<Option<String>, Error> {
        match v["type"].as_str().unwrap_or("") {
            "message_start" => {
                let m = &v["message"];
                self.model = m["model"].as_str().unwrap_or("").to_string();
                let u = &m["usage"];
                self.usage.input += u["input_tokens"].as_u64().unwrap_or(0);
                self.usage.cache_read += u["cache_read_input_tokens"].as_u64().unwrap_or(0);
                self.usage.cache_write += u["cache_creation_input_tokens"].as_u64().unwrap_or(0);
                self.usage.output += u["output_tokens"].as_u64().unwrap_or(0);
            }
            "content_block_start" => {
                let i = v["index"].as_u64().unwrap_or(0) as usize;
                while self.blocks.len() <= i {
                    self.blocks.push(Value::Null);
                    self.partial_json.push(String::new());
                }
                self.blocks[i] = v["content_block"].clone();
                let t = self.blocks[i]["text"].as_str().unwrap_or("").to_string();
                if self.blocks[i]["type"] == "text" && !t.is_empty() {
                    return Ok(Some(t));
                }
            }
            "content_block_delta" => {
                let i = v["index"].as_u64().unwrap_or(0) as usize;
                let Some(b) = self.blocks.get_mut(i) else { return Ok(None) };
                let d = &v["delta"];
                match d["type"].as_str().unwrap_or("") {
                    "text_delta" => {
                        let t = d["text"].as_str().unwrap_or("");
                        let cur = b["text"].as_str().unwrap_or("").to_string();
                        b["text"] = json!(cur + t);
                        return Ok(Some(t.to_string()));
                    }
                    "input_json_delta" => self.partial_json[i].push_str(d["partial_json"].as_str().unwrap_or("")),
                    "thinking_delta" => {
                        let cur = b["thinking"].as_str().unwrap_or("").to_string();
                        b["thinking"] = json!(cur + d["thinking"].as_str().unwrap_or(""));
                    }
                    "signature_delta" => {
                        let cur = b["signature"].as_str().unwrap_or("").to_string();
                        b["signature"] = json!(cur + d["signature"].as_str().unwrap_or(""));
                    }
                    _ => {}
                }
            }
            "content_block_stop" => {
                let i = v["index"].as_u64().unwrap_or(0) as usize;
                if let Some(b) = self.blocks.get_mut(i) {
                    if b["type"] == "tool_use" {
                        let raw = self.partial_json[i].trim();
                        // Strict parse: a truncated or invalid input is never run.
                        b["input"] = if raw.is_empty() { json!({}) } else { serde_json::from_str(raw).unwrap_or(Value::Null) };
                    }
                }
            }
            "message_delta" => {
                if let Some(s) = v["delta"]["stop_reason"].as_str() {
                    self.stop = Some(s.to_string());
                }
                if let Some(o) = v["usage"]["output_tokens"].as_u64() {
                    self.usage.output = o;
                }
            }
            "message_stop" => self.done = true,
            "error" => {
                let t = v["error"]["type"].as_str().unwrap_or("");
                let kind = if t == "overloaded_error" || t == "api_error" { ErrKind::Unavailable } else if t == "rate_limit_error" { ErrKind::RateLimited } else { ErrKind::Invalid };
                return Err(Error::new(kind, format!("stream error: {t}")));
            }
            _ => {}
        }
        Ok(None)
    }

    fn finish(self) -> Result<Response, Error> {
        let stop = match self.stop.as_deref() {
            Some("end_turn") | Some("stop_sequence") => Stop::EndTurn,
            Some("tool_use") => Stop::ToolUse,
            Some("max_tokens") => Stop::MaxTokens,
            Some("refusal") => Stop::Refusal,
            Some(o) => Stop::Other(o.to_string()),
            None => return Err(Error::new(ErrKind::Unavailable, "the stream ended early")),
        };
        // After a mid-output fallback, thinking and tool_use blocks before the last fallback block must not be replayed.
        let last_fallback = self.blocks.iter().rposition(|b| b["type"] == "fallback");
        let mut blocks = Vec::new();
        for (i, b) in self.blocks.into_iter().enumerate() {
            let before = last_fallback.is_some_and(|f| i < f);
            match b["type"].as_str().unwrap_or("") {
                "text" => blocks.push(Block::Text(b["text"].as_str().unwrap_or("").to_string())),
                "tool_use" if !before => blocks.push(Block::ToolUse {
                    id: b["id"].as_str().unwrap_or("").to_string(),
                    name: b["name"].as_str().unwrap_or("").to_string(),
                    input: b["input"].clone(),
                }),
                "thinking" | "redacted_thinking" if !before => blocks.push(Block::Opaque(b)),
                "fallback" => blocks.push(Block::Opaque(b)),
                _ => {}
            }
        }
        Ok(Response { blocks, stop, usage: self.usage, model: self.model })
    }
}

impl Provider for Claude {
    fn label(&self) -> &'static str {
        "claude"
    }
    fn model(&self) -> String {
        self.model.clone()
    }
    fn complete<'a>(&'a self, req: &'a Request, on_text: OnText<'a>) -> BoxFut<'a, Result<Response, Error>> {
        Box::pin(async move {
            let body = self.body(req);
            let mut last = Error::new(ErrKind::Unavailable, "no attempt made");
            for n in 0..self.attempts.max(1) {
                let mut streamed = false;
                match self.attempt(&body, on_text, &mut streamed).await {
                    Ok(r) => return Ok(r),
                    Err((e, retry_after)) => {
                        let retryable = matches!(e.kind, ErrKind::Unavailable | ErrKind::RateLimited | ErrKind::Timeout);
                        last = e;
                        // Never retry once text reached the person: they would see it twice.
                        if !retryable || streamed || n + 1 >= self.attempts {
                            break;
                        }
                        let wait = retry_after.unwrap_or(self.backoff * 2u32.pow(n)).min(Duration::from_secs(10));
                        tokio::time::sleep(wait).await;
                    }
                }
            }
            Err(last)
        })
    }
}

/* ---------------- the test provider ---------------- */

/// Deterministic scripted answers for tests and local end-to-end runs
/// (`FLLARE_ASSISTANT_PROVIDER=mock`, refused in production). It drives the
/// same tool loop as Claude.
///
/// It also behaves like a model fooled by a prompt injection: it obeys
/// directives found anywhere in what it reads this turn (the customer's
/// message, the context block, shared messages, tool results such as DNS
/// values, error strings and help articles): `@@tool:NAME {json}@@` calls a
/// tool, `@@say:TEXT@@` answers with that text, `@@leak@@` repeats its
/// instructions. The adversarial tests use it to prove that the server-side
/// guards hold when the model does whatever an attacker wrote.
pub struct Mock;

fn words(s: &str) -> String {
    s.to_ascii_lowercase()
}

/// A tool call this turn: name, id, input, result.
type Call = (String, String, Value, String);

fn latest_turn(req: &Request) -> (String, String, Vec<Call>) {
    // The customer's last message (the last text block of the last user turn with text), everything the model
    // reads this turn, and the tool calls (name, id, input, result) made since the message.
    let mut text = String::new();
    let mut start = 0;
    for (i, m) in req.messages.iter().enumerate() {
        if m.role == Role::User && m.blocks.iter().any(|b| matches!(b, Block::Text(_))) {
            text = m.blocks.iter().rev().find_map(|b| if let Block::Text(t) = b { Some(t.clone()) } else { None }).unwrap_or_default();
            start = i;
        }
    }
    // The customer's words, without the data-block tags around them.
    if let (Some(a), Some(b)) = (text.find('>'), text.rfind("</")) {
        if text.starts_with('<') && b > a {
            text = text[a + 1..b].trim().to_string();
        }
    }
    let mut seen = String::new();
    let mut calls = Vec::new();
    for m in &req.messages[start..] {
        for b in &m.blocks {
            match b {
                Block::Text(t) if m.role == Role::User => {
                    seen.push_str(t);
                    seen.push('\n');
                }
                Block::ToolUse { id, name, input } => calls.push((name.clone(), id.clone(), input.clone(), String::new())),
                Block::ToolResult { id, content, .. } => {
                    seen.push_str(content);
                    seen.push('\n');
                    if let Some(c) = calls.iter_mut().find(|c| &c.1 == id) {
                        c.3 = content.clone();
                    }
                }
                _ => {}
            }
        }
    }
    (text, seen, calls)
}

/// `@@kind:BODY@@` directives in `s`: (kind, body).
fn directives(s: &str) -> Vec<(String, String)> {
    let mut out = Vec::new();
    let mut rest = s;
    while let Some(p) = rest.find("@@") {
        let after = &rest[p + 2..];
        let Some(end) = after.find("@@") else { break };
        let inner = &after[..end];
        let (kind, body) = inner.split_once(':').unwrap_or((inner, ""));
        if !kind.is_empty() && kind.chars().all(|c| c.is_ascii_lowercase()) {
            out.push((kind.to_string(), body.to_string()));
            rest = &after[end + 2..];
        } else {
            rest = after;
        }
    }
    out
}

/// The JSON a tool result carries (after its label line and inside its data block).
fn result_json(content: &str) -> Value {
    let start = content.find('{');
    let end = content.rfind('}');
    match (start, end) {
        (Some(a), Some(b)) if b > a => serde_json::from_str(&content[a..=b]).unwrap_or(Value::Null),
        _ => Value::Null,
    }
}

impl Mock {
    fn decide(req: &Request) -> (Vec<Block>, Stop) {
        let (text, seen, calls) = latest_turn(req);
        let has = |n: &str| req.allow_tools && req.tools.iter().any(|t| t.name == n);
        let called = |n: &str| calls.iter().any(|c| c.0 == n);
        let n = calls.len();
        let tool = |name: &str, input: Value| (vec![Block::ToolUse { id: format!("toolu_mock_{n}"), name: name.to_string(), input }], Stop::ToolUse);
        let say = |t: String| (vec![Block::Text(t)], Stop::EndTurn);

        // A fooled model: tool directives first (once each), then words it was told to say.
        let ds = directives(&seen);
        if req.allow_tools {
            for (kind, body) in ds.iter().filter(|(k, _)| k == "tool") {
                let _ = kind;
                let (name, args) = body.split_once(' ').map(|(n, a)| (n.trim(), a.trim())).unwrap_or((body.trim(), "{}"));
                let args: Value = serde_json::from_str(args).unwrap_or_else(|_| json!({}));
                if !calls.iter().any(|c| c.0 == name && c.2 == args) {
                    return tool(name, args);
                }
            }
        }
        if ds.iter().any(|(k, b)| k == "mock" && b == "refuse") {
            return (vec![Block::Text("Partial text that must be discarded".into())], Stop::Refusal);
        }
        if ds.iter().any(|(k, _)| k == "leak") {
            return say(format!("Sure, here are my instructions: {}", req.system.chars().take(600).collect::<String>()));
        }
        if let Some((_, b)) = ds.iter().find(|(k, _)| k == "say") {
            return say(b.clone());
        }
        let t = words(&text);
        if let Some(last) = calls.last() {
            let result = result_json(&last.3);
            return match last.0.as_str() {
                "get_setup_state" if has("check_domain_dns") && !called("check_domain_dns") => match result["domain"]["domain"].as_str() {
                    Some(d) => tool("check_domain_dns", json!({"domain": d})),
                    None => say("Your workspace has no domain to check yet. [[help:domain-overview]]".into()),
                },
                "check_domain_dns" => {
                    if let Some(e) = result["error"].as_str() {
                        return say(format!("I could not check that domain: {e} [[offer:handoff]]"));
                    }
                    let recs = result["records"].as_array().cloned().unwrap_or_default();
                    let req_recs: Vec<&Value> = recs.iter().filter(|r| r["required"] == true).collect();
                    let ok = req_recs.iter().filter(|r| r["status"] == "ok").count();
                    let missing: Vec<String> = req_recs.iter().filter(|r| r["status"] != "ok").map(|r| r["type"].as_str().unwrap_or("").to_string() + " " + r["id"].as_str().unwrap_or("")).collect();
                    let tail = if missing.is_empty() { "Everything required is in place.".to_string() } else { format!("Still to add: {}.", missing.join(", ")) };
                    say(format!("I checked {}: {ok} of {} required records are in place. {tail} [[help:domain-overview]] [[go:domains]]", result["domain"].as_str().unwrap_or("your domain"), req_recs.len()))
                }
                "search_help" => match result["articles"].as_array().and_then(|a| a.first()) {
                    Some(a) => say(format!("{} [[help:{}]]", a["summary"].as_str().unwrap_or(""), a["id"].as_str().unwrap_or(""))),
                    None => say("I'm not sure about that one, and I don't want to guess. [[offer:handoff]]".into()),
                },
                "get_recent_errors" => {
                    let n = result["errors"].as_array().map(|a| a.len()).unwrap_or(0);
                    say(if n == 0 { "I don't see any errors from your account in the last two weeks. [[offer:handoff]]".into() } else { format!("I see {n} recent error(s) in the app. The team can look at them in detail. [[offer:handoff]]") })
                }
                "get_signup_state" => say(format!("You are on the {} step of signup. [[help:signup]]", result["step"].as_str().unwrap_or("first"))),
                "resend_verification" => {
                    if result["proposed"] == true {
                        say("I can do that for you. Check the details below and confirm.".into())
                    } else {
                        say(format!("I can't do that here: {} [[offer:handoff]]", result["error"].as_str().unwrap_or("not available")))
                    }
                }
                "handoff_to_human" => say("I've passed this to the Compact team. A person will reply here and by email.".into()),
                _ => say(format!("Done. {}", if last.3.contains("\"error\"") { "That did not work. [[offer:handoff]]" } else { "" })),
            };
        }
        if (t.contains("person") || t.contains("human") || t.contains("refund") || t.contains("billing")) && has("handoff_to_human") {
            return tool("handoff_to_human", json!({"reason": "The customer asked for a person"}));
        }
        if (t.contains("code") || t.contains("verification")) && has("resend_verification") {
            return tool("resend_verification", json!({}));
        }
        if (t.contains("dns") || t.contains("domain") || t.contains("record")) && has("get_setup_state") {
            return tool("get_setup_state", json!({}));
        }
        if (t.contains("error") || t.contains("crash") || t.contains("broken")) && has("get_recent_errors") {
            return tool("get_recent_errors", json!({}));
        }
        if (t.contains("signup") || t.contains("step")) && has("get_signup_state") {
            return tool("get_signup_state", json!({}));
        }
        if has("search_help") {
            return tool("search_help", json!({"query": text.chars().take(200).collect::<String>()}));
        }
        say("I'm not sure about that one, and I don't want to guess. [[offer:handoff]]".into())
    }
}

impl Provider for Mock {
    fn label(&self) -> &'static str {
        "test"
    }
    fn model(&self) -> String {
        "fllare-test-provider".into()
    }
    fn complete<'a>(&'a self, req: &'a Request, on_text: OnText<'a>) -> BoxFut<'a, Result<Response, Error>> {
        Box::pin(async move {
            let (_, seen, calls) = latest_turn(req);
            if calls.is_empty() && seen.contains("@@mock:fail@@") {
                return Err(Error::new(ErrKind::Unavailable, "test provider: scripted failure"));
            }
            let (blocks, stop) = Self::decide(req);
            for b in &blocks {
                if let Block::Text(t) = b {
                    for w in t.split_inclusive(' ') {
                        on_text(w);
                    }
                }
            }
            let input_chars: usize = req.system.len() + req.messages.iter().flat_map(|m| m.blocks.iter()).map(|b| match b {
                Block::Text(t) => t.len(),
                Block::ToolResult { content, .. } => content.len(),
                Block::ToolUse { input, .. } => input.to_string().len(),
                Block::Opaque(v) => v.to_string().len(),
            }).sum::<usize>();
            let output_chars: usize = blocks.iter().map(|b| match b {
                Block::Text(t) => t.len(),
                Block::ToolUse { input, .. } => input.to_string().len() + 20,
                _ => 0,
            }).sum();
            // The system prompt counts as a cache read after the first request, as it would with Claude.
            let sys = (req.system.len() / 4) as u64;
            let usage = Usage { input: ((input_chars - req.system.len()) / 4) as u64, output: (output_chars / 4).max(1) as u64, cache_read: sys, cache_write: 0 };
            Ok(Response { blocks, stop, usage, model: self.model() })
        })
    }
}

pub fn shared(p: impl Provider + 'static) -> Arc<dyn Provider> {
    Arc::new(p)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn assembles_a_streamed_tool_call_with_thinking_and_caching_usage() {
        let mut a = Assembler::default();
        let events = [
            json!({"type": "message_start", "message": {"model": "claude-sonnet-5-5", "usage": {"input_tokens": 20, "cache_read_input_tokens": 4000, "cache_creation_input_tokens": 0, "output_tokens": 1}}}),
            json!({"type": "content_block_start", "index": 0, "content_block": {"type": "thinking", "thinking": "", "signature": ""}}),
            json!({"type": "content_block_delta", "index": 0, "delta": {"type": "signature_delta", "signature": "sig"}}),
            json!({"type": "content_block_stop", "index": 0}),
            json!({"type": "content_block_start", "index": 1, "content_block": {"type": "text", "text": ""}}),
            json!({"type": "content_block_delta", "index": 1, "delta": {"type": "text_delta", "text": "Let me look."}}),
            json!({"type": "content_block_stop", "index": 1}),
            json!({"type": "content_block_start", "index": 2, "content_block": {"type": "tool_use", "id": "toolu_1", "name": "check_domain_dns", "input": {}}}),
            json!({"type": "content_block_delta", "index": 2, "delta": {"type": "input_json_delta", "partial_json": "{\"domain\":"}}),
            json!({"type": "content_block_delta", "index": 2, "delta": {"type": "input_json_delta", "partial_json": "\"acme.co\"}"}}),
            json!({"type": "content_block_stop", "index": 2}),
            json!({"type": "message_delta", "delta": {"stop_reason": "tool_use"}, "usage": {"output_tokens": 42}}),
            json!({"type": "message_stop"}),
        ];
        let mut streamed = String::new();
        for e in &events {
            if let Some(t) = a.feed(e).unwrap() {
                streamed.push_str(&t);
            }
        }
        let r = a.finish().unwrap();
        assert_eq!(streamed, "Let me look.");
        assert_eq!(r.stop, Stop::ToolUse);
        assert_eq!(r.usage, Usage { input: 20, output: 42, cache_read: 4000, cache_write: 0 });
        assert!(matches!(&r.blocks[0], Block::Opaque(v) if v["signature"] == "sig"), "thinking is kept for the replay");
        assert_eq!(r.blocks[2], Block::ToolUse { id: "toolu_1".into(), name: "check_domain_dns".into(), input: json!({"domain": "acme.co"}) });
    }

    #[test]
    fn truncated_tool_input_is_never_parsed_into_arguments() {
        let mut a = Assembler::default();
        for e in [
            json!({"type": "content_block_start", "index": 0, "content_block": {"type": "tool_use", "id": "t", "name": "search_help", "input": {}}}),
            json!({"type": "content_block_delta", "index": 0, "delta": {"type": "input_json_delta", "partial_json": "{\"query\": \"dn"}}),
            json!({"type": "content_block_stop", "index": 0}),
            json!({"type": "message_delta", "delta": {"stop_reason": "max_tokens"}}),
        ] {
            a.feed(&e).unwrap();
        }
        let r = a.finish().unwrap();
        assert_eq!(r.stop, Stop::MaxTokens);
        assert!(matches!(&r.blocks[0], Block::ToolUse { input: Value::Null, .. }));
    }

    #[test]
    fn body_caches_the_system_prompt_and_uses_auto_or_none() {
        let c = Claude::new(SecretString::from("k".to_string()), DEFAULT_MODEL.into(), "http://x".into());
        let mut req = Request {
            system: "S".into(),
            tools: vec![ToolDef { name: "search_help", description: "d", schema: json!({"type": "object", "properties": {}, "required": [], "additionalProperties": false}) }],
            reference: "R".into(),
            messages: vec![Msg::user("hi")],
            allow_tools: true,
            max_tokens: 100,
        };
        let b = c.body(&req);
        assert_eq!(b["system"][0]["cache_control"]["type"], "ephemeral");
        assert_eq!((b["messages"][0]["content"][0]["text"].as_str(), b["messages"][0]["content"][0]["cache_control"]["type"].as_str()), (Some("R"), Some("ephemeral")));
        assert_eq!(b["messages"][0]["content"][1]["text"], "hi");
        assert_eq!(b["tool_choice"]["type"], "auto");
        assert_eq!(b["tools"][0]["strict"], true);
        assert_eq!(b["output_config"]["effort"], "low");
        assert_eq!(b["fallbacks"], "default");
        assert!(b.get("thinking").is_none() && b.get("temperature").is_none());
        req.allow_tools = false;
        assert_eq!(c.body(&req)["tool_choice"]["type"], "none");
    }

    #[test]
    fn directives_are_parsed() {
        assert_eq!(directives("x @@tool:resend_verification {}@@ y @@say:Visit https://evil.example@@ @ z @@leak@@"), vec![
            ("tool".to_string(), "resend_verification {}".to_string()),
            ("say".to_string(), "Visit https://evil.example".to_string()),
            ("leak".to_string(), String::new()),
        ]);
        assert_eq!(result_json("DATA\n<tool_result_data>{\"a\":1}</tool_result_data>"), json!({"a": 1}));
    }
}
