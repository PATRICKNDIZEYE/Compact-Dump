//! Support hours (`FLLARE_SUPPORT_HOURS`) and the reply-time promise
//! (`FLLARE_SUPPORT_REPLY_HOURS`).
//!
//! Format: `<days> <HH:MM>-<HH:MM> <UTC offset>`, for example
//! `mon-fri 09:00-17:00 +00:00` or `mon,tue,thu 08:30-16:00 +03:00`.
//! Customers are never shown a time zone or a place: the widget says "We
//! reply within N business hours", and when the team is away it shows the
//! next opening as an absolute time the browser formats in the person's own
//! time zone.

use serde_json::{json, Value};

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Hours {
    /// Monday = 0 … Sunday = 6.
    pub days: [bool; 7],
    /// Minutes after local midnight.
    pub open: i64,
    pub close: i64,
    /// Seconds east of UTC.
    pub offset: i64,
}

const DAYS: [&str; 7] = ["mon", "tue", "wed", "thu", "fri", "sat", "sun"];

fn hm(s: &str) -> Option<i64> {
    let (h, m) = s.split_once(':')?;
    let (h, m) = (h.parse::<i64>().ok()?, m.parse::<i64>().ok()?);
    ((0..=24).contains(&h) && (0..60).contains(&m) && h * 60 + m <= 24 * 60).then_some(h * 60 + m)
}

impl Hours {
    pub fn parse(s: &str) -> Option<Self> {
        let parts: Vec<&str> = s.split_whitespace().collect();
        let [days_s, times, off] = parts.as_slice() else { return None };
        let mut days = [false; 7];
        for item in days_s.to_ascii_lowercase().split(',') {
            let idx = |d: &str| DAYS.iter().position(|x| *x == d);
            match item.split_once('-') {
                Some((a, b)) => {
                    let (a, b) = (idx(a)?, idx(b)?);
                    if a > b {
                        return None;
                    }
                    for d in days.iter_mut().take(b + 1).skip(a) {
                        *d = true;
                    }
                }
                None => days[idx(item)?] = true,
            }
        }
        let (o, c) = times.split_once('-')?;
        let (open, close) = (hm(o)?, hm(c)?);
        if open >= close {
            return None;
        }
        let off = off.trim_start_matches("UTC").trim_start_matches("utc");
        let (sign, rest) = match off.chars().next()? {
            '+' => (1, &off[1..]),
            '-' => (-1, &off[1..]),
            _ => return None,
        };
        let offset = sign * hm(rest)? * 60;
        Some(Self { days, open, close, offset })
    }

    fn local(&self, now: i64) -> (usize, i64, i64) {
        let t = now + self.offset;
        let day = t.div_euclid(86_400);
        // 1970-01-01 was a Thursday (index 3 when Monday is 0).
        let weekday = (day + 3).rem_euclid(7) as usize;
        (weekday, t.rem_euclid(86_400) / 60, day)
    }

    pub fn is_open(&self, now: i64) -> bool {
        let (wd, min, _) = self.local(now);
        self.days[wd] && min >= self.open && min < self.close
    }

    /// The next opening (Unix seconds) when closed now.
    pub fn next_open(&self, now: i64) -> Option<i64> {
        if self.is_open(now) {
            return None;
        }
        let (wd, min, day) = self.local(now);
        for add in 0..8 {
            let d = (wd + add) % 7;
            if !self.days[d] || (add == 0 && min >= self.open) {
                continue;
            }
            return Some((day + add as i64) * 86_400 + self.open * 60 - self.offset);
        }
        None
    }
}

/// What customers see about availability (no time zone, no place).
pub fn status(hours: Option<&Hours>, reply_hours: u32, now: i64) -> Value {
    match hours {
        None => json!({"configured": false, "open": Value::Null, "nextOpenAt": Value::Null, "replyWithinHours": reply_hours}),
        Some(h) => json!({
            "configured": true,
            "open": h.is_open(now),
            "nextOpenAt": h.next_open(now).map(|t| crate::audit::format_utc(t.max(0) as u64)),
            "replyWithinHours": reply_hours,
        }),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_and_finds_the_next_opening() {
        let h = Hours::parse("mon-fri 09:00-17:00 +00:00").unwrap();
        assert_eq!(h.days, [true, true, true, true, true, false, false]);
        // Tue 1 Dec 2026 10:00 UTC (1_796_119_200) is open; 18:00 is closed until Wed 09:00.
        let tue10 = 1_796_119_200;
        assert!(h.is_open(tue10));
        let tue18 = tue10 + 8 * 3600;
        assert!(!h.is_open(tue18));
        assert_eq!(h.next_open(tue18), Some(tue10 + 23 * 3600));
        // Saturday: next opening is Monday 09:00.
        let sat = tue10 + 4 * 86_400;
        assert_eq!(h.next_open(sat), Some(tue10 + 6 * 86_400 - 3600));
        // A positive offset: 09:00 at +03:00 is 06:00 UTC.
        let e = Hours::parse("mon-fri 09:00-17:00 +03:00").unwrap();
        assert!(e.is_open(tue10 - 3 * 3600));
        assert!(e.is_open(tue10 - 4 * 3600), "09:00 local opens");
        assert!(!e.is_open(tue10 - 4 * 3600 - 60));
        assert_eq!(Hours::parse("mon,wed 08:30-12:00 -05:00").unwrap().days, [true, false, true, false, false, false, false]);
        for bad in ["", "mon-fri", "fri-mon 09:00-17:00 +00:00", "mon-fri 17:00-09:00 +00:00", "mon-fri 09:00-17:00 Europe/Paris", "xyz 09:00-17:00 +00:00"] {
            assert!(Hours::parse(bad).is_none(), "{bad}");
        }
    }
}
