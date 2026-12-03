// Questions people ask before they move their company's email. Every answer is true of what is built today;
// anything undecided says so. Answers may contain links (<a href>), nothing else.
import { brand } from "../brand.ts"

export const faq: { q: string; a: string }[] = [
  {
    q: `Can I use ${brand.name} today?`,
    a: `We’re opening to companies by invitation. <a href="/contact">Tell us about your company</a> and we’ll send you an invitation code; with it, you create your workspace yourself in a few minutes.`,
  },
  {
    q: "How much does it cost?",
    a: `Pricing isn’t set yet, and we won’t guess at it here. It will be published on this site before anyone is asked to pay. Until a paid plan applies to your workspace, the service is free, and we’ll give notice before that changes (see the <a href="/legal/terms#fees">Terms</a>).`,
  },
  {
    q: "Do I need my own domain?",
    a: `Yes. ${brand.name} is email on your company’s domain, so you’ll need one you control. If it already has email on it, signup proves it with a code sent to that address; if not, with a DNS record. Nothing changes for your current mail until you switch the MX record.`,
  },
  {
    q: "Can we keep using Outlook or Apple Mail?",
    a: "Yes. Any app that speaks IMAP and SMTP works with an app password. Calendar and contacts live in the web app; syncing them to other apps isn’t available today. With two-step sign-in on, your main password no longer works in mail apps, which is the point.",
  },
  {
    q: "How do we move our old mail?",
    a: `Admins can import every mailbox over IMAP, or people import their own, from Gmail, Outlook.com, Yahoo, iCloud, Zoho, Fastmail or any IMAP server that accepts an app password. Contacts (.vcf) and calendars (.ics) come across too. Google Workspace and Microsoft 365 work accounts increasingly require OAuth instead of passwords, so for those we plan the move with you. <a href="/switch">How a switch works</a>.`,
  },
  {
    q: "Do you read our mail or train AI on it?",
    a: `No. We don’t sell your data, use it for advertising, or use the content of your mail to train models. We process it to deliver, store, secure and back it up, as set out in the <a href="/legal/privacy">Privacy Policy</a>.`,
  },
  {
    q: "Can we leave?",
    a: "Whenever you like. Your mail is reachable over IMAP, so any other provider can import it; contacts export as vCard files from the Contacts app. Ask us about anything else you need to take with you.",
  },
  {
    q: "Are you certified (ISO 27001, SOC 2)?",
    a: `Not yet, and we won’t imply otherwise. The <a href="/security">Security page</a> lists the measures that are built and running today. When a certification is in place, it will be there with its report.`,
  },
]
