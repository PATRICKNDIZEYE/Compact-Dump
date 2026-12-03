# Compact workspace: app contract

Compact is a workspace, not an inbox. The apps are Home, Mail, Calendar, Contacts, Files and Admin, and each one is a full-height pane inside the workspace shell (`src/Shell.tsx`).

## Design rules (non-negotiable)
- **shadcn/ui only.** Use components from `src/components/ui/*`. Add more with `pnpm dlx shadcn@latest add <name> -y`. Never overwrite existing ui files, and answer "N" if asked.
- **Tailwind utility classes only.** No new CSS files, and never edit `src/app.css` or `src/fllare.css` (legacy, being removed).
- **Flat and serious.** No shadows, glows or gradients. Structure comes from `border`, `bg-muted`, spacing and type.
- **Global product.** No country, city or region wording anywhere.
- **Paper palette, no accent colour.** Use theme tokens only (`bg-background` paper, `bg-sidebar`/`bg-muted` for panels, `bg-card` white, `text-foreground` ink, `border` stone hairlines). Never hard-code colours; no orange in the UI. Unread dots and flags use `bg-foreground`.
- **Type:** headings `font-medium tracking-[-0.02em]`; large display text `font-normal tracking-[-0.04em]`; small eyebrow labels `font-mono text-xs uppercase tracking-[0.08em] text-muted-foreground`.
- **Layout:** every app pane fills its container (`flex h-full flex-col`). The header row is `h-[52px]` with `px-4`, then a `<Separator />`, matching Mail. Use `text-xl font-medium tracking-[-0.02em]` for the app title in the header.
- **Phones:** below 768px, show one column at a time. The shell passes `showMenu` and `onMenu`; render a ghost icon button with `<Menu/>` at the start of the header when `showMenu` is true.
- **Accessibility:** labels on every control, keyboard reachable, WCAG 2.2 AA contrast. `node qa/a11y.mjs` must stay green.
- **States:** loading uses `<Skeleton/>`, empty states have a short sentence and a primary action, and errors show the message plus a "Try again" button.

## App component interface
```ts
interface AppProps {
  client: JmapClient;          // src/jmap.ts — use client.call(methodCalls, using) for new JMAP methods
  showMenu?: boolean;          // phone: show the menu button
  onMenu?: () => void;
  onCompose?: (to: string) => void;   // open the composer to an address
  notify?: (text: string) => void;    // status toast
}
```
- Contacts: `src/apps/contacts/ContactsApp.tsx` exports `ContactsApp`. API helpers go in `src/apps/contacts/api.ts`.
- Files: `src/apps/files/FilesApp.tsx` exports `FilesApp`. API helpers go in `src/apps/files/api.ts`.
- Don't edit `src/jmap.ts`, `src/Shell.tsx` or other apps. Keep new JMAP helpers in your app's `api.ts`, which can use `client.call`, `client.accountId`, `client.session` and `authHeaders()` for uploads and downloads (see `client.upload` and `client.blobUrl` in jmap.ts).

## Stalwart JMAP facts (verified 29 Nov 2026, Stalwart 1.2.1)
- Account id: `client.accountId`. It's the same account for mail, contacts, calendars and files.
- **Contacts** (capability `urn:ietf:params:jmap:contacts`):
  - `AddressBook/get` returns the default book, with `isDefault: true`.
  - `ContactCard/query`, `/get` and `/set` use JSContact (RFC 9553), for example `{ "@type": "Card", "version": "1.0", "addressBookIds": {"<id>": true}, "name": {"full": "Grace Uwase"}, "emails": {"e1": {"address": "grace@x.com"}}, "phones": {"p1": {"number": "+250…"}}, "organizations": {"o1": {"name": "Acme"}}, "titles": {"t1": {"name": "CFO"}}, "notes": {"n1": {"note": "…"}} }`. Verify the exact accepted shape against the server and adapt.
- **Company directory:** `GET /api/v1/directory` (cookie session, send `authHeaders()`) returns `[{name, email}]` for colleagues on the user's domain.
- **Files** (capability `urn:ietf:params:jmap:filenode`):
  - `FileNode/get`, `/query` and `/set`.
  - Folders: `{ "@type": "Directory", "name": "…", "parentId": null | "<id>" }`.
  - Files: `{ "@type": "File", "name": "…", "parentId": …, "blobId": "<from upload>", "type": "<mime>" }`. Upload first via `client.upload(file)`.
  - Destroy with `onDestroyRemoveChildren: true` for folders.
  - Properties include id, parentId, @type, name, created, modified, blobId, size and type.
- Dev login: `kwame@fllare.test` / `fllare-dev-1`. Sign-in is two steps: fill `#email`, click `button[type=submit]`, wait for `#password`, fill it, then click submit. The app is ready when `.mail-list-head h1` appears.
