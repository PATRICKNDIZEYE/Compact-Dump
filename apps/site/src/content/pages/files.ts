import type { ContentPageData } from "./types.ts"

const page: ContentPageData = {
  path: "/product/files",
  crumb: { group: "Product", label: "Files" },
  meta: {
    title: "Files next to the conversation · {{brand}}",
    description: "Personal file storage beside your mail: save attachments in one click, preview PDFs, Word and Excel without downloading, attach from Files, 15 GB per person by default.",
  },
  hero: {
    eyebrow: "Files",
    title: "Files next to the conversation.",
    lede: "Save an attachment in one click, preview documents without downloading them, and attach from Files when you write. Your storage, on your workspace.",
    visual: { shot: "files", alt: "{{brand}} Files: folders for Board, Brand, Clients, Contracts, Finance, Hiring, Legal and Product, with owner, date and size." },
  },
  facts: [
    { value: "15 GB", label: "Per person by default, set by your admin" },
    { value: "1 click", label: "From attachment to Files" },
    { value: "PDF · DOCX · XLSX", label: "Previewed in the browser" },
    { value: "One quota", label: "Mail, contacts, calendars and files count together" },
  ],
  sections: [
    {
      id: "save",
      eyebrow: "From mail",
      title: "Attachments don’t have to live in your inbox.",
      body: [
        "Every attachment has a Save to Files action. The file is stored once, with the name it arrived with, and is ready to preview, attach or send on.",
        "When you write, attach straight from Files instead of downloading and uploading again.",
      ],
      visual: { shot: "mail-attachments", alt: "A message with two attachments, shown as previews you can open or save to Files." },
    },
    {
      id: "preview",
      eyebrow: "Preview",
      title: "Open it without downloading it.",
      body: [
        "PDFs, Word documents and spreadsheets open in a viewer inside {{brand}}, in mail and in Files, so a contract can be read on a phone without an app and a spreadsheet checked without Excel.",
      ],
      visual: { shot: "files-folder", alt: "Inside the Finance folder: a 2026 folder and two budget spreadsheets." },
      flip: true,
    },
    {
      id: "organise",
      eyebrow: "Organise",
      title: "Folders, recent and starred.",
      body: [
        "Folders as deep as you need, a Recent view for what changed, Starred for what you return to, list or grid, sorting by name, date or size, and a storage meter that tells the truth.",
      ],
      bullets: ["Upload by drag and drop", "Search files by name, type and date", "Send any file by email; it’s attached for you"],
    },
    {
      id: "sharing",
      eyebrow: "Sharing",
      title: "Sharing between colleagues is coming.",
      body: [
        "Today, Files is personal storage, and Send by email attaches a file to a new message. Shared folders between colleagues are planned, and move to Available now only when they ship.",
      ],
      coming: true,
      dark: true,
    },
  ],
  faq: [
    { q: "How much storage does each person get?", a: "15 GB by default. Admins can change the default, give everyone without a limit the new default, or set a quota per person." },
    { q: "Can I share a folder with a colleague?", a: "Not yet. Sharing in Files is coming; today, Send by email attaches the file." },
    { q: "Which formats preview in the browser?", a: "PDF, Word documents and spreadsheets, plus images, Markdown and plain text." },
  ],
  related: [
    { label: "Mail", href: "/product/mail", text: "Where most files arrive." },
    { label: "Admin console", href: "/product/admin", text: "Storage defaults and quotas." },
    { label: "What’s coming", href: "/#roadmap", text: "Available now, next to Coming." },
  ],
}
export default page
