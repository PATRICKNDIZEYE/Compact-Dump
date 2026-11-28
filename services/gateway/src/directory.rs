//! Company directory (`GET /api/v1/directory`), see CONTRACT.md.
//!
//! Any signed-in cookie session may read the names and addresses of the
//! individual accounts on its own email domain. Accounts the admin API hides
//! (privileged Stalwart roles and the server admin login) are hidden here too.
//! Results are cached per domain for `TTL` so composers do not hammer
//! Stalwart; the admin API invalidates a domain when it creates or deletes a
//! user.

use std::{
    collections::HashMap,
    sync::{Arc, Mutex},
    time::{Duration, Instant},
};

use axum::{extract::State, http::HeaderMap, Json};
use serde::Serialize;

use crate::{
    admin::{domain_of, is_hidden, signed_in},
    error::ApiError,
    ratelimit::Clock,
    stalwart::Stalwart,
    AppState,
};

pub const TTL: Duration = Duration::from_secs(60);

#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
pub struct Entry {
    pub name: String,
    pub email: String,
}

struct Cached {
    at: Instant,
    entries: Arc<Vec<Entry>>,
}

#[derive(Default)]
struct Inner {
    domains: HashMap<String, Cached>,
    /// Bumped on every invalidation so a fetch that started before it cannot
    /// store a stale list afterwards.
    generation: u64,
}

pub struct DirectoryCache {
    clock: Arc<dyn Clock>,
    inner: Mutex<Inner>,
}

impl DirectoryCache {
    pub fn new(clock: Arc<dyn Clock>) -> Self {
        Self { clock, inner: Mutex::default() }
    }

    fn lock(&self) -> std::sync::MutexGuard<'_, Inner> {
        self.inner.lock().unwrap_or_else(|e| e.into_inner())
    }

    /// Fresh cached entries for `domain`, plus the generation to pass to
    /// `store` on a miss.
    fn lookup(&self, domain: &str) -> Result<Arc<Vec<Entry>>, u64> {
        let now = self.clock.now();
        let inner = self.lock();
        match inner.domains.get(domain) {
            Some(c) if now.saturating_duration_since(c.at) < TTL => Ok(c.entries.clone()),
            _ => Err(inner.generation),
        }
    }

    fn store(&self, domain: &str, generation: u64, entries: Arc<Vec<Entry>>) {
        let at = self.clock.now();
        let mut inner = self.lock();
        if inner.generation == generation {
            inner.domains.insert(domain.to_string(), Cached { at, entries });
        }
    }

    pub fn invalidate(&self, domain: &str) {
        let mut inner = self.lock();
        inner.generation += 1;
        inner.domains.remove(domain);
    }
}

/// `GET /api/v1/directory`
pub async fn list(State(state): State<AppState>, headers: HeaderMap) -> Result<Json<Vec<Entry>>, ApiError> {
    let email = signed_in(&state, &headers)?;
    let domain = domain_of(&email).to_string();
    if domain.is_empty() {
        return Ok(Json(Vec::new()));
    }
    let generation = match state.directory.lookup(&domain) {
        Ok(entries) => return Ok(Json(entries.to_vec())),
        Err(g) => g,
    };
    let sw = Stalwart { http: &state.http, config: &state.config };
    let mut entries: Vec<Entry> = sw
        .list_managed()
        .await?
        .into_iter()
        .filter(|a| domain_of(&a.email) == domain && !is_hidden(&state, a))
        .map(|a| {
            let local = a.email.rsplit_once('@').map_or(a.email.as_str(), |(l, _)| l).to_string();
            Entry { name: a.display_name.unwrap_or(local), email: a.email }
        })
        .collect();
    entries.sort_by(|a, b| {
        a.name.to_lowercase().cmp(&b.name.to_lowercase()).then_with(|| a.email.cmp(&b.email))
    });
    state.directory.store(&domain, generation, Arc::new(entries.clone()));
    Ok(Json(entries))
}
