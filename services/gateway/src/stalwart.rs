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

    /// Basic auth that signs in to `user`'s own mailbox with the server
    /// admin's secret. Stalwart treats `user%admin` as a master-user login
    /// ("impersonation"): the session is `user`'s, with `user`'s rights, and
    /// only principals holding the impersonate permission (the server admin)
    /// may do it. A wrong secret is a 401, a non-admin master a 403.
    fn master_auth(&self, user: &str) -> String {
        let raw = zeroize::Zeroizing::new(format!("{user}%{}:{}", self.config.admin_user, self.config.admin_password));
        format!("Basic {}", base64::engine::general_purpose::STANDARD.encode(raw.as_bytes()))
    }

    async fn post_jmap(&self, auth: String, using: &[&str], calls: Value) -> Result<Vec<Value>, ApiError> {
        let mut auth = reqwest::header::HeaderValue::from_str(&auth).map_err(|_| ApiError::bad_request("bad credentials"))?;
        auth.set_sensitive(true);
        self.post_jmap_with(auth, using, calls).await
    }

    /// JMAP calls with the caller's own `Authorization` header (a cookie
    /// session's credentials), so Stalwart applies that user's rights.
    pub async fn call_as(
        &self,
        auth: reqwest::header::HeaderValue,
        using: &[&str],
        calls: Value,
    ) -> Result<Vec<Value>, ApiError> {
        self.post_jmap_with(auth, using, calls).await
    }

    async fn post_jmap_with(
        &self,
        auth: reqwest::header::HeaderValue,
        using: &[&str],
        calls: Value,
    ) -> Result<Vec<Value>, ApiError> {
        let url = format!("{}/jmap/", self.config.stalwart_url);
        let resp = self
            .http
            .post(&url)
            .header("authorization", auth)
            .timeout(std::time::Duration::from_secs(30))
            .json(&json!({"using": using, "methodCalls": calls}))
            .send()
            .await
            .map_err(|e| ApiError::upstream(format!("cannot reach Stalwart: {}", e.without_url())))?;
        let status = resp.status();
        if !status.is_success() {
            tracing::warn!(%status, "stalwart call rejected");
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
                let desc = r
                    .pointer("/1/description")
                    .or_else(|| r.pointer("/1/type"))
                    .and_then(Value::as_str)
                    .unwrap_or("unknown");
                return Err(ApiError::upstream(format!("Stalwart error: {desc}")));
            }
        }
        Ok(arr.clone())
    }

    /// Send JMAP method calls; return `methodResponses` as an array.
    async fn call(&self, calls: Value) -> Result<Vec<Value>, ApiError> {
        self.post_jmap(self.auth(), &USING, calls).await
    }

    /// JMAP calls in `user`'s own mailbox via the master login (no password
    /// of theirs needed). Used by the snooze and reminder worker.
    pub async fn user_call(&self, user: &str, using: &[&str], calls: Value) -> Result<Vec<Value>, ApiError> {
        self.post_jmap(self.master_auth(user), using, calls).await
    }

    /// `user`'s primary mail account id, via the master login.
    pub async fn user_account(&self, user: &str) -> Result<String, ApiError> {
        let url = format!("{}/jmap/session", self.config.stalwart_url);
        let resp = self
            .http
            .get(&url)
            .header("authorization", self.master_auth(user))
            .timeout(std::time::Duration::from_secs(15))
            .send()
            .await
            .map_err(|e| ApiError::upstream(format!("cannot reach Stalwart: {}", e.without_url())))?;
        let status = resp.status();
        if !status.is_success() {
            return Err(ApiError::upstream(format!("master login for {user} returned HTTP {status}")));
        }
        let v: Value = resp.json().await.map_err(|e| ApiError::upstream(format!("bad JSON from Stalwart: {e}")))?;
        v.pointer("/primaryAccounts/urn:ietf:params:jmap:mail")
            .and_then(Value::as_str)
            .map(str::to_string)
            .ok_or_else(|| ApiError::upstream("session lacks a mail account"))
    }

    /// Upload `body` to `user`'s account (master login) and return the blob id.
    pub async fn user_upload(&self, user: &str, account: &str, body: Vec<u8>, content_type: &str) -> Result<String, ApiError> {
        let url = format!("{}/jmap/upload/{account}/", self.config.stalwart_url);
        let resp = self
            .http
            .post(&url)
            .header("authorization", self.master_auth(user))
            .header("content-type", content_type)
            .timeout(std::time::Duration::from_secs(120))
            .body(body)
            .send()
            .await
            .map_err(|e| ApiError::upstream(format!("cannot reach Stalwart: {}", e.without_url())))?;
        if !resp.status().is_success() {
            return Err(ApiError::upstream(format!("Stalwart refused an upload (HTTP {})", resp.status())));
        }
        let v: Value = resp.json().await.map_err(|e| ApiError::upstream(format!("bad JSON from Stalwart: {e}")))?;
        v.get("blobId").and_then(Value::as_str).map(str::to_string).ok_or_else(|| ApiError::upstream("upload answered without a blob id"))
    }

    /// A blob of `user`'s mailbox (an attachment), via the master login. At most `max` bytes.
    pub async fn user_blob(&self, user: &str, account: &str, blob: &str, max: usize) -> Result<Vec<u8>, ApiError> {
        let url = format!("{}/jmap/download/{account}/{blob}/report?accept=application/octet-stream", self.config.stalwart_url);
        let resp = self
            .http
            .get(&url)
            .header("authorization", self.master_auth(user))
            .timeout(std::time::Duration::from_secs(30))
            .send()
            .await
            .map_err(|e| ApiError::upstream(format!("cannot reach Stalwart: {}", e.without_url())))?;
        if !resp.status().is_success() {
            return Err(ApiError::upstream(format!("Stalwart returned HTTP {} for a blob", resp.status())));
        }
        if resp.content_length().is_some_and(|n| n as usize > max) {
            return Err(ApiError::bad_request("attachment is too large"));
        }
        let bytes = resp.bytes().await.map_err(|e| ApiError::upstream(format!("cannot read a blob: {}", e.without_url())))?;
        if bytes.len() > max {
            return Err(ApiError::bad_request("attachment is too large"));
        }
        Ok(bytes.to_vec())
    }

    /// Every principal (users and groups) with type and group membership.
    pub async fn principals(&self) -> Result<Vec<Principal>, ApiError> {
        let r = self
            .call(json!([
                ["x:Account/query", {}, "q"],
                ["x:Account/get", {
                    "#ids": {"resultOf": "q", "name": "x:Account/query", "path": "/ids"},
                    "properties": ["name", "emailAddress", "description", "roles", "@type", "memberGroupIds"]
                }, "g"]
            ]))
            .await?;
        let list = r.get(1).and_then(|m| m.pointer("/1/list")).and_then(Value::as_array);
        Ok(list.map(|l| l.iter().filter_map(parse_principal).collect()).unwrap_or_default())
    }

    /// Create a group principal `local@domain`. Mail to the address is
    /// stored in the group's own mailbox, which members open as an extra JMAP
    /// account (and send from, with the group's identity).
    pub async fn create_group(&self, email: &str, description: &str) -> Result<String, ApiError> {
        let (local, domain) = split_email(email)?;
        let domain_id = self.ensure_domain(domain).await?;
        let mut g = json!({"@type": "Group", "name": local, "domainId": domain_id});
        if !description.is_empty() {
            g["description"] = json!(description);
        }
        let r = self.call(json!([["x:Account/set", {"create": {"g": g}}, "c"]])).await?;
        let resp = r.first().map(|m| &m[1]).ok_or_else(|| ApiError::upstream("empty response"))?;
        if let Some(id) = resp.pointer("/created/g/id").and_then(Value::as_str) {
            return Ok(id.to_string());
        }
        let kind = resp.pointer("/notCreated/g/type").and_then(Value::as_str).unwrap_or("unknown");
        let desc = resp.pointer("/notCreated/g/description").and_then(Value::as_str).unwrap_or("");
        Err(if kind == "alreadyExists" || kind == "primaryKeyViolation" || desc.contains("exist") {
            ApiError::new(axum::http::StatusCode::CONFLICT, "already_exists", "that address is already taken")
        } else {
            ApiError::upstream(format!("Stalwart refused group: {kind} {desc}"))
        })
    }

    /// Patch accounts in one call; fails if any update is refused.
    pub async fn update_accounts(&self, updates: Value) -> Result<(), ApiError> {
        if updates.as_object().is_none_or(|o| o.is_empty()) {
            return Ok(());
        }
        let r = self.call(json!([["x:Account/set", {"update": updates}, "u"]])).await?;
        let resp = r.first().map(|m| &m[1]).ok_or_else(|| ApiError::upstream("empty response"))?;
        if let Some(nu) = resp.get("notUpdated").and_then(Value::as_object).filter(|o| !o.is_empty()) {
            let (id, e) = nu.iter().next().expect("not empty");
            let kind = e.get("type").and_then(Value::as_str).unwrap_or("unknown");
            return Err(ApiError::upstream(format!("Stalwart refused update of {id}: {kind}")));
        }
        Ok(())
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
        let resp = r.first().map(|m| &m[1]);
        if let Some(id) = resp.and_then(|v| v.pointer("/created/d/id")).and_then(Value::as_str) {
            return Ok(id.to_string());
        }
        let why = resp.and_then(|v| v.pointer("/notCreated/d")).cloned().unwrap_or(Value::Null);
        tracing::warn!(domain = name, refused = %why, "mail engine refused to create domain");
        if why.get("properties").and_then(Value::as_array).is_some_and(|p| p.iter().any(|x| x == "name")) {
            return Err(ApiError::new(
                axum::http::StatusCode::UNPROCESSABLE_ENTITY,
                "invalid_domain",
                format!("{name} isn't a valid domain name. Check the spelling, for example yourcompany.com."),
            ));
        }
        Err(ApiError::upstream(format!("domain create refused: {why}")))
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
        // Stalwart v1.2 reports a duplicate address as `primaryKeyViolation`.
        Err(if kind == "alreadyExists" || kind == "primaryKeyViolation" || desc.contains("exist") {
            ApiError::new(axum::http::StatusCode::CONFLICT, "conflict", "account already exists")
        } else {
            ApiError::upstream(format!("Stalwart refused account: {kind} {desc}"))
        })
    }

    /// Every user account with quota details (for the workspace admin API).
    pub async fn list_managed(&self) -> Result<Vec<ManagedAccount>, ApiError> {
        let r = self
            .call(json!([
                ["x:Account/query", {}, "q"],
                ["x:Account/get", {
                    "#ids": {"resultOf": "q", "name": "x:Account/query", "path": "/ids"},
                    "properties": MANAGED_PROPS
                }, "g"]
            ]))
            .await?;
        let list = r.get(1).and_then(|m| m.pointer("/1/list")).and_then(Value::as_array);
        Ok(list.map(|l| l.iter().filter_map(parse_managed).collect()).unwrap_or_default())
    }

    /// One account by id, or `None` if Stalwart does not know it.
    pub async fn get_managed(&self, id: &str) -> Result<Option<ManagedAccount>, ApiError> {
        let r = self
            .call(json!([["x:Account/get", {"ids": [id], "properties": MANAGED_PROPS}, "g"]]))
            .await?;
        Ok(r.first()
            .and_then(|m| m.pointer("/1/list/0"))
            .and_then(parse_managed))
    }

    /// Replace the password of account `id`. The patch targets the existing
    /// `Password` credential, so other credentials (app passwords) survive.
    pub async fn set_password(&self, id: &str, password: &str) -> Result<(), ApiError> {
        let r = self
            .call(json!([["x:Account/get", {"ids": [id], "properties": ["credentials"]}, "g"]]))
            .await?;
        let creds = r
            .first()
            .and_then(|m| m.pointer("/1/list/0"))
            .ok_or_else(|| ApiError::new(axum::http::StatusCode::NOT_FOUND, "not_found", "no such user"))?
            .get("credentials")
            .and_then(Value::as_object);
        let key = creds.and_then(|c| {
            c.iter()
                .find(|(_, v)| v.get("@type").and_then(Value::as_str) == Some("Password"))
                .map(|(k, _)| k.clone())
        });
        let patch = match key {
            Some(k) => json!({ format!("credentials/{k}/secret"): password }),
            None => json!({"credentials": {"0": {"@type": "Password", "secret": password}}}),
        };
        let r = self
            .call(json!([["x:Account/set", {"update": {id: patch}}, "u"]]))
            .await?;
        let resp = r.first().map(|m| &m[1]).ok_or_else(|| ApiError::upstream("empty response"))?;
        if resp.pointer(&format!("/updated/{id}")).is_some() {
            return Ok(());
        }
        let kind = resp
            .pointer(&format!("/notUpdated/{id}/type"))
            .and_then(Value::as_str)
            .unwrap_or("unknown");
        Err(ApiError::upstream(format!("Stalwart refused password change: {kind}")))
    }

    /// Destroy account `id`.
    pub async fn delete_account(&self, id: &str) -> Result<(), ApiError> {
        let r = self
            .call(json!([["x:Account/set", {"destroy": [id]}, "d"]]))
            .await?;
        let resp = r.first().map(|m| &m[1]).ok_or_else(|| ApiError::upstream("empty response"))?;
        let destroyed = resp
            .get("destroyed")
            .and_then(Value::as_array)
            .is_some_and(|a| a.iter().any(|v| v.as_str() == Some(id)));
        if destroyed {
            return Ok(());
        }
        let kind = resp
            .pointer(&format!("/notDestroyed/{id}/type"))
            .and_then(Value::as_str)
            .unwrap_or("unknown");
        Err(if kind == "notFound" {
            ApiError::new(axum::http::StatusCode::NOT_FOUND, "not_found", "no such user")
        } else {
            ApiError::upstream(format!("Stalwart refused delete: {kind}"))
        })
    }

    /// The full account object (users only) for the admin detail page.
    pub async fn account_raw(&self, id: &str) -> Result<Option<Value>, ApiError> {
        let r = self
            .call(json!([["x:Account/get", {"ids": [id], "properties": [
                "name", "emailAddress", "description", "usedDiskQuota", "quotas", "roles", "@type",
                "aliases", "memberGroupIds", "createdAt", "domainId"
            ]}, "g"]]))
            .await?;
        Ok(r.first().and_then(|m| m.pointer("/1/list/0")).cloned())
    }

    /// Patch one account; `notUpdated` becomes a 422 with Stalwart's reason.
    pub async fn patch_account(&self, id: &str, patch: Value) -> Result<(), ApiError> {
        let r = self.call(json!([["x:Account/set", {"update": {id: patch}}, "u"]])).await?;
        let resp = r.first().map(|m| &m[1]).ok_or_else(|| ApiError::upstream("empty response"))?;
        if let Some(e) = resp.pointer(&format!("/notUpdated/{id}")) {
            let kind = e.get("type").and_then(Value::as_str).unwrap_or("unknown");
            let desc = e.get("description").and_then(Value::as_str).unwrap_or("");
            return Err(ApiError::new(
                axum::http::StatusCode::UNPROCESSABLE_ENTITY,
                "rejected",
                format!("Stalwart refused the change: {kind} {desc}").trim().to_string(),
            ));
        }
        Ok(())
    }

    /// Restrict (or, with an empty list, free) the addresses the account's
    /// password works from. Used for suspension and for two-step sign-in
    /// lockdown; app passwords are separate credentials.
    pub async fn set_password_ips(&self, id: &str, ips: &[String]) -> Result<(), ApiError> {
        let r = self
            .call(json!([["x:Account/get", {"ids": [id], "properties": ["credentials"]}, "g"]]))
            .await?;
        let creds = r.first().and_then(|m| m.pointer("/1/list/0/credentials")).and_then(Value::as_object);
        let Some(key) = creds.and_then(|c| {
            c.iter().find(|(_, v)| v.get("@type").and_then(Value::as_str) == Some("Password")).map(|(k, _)| k.clone())
        }) else {
            return Ok(());
        };
        let set: serde_json::Map<String, Value> = ips.iter().map(|i| (i.clone(), json!(true))).collect();
        self.patch_account(id, json!({ format!("credentials/{key}/allowedIps"): set })).await
    }

    /// The addresses the account's password is currently restricted to.
    pub async fn password_ips(&self, id: &str) -> Result<Vec<String>, ApiError> {
        let r = self
            .call(json!([["x:Account/get", {"ids": [id], "properties": ["credentials"]}, "g"]]))
            .await?;
        let creds = r.first().and_then(|m| m.pointer("/1/list/0/credentials")).and_then(Value::as_object);
        Ok(creds
            .and_then(|c| c.values().find(|v| v.get("@type").and_then(Value::as_str) == Some("Password")))
            .and_then(|v| v.get("allowedIps"))
            .and_then(Value::as_object)
            .map(|o| o.keys().cloned().collect())
            .unwrap_or_default())
    }

    /* ---------------- mailing lists (distribution groups) ---------------- */

    pub async fn lists(&self) -> Result<Vec<Value>, ApiError> {
        let r = self
            .call(json!([
                ["x:MailingList/query", {}, "q"],
                ["x:MailingList/get", {"#ids": {"resultOf": "q", "name": "x:MailingList/query", "path": "/ids"}}, "g"]
            ]))
            .await?;
        Ok(r.get(1).and_then(|m| m.pointer("/1/list")).and_then(Value::as_array).cloned().unwrap_or_default())
    }

    pub async fn create_list(&self, local: &str, domain: &str, description: &str, recipients: &[String]) -> Result<String, ApiError> {
        let domain_id = self.ensure_domain(domain).await?;
        let rec: serde_json::Map<String, Value> = recipients.iter().map(|e| (e.clone(), json!(true))).collect();
        let mut l = json!({"name": local, "domainId": domain_id, "recipients": rec});
        if !description.is_empty() {
            l["description"] = json!(description);
        }
        let r = self.call(json!([["x:MailingList/set", {"create": {"l": l}}, "c"]])).await?;
        let resp = r.first().map(|m| &m[1]).ok_or_else(|| ApiError::upstream("empty response"))?;
        if let Some(id) = resp.pointer("/created/l/id").and_then(Value::as_str) {
            return Ok(id.to_string());
        }
        let kind = resp.pointer("/notCreated/l/type").and_then(Value::as_str).unwrap_or("unknown");
        let desc = resp.pointer("/notCreated/l/description").and_then(Value::as_str).unwrap_or("");
        Err(if kind == "alreadyExists" || kind == "primaryKeyViolation" || desc.contains("exist") {
            ApiError::new(axum::http::StatusCode::CONFLICT, "already_exists", "that address is already taken")
        } else {
            ApiError::upstream(format!("Stalwart refused the group: {kind} {desc}"))
        })
    }

    pub async fn update_list(&self, id: &str, patch: Value) -> Result<(), ApiError> {
        let r = self.call(json!([["x:MailingList/set", {"update": {id: patch}}, "u"]])).await?;
        let resp = r.first().map(|m| &m[1]).ok_or_else(|| ApiError::upstream("empty response"))?;
        if let Some(e) = resp.pointer(&format!("/notUpdated/{id}")) {
            let kind = e.get("type").and_then(Value::as_str).unwrap_or("unknown");
            return Err(ApiError::upstream(format!("Stalwart refused the change: {kind}")));
        }
        Ok(())
    }

    pub async fn delete_list(&self, id: &str) -> Result<(), ApiError> {
        let r = self.call(json!([["x:MailingList/set", {"destroy": [id]}, "d"]])).await?;
        let ok = r
            .first()
            .and_then(|m| m.pointer("/1/destroyed"))
            .and_then(Value::as_array)
            .is_some_and(|a| a.iter().any(|v| v.as_str() == Some(id)));
        if ok {
            Ok(())
        } else {
            Err(ApiError::upstream("Stalwart refused to delete the group"))
        }
    }

    /* ---------------- app passwords (as the user, via the master login) ---------------- */

    pub async fn app_passwords(&self, user: &str) -> Result<Vec<Value>, ApiError> {
        let r = self
            .user_call(user, &USING, json!([
                ["x:AppPassword/query", {}, "q"],
                ["x:AppPassword/get", {"#ids": {"resultOf": "q", "name": "x:AppPassword/query", "path": "/ids"},
                    "properties": ["description", "createdAt", "expiresAt", "allowedIps"]}, "g"]
            ]))
            .await?;
        Ok(r.get(1).and_then(|m| m.pointer("/1/list")).and_then(Value::as_array).cloned().unwrap_or_default())
    }

    /// Create an app password; returns `(id, secret)`. The secret is shown once.
    pub async fn create_app_password(&self, user: &str, description: &str) -> Result<(String, zeroize::Zeroizing<String>), ApiError> {
        let r = self
            .user_call(user, &USING, json!([["x:AppPassword/set", {"create": {"a": {"description": description}}}, "c"]]))
            .await?;
        let resp = r.first().map(|m| &m[1]).ok_or_else(|| ApiError::upstream("empty response"))?;
        let id = resp.pointer("/created/a/id").and_then(Value::as_str);
        let secret = resp.pointer("/created/a/secret").and_then(Value::as_str);
        match (id, secret) {
            (Some(id), Some(secret)) => Ok((id.to_string(), zeroize::Zeroizing::new(secret.to_string()))),
            _ => {
                let kind = resp.pointer("/notCreated/a/type").and_then(Value::as_str).unwrap_or("unknown");
                Err(ApiError::new(axum::http::StatusCode::UNPROCESSABLE_ENTITY, "rejected", format!("Stalwart refused the app password: {kind}")))
            }
        }
    }

    pub async fn delete_app_password(&self, user: &str, id: &str) -> Result<bool, ApiError> {
        let r = self.user_call(user, &USING, json!([["x:AppPassword/set", {"destroy": [id]}, "d"]])).await?;
        Ok(r.first()
            .and_then(|m| m.pointer("/1/destroyed"))
            .and_then(Value::as_array)
            .is_some_and(|a| a.iter().any(|v| v.as_str() == Some(id))))
    }

    /// Restrict every app password of `user` (suspension) or free them.
    pub async fn set_app_password_ips(&self, user: &str, ips: &[String]) -> Result<(), ApiError> {
        let list = self.app_passwords(user).await?;
        let set: serde_json::Map<String, Value> = ips.iter().map(|i| (i.clone(), json!(true))).collect();
        let mut update = serde_json::Map::new();
        for a in &list {
            if let Some(id) = a.get("id").and_then(Value::as_str) {
                update.insert(id.to_string(), json!({"allowedIps": set}));
            }
        }
        if update.is_empty() {
            return Ok(());
        }
        self.user_call(user, &USING, json!([["x:AppPassword/set", {"update": update}, "u"]])).await?;
        Ok(())
    }

    /// Does the engine answer at all? (Any HTTP answer to the JMAP discovery URL counts.)
    pub async fn reachable(&self) -> bool {
        self.http
            .get(format!("{}/.well-known/jmap", self.config.stalwart_url))
            .timeout(std::time::Duration::from_secs(3))
            .send()
            .await
            .is_ok()
    }

    /// How many messages wait in Stalwart's outbound queue (delivery in progress or retrying).
    pub async fn queue_depth(&self) -> Result<u64, ApiError> {
        let r = self
            .call(json!([["x:QueuedMessage/query", {"limit": 1, "calculateTotal": true}, "q"]]))
            .await?;
        r.first()
            .and_then(|m| m.pointer("/1/total"))
            .and_then(Value::as_u64)
            .or_else(|| r.first().and_then(|m| m.pointer("/1/ids")).and_then(Value::as_array).map(|a| a.len() as u64))
            .ok_or_else(|| ApiError::upstream("Stalwart did not report its queue"))
    }

    /// The outbound queue: its real size and up to `limit` messages (oldest first by the engine's order),
    /// with envelope metadata and per-recipient delivery state only (never content).
    pub async fn queued_messages(&self, limit: usize) -> Result<(u64, Vec<QueuedMessage>), ApiError> {
        let r = self
            .call(json!([
                ["x:QueuedMessage/query", {"limit": limit, "calculateTotal": true}, "q"],
                ["x:QueuedMessage/get", {"#ids": {"resultOf": "q", "name": "x:QueuedMessage/query", "path": "/ids"}, "properties": QUEUE_PROPS}, "g"]
            ]))
            .await?;
        let total = r.first().and_then(|m| m.pointer("/1/total")).and_then(Value::as_u64).ok_or_else(|| ApiError::upstream("Stalwart did not report its queue"))?;
        let list = r.get(1).and_then(|m| m.pointer("/1/list")).and_then(Value::as_array).cloned().unwrap_or_default();
        Ok((total, list.iter().filter_map(parse_queued).collect()))
    }

    /// One queued message (None when it has left the queue).
    pub async fn queued_message(&self, id: &str) -> Result<Option<QueuedMessage>, ApiError> {
        let r = self.call(json!([["x:QueuedMessage/get", {"ids": [id], "properties": QUEUE_PROPS}, "g"]])).await?;
        Ok(r.first().and_then(|m| m.pointer("/1/list")).and_then(Value::as_array).and_then(|l| l.first()).and_then(parse_queued))
    }

    /// Try a queued message again now: moving its next attempt to `now` makes the engine deliver it at once
    /// (verified against v1.2.1: the recipients' `retryDue` follows).
    pub async fn retry_queued(&self, id: &str, now_rfc3339: &str) -> Result<QueueChange, ApiError> {
        let r = self.call(json!([["x:QueuedMessage/set", {"update": {id: {"nextRetry": now_rfc3339}}}, "u"]])).await?;
        let resp = r.first().map(|m| &m[1]).cloned().unwrap_or_default();
        Ok(queue_change(&resp, "updated", id))
    }

    /// Remove a message from the queue (no further attempts, no bounce to the sender). The engine refuses while a
    /// delivery attempt is running (v1.2.1: `forbidden`, "being delivered or modified, retry later").
    pub async fn cancel_queued(&self, id: &str) -> Result<QueueChange, ApiError> {
        let r = self.call(json!([["x:QueuedMessage/set", {"destroy": [id]}, "d"]])).await?;
        let resp = r.first().map(|m| &m[1]).cloned().unwrap_or_default();
        Ok(queue_change(&resp, "destroyed", id))
    }

    /// Feedback-loop (ARF) reports the engine received at its report addresses (`postmaster@` by default):
    /// spam complaints and other feedback about mail we sent. Metadata only (no reported message).
    pub async fn complaint_reports(&self, limit: usize) -> Result<Vec<ComplaintReport>, ApiError> {
        let r = self
            .call(json!([
                ["x:ArfExternalReport/query", {"limit": limit}, "q"],
                ["x:ArfExternalReport/get", {"#ids": {"resultOf": "q", "name": "x:ArfExternalReport/query", "path": "/ids"}, "properties": ["from", "receivedAt", "report"]}, "g"]
            ]))
            .await?;
        let list = r.get(1).and_then(|m| m.pointer("/1/list")).and_then(Value::as_array).cloned().unwrap_or_default();
        Ok(list.iter().filter_map(parse_arf).collect())
    }

    /// The engine's webhooks pointing at `url` (ids).
    pub async fn webhooks_to(&self, url: &str) -> Result<Vec<String>, ApiError> {
        let r = self
            .call(json!([
                ["x:WebHook/query", {}, "q"],
                ["x:WebHook/get", {"#ids": {"resultOf": "q", "name": "x:WebHook/query", "path": "/ids"}, "properties": ["url", "enable"]}, "g"]
            ]))
            .await?;
        let list = r.get(1).and_then(|m| m.pointer("/1/list")).and_then(Value::as_array).cloned().unwrap_or_default();
        Ok(list.iter().filter(|w| w["url"].as_str() == Some(url)).filter_map(|w| w["id"].as_str().map(str::to_string)).collect())
    }

    /// Does the webhook exist and is it on?
    pub async fn webhook_enabled(&self, id: &str) -> Result<Option<bool>, ApiError> {
        let r = self.call(json!([["x:WebHook/get", {"ids": [id], "properties": ["url", "enable"]}, "g"]])).await?;
        Ok(r.first().and_then(|m| m.pointer("/1/list")).and_then(Value::as_array).and_then(|l| l.first()).map(|w| w["enable"].as_bool().unwrap_or(true)))
    }

    /// Create (or replace) a signed webhook that sends `events` to `url`, and reload the engine's settings.
    /// Returns the webhook id.
    pub async fn set_delivery_webhook(&self, existing: Option<&str>, url: &str, secret: &str, events: &[&str]) -> Result<String, ApiError> {
        let ev: serde_json::Map<String, Value> = events.iter().map(|e| (e.to_string(), json!(true))).collect();
        let hook = json!({
            "url": url, "enable": true, "eventsPolicy": "include", "events": ev, "level": "info",
            "signatureKey": {"@type": "Value", "secret": secret}, "lossy": false,
        });
        let r = match existing {
            Some(id) => self.call(json!([["x:WebHook/set", {"update": {id: hook}}, "w"]])).await?,
            None => self.call(json!([["x:WebHook/set", {"create": {"w": hook}}, "w"]])).await?,
        };
        let id = match existing {
            Some(id) if r.first().and_then(|m| m.pointer("/1/updated")).and_then(Value::as_object).is_some_and(|o| o.contains_key(id)) => id.to_string(),
            Some(_) => return Err(ApiError::upstream("Stalwart did not update the webhook")),
            None => r
                .first()
                .and_then(|m| m.pointer("/1/created/w/id"))
                .and_then(Value::as_str)
                .map(str::to_string)
                .ok_or_else(|| ApiError::upstream(format!("Stalwart did not create the webhook: {}", r.first().and_then(|m| m.pointer("/1/notCreated")).cloned().unwrap_or_default())))?,
        };
        self.reload_settings().await?;
        Ok(id)
    }

    pub async fn delete_webhook(&self, id: &str) -> Result<(), ApiError> {
        self.call(json!([["x:WebHook/set", {"destroy": [id]}, "d"]])).await?;
        self.reload_settings().await
    }

    /// Apply changed settings without a restart.
    pub async fn reload_settings(&self) -> Result<(), ApiError> {
        self.call(json!([["x:Action/set", {"create": {"a": {"@type": "ReloadSettings"}}}, "r"]])).await.map(|_| ())
    }

    /// The recipients (to, cc, bcc) of existing emails, read with the sender's own credentials (standard JMAP).
    pub async fn email_recipients(&self, auth: reqwest::header::HeaderValue, account: &str, ids: &[String]) -> Result<Vec<String>, ApiError> {
        let r = self
            .call_as(auth, &["urn:ietf:params:jmap:core", "urn:ietf:params:jmap:mail"], json!([["Email/get", {"accountId": account, "ids": ids, "properties": ["to", "cc", "bcc"]}, "g"]]))
            .await?;
        let mut out = Vec::new();
        for e in r.first().and_then(|m| m.pointer("/1/list")).and_then(Value::as_array).into_iter().flatten() {
            for f in ["to", "cc", "bcc"] {
                for a in e[f].as_array().into_iter().flatten() {
                    if let Some(x) = a["email"].as_str() {
                        out.push(x.to_ascii_lowercase());
                    }
                }
            }
        }
        Ok(out)
    }

    /// The DNS zone Stalwart recommends for `domain` (the server-set
    /// `dnsZoneFile` property of `x:Domain`, which includes the DKIM public
    /// keys). `None` if the domain is unknown.
    pub async fn domain_zone(&self, domain: &str) -> Result<Option<String>, ApiError> {
        let r = self
            .call(json!([
                ["x:Domain/query", {"filter": {"name": domain}}, "q"],
                ["x:Domain/get", {
                    "#ids": {"resultOf": "q", "name": "x:Domain/query", "path": "/ids"},
                    "properties": ["name", "dnsZoneFile"]
                }, "g"]
            ]))
            .await?;
        let list = r.get(1).and_then(|m| m.pointer("/1/list")).and_then(Value::as_array);
        Ok(list
            .and_then(|l| {
                l.iter().find(|d| {
                    d.get("name").and_then(Value::as_str).is_some_and(|n| n.eq_ignore_ascii_case(domain))
                })
            })
            .and_then(|d| d.get("dnsZoneFile"))
            .and_then(Value::as_str)
            .map(str::to_string))
    }

    /// The id of domain `name`, or `None` when Stalwart has no such domain.
    pub async fn find_domain(&self, name: &str) -> Result<Option<String>, ApiError> {
        let r = self.call(json!([["x:Domain/query", {"filter": {"name": name}}, "q"]])).await?;
        Ok(r.first().and_then(|m| m.pointer("/1/ids/0")).and_then(Value::as_str).map(str::to_string))
    }

    /// How many DKIM signing keys Stalwart holds for the domain (it makes the
    /// Ed25519 key at once and the RSA key a moment later).
    pub async fn dkim_key_count(&self, domain_id: &str) -> Result<usize, ApiError> {
        Ok(self.dkim_ids(domain_id).await?.len())
    }

    async fn dkim_ids(&self, domain_id: &str) -> Result<Vec<String>, ApiError> {
        let r = self
            .call(json!([
                ["x:DkimSignature/query", {}, "q"],
                ["x:DkimSignature/get", {
                    "#ids": {"resultOf": "q", "name": "x:DkimSignature/query", "path": "/ids"},
                    "properties": ["domainId"]
                }, "g"]
            ]))
            .await?;
        let list = r.get(1).and_then(|m| m.pointer("/1/list")).and_then(Value::as_array).cloned().unwrap_or_default();
        Ok(list
            .iter()
            .filter(|k| k.get("domainId").and_then(Value::as_str) == Some(domain_id))
            .filter_map(|k| k.get("id").and_then(Value::as_str).map(str::to_string))
            .collect())
    }

    /// Remove a domain and its DKIM keys. Stalwart refuses while accounts still use it.
    pub async fn delete_domain(&self, domain_id: &str) -> Result<(), ApiError> {
        let keys = self.dkim_ids(domain_id).await?;
        let mut calls = Vec::new();
        if !keys.is_empty() {
            calls.push(json!(["x:DkimSignature/set", {"destroy": keys}, "k"]));
        }
        calls.push(json!(["x:Domain/set", {"destroy": [domain_id]}, "d"]));
        let r = self.call(Value::Array(calls)).await?;
        let resp = r.last().map(|m| &m[1]).ok_or_else(|| ApiError::upstream("empty response"))?;
        if resp.get("destroyed").and_then(Value::as_array).is_some_and(|a| a.iter().any(|v| v.as_str() == Some(domain_id))) {
            return Ok(());
        }
        let kind = resp.pointer(&format!("/notDestroyed/{domain_id}/type")).and_then(Value::as_str).unwrap_or("unknown");
        Err(ApiError::upstream(format!("Stalwart refused to remove the domain: {kind}")))
    }
}

/* ---------------- the outbound queue and feedback reports ---------------- */

/// What the engine did with a change to a queued message.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum QueueChange {
    Done,
    /// Not (or no longer) in the queue.
    NotFound,
    /// A delivery attempt is running; try again in a moment.
    Busy,
}

fn queue_change(resp: &Value, key: &str, id: &str) -> QueueChange {
    let done = match key {
        "destroyed" => resp[key].as_array().is_some_and(|a| a.iter().any(|v| v.as_str() == Some(id))),
        _ => resp[key].as_object().is_some_and(|o| o.contains_key(id)),
    };
    if done {
        return QueueChange::Done;
    }
    let not = if key == "destroyed" { "notDestroyed" } else { "notUpdated" };
    match resp[not][id]["type"].as_str() {
        Some("forbidden") => QueueChange::Busy,
        _ => QueueChange::NotFound,
    }
}

const QUEUE_PROPS: [&str; 7] = ["createdAt", "nextRetry", "returnPath", "recipients", "size", "flags", "receivedFromIp"];

/// A message in the outbound queue (envelope metadata only).
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct QueuedMessage {
    pub id: String,
    pub created_at: Option<String>,
    pub next_retry: Option<String>,
    /// The envelope sender (MAIL FROM).
    pub return_path: String,
    pub size: u64,
    /// `authenticated`, `dsn`, `report`, `autogenerated`, …
    pub flags: Vec<String>,
    pub recipients: Vec<QueuedRecipient>,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct QueuedRecipient {
    pub address: String,
    /// `scheduled`, `completed`, `temporary_failure`, `permanent_failure`.
    pub status: String,
    pub retry_count: u64,
    pub retry_due: Option<String>,
    pub expires_at: Option<String>,
    /// `dnsError`, `unexpectedResponse`, `connectionError`, `tlsError`, `rateLimited`, … (failures only).
    pub error_type: Option<String>,
    pub error_message: Option<String>,
    pub remote_host: Option<String>,
    pub response_code: Option<u64>,
    pub response_enhanced: Option<String>,
    pub response_message: Option<String>,
}

fn s(v: &Value) -> Option<String> {
    v.as_str().map(str::to_string)
}

fn parse_queued(v: &Value) -> Option<QueuedMessage> {
    let recipients = v["recipients"]
        .as_object()
        .map(|m| {
            m.iter()
                .map(|(addr, r)| {
                    let st = &r["status"];
                    QueuedRecipient {
                        address: addr.to_ascii_lowercase(),
                        status: match st["@type"].as_str().unwrap_or("Scheduled") {
                            "Completed" => "completed",
                            "TemporaryFailure" => "temporary_failure",
                            "PermanentFailure" => "permanent_failure",
                            _ => "scheduled",
                        }
                        .to_string(),
                        retry_count: r["retryCount"].as_u64().unwrap_or(0),
                        retry_due: s(&r["retryDue"]),
                        expires_at: s(&r["expires"]["expiresAt"]),
                        error_type: s(&st["errorType"]),
                        error_message: s(&st["errorMessage"]),
                        remote_host: s(&st["responseHostname"]),
                        response_code: st["responseCode"].as_u64(),
                        response_enhanced: s(&st["responseEnhanced"]),
                        response_message: s(&st["responseMessage"]),
                    }
                })
                .collect()
        })
        .unwrap_or_default();
    Some(QueuedMessage {
        id: v["id"].as_str()?.to_string(),
        created_at: s(&v["createdAt"]),
        next_retry: s(&v["nextRetry"]),
        return_path: v["returnPath"].as_str().unwrap_or("").to_ascii_lowercase(),
        size: v["size"].as_u64().unwrap_or(0),
        flags: v["flags"].as_object().map(|o| o.iter().filter(|(_, on)| on.as_bool() != Some(false)).map(|(k, _)| k.clone()).collect()).unwrap_or_default(),
        recipients,
    })
}

/// A feedback report (ARF, RFC 5965) about mail we sent.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ComplaintReport {
    pub id: String,
    pub received_at: Option<String>,
    /// `abuse` (a spam complaint), `authFailure`, `fraud`, `notSpam`, `virus`, `other`.
    pub feedback_type: String,
    /// Who sent the report (the mailbox provider's feedback loop).
    pub reporter: String,
    /// Our sender (the original MAIL FROM).
    pub original_mail_from: Option<String>,
    /// The person who complained (the original RCPT TO), when the provider includes it.
    pub original_rcpt_to: Option<String>,
    pub source_ip: Option<String>,
    pub user_agent: Option<String>,
}

/// An address from a feedback report header (v1.2.1 keeps the angle brackets: `<a@b.co>`).
fn bare(v: &Value) -> Option<String> {
    v.as_str().map(|a| a.trim().trim_start_matches('<').trim_end_matches('>').trim().to_ascii_lowercase()).filter(|a| !a.is_empty())
}

fn parse_arf(v: &Value) -> Option<ComplaintReport> {
    let r = &v["report"];
    Some(ComplaintReport {
        id: v["id"].as_str()?.to_string(),
        received_at: s(&v["receivedAt"]),
        feedback_type: r["feedbackType"].as_str().unwrap_or("other").to_string(),
        reporter: v["from"].as_str().unwrap_or("").to_ascii_lowercase(),
        original_mail_from: bare(&r["originalMailFrom"]),
        original_rcpt_to: bare(&r["originalRcptTo"]),
        source_ip: s(&r["sourceIp"]),
        user_agent: s(&r["userAgent"]),
    })
}

/// A user or group with its group memberships.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Principal {
    pub id: String,
    pub kind: String,
    pub email: String,
    pub description: Option<String>,
    pub privileged: bool,
    pub groups: Vec<String>,
}

fn parse_principal(v: &Value) -> Option<Principal> {
    let id = v.get("id")?.as_str()?.to_string();
    let email = v.get("emailAddress").and_then(Value::as_str)?.to_ascii_lowercase();
    let kind = v.get("@type").and_then(Value::as_str).unwrap_or("User").to_string();
    let role = v.pointer("/roles/@type").and_then(Value::as_str).unwrap_or("User");
    let groups = v
        .get("memberGroupIds")
        .and_then(Value::as_object)
        .map(|o| o.iter().filter(|(_, on)| on.as_bool() != Some(false)).map(|(k, _)| k.clone()).collect())
        .unwrap_or_default();
    Some(Principal {
        id,
        email,
        description: v.get("description").and_then(Value::as_str).filter(|s| !s.is_empty()).map(str::to_string),
        privileged: kind == "User" && role != "User",
        kind,
        groups,
    })
}

const MANAGED_PROPS: [&str; 9] = ["name", "emailAddress", "description", "usedDiskQuota", "quotas", "roles", "@type", "aliases", "createdAt"];

/// An account as the workspace admin API sees it.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ManagedAccount {
    pub id: String,
    pub email: String,
    pub display_name: Option<String>,
    pub used_bytes: Option<u64>,
    pub quota_bytes: Option<u64>,
    /// Stalwart role is something other than a plain `User` (e.g. `Admin`).
    pub privileged: bool,
    /// Local parts of the account's aliases (on its own domain).
    pub aliases: Vec<String>,
    pub created_at: Option<String>,
}

fn parse_managed(v: &Value) -> Option<ManagedAccount> {
    // Only individual users; groups and lists are not managed here.
    if v.get("@type").and_then(Value::as_str).is_some_and(|t| t != "User") {
        return None;
    }
    let id = v.get("id")?.as_str()?.to_string();
    let email = v.get("emailAddress").and_then(Value::as_str)?.to_ascii_lowercase();
    let role = v.pointer("/roles/@type").and_then(Value::as_str).unwrap_or("User");
    Some(ManagedAccount {
        id,
        email,
        display_name: v
            .get("description")
            .and_then(Value::as_str)
            .filter(|s| !s.is_empty())
            .map(str::to_string),
        used_bytes: v.get("usedDiskQuota").and_then(Value::as_u64),
        quota_bytes: v
            .pointer("/quotas/maxDiskQuota")
            .and_then(Value::as_u64)
            .filter(|q| *q > 0),
        privileged: role != "User",
        aliases: v
            .get("aliases")
            .and_then(Value::as_object)
            .map(|o| {
                let mut a: Vec<String> = o.values().filter_map(|x| x.get("name").and_then(Value::as_str)).map(str::to_string).collect();
                a.sort();
                a
            })
            .unwrap_or_default(),
        created_at: v.get("createdAt").and_then(Value::as_str).map(str::to_string),
    })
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
    fn queue_changes_from_engine_answers() {
        // Recorded from Stalwart v1.2.1.
        let busy = json!({"notDestroyed": {"jrfvf0ckb0aa": {"type": "forbidden", "description": "The message is being delivered or modified, retry later."}}});
        assert_eq!(queue_change(&busy, "destroyed", "jrfvf0ckb0aa"), QueueChange::Busy);
        assert_eq!(queue_change(&json!({"destroyed": ["a"]}), "destroyed", "a"), QueueChange::Done);
        assert_eq!(queue_change(&json!({"updated": {"a": null}}), "updated", "a"), QueueChange::Done);
        assert_eq!(queue_change(&json!({"notUpdated": {"a": {"type": "notFound"}}}), "updated", "a"), QueueChange::NotFound);
        let m = parse_queued(&json!({"id": "q", "createdAt": "2026-12-01T09:25:18Z", "returnPath": "Sender@x.co", "size": 316, "flags": {"authenticated": true},
            "recipients": {"a@b.co": {"retryCount": 1, "retryDue": "2026-12-01T09:27:23Z", "expires": {"expiresAt": "2026-12-04T09:25:18Z", "@type": "Ttl"},
                "status": {"errorType": "tlsError", "errorMessage": "Handshake failed", "responseHostname": "mail.b.co", "responseCode": null, "@type": "TemporaryFailure"}}}})).unwrap();
        assert_eq!((m.return_path.as_str(), m.flags.clone(), m.recipients[0].status.as_str(), m.recipients[0].error_type.as_deref()), ("sender@x.co", vec!["authenticated".to_string()], "temporary_failure", Some("tlsError")));
    }

    #[test]
    fn feedback_reports_from_the_engine() {
        // Recorded from Stalwart v1.2.1 (an ARF report delivered to postmaster@).
        let v = json!({"id": "jrfwgdkkccaa", "from": "fbl@feedback.example", "receivedAt": "2026-12-01T10:32:28Z",
            "report": {"feedbackType": "abuse", "originalMailFrom": "<Sender@opv2probe.test>", "originalRcptTo": "<complainer@feedback.example>", "sourceIp": "102.22.169.169", "userAgent": "fllare-probe/1.0"}});
        let r = parse_arf(&v).unwrap();
        assert_eq!((r.original_mail_from.as_deref(), r.original_rcpt_to.as_deref(), r.feedback_type.as_str()), (Some("sender@opv2probe.test"), Some("complainer@feedback.example"), "abuse"));
    }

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

    #[test]
    fn parses_principals() {
        let g = json!({"id":"0","name":"support","emailAddress":"Support@fllare.test","description":"Support","@type":"Group","roles":{"@type":"Default"}});
        let p = parse_principal(&g).unwrap();
        assert_eq!((p.kind.as_str(), p.email.as_str(), p.privileged), ("Group", "support@fllare.test", false));
        let u = json!({"id":"o","emailAddress":"elena@fllare.test","@type":"User","roles":{"@type":"User"},"memberGroupIds":{"0":true,"9":true}});
        let mut groups = parse_principal(&u).unwrap().groups;
        groups.sort();
        assert_eq!(groups, vec!["0", "9"]);
    }

    #[test]
    fn parses_managed_account() {
        let v = json!({"id":"c","name":"amara","emailAddress":"Amara@fllare.test","description":"Amara",
            "usedDiskQuota":20549,"quotas":{"maxDiskQuota":1000000},"roles":{"@type":"User"},"@type":"User"});
        let a = parse_managed(&v).unwrap();
        assert_eq!(a.email, "amara@fllare.test");
        assert_eq!((a.used_bytes, a.quota_bytes, a.privileged), (Some(20549), Some(1000000), false));
        let admin = json!({"id":"b","emailAddress":"admin@fllare.test","quotas":{},"roles":{"@type":"Admin"}});
        let a = parse_managed(&admin).unwrap();
        assert!(a.privileged);
        assert_eq!(a.quota_bytes, None);
        assert!(parse_managed(&json!({"id":"g","emailAddress":"team@x","@type":"Group"})).is_none());
    }
}
