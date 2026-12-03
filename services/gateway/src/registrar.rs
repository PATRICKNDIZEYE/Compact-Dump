//! Where a domain's DNS lives, guessed from its nameservers (no WHOIS), and
//! the short, honest instructions for adding records there.
//!
//! The nameserver names are what the domain is *delegated to*, which is the
//! place its records must be edited. That is often the registrar, but not
//! always (a domain registered at one company can use another's DNS), so the
//! UI says "your DNS host".

use serde::Serialize;

#[derive(Debug, Serialize, PartialEq, Eq)]
pub struct Registrar {
    pub id: &'static str,
    pub name: &'static str,
    /// Where to sign in to edit DNS.
    pub url: &'static str,
    pub steps: &'static [&'static str],
    /// Provider-specific gotchas worth saying out loud.
    pub notes: &'static [&'static str],
    /// Compact can write the records itself (a pasted API token).
    pub one_click: bool,
}

/// `(substring or suffix of a nameserver host, registrar id)`. Matched against
/// the lower-case host with no trailing dot; the first match wins.
const PATTERNS: &[(&str, &str)] = &[
    (".ns.cloudflare.com", "cloudflare"),
    ("domaincontrol.com", "godaddy"),
    ("secureserver.net", "godaddy"),
    ("registrar-servers.com", "namecheap"),
    ("namecheaphosting.com", "namecheap"),
    ("squarespacedns.com", "squarespace"),
    ("googledomains.com", "squarespace"),
    ("ui-dns.", "ionos"),
    ("ionos.", "ionos"),
    ("1and1.", "ionos"),
    ("awsdns-", "route53"),
    ("anycast.me", "ovh"),
    ("ovh.net", "ovh"),
    ("dns-parking.com", "hostinger"),
    ("hostinger.", "hostinger"),
    ("gandi.net", "gandi"),
    ("porkbun.com", "porkbun"),
    ("digitalocean.com", "digitalocean"),
    ("vercel-dns.com", "vercel"),
    ("azure-dns.", "azure"),
    ("bluehost.com", "bluehost"),
    ("hostgator.com", "hostgator"),
    ("wixdns.net", "wix"),
    ("worldnic.com", "networksolutions"),
    ("name-services.com", "enom"),
    ("dynadot.com", "dynadot"),
    ("nsone.net", "netlify"),
    ("your-server.de", "hetzner"),
    ("hetzner.", "hetzner"),
    ("linode.com", "linode"),
    ("name.com", "namecom"),
];

const GENERIC_STEPS: &[&str] = &[
    "Sign in to the company that hosts your domain's DNS (the nameservers are shown above).",
    "Open the DNS or zone editor for the domain.",
    "Add each record exactly as shown: type, host (name) and value. Copy them with the buttons.",
    "Leave the TTL on automatic or 300 seconds, then save.",
    "Come back here. We re-check the authoritative nameservers every few minutes.",
];

macro_rules! reg {
    ($id:expr, $name:expr, $url:expr, [$($s:expr),+ $(,)?], [$($n:expr),* $(,)?], $one:expr) => {
        Registrar { id: $id, name: $name, url: $url, steps: &[$($s),+], notes: &[$($n),*], one_click: $one }
    };
}

static TABLE: &[Registrar] = &[
    reg!("cloudflare", "Cloudflare", "https://dash.cloudflare.com",
        ["Open the domain, then DNS, then Records.", "Add each record. Choose the type, paste the host as Name and the value as Content.", "Set Proxy status to DNS only (grey cloud) on every mail record.", "Or skip all of this: paste an API token below and Compact writes the records for you."],
        ["Mail hostnames behind the orange cloud break mail apps and MTA-STS. DNS only is required."], true),
    reg!("godaddy", "GoDaddy", "https://dcc.godaddy.com/control/portfolio",
        ["Open My Products, then DNS next to the domain.", "Choose Add New Record and pick the type.", "Enter the host in Name (GoDaddy adds the domain itself, so use @ for the bare domain) and the value.", "Edit the existing SPF record instead of adding a second one."],
        ["Use @ for the domain itself. Do not type the full domain in Name."], false),
    reg!("namecheap", "Namecheap", "https://ap.www.namecheap.com/domains/list",
        ["Open Domain List, then Manage, then Advanced DNS.", "Choose Add New Record. Host is the part before the domain (use @ for the bare domain).", "Paste the value. Set TTL to Automatic.", "Namecheap shows TXT values without quotes. Paste them as they are."],
        ["Under Nameservers the domain must say Namecheap BasicDNS or PremiumDNS, or these edits do nothing."], false),
    reg!("squarespace", "Google Domains / Squarespace", "https://account.squarespace.com/domains",
        ["Open Domains, pick the domain, then DNS Settings.", "Choose Add Record. Use @ in Host for the bare domain.", "Paste the value and save.", "Edit the existing SPF record instead of adding a second one."],
        ["Squarespace took over Google Domains. The sign-in is a Squarespace account."], false),
    reg!("ionos", "IONOS", "https://my.ionos.com/domains",
        ["Open Domains and Domains and SSL, then the domain's DNS.", "Choose Add record and pick the type.", "Fill Host name (empty or @ for the bare domain) and the value, then save."],
        ["IONOS may refuse a second TXT record on the same name. Merge SPF into the existing one."], false),
    reg!("route53", "Amazon Route 53", "https://console.aws.amazon.com/route53/v2/hostedzones",
        ["Open Hosted zones and pick the domain.", "Choose Create record. Record name is the part before the domain (empty for the bare domain).", "For TXT values, wrap the value in double quotes. Long keys must be split into 255-character quoted strings."],
        ["Route 53 needs quotes around TXT values."], false),
    reg!("ovh", "OVHcloud", "https://www.ovh.com/manager/",
        ["Open Web Cloud, Domain names, then the DNS zone tab.", "Choose Add an entry and pick the type.", "Fill the sub-domain (empty for the bare domain) and the target, then confirm."],
        ["OVH applies zone changes after you confirm; allow a few minutes."], false),
    reg!("hostinger", "Hostinger", "https://hpanel.hostinger.com/domains",
        ["Open Domains, then DNS / Nameservers, then DNS records.", "Fill Type, Name (@ for the bare domain) and the value, then Add record."],
        ["Hostinger's default DNS is dns-parking.com; if you use Hostinger hosting, check it is not overriding."], false),
    reg!("gandi", "Gandi", "https://admin.gandi.net/domain",
        ["Open the domain, then DNS Records.", "Choose Add record. Name is @ for the bare domain.", "Paste the value and create."], [], false),
    reg!("porkbun", "Porkbun", "https://porkbun.com/account/domainsSpeedy",
        ["Open Domain Management, then DNS next to the domain.", "Choose Add. Leave Host empty for the bare domain.", "Paste the value and save."], [], false),
    reg!("digitalocean", "DigitalOcean", "https://cloud.digitalocean.com/networking/domains",
        ["Open Networking, then Domains, then the domain.", "Choose the record type, enter the hostname (@ for the bare domain) and the value, then Create Record."], [], false),
    reg!("vercel", "Vercel", "https://vercel.com/dashboard/domains",
        ["Open Domains, then the domain, then DNS Records.", "Add each record. Name is empty or @ for the bare domain."], [], false),
    reg!("azure", "Azure DNS", "https://portal.azure.com/#view/HubsExtension/BrowseResource/resourceType/Microsoft.Network%2FdnsZones",
        ["Open the DNS zone, then Record sets, then Add.", "Name is @ for the bare domain. Paste the value."], [], false),
    reg!("bluehost", "Bluehost", "https://my.bluehost.com/hosting/app#/domains",
        ["Open Domains, then DNS next to the domain.", "Choose Add Record, fill Host Record and Points To, then save."], [], false),
    reg!("hostgator", "HostGator", "https://portal.hostgator.com/",
        ["Open Domains, then the domain, then DNS.", "Add each record and save."], [], false),
    reg!("wix", "Wix", "https://manage.wix.com/account/domains",
        ["Open Domains, then Manage DNS records for the domain.", "Add each record under its type and save."],
        ["Wix hides some records for sites it hosts; add mail records under Advanced."], false),
    reg!("networksolutions", "Network Solutions", "https://www.networksolutions.com/manage-it/",
        ["Open Account Manager, then Domain Names, then Change Where Domain Points, then Advanced DNS.", "Add each record and save."], [], false),
    reg!("enom", "eNom", "https://www.enom.com/myaccount/",
        ["Open the domain, then DNS and Host Records.", "Add each record and save."], [], false),
    reg!("dynadot", "Dynadot", "https://www.dynadot.com/account/domain/name/list.html",
        ["Open My Domains, then DNS Settings.", "Choose the Dynadot DNS option and add each record."], [], false),
    reg!("netlify", "Netlify", "https://app.netlify.com/teams",
        ["Open Domains, then the domain, then DNS records.", "Add each record and save."], [], false),
    reg!("hetzner", "Hetzner", "https://dns.hetzner.com/",
        ["Open DNS, then the zone.", "Add each record. Name is @ for the bare domain."], [], false),
    reg!("linode", "Akamai / Linode", "https://cloud.linode.com/domains",
        ["Open Domains, then the domain.", "Add each record. Hostname is empty for the bare domain."], [], false),
    reg!("namecom", "Name.com", "https://www.name.com/account/domain",
        ["Open the domain, then DNS Records.", "Add each record. Host is empty for the bare domain."], [], false),
];

/// Every nameserver host that matched, deduplicated by registrar.
pub fn detect(nameservers: &[String]) -> Option<&'static Registrar> {
    for ns in nameservers {
        let host = ns.trim().trim_end_matches('.').to_ascii_lowercase();
        for (pat, id) in PATTERNS {
            let hit = if pat.starts_with('.') { host.ends_with(pat) } else { host.contains(pat) };
            if hit {
                return TABLE.iter().find(|r| r.id == *id);
            }
        }
    }
    None
}

pub fn by_id(id: &str) -> Option<&'static Registrar> {
    TABLE.iter().find(|r| r.id == id)
}

pub fn generic_steps() -> &'static [&'static str] {
    GENERIC_STEPS
}

#[cfg(test)]
mod tests {
    use super::*;

    fn d(ns: &[&str]) -> Option<&'static str> {
        detect(&ns.iter().map(|s| s.to_string()).collect::<Vec<_>>()).map(|r| r.id)
    }

    #[test]
    fn nameserver_patterns_map_to_the_right_provider() {
        let table: &[(&[&str], &str)] = &[
            (&["bob.ns.cloudflare.com", "lia.ns.cloudflare.com"], "cloudflare"),
            (&["ns01.domaincontrol.com.", "ns02.domaincontrol.com."], "godaddy"),
            (&["ns57.secureserver.net"], "godaddy"),
            (&["dns1.registrar-servers.com", "dns2.registrar-servers.com"], "namecheap"),
            (&["ns-cloud-a1.googledomains.com"], "squarespace"),
            (&["dns1.squarespacedns.com"], "squarespace"),
            (&["ns1058.ui-dns.com", "ns1074.ui-dns.org"], "ionos"),
            (&["ns1.ionos.com"], "ionos"),
            (&["ns-2048.awsdns-64.com", "ns-100.awsdns-12.net"], "route53"),
            (&["dns101.ovh.net", "ns101.ovh.net"], "ovh"),
            (&["ns1.dns-parking.com", "ns2.dns-parking.com"], "hostinger"),
            (&["ns-1.gandi.net"], "gandi"),
            (&["curitiba.ns.porkbun.com"], "porkbun"),
            (&["ns1.digitalocean.com"], "digitalocean"),
            (&["ns1.vercel-dns.com"], "vercel"),
            (&["ns1-01.azure-dns.com"], "azure"),
            (&["ns1.wixdns.net"], "wix"),
            (&["a.ns.hetzner.com", "hydrogen.ns.hetzner.com"], "hetzner"),
        ];
        for (ns, want) in table {
            assert_eq!(d(ns), Some(*want), "{ns:?}");
        }
    }

    #[test]
    fn unknown_or_empty_nameservers_have_no_registrar() {
        assert_eq!(d(&["ns1.example-dns.test"]), None);
        assert_eq!(d(&[]), None);
        // A look-alike must not match the Cloudflare suffix rule.
        assert_eq!(d(&["ns.cloudflare.com.evil.test"]), None);
    }

    #[test]
    fn every_pattern_id_has_instructions_and_only_cloudflare_is_one_click() {
        for (_, id) in PATTERNS {
            let r = by_id(id).unwrap_or_else(|| panic!("no entry for {id}"));
            assert!(!r.steps.is_empty());
        }
        assert!(TABLE.iter().filter(|r| r.one_click).map(|r| r.id).eq(["cloudflare"]));
    }
}
