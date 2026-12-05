// /legal and /legal/<document>: public reading pages (no sign-in). A 720px column, a numbered table of contents
// that follows the reader, anchor links on every heading, a visible draft banner, and a clean print style.
import { Fragment, useEffect, useState, type ReactNode } from "react"
import { ArrowRight, ChevronDown, Link2, Moon, Printer, Sun } from "lucide-react"

import { APP_PATH } from "@/appPath"
import { cn } from "@/lib/utils"
import { Button } from "@/components/ui/button"
import { Wordmark } from "@/Wordmark"
import { AuthFooter } from "@/auth/AuthFooter"
import { DocumentIllustration } from "@/assets/auth/illustrations"
import { LEGAL_DOCS, legalDoc, type Block, type LegalDoc } from "./documents"
import { LEGAL_UPDATED, LEGAL_VERSIONS } from "./versions"

/** **bold** and [label](href) inside a sentence. */
export function Inline({ text }: { text: string }) {
  const parts: ReactNode[] = []
  const re = /\*\*([^*]+)\*\*|\[([^\]]+)\]\(([^)\s]+)\)/g
  let last = 0
  let m: RegExpExecArray | null
  while ((m = re.exec(text))) {
    if (m.index > last) parts.push(text.slice(last, m.index))
    if (m[1]) parts.push(<b key={m.index} className="font-medium text-foreground">{m[1]}</b>)
    else parts.push(<a key={m.index} href={m[3]} className="text-brand underline underline-offset-4 hover:no-underline">{m[2]}</a>)
    last = m.index + m[0].length
  }
  if (last < text.length) parts.push(text.slice(last))
  return <>{parts.map((p, i) => <Fragment key={i}>{p}</Fragment>)}</>
}

function BlockView({ b }: { b: Block }) {
  if ("p" in b) return <p><Inline text={b.p} /></p>
  if ("ul" in b) return <ul className="flex list-disc flex-col gap-2 ps-5 marker:text-line-strong">{b.ul.map((x, i) => <li key={i}><Inline text={x} /></li>)}</ul>
  if ("ol" in b) return <ol className="flex list-decimal flex-col gap-2 ps-5">{b.ol.map((x, i) => <li key={i}><Inline text={x} /></li>)}</ol>
  if ("callout" in b) return <p className="rounded-md border border-line-strong bg-muted px-4 py-3 text-sm leading-6 text-foreground" data-legal-callout><Inline text={b.callout} /></p>
  const headless = b.table.head.every((h) => !h)
  return (
    <div className="overflow-x-auto rounded-md border" role="region" aria-label={b.table.caption ?? "Table"} tabIndex={0}>
      <table className="w-full border-collapse text-left text-sm leading-6">
        {b.table.caption && <caption className="sr-only">{b.table.caption}</caption>}
        {!headless && (
          <thead className="bg-muted"><tr>{b.table.head.map((h) => <th key={h} scope="col" className="border-b px-3 py-2 font-mono text-[11px] font-normal tracking-[0.06em] text-muted-foreground uppercase">{h}</th>)}</tr></thead>
        )}
        <tbody>
          {b.table.rows.map((r, i) => (
            <tr key={i} className="border-b align-top last:border-b-0">
              {r.map((c, j) => j === 0
                ? <th key={j} scope="row" className={cn("px-3 py-2.5 font-medium text-foreground", /^fllare[._]/.test(c) && "font-mono text-xs font-normal break-all")}><Inline text={c} /></th>
                : <td key={j} className="px-3 py-2.5"><Inline text={c} /></td>)}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

function DraftBanner({ version }: { version: string }) {
  return (
    <div role="note" className="flex flex-col gap-1 rounded-md border border-line-strong px-4 py-3 text-sm sm:flex-row sm:items-baseline sm:gap-3" data-legal-draft>
      <span className="shrink-0 font-mono text-[11px] tracking-[0.08em] uppercase">Draft · to be reviewed by counsel</span>
      <span className="text-muted-foreground">This text isn’t final. Details in [brackets] are completed before launch. Version {version}.</span>
    </div>
  )
}

function useActiveSection(ids: string[]) {
  const [active, setActive] = useState(ids[0] ?? "")
  useEffect(() => {
    if (typeof IntersectionObserver === "undefined") return
    const els = ids.map((id) => document.getElementById(id)).filter((e): e is HTMLElement => Boolean(e))
    const io = new IntersectionObserver((entries) => {
      const top = entries.filter((e) => e.isIntersecting).sort((a, b) => a.boundingClientRect.top - b.boundingClientRect.top)[0]
      if (top) setActive(top.target.id)
    }, { rootMargin: "-15% 0px -70% 0px" })
    els.forEach((e) => io.observe(e))
    return () => io.disconnect()
  }, [ids.join("|")]) // eslint-disable-line react-hooks/exhaustive-deps
  return active
}

function Header({ theme, onToggleTheme }: { theme: string; onToggleTheme: () => void }) {
  const dark = theme === "t-dark"
  return (
    <header className="sticky top-0 z-30 border-b bg-background print:static print:border-0">
      <div className="mx-auto flex h-14 max-w-6xl items-center gap-4 px-5 md:px-8">
        <a href="/" aria-label="Compact home" className="flex items-center rounded-sm outline-none focus-visible:ring-2 focus-visible:ring-ring"><Wordmark height={20} /></a>
        <a href="/legal" className="hidden font-mono text-xs tracking-[0.08em] text-muted-foreground uppercase hover:text-foreground sm:inline">Legal</a>
        <div className="ms-auto flex items-center gap-1 print:hidden">
          <Button asChild variant="ghost" size="sm"><a href={APP_PATH}>Sign in</a></Button>
          <Button variant="ghost" size="icon" onClick={onToggleTheme} aria-label={dark ? "Switch to light theme" : "Switch to dark theme"}>{dark ? <Sun /> : <Moon />}</Button>
        </div>
      </div>
    </header>
  )
}

export function LegalPage({ theme, onToggleTheme, doc: id }: { theme: string; onToggleTheme: () => void; doc: string | null }) {
  const doc = id ? legalDoc(id) : null
  useEffect(() => {
    document.title = doc ? `${doc.title} · Compact` : "Legal · Compact"
    // The page renders after load, so honour a #section in the address now.
    const h = decodeURIComponent(window.location.hash.slice(1))
    if (h) requestAnimationFrame(() => document.getElementById(h)?.scrollIntoView())
    return () => { document.title = "Compact" }
  }, [doc])
  return (
    <div className="min-h-svh bg-background text-foreground print:bg-white print:text-black">
      <Header theme={theme} onToggleTheme={onToggleTheme} />
      {doc ? <DocView doc={doc} /> : id ? <NotFound /> : <Index />}
      <div className="mx-auto max-w-6xl px-5 pb-8 md:px-8"><AuthFooter className="border-t pt-6" /></div>
    </div>
  )
}

function DocView({ doc }: { doc: LegalDoc }) {
  const ids = doc.sections.map((s) => s.id)
  const active = useActiveSection(ids)
  const version = LEGAL_VERSIONS[doc.id]
  const toc = (
    <ol className="flex flex-col gap-0.5 text-[13px]">
      {doc.sections.map((s, i) => (
        <li key={s.id}>
          <a href={`#${s.id}`} aria-current={active === s.id ? "location" : undefined}
            className={cn("relative flex gap-3 rounded-sm py-1 ps-3 outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring",
              active === s.id ? "text-foreground before:absolute before:inset-y-1 before:start-0 before:w-0.5 before:bg-brand" : "text-muted-foreground")}>
            <span className="w-5 shrink-0 font-mono text-xs tabular-nums">{String(i + 1).padStart(2, "0")}</span>{s.title}
          </a>
        </li>
      ))}
    </ol>
  )
  return (
    <div className="mx-auto grid max-w-6xl gap-10 px-5 py-10 md:px-8 md:py-16 lg:grid-cols-[230px_minmax(0,720px)] lg:gap-16" data-legal={doc.id}>
      <nav aria-label="On this page" className="hidden lg:block print:hidden">
        <div className="sticky top-24 flex flex-col gap-8">
          <div className="flex flex-col gap-3">
            <p className="font-mono text-[11px] tracking-[0.08em] text-muted-foreground uppercase">On this page</p>
            {toc}
          </div>
          <div className="flex flex-col gap-3 border-t pt-6">
            <p className="font-mono text-[11px] tracking-[0.08em] text-muted-foreground uppercase">Policies</p>
            <ul className="flex flex-col text-[13px]">
              {LEGAL_DOCS.map((d) => <li key={d.id}><a href={`/legal/${d.id}`} aria-current={d.id === doc.id ? "page" : undefined} className={cn("inline-flex min-h-6 items-center rounded-sm outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring", d.id === doc.id ? "font-medium text-foreground" : "text-muted-foreground")}>{d.title}</a></li>)}
            </ul>
          </div>
        </div>
      </nav>
      <article className="flex min-w-0 flex-col gap-10">
        <div className="flex flex-col gap-6">
          <DraftBanner version={version} />
          <div className="flex flex-col gap-4">
            <h1 className="text-[44px] leading-[1.02] font-normal tracking-[-0.04em] text-balance md:text-[56px]">{doc.title}</h1>
            <p className="font-mono text-xs tracking-[0.06em] text-muted-foreground uppercase" data-legal-version={version}>Version {version} · Last updated {LEGAL_UPDATED}</p>
            <p className="text-lg leading-7 text-pretty text-ink-2">{doc.summary}</p>
            <div className="flex print:hidden">
              <Button variant="outline" size="sm" onClick={() => window.print()}><Printer /> Print or save as PDF</Button>
            </div>
          </div>
          <details className="rounded-md border lg:hidden print:hidden">
            <summary className="flex cursor-pointer list-none items-center justify-between px-4 py-3 text-sm font-medium">On this page <ChevronDown className="size-4" aria-hidden="true" /></summary>
            <div className="border-t px-1 py-2">{toc}</div>
          </details>
        </div>
        {doc.sections.map((s, i) => (
          <section key={s.id} id={s.id} aria-labelledby={`${s.id}-h`} className="group/section flex scroll-mt-24 flex-col gap-4 border-t pt-8 text-[15px] leading-7 text-ink-2 print:break-inside-avoid">
            <h2 id={`${s.id}-h`} className="flex items-baseline gap-3 text-xl font-medium tracking-[-0.02em] text-foreground">
              <span className="font-mono text-xs font-normal text-muted-foreground tabular-nums">{String(i + 1).padStart(2, "0")}</span>
              {s.title}
              <a href={`#${s.id}`} className="rounded-sm text-muted-foreground opacity-0 outline-none group-hover/section:opacity-100 hover:text-foreground focus-visible:opacity-100 focus-visible:ring-2 focus-visible:ring-ring print:hidden" aria-label={`Link to “${s.title}”`}>
                <Link2 className="size-4" aria-hidden="true" />
              </a>
            </h2>
            {s.blocks.map((b, j) => <BlockView key={j} b={b} />)}
          </section>
        ))}
      </article>
    </div>
  )
}

function Index() {
  return (
    <div className="mx-auto flex max-w-6xl flex-col gap-12 px-5 py-12 md:px-8 md:py-20" data-legal="index">
      <div className="grid items-end gap-8 md:grid-cols-[minmax(0,1fr)_200px]">
        <div className="flex flex-col gap-4">
          <p className="font-mono text-xs tracking-[0.08em] text-muted-foreground uppercase">Legal</p>
          <h1 className="text-[44px] leading-[1.02] font-normal tracking-[-0.04em] text-balance md:text-[56px]">Policies, in plain language</h1>
          <p className="max-w-2xl text-lg leading-7 text-ink-2">How Compact works with your company and its data. These are drafts under review: every page says so, and each one carries its version and date.</p>
        </div>
        <DocumentIllustration className="hidden w-[200px] md:block" />
      </div>
      <ul className="grid border-t sm:grid-cols-2 lg:grid-cols-4">
        {LEGAL_DOCS.map((d, i) => (
          <li key={d.id} className="border-b sm:odd:border-e lg:border-e lg:[&:nth-child(4n)]:border-e-0">
            <a href={`/legal/${d.id}`} className="group flex h-full flex-col gap-3 p-5 outline-none hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset" data-legal-link={d.id}>
              <span className="font-mono text-xs text-muted-foreground tabular-nums">{String(i + 1).padStart(2, "0")}</span>
              <span className="text-base font-medium tracking-[-0.01em]">{d.title}</span>
              <span className="text-[13px] leading-5 text-muted-foreground">{d.summary}</span>
              <span className="mt-auto flex items-center gap-1 pt-2 text-[13px] text-brand">Read <ArrowRight className="size-3.5 transition-transform group-hover:translate-x-0.5" aria-hidden="true" /></span>
            </a>
          </li>
        ))}
      </ul>
    </div>
  )
}

function NotFound() {
  return (
    <div className="mx-auto flex max-w-xl flex-col items-start gap-4 px-5 py-24">
      <h1 className="text-3xl font-normal tracking-[-0.03em]">That page doesn’t exist</h1>
      <p className="text-muted-foreground">It may have moved. All of Compact’s policies are listed on the legal page.</p>
      <Button asChild variant="outline"><a href="/legal">See all policies</a></Button>
    </div>
  )
}
