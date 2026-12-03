// Available now vs Coming. "Now" means built, tested and running in the product today. "Coming" means in
// development or decided, with no date promised. Never move an item to "now" before it ships.
export const availableNow: { area: string; items: string[] }[] = [
  { area: "Mail", items: ["Split inbox", "Labels and saved views", "Snooze and reminders on the server", "Sieve rules, mute and block", "Shared inboxes with assignment and notes", "Templates, send later, undo send", "Attachment previews", "Tracking images blocked"] },
  { area: "Calendar, contacts, files", items: ["Calendar with standard invitations", "Quick meeting", "Contacts grouped by company", "Personal file storage", "Save attachments to Files"] },
  { area: "Domain and move-in", items: ["Guided DNS checked at your nameservers", "Cloudflare one-click", "Registrar-specific steps", "Mail import over IMAP", "Contacts and calendar import"] },
  { area: "Identity and control", items: ["Two-step sign-in and recovery codes", "App passwords", "SSO: Microsoft, Google, any OIDC", "SCIM 2.0", "Append-only audit log", "Roles, suspension, sign-in history", "Deliverability and DMARC reports"] },
]

export const coming: { title: string; text: string }[] = [
  { title: "“Need a hand?” assistant", text: "An in-product assistant that answers how-to questions from our help articles, can check things like your DNS, cites its sources and hands you to a person. It never reads your mail. In development." },
  { title: "Passkeys and security keys", text: "Phishing-resistant second steps, next to authenticator apps and recovery codes." },
  { title: "Sharing in Files", text: "Share folders and files with colleagues. Today, “Send by email” attaches the file." },
  { title: "Four-eyes approval", text: "A second admin approves the most sensitive changes before they apply." },
  { title: "A swappable mail engine", text: "The engine is already pinned and gated by contract tests, and spoken to only over standard protocols. Next: an adapter that makes it replaceable." },
  { title: "Published plans and pricing", text: "On this site before anyone is asked to pay." },
]
