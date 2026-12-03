// Public facts about the incumbents, each quoted from the vendor's own pages with the URL and the date we read it.
// Rule: no claim about a competitor appears on this site unless it is in this file with a source.
export interface Fact { theme: string; claim: string; quote: string; source: string; url: string; read: string }

export const incumbentFacts: Fact[] = [
  {
    theme: "Prices you don’t set",
    claim: "Microsoft is raising the list prices of its core Microsoft 365 business suites from July 2026.",
    quote: "Global list prices for core commercial, government, and nonprofit Microsoft 365 suites increase by 5% to 43% starting July 1, 2026.",
    source: "Microsoft Licensing, Microsoft 365 pricing and packaging updates",
    url: "https://www.microsoft.com/en-us/licensing/news/2026-m365-packaging-pricing-updates",
    read: "2 Dec 2026",
  },
  {
    theme: "AI in the bill",
    claim: "Google folded Gemini into Workspace business plans and raised their price, whether or not a customer wanted AI.",
    quote: "Now, that same customer will pay just $14 per user, per month — only $2 more than they were paying for Workspace without Gemini.",
    source: "Google Workspace blog, 16 Jan 2025",
    url: "https://workspace.google.com/blog/product-announcements/empowering-businesses-with-AI",
    read: "2 Dec 2026",
  },
  {
    theme: "A meter on the seat",
    claim: "Microsoft 365 for business notes that some AI features are billed by usage, on top of the licence.",
    quote: "Some AI experiences require usage-based billing and may result in charges based on usage, beyond your license fees.",
    source: "Microsoft 365 for business, footnote 1",
    url: "https://www.microsoft.com/en-us/microsoft-365/business",
    read: "2 Dec 2026",
  },
]

/** Provider rules that affect an import over IMAP (used on /switch). Security measures: cite them as facts about
 *  compatibility, never as criticism. */
export const switchNotes: Fact[] = [
  {
    theme: "Google Workspace",
    claim: "Since March 2025, Google Workspace accounts need OAuth for IMAP, CalDAV and CardDAV. Import by password works only where Google still offers an app password.",
    quote: "Starting March 14, 2025, you and your users must use OAuth with third-party apps to access Gmail, Google Calendar, and Google Contacts.",
    source: "Google Workspace Admin Help, Transition from less secure apps to OAuth",
    url: "https://support.google.com/a/answer/14114704",
    read: "2 Dec 2026",
  },
  {
    theme: "Google app passwords",
    claim: "App passwords need 2-Step Verification, and Google says the option can be missing for work accounts.",
    quote: "App passwords can only be used with accounts that have 2-Step Verification turned on.",
    source: "Google Account Help, Sign in with app passwords",
    url: "https://support.google.com/accounts/answer/185833",
    read: "2 Dec 2026",
  },
  {
    theme: "Microsoft 365",
    claim: "Microsoft 365 work accounts no longer accept a password over IMAP, so import by password doesn’t work for them today. Write to us and we’ll plan the move with you.",
    quote: "Basic authentication is now disabled in all tenants.",
    source: "Microsoft Learn, Deprecation of Basic authentication in Exchange Online",
    url: "https://learn.microsoft.com/en-us/exchange/clients-and-mobile-in-exchange-online/deprecation-of-basic-authentication-exchange-online",
    read: "2 Dec 2026",
  },
]
