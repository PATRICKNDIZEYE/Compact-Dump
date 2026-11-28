//! In-memory brute-force protection for authentication through the proxy.
//!
//! Each client IP gets a sliding window of failed authentication timestamps.
//! When `max_failures` land inside `window`, the IP is locked out for
//! `lockout`. A successful authentication clears the IP's record. The clock is
//! injectable so tests can move time without sleeping.

use std::{
    collections::{HashMap, VecDeque},
    net::IpAddr,
    sync::{Arc, Mutex},
    time::{Duration, Instant},
};

/// Source of the current time.
pub trait Clock: Send + Sync + 'static {
    fn now(&self) -> Instant;
}

/// The real monotonic clock.
#[derive(Debug, Default, Clone, Copy)]
pub struct SystemClock;

impl Clock for SystemClock {
    fn now(&self) -> Instant {
        Instant::now()
    }
}

/// A clock that only moves when told to. Intended for tests.
#[derive(Debug)]
pub struct ManualClock {
    base: Instant,
    offset: Mutex<Duration>,
}

impl ManualClock {
    pub fn new() -> Self {
        Self { base: Instant::now(), offset: Mutex::new(Duration::ZERO) }
    }
    pub fn advance(&self, by: Duration) {
        *self.offset.lock().unwrap_or_else(|e| e.into_inner()) += by;
    }
}

impl Default for ManualClock {
    fn default() -> Self {
        Self::new()
    }
}

impl Clock for ManualClock {
    fn now(&self) -> Instant {
        self.base + *self.offset.lock().unwrap_or_else(|e| e.into_inner())
    }
}

pub const DEFAULT_MAX_FAILURES: usize = 10;
pub const DEFAULT_WINDOW: Duration = Duration::from_secs(10 * 60);
pub const DEFAULT_LOCKOUT: Duration = Duration::from_secs(10 * 60);
/// Above this many tracked IPs, stale entries are pruned on the next write.
const PRUNE_THRESHOLD: usize = 10_000;

#[derive(Debug, Default)]
struct Entry {
    failures: VecDeque<Instant>,
    locked_until: Option<Instant>,
}

impl Entry {
    fn is_stale(&self, now: Instant, window: Duration) -> bool {
        let locked = self.locked_until.is_some_and(|t| t > now);
        let recent = self.failures.back().is_some_and(|&t| now.duration_since(t) < window);
        !locked && !recent
    }
}

pub struct AuthLimiter {
    clock: Arc<dyn Clock>,
    max_failures: usize,
    window: Duration,
    lockout: Duration,
    entries: Mutex<HashMap<IpAddr, Entry>>,
}

impl AuthLimiter {
    /// 10 failures in 10 minutes locks an IP out for 10 minutes.
    pub fn new(clock: Arc<dyn Clock>) -> Self {
        Self::with_policy(clock, DEFAULT_MAX_FAILURES, DEFAULT_WINDOW, DEFAULT_LOCKOUT)
    }

    pub fn with_policy(clock: Arc<dyn Clock>, max_failures: usize, window: Duration, lockout: Duration) -> Self {
        Self { clock, max_failures: max_failures.max(1), window, lockout, entries: Mutex::new(HashMap::new()) }
    }

    fn entries(&self) -> std::sync::MutexGuard<'_, HashMap<IpAddr, Entry>> {
        self.entries.lock().unwrap_or_else(|e| e.into_inner())
    }

    /// `Err(retry_after)` while the IP is locked out.
    pub fn check(&self, ip: IpAddr) -> Result<(), Duration> {
        let now = self.clock.now();
        let mut map = self.entries();
        if let Some(entry) = map.get_mut(&ip) {
            match entry.locked_until {
                Some(until) if until > now => return Err(until - now),
                Some(_) => {
                    // Lockout served: start over with a clean record.
                    map.remove(&ip);
                }
                None => {}
            }
        }
        Ok(())
    }

    /// Record a failed authentication. Returns the lockout duration if this
    /// failure triggered one.
    pub fn record_failure(&self, ip: IpAddr) -> Option<Duration> {
        let now = self.clock.now();
        let mut map = self.entries();
        if map.len() >= PRUNE_THRESHOLD {
            let window = self.window;
            map.retain(|_, e| !e.is_stale(now, window));
        }
        let entry = map.entry(ip).or_default();
        if let Some(until) = entry.locked_until {
            if until > now {
                return None; // already locked (request was in flight)
            }
            *entry = Entry::default();
        }
        while entry.failures.front().is_some_and(|&t| now.duration_since(t) >= self.window) {
            entry.failures.pop_front();
        }
        entry.failures.push_back(now);
        if entry.failures.len() >= self.max_failures {
            entry.failures.clear();
            entry.locked_until = Some(now + self.lockout);
            return Some(self.lockout);
        }
        None
    }

    /// A successful authentication clears the IP's failure record.
    pub fn record_success(&self, ip: IpAddr) {
        let now = self.clock.now();
        let mut map = self.entries();
        // Never lift an active lockout because of a request that was already in flight.
        if map.get(&ip).is_some_and(|e| e.locked_until.is_some_and(|t| t > now)) {
            return;
        }
        map.remove(&ip);
    }

    /// Number of IPs currently tracked (for tests and diagnostics).
    pub fn tracked(&self) -> usize {
        self.entries().len()
    }
}

/// Whole seconds for a `Retry-After` header, rounded up and at least 1.
pub fn retry_after_secs(d: Duration) -> u64 {
    let s = d.as_secs() + u64::from(d.subsec_nanos() > 0);
    s.max(1)
}

#[cfg(test)]
mod tests {
    use super::*;

    const IP: IpAddr = IpAddr::V4(std::net::Ipv4Addr::new(10, 0, 0, 1));
    const OTHER: IpAddr = IpAddr::V4(std::net::Ipv4Addr::new(10, 0, 0, 2));

    fn limiter() -> (Arc<ManualClock>, AuthLimiter) {
        let clock = Arc::new(ManualClock::new());
        (clock.clone(), AuthLimiter::new(clock))
    }

    #[test]
    fn locks_out_after_ten_failures() {
        let (_, l) = limiter();
        for _ in 0..9 {
            assert_eq!(l.record_failure(IP), None);
            assert!(l.check(IP).is_ok());
        }
        assert_eq!(l.record_failure(IP), Some(DEFAULT_LOCKOUT));
        assert_eq!(l.check(IP), Err(DEFAULT_LOCKOUT));
        assert!(l.check(OTHER).is_ok(), "other IPs are unaffected");
    }

    #[test]
    fn lockout_expires_after_ten_minutes() {
        let (clock, l) = limiter();
        for _ in 0..10 {
            l.record_failure(IP);
        }
        clock.advance(Duration::from_secs(599));
        assert_eq!(l.check(IP), Err(Duration::from_secs(1)));
        clock.advance(Duration::from_secs(1));
        assert!(l.check(IP).is_ok());
        // Record is fresh again: one more failure does not re-lock.
        assert_eq!(l.record_failure(IP), None);
        assert!(l.check(IP).is_ok());
    }

    #[test]
    fn success_resets_counter() {
        let (_, l) = limiter();
        for _ in 0..9 {
            l.record_failure(IP);
        }
        l.record_success(IP);
        assert_eq!(l.tracked(), 0);
        for _ in 0..9 {
            assert_eq!(l.record_failure(IP), None);
        }
        assert!(l.check(IP).is_ok());
    }

    #[test]
    fn success_does_not_lift_active_lockout() {
        let (_, l) = limiter();
        for _ in 0..10 {
            l.record_failure(IP);
        }
        l.record_success(IP);
        assert!(l.check(IP).is_err());
    }

    #[test]
    fn failures_outside_window_expire() {
        let (clock, l) = limiter();
        for _ in 0..9 {
            l.record_failure(IP);
        }
        clock.advance(DEFAULT_WINDOW);
        // The nine old failures fell out of the window.
        assert_eq!(l.record_failure(IP), None);
        for _ in 0..8 {
            assert_eq!(l.record_failure(IP), None);
        }
        assert_eq!(l.record_failure(IP), Some(DEFAULT_LOCKOUT));
    }

    #[test]
    fn window_slides() {
        let (clock, l) = limiter();
        // 5 failures at t=0, 5 at t=6min: the 10th lands inside the window.
        for _ in 0..5 {
            l.record_failure(IP);
        }
        clock.advance(Duration::from_secs(6 * 60));
        for _ in 0..4 {
            l.record_failure(IP);
        }
        clock.advance(Duration::from_secs(5 * 60)); // t=11min: first five expired
        assert_eq!(l.record_failure(IP), None);
        assert!(l.check(IP).is_ok());
    }

    #[test]
    fn stale_entries_are_pruned() {
        let (clock, l) = limiter();
        for i in 0..PRUNE_THRESHOLD as u32 {
            l.record_failure(IpAddr::V4(std::net::Ipv4Addr::from(i)));
        }
        assert_eq!(l.tracked(), PRUNE_THRESHOLD);
        clock.advance(DEFAULT_WINDOW);
        l.record_failure(IP);
        assert_eq!(l.tracked(), 1);
    }

    #[test]
    fn retry_after_rounds_up() {
        assert_eq!(retry_after_secs(Duration::from_secs(600)), 600);
        assert_eq!(retry_after_secs(Duration::from_millis(1500)), 2);
        assert_eq!(retry_after_secs(Duration::ZERO), 1);
    }
}
