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
