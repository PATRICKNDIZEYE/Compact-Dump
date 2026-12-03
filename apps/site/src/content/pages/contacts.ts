import type { ContentPageData } from "./types.ts"

const page: ContentPageData = {
  path: "/product/contacts",
  crumb: { group: "Product", label: "Contacts" },
  meta: {
    title: "Contacts that build themselves · {{brand}}",
    description: "Everyone you write to, grouped by company, with the colleagues in your workspace directory, every email, meeting, note and file in one place, and vCard in and out.",
  },
  hero: {
    eyebrow: "Contacts",
    title: "Your address book already knows the story.",
    lede: "Every person you write to, grouped by their company, with the emails, meetings, notes and files you share, next to your colleagues from the workspace directory.",
    visual: { shot: "contacts", alt: "{{brand}} Contacts: a table of people with company, email, last contacted, phone and job title, grouped by company on the left." },
  },
  facts: [
    { value: "Company", label: "People grouped by the company they work for" },
    { value: "Directory", label: "Colleagues from your workspace, always up to date" },
    { value: ".vcf", label: "Import from Google, Outlook or Apple; export any time" },
    { value: "C", label: "One key to add a contact" },
  ],
  sections: [
    {
      id: "timeline",
      eyebrow: "A contact, in full",
      title: "Every thread, meeting and file with one person.",
      body: [
        "Open a contact and see the relationship: when you last wrote, the next meeting, every mail thread, the files you exchanged and your own private notes. Email, meet, add a note or call from the top of the page.",
      ],
      bullets: ["Activity, emails, meetings, notes and files in tabs", "Last contacted and next meeting at a glance", "Edit name, emails, phones, company, title, address and website in place"],
      visual: { shot: "contacts-detail", alt: "Ingrid Larsen’s contact page: details on the left, activity with a mail thread and a shared file, and upcoming meetings on the right." },
    },
    {
      id: "companies",
      eyebrow: "Companies",
      title: "Organised the way you think about them.",
      body: [
        "Contacts gather under their company in the sidebar, with a count, so the whole of a client or supplier is one click away. Group by company in the table, sort by name or last contacted, and filter the list.",
      ],
      visual: { shot: "contacts", alt: "The contacts list with Companies in the sidebar: Brightlane, Cloudway, Costa Design, Grant Capital, Halden & Co, Kestrel Analytics.", crop: [0, 50, 30, 0] },
      flip: true,
    },
    {
      id: "directory",
      eyebrow: "Directory",
      title: "Colleagues, without maintaining a list.",
      body: [
        "Everyone with a mailbox in your workspace appears as a colleague automatically, and leaves when they leave. Address suggestions while you write draw on your contacts and the directory.",
      ],
      dark: true,
    },
  ],
  steps: {
    eyebrow: "Bring your contacts",
    title: "From your old address book in one file.",
    items: [
      { title: "Export a vCard", text: "Google Contacts, Outlook and Apple Contacts all export .vcf files." },
      { title: "Import", text: "Choose the file under Import. People who are already there (same email) are skipped." },
      { title: "Done", text: "Contacts land grouped by company. Export the same way whenever you want." },
    ],
  },
  grid: {
    eyebrow: "Details",
    title: "Built for people who keep in touch.",
    items: [
      { icon: "users", title: "Frequent", text: "The people you write to most, in their own view." },
      { icon: "alert", title: "Needs review", text: "Contacts with something to check, collected in one place." },
      { icon: "list", title: "Columns", text: "Choose the columns you see: company, email, last contacted, phone, title, groups." },
      { icon: "tag", title: "Groups", text: "Your own groups of contacts, next to the companies." },
      { icon: "download", title: "Export", text: "Export contacts as vCard files from the Contacts app." },
      { icon: "phone", title: "Phone layout", text: "Search and call from the contact page on your phone." },
    ],
  },
  faq: [
    { q: "Do contacts sync to my phone’s address book?", a: "Not today: CardDAV sync isn’t available yet. Contacts are in the web app, which has a phone layout, and export as vCard any time." },
    { q: "Are duplicates created when I import?", a: "No. People already in your contacts with the same email address are skipped." },
    { q: "Are my notes on a contact visible to colleagues?", a: "No. Notes are private to you." },
  ],
  related: [
    { label: "Mail", href: "/product/mail", text: "Where most contacts come from." },
    { label: "Calendar", href: "/product/calendar", text: "Upcoming meetings, on every contact." },
    { label: "Data ownership", href: "/security/data-ownership", text: "What you can take with you." },
  ],
}
export default page
