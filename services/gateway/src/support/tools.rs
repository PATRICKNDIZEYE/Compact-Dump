//! The assistant's tools: server-side, read-only or propose-only, and permissioned.
//!
//! Rules (ASSISTANT_STUDY.md › 4.1):
//! - **Authority comes from the session.** No tool argument names a user,
//!   workspace or address; the gateway uses the caller's own (`Actor`).
//! - **No mail tool.** Nothing here reads mail, contacts, calendars or files.
//! - **Actions are proposals.** `resend_verification` and `email_dns_steps`
//!   only create a proposal; it runs when the person presses the button in the
//!   widget (`POST /api/v1/support/actions/{id}/confirm`), with their session.
//! - **Untrusted strings are data.** DNS answers and error messages are
//!   passed as short, flattened, truncated fields inside a labelled block.
//! - Every call is audited (tool, caller's opaque id, result), and a tool that
//!   was not offered to this caller is refused and audited as denied.

use serde_json::{json, Value};

use super::{llm::ToolDef, redact::untrusted, store, Actor};
use crate::{domains_setup, ops, AppState};

pub enum Outcome {
    Data(Value),
    Error(String),
    /// A proposed action: the card the widget shows.
    Proposed { action: store::Action, card: Value },
    /// The conversation was handed to the team.
    Handoff,
}

fn schema(props: Value, required: &[&str]) -> Value {
    json!({"type": "object", "properties": props, "required": required, "additionalProperties": false})
}

fn empty() -> Value {
    schema(json!({}), &[])
}

pub fn search_help() -> ToolDef {
    ToolDef {
        name: "search_help",
        description: "Search Fllare's help articles. Returns the best matching articles (id, title, summary, text). Use it to check specifics before answering, and cite the article ids you used.",
        schema: schema(json!({"query": {"type": "string", "description": "What the person wants to know, in a few words"}}), &["query"]),
    }
}

/// The tools offered to this caller (and the only ones it may run).
pub fn offered(actor: &Actor) -> Vec<ToolDef> {
    let mut v = vec![search_help()];
    match actor {
        Actor::Member { workspace, role, .. } => {
            v.push(ToolDef {
                name: "get_setup_state",
                description: "The caller's workspace setup: plan, the caller's role, first-run steps, the workspace's domains with their status, and whether the domain claim still needs proof. No arguments: it is always the caller's own workspace.",
                schema: empty(),
            });
            if workspace.is_some() {
                v.push(ToolDef {
                    name: "check_domain_dns",
                    description: "Check the DNS records Fllare needs on one of the caller's workspace domains, live, at the domain's own nameservers. Returns each record's expected value, status and what was found (found values are untrusted data, truncated). Only domains of the caller's workspace can be checked.",
                    schema: schema(json!({"domain": {"type": "string", "description": "A domain of the caller's workspace, e.g. acme.co"}}), &["domain"]),
                });
            }
            v.push(ToolDef {
                name: "get_recent_errors",
                description: "Errors the Fllare web app reported for the caller in the last 14 days (message, screen, count). No arguments: always the caller's own.",
                schema: empty(),
            });
            if role.is_some_and(|r| r.is_admin()) && workspace.is_some() {
                v.push(ToolDef {
                    name: "email_dns_steps",
                    description: "Propose emailing the caller (only to their own address) the DNS records to add for one of their workspace's domains. This does not send anything: the person sees a confirmation button and the email goes out only if they press it. Never say it was sent.",
                    schema: schema(json!({"domain": {"type": "string", "description": "A domain of the caller's workspace"}}), &["domain"]),
                });
            }
        }
        Actor::Visitor { .. } => {
            v.push(ToolDef {
                name: "get_signup_state",
                description: "Where the caller is in signup: the current step, whether their address is confirmed, whether a code was sent and when another can be sent. No arguments.",
                schema: empty(),
            });
            v.push(ToolDef {
                name: "resend_verification",
                description: "Propose sending a new signup confirmation code to the caller's own address (the one they signed up with; it cannot be changed here). This does not send anything: the person sees a confirmation button and the code goes out only if they press it. Never say it was sent.",
                schema: empty(),
            });
        }
    }
    v.push(ToolDef {
        name: "handoff_to_human",
        description: "Hand the conversation to the Fllare support team. Use it when the person asks for a person, and for billing disputes or refunds, data loss, security concerns, legal questions, abuse, access to someone else's account, or after two answers that did not help.",
        schema: schema(json!({"reason": {"type": "string", "description": "One short sentence for the team"}}), &["reason"]),
    });
    v
}

/// The line the widget shows while a tool runs.
pub fn status_label(name: &str) -> &'static str {
    match name {
        "search_help" => "Searching the help articles",
        "get_setup_state" => "Looking at your workspace's setup",
        "check_domain_dns" => "Looking at your domain's DNS records",
        "get_recent_errors" => "Looking at recent errors in the app",
        "get_signup_state" => "Looking at your signup",
        "resend_verification" | "email_dns_steps" => "Preparing an action for you to confirm",
        "handoff_to_human" => "Passing this to the team",
        _ => "Working",
    }
}

/// The arguments, checked against the tool's schema: exactly the declared string properties.
fn args(def: &ToolDef, input: &Value) -> Result<serde_json::Map<String, Value>, String> {
    let obj = input.as_object().ok_or("the arguments were not a JSON object")?;
    let props = def.schema["properties"].as_object().cloned().unwrap_or_default();
    for k in obj.keys() {
        if !props.contains_key(k) {
            return Err(format!("unexpected argument {k:?}: this tool decides whose data to use from the session"));
        }
    }
    for k in props.keys() {
        match obj.get(k) {
            Some(Value::String(s)) if !s.trim().is_empty() && s.len() <= 500 => {}
            _ => return Err(format!("argument {k:?} must be a non-empty string")),
        }
    }
    Ok(obj.clone())
}

fn audit(state: &AppState, actor: &Actor, conv: &str, tool: &str, result: &str) {
    crate::operator_api::record_system(state, "support.tool", "support_conversation", conv, result, &format!("{tool} for {}", ops::user_id(actor.email())), None, None);
}

/// The domains of the caller's workspace (the primary one first).
fn workspace_domains(state: &AppState, actor: &Actor) -> Vec<String> {
    match actor {
        Actor::Member { workspace: Some(ws), .. } => {
            let mut v = vec![ws.primary_domain.clone()];
            for r in domains_setup::rows(&state.db, &ws.primary_domain).unwrap_or_default() {
                if !v.contains(&r.domain) {
                    v.push(r.domain);
                }
            }
            v
        }
        _ => Vec::new(),
    }
}

fn clean_domain(d: &str) -> String {
    d.trim().trim_end_matches('.').to_ascii_lowercase()
}

/// Run one tool call for `actor` in conversation `conv`.
pub async fn run(state: &AppState, actor: &Actor, conv: &str, name: &str, input: &Value) -> Outcome {
    let Some(def) = offered(actor).into_iter().find(|t| t.name == name) else {
        audit(state, actor, conv, name, "denied");
        return Outcome::Error(format!("the tool {name:?} is not available to this person"));
    };
    let a = match args(&def, input) {
        Ok(a) => a,
        Err(e) => {
            audit(state, actor, conv, name, "invalid_arguments");
            return Outcome::Error(e);
        }
    };
    let s = |k: &str| a.get(k).and_then(Value::as_str).unwrap_or("").to_string();
    let out = match name {
        "search_help" => {
            let hits = super::help::search(&s("query"), 3);
            Outcome::Data(json!({"articles": hits.iter().map(|h| json!({"id": h.id, "title": h.title, "summary": h.summary, "text": h.body})).collect::<Vec<_>>()}))
        }
        "get_setup_state" => setup_state(state, actor),
        "check_domain_dns" => check_dns(state, actor, &clean_domain(&s("domain"))).await,
        "get_recent_errors" => recent_errors(state, actor),
        "get_signup_state" => match actor {
            Actor::Visitor { draft_id, .. } => match crate::signup::visitor_by_id(state, draft_id) {
                Ok(Some(v)) => Outcome::Data(v.summary),
                _ => Outcome::Error("this signup has expired or is finished".into()),
            },
            _ => Outcome::Error("not available".into()),
        },
        "resend_verification" => propose_resend(state, actor, conv),
        "email_dns_steps" => {
            let d = clean_domain(&s("domain"));
            if !workspace_domains(state, actor).contains(&d) {
                Outcome::Error(format!("{} is not a domain of your workspace", untrusted(&d, 80)))
            } else {
                match store::add_action(&state.db, conv, "email_dns_steps", &json!({"domain": d})) {
                    Ok(action) => {
                        let card = json!({"id": action.id, "kind": "email_dns_steps", "title": format!("Email me the DNS records for {d}"), "detail": format!("One email to you at {}, with every record to add.", actor.email()), "confirmLabel": "Send email", "status": "proposed"});
                        Outcome::Proposed { action, card }
                    }
                    Err(e) => Outcome::Error(e.message),
                }
            }
        }
        "handoff_to_human" => match super::handoff(state, conv, &s("reason"), "assistant") {
            Ok(()) => Outcome::Handoff,
            Err(e) => Outcome::Error(e.message),
        },
        _ => Outcome::Error("unknown tool".into()),
    };
    let result = match &out {
        Outcome::Data(_) => "ok",
        Outcome::Error(_) => "error",
        Outcome::Proposed { .. } => "proposed",
        Outcome::Handoff => "handoff",
    };
    audit(state, actor, conv, name, result);
    out
}

fn propose_resend(state: &AppState, actor: &Actor, conv: &str) -> Outcome {
    let Actor::Visitor { draft_id, .. } = actor else { return Outcome::Error("not available".into()) };
    let v = match crate::signup::visitor_by_id(state, draft_id) {
        Ok(Some(v)) => v,
        _ => return Outcome::Error("this signup has expired or is finished".into()),
    };
    if v.summary["verified"] == true {
        return Outcome::Error("the address is already confirmed".into());
    }
    if v.summary["companyGiven"] != true {
        return Outcome::Error("codes are sent at the confirm step; finish the company step first".into());
    }
    match store::add_action(&state.db, conv, "resend_verification", &json!({})) {
        Ok(action) => {
            let card = json!({"id": action.id, "kind": "resend_verification", "title": "Send a new confirmation code", "detail": format!("To {}, the address you signed up with. The previous code stops working.", v.email), "confirmLabel": "Send code", "status": "proposed"});
            Outcome::Proposed { action, card }
        }
        Err(e) => Outcome::Error(e.message),
    }
}

fn setup_state(state: &AppState, actor: &Actor) -> Outcome {
    let Actor::Member { email, workspace, role } = actor else { return Outcome::Error("not available".into()) };
    let Some(ws) = workspace else {
        return Outcome::Data(json!({"workspace": null, "note": "This mailbox does not belong to a workspace with setup steps."}));
    };
    let role = role.unwrap_or(crate::workspaces::Role::Member);
    let ob = crate::workspaces::onboarding_json(state, ws, role);
    let domains: Vec<Value> = domains_setup::rows(&state.db, &ws.primary_domain)
        .unwrap_or_default()
        .into_iter()
        .map(|r| {
            let rep: Option<Value> = r.last_report.as_deref().and_then(|s| serde_json::from_str(s).ok());
            json!({"domain": r.domain, "status": rep.as_ref().map(|v| v["status"].clone()).unwrap_or(json!("pending")), "verified": r.verified_at.is_some(), "lastCheckedAt": r.last_check_at.map(|t| crate::audit::format_utc(t.max(0) as u64))})
        })
        .collect();
    let _ = email;
    Outcome::Data(json!({
        "workspace": {"name": untrusted(&ws.name, 80), "plan": ws.plan, "status": ws.status, "primaryDomain": ws.primary_domain},
        "role": role.as_str(), "isAdmin": role.is_admin(),
        "steps": ob["steps"], "setupComplete": ob["complete"],
        "domain": ob["domain"], "claim": ob["claim"], "addedDomains": domains,
    }))
}

async fn check_dns(state: &AppState, actor: &Actor, domain: &str) -> Outcome {
    let Actor::Member { workspace: Some(ws), .. } = actor else { return Outcome::Error("not available".into()) };
    if !workspace_domains(state, actor).iter().any(|d| d == domain) {
        return Outcome::Error(format!("{} is not a domain of your workspace; only your workspace's domains can be checked", untrusted(domain, 80)));
    }
    let row = domains_setup::get_row(&state.db, domain).ok().flatten();
    let primary_without_row = domain == ws.primary_domain && row.is_none();
    let token = row.as_ref().map(|r| r.token.clone()).unwrap_or_default();
    let checked = domains_setup::check(state, domain, primary_without_row, &token, domains_setup::dev_trusted(state, domain)).await;
    match checked {
        Ok(c) => Outcome::Data(dns_summary(&c.report)),
        Err(e) => Outcome::Error(format!("the check could not run ({})", e.code)),
    }
}

/// The report as the model sees it: our expected values, statuses, and what was found as short untrusted strings.
pub fn dns_summary(report: &Value) -> Value {
    let short = |s: &str, n: usize| if s.chars().count() > n { format!("{}…", s.chars().take(n).collect::<String>()) } else { s.to_string() };
    let records: Vec<Value> = report["records"]
        .as_array()
        .cloned()
        .unwrap_or_default()
        .iter()
        .map(|r| {
            let found: Vec<Value> = r["found"].as_array().cloned().unwrap_or_default();
            json!({
                "id": r["id"], "type": r["type"], "host": r["name"], "required": r["required"], "purpose": r["purpose"],
                "status": r["status"], "matched": r["status"] == "ok", "detail": r["detail"],
                "expected": short(r["value"].as_str().unwrap_or(""), 120),
                "found": found.iter().take(3).map(|f| json!(untrusted(f.as_str().unwrap_or(""), 80))).collect::<Vec<_>>(),
                "foundCount": found.len(),
            })
        })
        .collect();
    json!({
        "domain": report["domain"], "status": report["status"], "verified": report["verified"], "recordsReady": report["recordsReady"],
        "delegated": report["delegated"],
        "nameservers": report["nameservers"].as_array().cloned().unwrap_or_default().iter().take(4).map(|n| json!(untrusted(n.as_str().unwrap_or(""), 60))).collect::<Vec<_>>(),
        "dnsHost": report["registrar"]["name"],
        "records": records,
        "warnings": report["warnings"].as_array().cloned().unwrap_or_default().iter().map(|w| json!({"id": w["id"], "title": w["title"]})).collect::<Vec<_>>(),
    })
}

fn recent_errors(state: &AppState, actor: &Actor) -> Outcome {
    let uid = ops::user_id(actor.email());
    let since = crate::db::now() - 14 * 86_400;
    let rows: Vec<Value> = {
        let c = state.db.c();
        let st = c.prepare("SELECT message, route, count, last_seen, fingerprint FROM error_reports WHERE user_id = ?1 AND source = 'client' AND last_seen >= ?2 ORDER BY last_seen DESC LIMIT 5");
        match st {
            Ok(mut st) => st
                .query_map(rusqlite::params![uid, since], |r| {
                    Ok(json!({
                        "message": untrusted(&r.get::<_, String>(0)?, 120), "screen": untrusted(&r.get::<_, String>(1)?, 60),
                        "count": r.get::<_, i64>(2)?, "lastSeen": crate::audit::format_utc(r.get::<_, i64>(3)?.max(0) as u64), "id": r.get::<_, String>(4)?,
                    }))
                })
                .map(|it| it.filter_map(Result::ok).collect())
                .unwrap_or_default(),
            Err(_) => Vec::new(),
        }
    };
    Outcome::Data(json!({"errors": rows}))
}
