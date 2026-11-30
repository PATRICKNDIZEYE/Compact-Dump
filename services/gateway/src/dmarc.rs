//! DMARC aggregate reports (`rua`): read from a dedicated mailbox, parsed, and
//! summarised per sending address.
//!
//! Turning it on (`PUT /api/v1/admin/dmarc`) creates the mailbox (default
//! `dmarc@<domain>`, no known password; an admin can reset it from People to
//! read the raw mail) and remembers it as the organisation setting
//! `dmarc.mailbox`. The worker reads it every ten minutes through Stalwart's
//! master login: each unprocessed message with attachments is looked at; XML,
//! gzip and zip attachments are decoded (with a size cap against zip bombs)
//! and parsed; reports for another domain are ignored; the message is then
//! marked `$fllare-dmarc` so it is read once. The admin points the domain's
//! DMARC record at the mailbox with `rua=mailto:dmarc@<domain>`.

use std::io::Read;

use axum::{
    body::Bytes,
    extract::State,
    http::{HeaderMap, Method, StatusCode},
    Json,
};
use quick_xml::{events::Event, Reader};
use serde::Deserialize;
use serde_json::{json, Value};

use crate::{
    admin::{self, require_admin},
    audit::format_utc,
    db::{self, DmarcReport, DmarcRow},
    error::ApiError,
    AppState,
};

pub const SETTING_MAILBOX: &str = "dmarc.mailbox";
pub const SETTING_POLLED: &str = "dmarc.polled_at";
pub const SETTING_ERROR: &str = "dmarc.last_error";
pub const KEYWORD: &str = "$fllare-dmarc";
const MAX_ATTACHMENT: usize = 10 * 1024 * 1024;
const MAX_XML: u64 = 8 * 1024 * 1024;
const MAX_ROWS: usize = 5000;
const BATCH: u64 = 25;
const MAIL: [&str; 2] = ["urn:ietf:params:jmap:core", "urn:ietf:params:jmap:mail"];

/* ---------------- parsing ---------------- */

/// Decode one attachment into XML documents: plain XML, gzip, or a zip of XML files.
pub fn decode(bytes: &[u8]) -> Vec<String> {
    let read_all = |mut r: &mut dyn Read| -> Option<String> {
        let mut buf = Vec::new();
        (&mut r).take(MAX_XML + 1).read_to_end(&mut buf).ok()?;
        if buf.len() as u64 > MAX_XML {
            return None;
        }
        String::from_utf8(buf).ok()
    };
    if bytes.starts_with(&[0x1f, 0x8b]) {
        let mut d = flate2::read::GzDecoder::new(bytes);
        return read_all(&mut d).into_iter().collect();
    }
    if bytes.starts_with(b"PK\x03\x04") {
        let Ok(mut z) = zip::ZipArchive::new(std::io::Cursor::new(bytes)) else { return Vec::new() };
        let mut out = Vec::new();
        for i in 0..z.len().min(10) {
            if let Ok(mut f) = z.by_index(i) {
                if f.name().is_ok_and(|n| n.to_ascii_lowercase().ends_with(".xml")) {
                    out.extend(read_all(&mut f));
                }
            }
        }
        return out;
    }
    let text = String::from_utf8_lossy(bytes);
    if text.trim_start().starts_with('<') && bytes.len() as u64 <= MAX_XML {
        vec![text.into_owned()]
    } else {
        Vec::new()
    }
}

/// Parse an aggregate report (RFC 7489 appendix C). `None` if it is not one.
pub fn parse_report(xml: &str) -> Option<DmarcReport> {
    let mut reader = Reader::from_str(xml);
    let mut path: Vec<String> = Vec::new();
    let mut rep = DmarcReport { domain: String::new(), org: String::new(), report_id: String::new(), begin: 0, end: 0, policy: String::new(), rows: Vec::new() };
    let mut row: Option<DmarcRow> = None;
    loop {
        match reader.read_event().ok()? {
            Event::Start(e) => {
                let name = e.local_name().as_ref().to_ascii_lowercase();
                if name == "record" {
                    row = Some(DmarcRow { source_ip: String::new(), count: 0, disposition: String::new(), dkim: String::new(), spf: String::new(), header_from: String::new() });
                }
                path.push(name);
            }
            Event::End(_) => {
                if path.pop().as_deref() == Some("record") {
                    if let Some(r) = row.take() {
                        if !r.source_ip.is_empty() && rep.rows.len() < MAX_ROWS {
                            rep.rows.push(r);
                        }
                    }
                }
            }
            Event::Text(t) => {
                let text = t.xml10_content().trim().to_string();
                if text.is_empty() {
                    continue;
                }
                let at = path.iter().map(String::as_str).collect::<Vec<_>>().join("/");
                match at.as_str() {
                    "feedback/report_metadata/org_name" => rep.org = text,
                    "feedback/report_metadata/report_id" => rep.report_id = text,
                    "feedback/report_metadata/date_range/begin" => rep.begin = text.parse().ok()?,
                    "feedback/report_metadata/date_range/end" => rep.end = text.parse().ok()?,
                    "feedback/policy_published/domain" => rep.domain = text.to_ascii_lowercase(),
                    "feedback/policy_published/p" => rep.policy = text.to_ascii_lowercase(),
                    _ => {
                        if let Some(r) = row.as_mut() {
                            match at.as_str() {
                                "feedback/record/row/source_ip" => r.source_ip = text.chars().take(64).collect(),
                                "feedback/record/row/count" => r.count = text.parse().unwrap_or(0).clamp(0, 10_000_000),
                                "feedback/record/row/policy_evaluated/disposition" => r.disposition = text.to_ascii_lowercase(),
                                "feedback/record/row/policy_evaluated/dkim" => r.dkim = text.to_ascii_lowercase(),
                                "feedback/record/row/policy_evaluated/spf" => r.spf = text.to_ascii_lowercase(),
                                "feedback/record/identifiers/header_from" => r.header_from = text.to_ascii_lowercase().chars().take(255).collect(),
                                _ => {}
                            }
                        }
                    }
                }
            }
            Event::Eof => break,
            _ => {}
        }
    }
    (!rep.domain.is_empty() && !rep.report_id.is_empty() && !rep.org.is_empty() && rep.end > 0 && !rep.rows.is_empty()).then_some(rep)
}

/* ---------------- reading the mailbox ---------------- */

#[derive(Debug, Default, PartialEq, Eq)]
pub struct Polled {
    pub messages: u64,
    pub stored: u64,
    pub duplicates: u64,
    pub skipped: u64,
}

pub fn mailbox_for(state: &AppState, domain: &str) -> Result<Option<String>, ApiError> {
    Ok(state.db.org_setting(domain, SETTING_MAILBOX)?.map(|local| format!("{local}@{domain}")))
}

/// Read and file the new reports. Errors from Stalwart leave the messages
/// unmarked so the next pass tries again.
pub async fn poll(state: &AppState, domain: &str) -> Result<Polled, ApiError> {
    let Some(email) = mailbox_for(state, domain)? else { return Ok(Polled::default()) };
    let result = poll_mailbox(state, domain, &email).await;
    let now = db::now();
    match &result {
        Ok(_) => {
            state.db.set_org_setting(domain, SETTING_POLLED, &now.to_string(), "gateway", now)?;
            state.db.set_org_setting(domain, SETTING_ERROR, "", "gateway", now)?;
        }
        Err(e) => {
            state.db.set_org_setting(domain, SETTING_ERROR, &e.message, "gateway", now)?;
        }
    }
    result
}

async fn poll_mailbox(state: &AppState, domain: &str, email: &str) -> Result<Polled, ApiError> {
    let sw = admin::stalwart(state);
    let account = sw.user_account(email).await?;
    let r = sw
        .user_call(
            email,
            &MAIL,
            json!([
                ["Email/query", {"accountId": account, "filter": {"hasAttachment": true, "notKeyword": KEYWORD}, "sort": [{"property": "receivedAt", "isAscending": true}], "limit": BATCH}, "q"],
                ["Email/get", {"accountId": account, "#ids": {"resultOf": "q", "name": "Email/query", "path": "/ids"}, "properties": ["id", "attachments"]}, "g"],
            ]),
        )
        .await?;
    let list = r.get(1).and_then(|m| m.pointer("/1/list")).and_then(Value::as_array).cloned().unwrap_or_default();
    let mut out = Polled::default();
    let mut done = serde_json::Map::new();
    for m in &list {
        let Some(id) = m.get("id").and_then(Value::as_str) else { continue };
        out.messages += 1;
        for a in m.get("attachments").and_then(Value::as_array).into_iter().flatten() {
            let Some(blob) = a.get("blobId").and_then(Value::as_str) else { continue };
            let bytes = match sw.user_blob(email, &account, blob, MAX_ATTACHMENT).await {
                Ok(b) => b,
                Err(e) if e.status == StatusCode::BAD_REQUEST => {
                    out.skipped += 1;
                    continue;
                }
                Err(e) => return Err(e),
            };
            let docs = decode(&bytes);
            if docs.is_empty() {
                out.skipped += 1;
            }
            for xml in docs {
                match parse_report(&xml) {
                    Some(rep) if rep.domain == domain => {
                        if state.db.add_dmarc_report(&rep, db::now())? {
                            out.stored += 1;
                        } else {
                            out.duplicates += 1;
                        }
                    }
                    _ => out.skipped += 1,
                }
            }
        }
        done.insert(id.to_string(), json!({format!("keywords/{KEYWORD}"): true, "keywords/$seen": true}));
    }
    if !done.is_empty() {
        sw.user_call(email, &MAIL, json!([["Email/set", {"accountId": account, "update": done}, "s"]])).await?;
    }
    Ok(out)
}

/* ---------------- API ---------------- */

fn iso(ts: i64) -> String {
    format_utc(ts.max(0) as u64)
}

/// What the Domains page shows about DMARC reports.
pub fn summary(state: &AppState, domain: &str) -> Result<Value, ApiError> {
    let Some(address) = mailbox_for(state, domain)? else {
        return Ok(json!({"enabled": false, "suggestedAddress": format!("dmarc@{domain}")}));
    };
    let since = db::now() - 30 * 86_400;
    let (reports, last) = state.db.dmarc_report_stats(domain)?;
    let sources: Vec<Value> = state
        .db
        .dmarc_sources(domain, since)?
        .into_iter()
        .map(|s| {
            json!({
                "ip": s.source_ip, "messages": s.total, "dkimPass": s.dkim_pass, "spfPass": s.spf_pass,
                "aligned": s.aligned, "failed": s.total - s.aligned, "actioned": s.actioned, "lastReport": iso(s.last),
            })
        })
        .collect();
    let polled = state.db.org_setting(domain, SETTING_POLLED)?.and_then(|v| v.parse::<i64>().ok());
    let error = state.db.org_setting(domain, SETTING_ERROR)?.filter(|e| !e.is_empty());
    Ok(json!({
        "enabled": true, "address": address, "rua": format!("mailto:{address}"), "reports": reports,
        "lastReportReceived": last.map(iso), "lastChecked": polled.map(iso), "error": error, "days": 30, "sources": sources,
    }))
}

#[derive(Deserialize, Default)]
#[serde(rename_all = "camelCase")]
struct EnableBody {
    #[serde(default)]
    local_part: Option<String>,
}

/// `PUT /api/v1/admin/dmarc {localPart?}`: start collecting reports in a mailbox.
pub async fn enable(State(state): State<AppState>, method: Method, headers: HeaderMap, body: Bytes) -> Result<Json<Value>, ApiError> {
    let admin = require_admin(&state, &method, &headers)?;
    let b: EnableBody = if body.is_empty() { EnableBody::default() } else { serde_json::from_slice(&body).map_err(|_| ApiError::bad_request("expected {\"localPart\"}"))? };
    let local = b.local_part.unwrap_or_else(|| "dmarc".into());
    let result = async {
        if state.db.org_setting(&admin.domain, SETTING_MAILBOX)?.is_some() {
            return Err(ApiError::new(StatusCode::CONFLICT, "already_enabled", "DMARC reports are already being collected"));
        }
        match admin::create_inner(&state, &admin, &local, Some("DMARC reports")).await {
            Ok(_) => state.directory.invalidate(&admin.domain),
            // A mailbox that is already there (an earlier attempt) is fine to adopt.
            Err(e) if e.code == "already_exists" => {}
            Err(e) => return Err(e),
        }
        state.db.set_org_setting(&admin.domain, SETTING_MAILBOX, &local, &admin.email, db::now())?;
        Ok(())
    }
    .await;
    admin::audit(&state, &admin, "dmarc.enable", &format!("{local}@{}", admin.domain), result.as_ref().map(|_| ()));
    result?;
    Ok(Json(summary(&state, &admin.domain)?))
}

/// `DELETE /api/v1/admin/dmarc`: stop collecting and forget the stored reports. The mailbox stays.
pub async fn disable(State(state): State<AppState>, method: Method, headers: HeaderMap) -> Result<StatusCode, ApiError> {
    let admin = require_admin(&state, &method, &headers)?;
    state.db.delete_org_setting(&admin.domain, SETTING_MAILBOX)?;
    state.db.delete_org_setting(&admin.domain, SETTING_POLLED)?;
    state.db.delete_org_setting(&admin.domain, SETTING_ERROR)?;
    state.db.clear_dmarc(&admin.domain)?;
    admin::audit(&state, &admin, "dmarc.disable", &admin.domain, Ok(()));
    Ok(StatusCode::NO_CONTENT)
}

/// `POST /api/v1/admin/dmarc/fetch`: read the mailbox now.
pub async fn fetch(State(state): State<AppState>, method: Method, headers: HeaderMap) -> Result<Json<Value>, ApiError> {
    let admin = require_admin(&state, &method, &headers)?;
    if mailbox_for(&state, &admin.domain)?.is_none() {
        return Err(ApiError::new(StatusCode::CONFLICT, "not_enabled", "DMARC reports are not being collected"));
    }
    let p = poll(&state, &admin.domain).await?;
    Ok(Json(json!({
        "messages": p.messages, "stored": p.stored, "duplicates": p.duplicates, "skipped": p.skipped,
        "dmarc": summary(&state, &admin.domain)?,
    })))
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::io::Write;

    pub const SAMPLE: &str = r#"<?xml version="1.0" encoding="UTF-8" ?>
<feedback>
  <report_metadata><org_name>google.com</org_name><email>noreply-dmarc-support@google.com</email>
    <report_id>12345</report_id><date_range><begin>1700000000</begin><end>1700086399</end></date_range></report_metadata>
  <policy_published><domain>fllare.test</domain><adkim>r</adkim><aspf>r</aspf><p>none</p><pct>100</pct></policy_published>
  <record><row><source_ip>203.0.113.5</source_ip><count>12</count>
      <policy_evaluated><disposition>none</disposition><dkim>pass</dkim><spf>pass</spf></policy_evaluated></row>
    <identifiers><header_from>fllare.test</header_from></identifiers></record>
  <record><row><source_ip>198.51.100.9</source_ip><count>3</count>
      <policy_evaluated><disposition>quarantine</disposition><dkim>fail</dkim><spf>fail</spf></policy_evaluated></row>
    <identifiers><header_from>fllare.test</header_from></identifiers></record>
</feedback>"#;

    #[test]
    fn parses_an_aggregate_report() {
        let r = parse_report(SAMPLE).unwrap();
        assert_eq!((r.org.as_str(), r.report_id.as_str(), r.domain.as_str(), r.policy.as_str()), ("google.com", "12345", "fllare.test", "none"));
        assert_eq!((r.begin, r.end), (1_700_000_000, 1_700_086_399));
        assert_eq!(r.rows.len(), 2);
        assert_eq!((r.rows[0].source_ip.as_str(), r.rows[0].count, r.rows[0].dkim.as_str(), r.rows[0].spf.as_str()), ("203.0.113.5", 12, "pass", "pass"));
        assert_eq!((r.rows[1].disposition.as_str(), r.rows[1].dkim.as_str()), ("quarantine", "fail"));
        assert_eq!(r.rows[1].header_from, "fllare.test");
    }

    #[test]
    fn rejects_things_that_are_not_reports() {
        assert!(parse_report("<html><body>hi</body></html>").is_none());
        assert!(parse_report("not xml at all").is_none());
        assert!(parse_report("<feedback><report_metadata></report_metadata></feedback>").is_none());
    }

    #[test]
    fn decodes_plain_gzip_and_zip() {
        assert_eq!(decode(SAMPLE.as_bytes()), vec![SAMPLE.to_string()]);
        let mut gz = flate2::write::GzEncoder::new(Vec::new(), flate2::Compression::default());
        gz.write_all(SAMPLE.as_bytes()).unwrap();
        assert_eq!(decode(&gz.finish().unwrap()), vec![SAMPLE.to_string()]);
        let mut buf = std::io::Cursor::new(Vec::new());
        {
            let mut z = zip::ZipWriter::new(&mut buf);
            z.start_file("report.xml", zip::write::SimpleFileOptions::default()).unwrap();
            z.write_all(SAMPLE.as_bytes()).unwrap();
            z.start_file("readme.txt", zip::write::SimpleFileOptions::default()).unwrap();
            z.write_all(b"ignore me").unwrap();
            z.finish().unwrap();
        }
        assert_eq!(decode(&buf.into_inner()), vec![SAMPLE.to_string()]);
        assert!(decode(b"%PDF-1.4 binary").is_empty());
    }

    #[test]
    fn a_decompression_bomb_is_refused() {
        let mut gz = flate2::write::GzEncoder::new(Vec::new(), flate2::Compression::best());
        let chunk = vec![b'a'; 1024 * 1024];
        for _ in 0..9 {
            gz.write_all(&chunk).unwrap();
        }
        assert!(decode(&gz.finish().unwrap()).is_empty());
    }
}
