//! A small IMAP client, just enough to copy a mailbox out of another
//! provider: log in, list folders, read a folder's UIDs, fetch messages with
//! their flags and dates. It only ever reads (`EXAMINE` and `BODY.PEEK`), so
//! the source mailbox is never changed.

use std::{sync::Arc, time::Duration};

use tokio::{
    io::{AsyncBufReadExt, AsyncReadExt, AsyncWriteExt, BufReader},
    net::TcpStream,
};
use tokio_rustls::{
    rustls::{
        self,
        client::danger::{HandshakeSignatureValid, ServerCertVerified, ServerCertVerifier},
        pki_types::{CertificateDer, ServerName, UnixTime},
        DigitallySignedStruct, SignatureScheme,
    },
    TlsConnector,
};

const IO_TIMEOUT: Duration = Duration::from_secs(60);
/// A single message larger than this is skipped, not loaded into memory.
pub const MAX_MESSAGE: usize = 60 * 1024 * 1024;
const MAX_LINE: usize = 64 * 1024;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Security {
    /// TLS from the first byte (port 993).
    Tls,
    /// Plain connection upgraded with STARTTLS (port 143).
    StartTls,
    /// No encryption at all. Only for development servers: never accepted in production.
    Plain,
}

#[derive(Debug)]
pub enum ImapError {
    Connect(String),
    /// The server said NO or BAD to LOGIN.
    Login(String),
    Protocol(String),
    Io(String),
}

impl ImapError {
    pub fn message(&self) -> String {
        match self {
            ImapError::Connect(m) => format!("Could not connect: {m}"),
            ImapError::Login(m) => format!("The server refused the sign-in: {m}"),
            ImapError::Protocol(m) => format!("Unexpected answer from the server: {m}"),
            ImapError::Io(m) => format!("Connection problem: {m}"),
        }
    }
}

type R<T> = Result<T, ImapError>;

trait Stream: tokio::io::AsyncRead + tokio::io::AsyncWrite + Unpin + Send {}
impl<T: tokio::io::AsyncRead + tokio::io::AsyncWrite + Unpin + Send> Stream for T {}

pub struct Imap {
    io: BufReader<Box<dyn Stream>>,
    next_tag: u32,
}

/// One untagged server line with any literals pulled out: `* 3 FETCH (UID 7 BODY[] {120}` becomes
/// `text = "* 3 FETCH (UID 7 BODY[] <literal 0>)"` and `literals[0]` holds the 120 bytes.
#[derive(Debug, Default, Clone)]
pub struct Untagged {
    pub text: String,
    pub literals: Vec<Vec<u8>>,
}

#[derive(Debug)]
pub struct Reply {
    pub untagged: Vec<Untagged>,
    pub ok: bool,
    pub text: String,
}

#[derive(Debug)]
struct AcceptAny(Arc<rustls::crypto::CryptoProvider>);
impl ServerCertVerifier for AcceptAny {
    fn verify_server_cert(&self, _: &CertificateDer<'_>, _: &[CertificateDer<'_>], _: &ServerName<'_>, _: &[u8], _: UnixTime) -> Result<ServerCertVerified, rustls::Error> {
        Ok(ServerCertVerified::assertion())
    }
    fn verify_tls12_signature(&self, m: &[u8], c: &CertificateDer<'_>, s: &DigitallySignedStruct) -> Result<HandshakeSignatureValid, rustls::Error> {
        rustls::crypto::verify_tls12_signature(m, c, s, &self.0.signature_verification_algorithms)
    }
    fn verify_tls13_signature(&self, m: &[u8], c: &CertificateDer<'_>, s: &DigitallySignedStruct) -> Result<HandshakeSignatureValid, rustls::Error> {
        rustls::crypto::verify_tls13_signature(m, c, s, &self.0.signature_verification_algorithms)
    }
    fn supported_verify_schemes(&self) -> Vec<SignatureScheme> {
        self.0.signature_verification_algorithms.supported_schemes()
    }
}

fn connector(insecure: bool) -> R<TlsConnector> {
    let provider = Arc::new(rustls::crypto::ring::default_provider());
    let builder = rustls::ClientConfig::builder_with_provider(provider.clone())
        .with_safe_default_protocol_versions()
        .map_err(|e| ImapError::Connect(e.to_string()))?;
    let cfg = if insecure {
        builder.dangerous().with_custom_certificate_verifier(Arc::new(AcceptAny(provider))).with_no_client_auth()
    } else {
        let mut roots = rustls::RootCertStore::empty();
        roots.extend(webpki_roots::TLS_SERVER_ROOTS.iter().cloned());
        builder.with_root_certificates(roots).with_no_client_auth()
    };
    Ok(TlsConnector::from(Arc::new(cfg)))
}

fn io_err(e: impl std::fmt::Display) -> ImapError {
    ImapError::Io(e.to_string())
}

/// Quote a string for an IMAP command; CR, LF and NUL are refused outright.
pub fn quote(s: &str) -> R<String> {
    if s.contains(['\r', '\n', '\0']) {
        return Err(ImapError::Protocol("a value contains a line break".into()));
    }
    Ok(format!("\"{}\"", s.replace('\\', "\\\\").replace('"', "\\\"")))
}

impl Imap {
    pub async fn connect(host: &str, port: u16, security: Security, insecure: bool) -> R<Self> {
        let tcp = tokio::time::timeout(Duration::from_secs(15), TcpStream::connect((host, port)))
            .await
            .map_err(|_| ImapError::Connect(format!("{host}:{port} did not answer in 15 seconds")))?
            .map_err(|e| ImapError::Connect(format!("{host}:{port}: {e}")))?;
        let name = ServerName::try_from(host.to_string()).map_err(|_| ImapError::Connect("the server name is not valid".into()))?;
        let me = match security {
            Security::Tls => {
                let tls = connector(insecure)?.connect(name, tcp).await.map_err(|e| ImapError::Connect(format!("TLS: {e}")))?;
                let mut me = Self { io: BufReader::new(Box::new(tls)), next_tag: 0 };
                me.greeting().await?;
                me
            }
            Security::Plain => {
                let mut me = Self { io: BufReader::new(Box::new(tcp)), next_tag: 0 };
                me.greeting().await?;
                me
            }
            Security::StartTls => {
                let mut plain = Self { io: BufReader::new(Box::new(tcp)), next_tag: 0 };
                plain.greeting().await?;
                let r = plain.command("STARTTLS").await?;
                if !r.ok {
                    return Err(ImapError::Connect("the server does not offer STARTTLS".into()));
                }
                let next_tag = plain.next_tag;
                let tls = connector(insecure)?.connect(name, plain.io.into_inner()).await.map_err(|e| ImapError::Connect(format!("TLS: {e}")))?;
                Self { io: BufReader::new(Box::new(tls)), next_tag }
            }
        };
        Ok(me)
    }

    async fn greeting(&mut self) -> R<()> {
        let line = self.read_line().await?;
        if line.starts_with("* OK") || line.starts_with("* PREAUTH") {
            Ok(())
        } else {
            Err(ImapError::Protocol(format!("greeting: {}", line.chars().take(80).collect::<String>())))
        }
    }

    async fn read_line(&mut self) -> R<String> {
        let mut buf = Vec::new();
        let n = tokio::time::timeout(IO_TIMEOUT, (&mut self.io).take(MAX_LINE as u64).read_until(b'\n', &mut buf))
            .await
            .map_err(|_| ImapError::Io("the server stopped answering".into()))?
            .map_err(io_err)?;
        if n == 0 {
            return Err(ImapError::Io("the server closed the connection".into()));
        }
        Ok(String::from_utf8_lossy(&buf).trim_end_matches(['\r', '\n']).to_string())
    }

    async fn read_literal(&mut self, n: usize) -> R<Vec<u8>> {
        if n > MAX_MESSAGE {
            // Drain without keeping it, so the connection stays usable.
            let mut left = n;
            let mut sink = vec![0u8; 64 * 1024];
            while left > 0 {
                let want = left.min(sink.len());
                tokio::time::timeout(IO_TIMEOUT, self.io.read_exact(&mut sink[..want])).await.map_err(|_| ImapError::Io("timed out".into()))?.map_err(io_err)?;
                left -= want;
            }
            return Ok(Vec::new());
        }
        let mut buf = vec![0u8; n];
        tokio::time::timeout(IO_TIMEOUT, self.io.read_exact(&mut buf)).await.map_err(|_| ImapError::Io("timed out".into()))?.map_err(io_err)?;
        Ok(buf)
    }

    /// Send `line` with a fresh tag and read until the tagged reply.
    pub async fn command(&mut self, line: &str) -> R<Reply> {
        self.next_tag += 1;
        let tag = format!("f{}", self.next_tag);
        let wire = format!("{tag} {line}\r\n");
        tokio::time::timeout(IO_TIMEOUT, async {
            self.io.write_all(wire.as_bytes()).await?;
            self.io.flush().await
        })
        .await
        .map_err(|_| ImapError::Io("timed out".into()))?
        .map_err(io_err)?;
        let mut untagged = Vec::new();
        loop {
            let mut text = self.read_line().await?;
            let mut item = Untagged::default();
            // Literals: a line ending in {n} is followed by n raw bytes, then the rest of the response line.
            while let Some(n) = literal_len(&text) {
                let cut = text.rfind('{').unwrap_or(text.len());
                text.truncate(cut);
                item.literals.push(self.read_literal(n).await?);
                text.push_str(&format!("<literal {}>", item.literals.len() - 1));
                text.push_str(&self.read_line().await?);
            }
            if let Some(rest) = text.strip_prefix(&format!("{tag} ")) {
                let ok = rest.to_ascii_uppercase().starts_with("OK");
                return Ok(Reply { untagged, ok, text: rest.to_string() });
            }
            item.text = text;
            untagged.push(item);
        }
    }

    pub async fn login(&mut self, user: &str, pass: &str) -> R<()> {
        let r = self.command(&format!("LOGIN {} {}", quote(user)?, quote(pass)?)).await?;
        if r.ok {
            Ok(())
        } else {
            // Keep the server's words (Gmail says "Application-specific password required") but never echo credentials.
            let t = r.text.trim_start_matches(|c: char| c.is_ascii_alphabetic()).trim().to_string();
            Err(ImapError::Login(t.chars().take(200).collect()))
        }
    }

    pub async fn logout(&mut self) {
        let _ = self.command("LOGOUT").await;
    }

    /// `(attributes, delimiter, name)` for every folder.
    pub async fn list(&mut self) -> R<Vec<Folder>> {
        let r = self.command("LIST \"\" \"*\"").await?;
        if !r.ok {
            return Err(ImapError::Protocol(format!("LIST: {}", r.text)));
        }
        Ok(r.untagged.iter().filter_map(parse_list).collect())
    }

    /// Open a folder read-only. Returns `(exists, uidvalidity)`.
    pub async fn examine(&mut self, name: &str) -> R<(u64, u64)> {
        let r = self.command(&format!("EXAMINE {}", quote(&encode_utf7(name))?)).await?;
        if !r.ok {
            return Err(ImapError::Protocol(format!("EXAMINE: {}", r.text)));
        }
        let mut exists = 0;
        let mut validity = 0;
        for u in &r.untagged {
            let t = u.text.to_ascii_uppercase();
            if t.ends_with(" EXISTS") {
                exists = t.split_whitespace().nth(1).and_then(|n| n.parse().ok()).unwrap_or(0);
            }
            if let Some(i) = t.find("[UIDVALIDITY ") {
                validity = t[i + 13..].split(']').next().and_then(|n| n.trim().parse().ok()).unwrap_or(0);
            }
        }
        Ok((exists, validity))
    }

    /// UIDs greater than `after`, ascending.
    pub async fn uids_after(&mut self, after: u64) -> R<Vec<u64>> {
        let r = self.command(&format!("UID SEARCH UID {}:*", after + 1)).await?;
        if !r.ok {
            return Err(ImapError::Protocol(format!("SEARCH: {}", r.text)));
        }
        let mut out: Vec<u64> = r
            .untagged
            .iter()
            .filter(|u| u.text.to_ascii_uppercase().starts_with("* SEARCH"))
            .flat_map(|u| u.text.split_whitespace().skip(2).filter_map(|n| n.parse::<u64>().ok()).collect::<Vec<_>>())
            .filter(|u| *u > after)
            .collect();
        out.sort_unstable();
        out.dedup();
        Ok(out)
    }

    /// Fetch whole messages (or just their `Message-ID` header with `headers_only`).
    pub async fn fetch(&mut self, uids: &[u64], headers_only: bool) -> R<Vec<Fetched>> {
        let set = uids.iter().map(u64::to_string).collect::<Vec<_>>().join(",");
        let what = if headers_only { "BODY.PEEK[HEADER.FIELDS (MESSAGE-ID)]" } else { "BODY.PEEK[]" };
        let r = self.command(&format!("UID FETCH {set} (UID FLAGS INTERNALDATE {what})")).await?;
        if !r.ok {
            return Err(ImapError::Protocol(format!("FETCH: {}", r.text)));
        }
        Ok(r.untagged.iter().filter_map(parse_fetch).collect())
    }
}

fn literal_len(line: &str) -> Option<usize> {
    let t = line.strip_suffix('}')?;
    let i = t.rfind('{')?;
    // `{n+}` is the non-synchronising form; servers do not send it, but be tolerant.
    t[i + 1..].trim_end_matches('+').parse().ok()
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Folder {
    pub attrs: Vec<String>,
    pub delimiter: Option<String>,
    /// Decoded (UTF-8) name.
    pub name: String,
    /// The name as the server spells it, for commands.
    pub raw: String,
}

fn parse_list(u: &Untagged) -> Option<Folder> {
    let t = u.text.strip_prefix("* LIST ").or_else(|| u.text.strip_prefix("* XLIST "))?;
    let close = t.find(')')?;
    let attrs: Vec<String> = t[1..close].split_whitespace().map(str::to_string).collect();
    let rest = t[close + 1..].trim_start();
    let (delim, rest) = if let Some(r) = rest.strip_prefix("NIL") {
        (None, r.trim_start())
    } else {
        let r = rest.strip_prefix('"')?;
        let end = r.find('"')?;
        (Some(r[..end].replace("\\\\", "\\")), r[end + 1..].trim_start())
    };
    let raw = if let Some(q) = rest.strip_prefix('"') {
        let mut s = String::new();
        let mut esc = false;
        for c in q.chars() {
            match (esc, c) {
                (false, '\\') => esc = true,
                (false, '"') => break,
                _ => {
                    s.push(c);
                    esc = false;
                }
            }
        }
        s
    } else if rest.starts_with("<literal 0>") {
        String::from_utf8_lossy(u.literals.first()?).to_string()
    } else {
        rest.trim().to_string()
    };
    Some(Folder { attrs, delimiter: delim, name: decode_utf7(&raw), raw })
}

#[derive(Debug, Clone)]
pub struct Fetched {
    pub uid: u64,
    pub flags: Vec<String>,
    /// RFC 3501 `INTERNALDATE`, e.g. `17-Jul-2024 14:03:02 +0200`.
    pub internal_date: Option<String>,
    pub body: Vec<u8>,
}

fn parse_fetch(u: &Untagged) -> Option<Fetched> {
    if !u.text.contains(" FETCH ") {
        return None;
    }
    let t = &u.text;
    let uid = t.split("UID ").nth(1)?.split(|c: char| !c.is_ascii_digit()).next()?.parse().ok()?;
    let flags = t
        .find("FLAGS (")
        .and_then(|i| t[i + 7..].split(')').next())
        .map(|f| f.split_whitespace().map(str::to_string).collect())
        .unwrap_or_default();
    let internal_date = t.find("INTERNALDATE \"").and_then(|i| t[i + 14..].split('"').next()).map(str::to_string);
    Some(Fetched { uid, flags, internal_date, body: u.literals.first().cloned().unwrap_or_default() })
}

/// The first `Message-ID:` value in a header block (unfolded, lower-cased).
pub fn message_id(raw: &[u8]) -> Option<String> {
    let head_end = raw.windows(4).position(|w| w == b"\r\n\r\n").or_else(|| raw.windows(2).position(|w| w == b"\n\n")).unwrap_or(raw.len().min(16 * 1024));
    let text = String::from_utf8_lossy(&raw[..head_end.min(raw.len())]);
    let mut lines = text.lines().peekable();
    while let Some(l) = lines.next() {
        if l.len() >= 11 && l.is_char_boundary(11) && l[..11].eq_ignore_ascii_case("message-id:") {
            let mut v = l[11..].trim().to_string();
            while let Some(n) = lines.peek() {
                if n.starts_with([' ', '\t']) {
                    v.push_str(n.trim());
                    lines.next();
                } else {
                    break;
                }
            }
            let v = v.trim().to_ascii_lowercase();
            return (!v.is_empty()).then_some(v);
        }
    }
    None
}

/// `17-Jul-2024 14:03:02 +0200` to an RFC 3339 UTC time for JMAP `receivedAt`.
pub fn internal_date_to_utc(s: &str) -> Option<String> {
    let fmt = time::macros::format_description!("[day padding:none]-[month repr:short]-[year] [hour]:[minute]:[second] [offset_hour sign:mandatory][offset_minute]");
    let t = time::OffsetDateTime::parse(s.trim(), &fmt).ok()?.to_offset(time::UtcOffset::UTC);
    t.format(&time::format_description::well_known::Rfc3339).ok()
}

/* ---- modified UTF-7 (RFC 3501 5.1.3) ---- */

pub fn decode_utf7(s: &str) -> String {
    let mut out = String::new();
    let mut rest = s;
    while let Some(i) = rest.find('&') {
        out.push_str(&rest[..i]);
        let after = &rest[i + 1..];
        let Some(end) = after.find('-') else {
            out.push_str(&rest[i..]);
            return out;
        };
        let chunk = &after[..end];
        if chunk.is_empty() {
            out.push('&');
        } else {
            let b64: String = chunk.replace(',', "/");
            let mut padded = b64.clone();
            while !padded.len().is_multiple_of(4) {
                padded.push('=');
            }
            use base64::Engine;
            match base64::engine::general_purpose::STANDARD.decode(padded) {
                Ok(bytes) => {
                    let units: Vec<u16> = bytes.chunks(2).filter(|c| c.len() == 2).map(|c| u16::from_be_bytes([c[0], c[1]])).collect();
                    out.push_str(&String::from_utf16_lossy(&units));
                }
                Err(_) => out.push_str(&rest[i..i + end + 2]),
            }
        }
        rest = &after[end + 1..];
    }
    out.push_str(rest);
    out
}

pub fn encode_utf7(s: &str) -> String {
    use base64::Engine;
    let mut out = String::new();
    let mut pending: Vec<u16> = Vec::new();
    let flush = |pending: &mut Vec<u16>, out: &mut String| {
        if pending.is_empty() {
            return;
        }
        let bytes: Vec<u8> = pending.iter().flat_map(|u| u.to_be_bytes()).collect();
        let b64 = base64::engine::general_purpose::STANDARD_NO_PAD.encode(bytes).replace('/', ",");
        out.push('&');
        out.push_str(&b64);
        out.push('-');
        pending.clear();
    };
    for c in s.chars() {
        if (' '..='~').contains(&c) {
            flush(&mut pending, &mut out);
            if c == '&' {
                out.push_str("&-");
            } else {
                out.push(c);
            }
        } else {
            let mut buf = [0u16; 2];
            pending.extend_from_slice(c.encode_utf16(&mut buf));
        }
    }
    flush(&mut pending, &mut out);
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    fn un(text: &str, lits: &[&[u8]]) -> Untagged {
        Untagged { text: text.into(), literals: lits.iter().map(|l| l.to_vec()).collect() }
    }

    #[test]
    fn parses_list_lines() {
        let f = parse_list(&un(r#"* LIST (\HasNoChildren \Sent) "/" "[Gmail]/Sent Mail""#, &[])).unwrap();
        assert_eq!((f.attrs.as_slice(), f.delimiter.as_deref(), f.name.as_str()), (&["\\HasNoChildren".to_string(), "\\Sent".to_string()][..], Some("/"), "[Gmail]/Sent Mail"));
        let f = parse_list(&un(r#"* LIST () "." INBOX.Clients"#, &[])).unwrap();
        assert_eq!((f.name.as_str(), f.delimiter.as_deref()), ("INBOX.Clients", Some(".")));
        let f = parse_list(&un(r#"* LIST (\Noselect) NIL "Shared""#, &[])).unwrap();
        assert_eq!(f.delimiter, None);
        let f = parse_list(&un("* LIST () \"/\" <literal 0>", &[b"Odd Name"])).unwrap();
        assert_eq!(f.name, "Odd Name");
        let f = parse_list(&un(r#"* LIST () "/" "Envoy&AOk-s""#, &[])).unwrap();
        assert_eq!(f.name, "Envoyés");
        assert!(parse_list(&un("* 3 EXISTS", &[])).is_none());
    }

    #[test]
    fn utf7_round_trips() {
        for s in ["INBOX", "Envoyés", "日本語/テスト", "A & B", "Sent Items"] {
            assert_eq!(decode_utf7(&encode_utf7(s)), s, "{s}");
        }
        assert_eq!(encode_utf7("A & B"), "A &- B");
        assert_eq!(decode_utf7("&AOk-"), "é");
    }

    #[test]
    fn parses_fetch_with_literal_and_flags() {
        let u = un(r#"* 4 FETCH (UID 91 FLAGS (\Seen \Flagged $Forwarded) INTERNALDATE "17-Jul-2024 14:03:02 +0200" BODY[] <literal 0>)"#, &[b"Subject: hi\r\n\r\nbody"]);
        let f = parse_fetch(&u).unwrap();
        assert_eq!(f.uid, 91);
        assert_eq!(f.flags, vec!["\\Seen", "\\Flagged", "$Forwarded"]);
        assert_eq!(f.internal_date.as_deref(), Some("17-Jul-2024 14:03:02 +0200"));
        assert_eq!(f.body, b"Subject: hi\r\n\r\nbody");
        let u = un(r#"* 5 FETCH (BODY[] <literal 0> UID 92 FLAGS ())"#, &[b"x"]);
        assert_eq!(parse_fetch(&u).unwrap().uid, 92, "item order is not fixed");
    }

    #[test]
    fn dates_become_utc() {
        assert_eq!(internal_date_to_utc("17-Jul-2024 14:03:02 +0200").as_deref(), Some("2024-07-17T12:03:02Z"));
        assert_eq!(internal_date_to_utc(" 1-Jan-2020 00:00:00 -0500").as_deref(), Some("2020-01-01T05:00:00Z"));
        assert_eq!(internal_date_to_utc("nonsense"), None);
    }

    #[test]
    fn finds_the_message_id_even_when_folded() {
        assert_eq!(message_id(b"Subject: x\r\nMessage-ID: <A.b@x>\r\n\r\nbody Message-ID: <no>").as_deref(), Some("<a.b@x>"));
        assert_eq!(message_id(b"message-id:\r\n <fold@x>\r\n\r\n").as_deref(), Some("<fold@x>"));
        assert_eq!(message_id(b"Subject: x\r\n\r\n"), None);
    }

    #[test]
    fn quoting_refuses_line_breaks() {
        assert_eq!(quote("a\"b\\c").unwrap(), "\"a\\\"b\\\\c\"");
        assert!(quote("a\r\nb").is_err());
    }

    #[test]
    fn literal_markers() {
        assert_eq!(literal_len("* 1 FETCH (BODY[] {120}"), Some(120));
        assert_eq!(literal_len("A OK done"), None);
    }
}
