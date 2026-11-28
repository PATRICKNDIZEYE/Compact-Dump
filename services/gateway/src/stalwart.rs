//! All Stalwart management calls live here.
//!
//! Stalwart v1.x removed the legacy `/api/principal` REST endpoints. Management
//! is now done over JMAP with the `urn:stalwart:jmap` capability, using
//! `x:Domain/*` and `x:Account/*` methods on `POST /jmap/` (Basic auth is
//! accepted for scripts). See https://stalw.art/docs/ref/object/account/ and
//! https://stalw.art/docs/ref/object/domain/.

use base64::Engine;
use serde::Serialize;
use serde_json::{json, Value};

use crate::{config::Config, error::ApiError};

const USING: [&str; 2] = ["urn:ietf:params:jmap:core", "urn:stalwart:jmap"];

#[derive(Debug, Serialize, PartialEq, Eq)]
pub struct Account {
    pub id: String,
    pub name: String,
    pub email: String,
    pub description: Option<String>,
}

pub struct Stalwart<'a> {
    pub http: &'a reqwest::Client,
    pub config: &'a Config,
}

/// Split `local@domain`, validating both halves minimally.
pub fn split_email(email: &str) -> Result<(&str, &str), ApiError> {
    let (local, domain) = email
        .split_once('@')
        .ok_or_else(|| ApiError::bad_request("email must be local@domain"))?;
    if local.is_empty() || domain.is_empty() || domain.contains('@') || email.contains(char::is_whitespace) {
        return Err(ApiError::bad_request("invalid email address"));
    }
    Ok((local, domain))
}

impl Stalwart<'_> {
    fn auth(&self) -> String {
        let raw = format!("{}:{}", self.config.admin_user, self.config.admin_password);
        format!("Basic {}", base64::engine::general_purpose::STANDARD.encode(raw))
    }

    /// Send JMAP method calls; return `methodResponses` as an array.
    async fn call(&self, calls: Value) -> Result<Vec<Value>, ApiError> {
        let url = format!("{}/jmap/", self.config.stalwart_url);
        let resp = self
            .http
            .post(&url)
            .header("authorization", self.auth())
            .json(&json!({"using": USING, "methodCalls": calls}))
            .send()
            .await
            .map_err(|e| ApiError::upstream(format!("cannot reach Stalwart: {e}")))?;
        let status = resp.status();
        if !status.is_success() {
            tracing::warn!(%status, "stalwart management call rejected");
            return Err(ApiError::upstream(format!("Stalwart returned HTTP {status}")));
        }
        let v: Value = resp
            .json()
            .await
            .map_err(|e| ApiError::upstream(format!("bad JSON from Stalwart: {e}")))?;
        let arr = v
            .get("methodResponses")
            .and_then(Value::as_array)
            .ok_or_else(|| ApiError::upstream("Stalwart response lacks methodResponses"))?;
        for r in arr {
            if r.get(0).and_then(Value::as_str) == Some("error") {
                let desc = r.pointer("/1/description").and_then(Value::as_str).unwrap_or("unknown");
                return Err(ApiError::upstream(format!("Stalwart error: {desc}")));
            }
        }
        Ok(arr.clone())
    }

    /// Return the id of domain `name`, creating the domain principal if needed.
    pub async fn ensure_domain(&self, name: &str) -> Result<String, ApiError> {
        let r = self
            .call(json!([["x:Domain/query", {"filter": {"name": name}}, "q"]]))
            .await?;
        if let Some(id) = r
            .first()
            .and_then(|m| m.pointer("/1/ids/0"))
            .and_then(Value::as_str)
        {
            return Ok(id.to_string());
        }
        let r = self
            .call(json!([["x:Domain/set", {"create": {"d": {"name": name}}}, "c"]]))
            .await?;
        r.first()
            .and_then(|m| m.pointer("/1/created/d/id"))
            .and_then(Value::as_str)
            .map(str::to_string)
            .ok_or_else(|| ApiError::upstream("could not create domain in Stalwart"))
    }

    pub async fn list_accounts(&self) -> Result<Vec<Account>, ApiError> {
        let r = self
            .call(json!([
                ["x:Account/query", {}, "q"],
                ["x:Account/get", {
                    "#ids": {"resultOf": "q", "name": "x:Account/query", "path": "/ids"},
                    "properties": ["name", "emailAddress", "description", "domainId"]
                }, "g"]
            ]))
            .await?;
        let list = r
            .get(1)
            .and_then(|m| m.pointer("/1/list"))
            .and_then(Value::as_array)
            .cloned()
            .unwrap_or_default();
        Ok(list.iter().filter_map(parse_account).collect())
    }

    pub async fn create_account(
        &self,
        email: &str,
        password: &str,
        description: Option<&str>,
    ) -> Result<Account, ApiError> {
        let (local, domain) = split_email(email)?;
        let domain_id = self.ensure_domain(domain).await?;
        let mut user = json!({
            "@type": "User",
            "name": local,
            "domainId": domain_id,
            "credentials": {"0": {"@type": "Password", "secret": password}},
        });
        if let Some(d) = description.filter(|d| !d.is_empty()) {
            user["description"] = json!(d);
        }
        let r = self
            .call(json!([["x:Account/set", {"create": {"u": user}}, "c"]]))
            .await?;
        let resp = r.first().map(|m| &m[1]).ok_or_else(|| ApiError::upstream("empty response"))?;
        if let Some(created) = resp.pointer("/created/u") {
            return Ok(Account {
                id: created.get("id").and_then(Value::as_str).unwrap_or_default().to_string(),
                name: local.to_string(),
                email: email.to_string(),
                description: description.map(str::to_string),
            });
        }
        let err = resp.pointer("/notCreated/u");
        let kind = err.and_then(|e| e.get("type")).and_then(Value::as_str).unwrap_or("unknown");
        let desc = err.and_then(|e| e.get("description")).and_then(Value::as_str).unwrap_or("");
        Err(if kind == "alreadyExists" || desc.contains("exist") {
            ApiError::new(axum::http::StatusCode::CONFLICT, "conflict", "account already exists")
        } else {
            ApiError::upstream(format!("Stalwart refused account: {kind} {desc}"))
        })
    }
}

fn parse_account(v: &Value) -> Option<Account> {
    let id = v.get("id")?.as_str()?.to_string();
    let name = v.get("name")?.as_str()?.to_string();
    let email = v
        .get("emailAddress")
        .and_then(Value::as_str)
        .unwrap_or(&name)
        .to_string();
    let description = v.get("description").and_then(Value::as_str).map(str::to_string);
    Some(Account { id, name, email, description })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn splits_emails() {
        assert_eq!(split_email("a@b.test").unwrap(), ("a", "b.test"));
        assert!(split_email("nope").is_err());
        assert!(split_email("@b.test").is_err());
        assert!(split_email("a@").is_err());
        assert!(split_email("a b@c.d").is_err());
    }

    #[test]
    fn parses_account() {
        let v = json!({"id":"c","name":"amara","emailAddress":"amara@fllare.test"});
        let a = parse_account(&v).unwrap();
        assert_eq!(a.email, "amara@fllare.test");
    }
}
