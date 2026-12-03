// The right-hand panel of the sign-in and signup screens: a mono eyebrow, one display line, a real screenshot of
// Compact bleeding off the edge like paper on a desk, and three facts that are true of what is built today.
import type { ReactNode } from "react"
import { DeskIllustration } from "@/assets/auth/illustrations"
import { ProductShot, type ShotName } from "./ProductShot"

export interface Fact { title: string; text: string }

/** Only statements that are true of the product as built (see CONTRACT.md). */
export const PRODUCT_FACTS: Fact[] = [
  { title: "On your own domain", text: "Everyone gets an address at yourcompany.com, with mail, calendar, contacts and files in one workspace." },
  { title: "Secure by default", text: "Two-step sign-in, app passwords for mail apps, and an audit log of every admin change." },
  { title: "Private by design", text: "Tracking images are blocked, and your password never sits in the browser." },
]

export function Eyebrow({ children, className }: { children: ReactNode; className?: string }) {
  return <p className={"font-mono text-xs tracking-[0.08em] text-muted-foreground uppercase " + (className ?? "")}>{children}</p>
}

export function FactList({ facts = PRODUCT_FACTS, columns = true }: { facts?: Fact[]; columns?: boolean }) {
  return (
    <ol className={columns ? "grid gap-6 xl:grid-cols-3 xl:gap-5" : "flex flex-col gap-5"} data-product-facts>
      {facts.map((f, i) => (
        <li key={f.title} className="flex flex-col gap-1.5 border-t border-line-strong pt-3">
          <span className="font-mono text-xs text-muted-foreground tabular-nums">0{i + 1}</span>
          <span className="text-sm font-medium tracking-[-0.01em]">{f.title}</span>
          <span className="text-[13px] leading-5 text-muted-foreground">{f.text}</span>
        </li>
      ))}
    </ol>
  )
}

/** Desktop panel. `shot` picks the screenshot; the headline and facts can be swapped per screen. */
export function BrandPanel({ theme, shot = "mail", eyebrow = "Compact workspace", headline, facts }: {
  theme: string; shot?: ShotName; eyebrow?: string; headline?: ReactNode; facts?: Fact[]
}) {
  return (
    <div className="flex h-full flex-col gap-10" data-brand-panel>
      <div className="flex max-w-[30rem] flex-col gap-4">
        <Eyebrow>{eyebrow}</Eyebrow>
        <h2 className="text-[40px] leading-[1.05] font-normal tracking-[-0.04em] text-balance xl:text-[46px]">
          {headline ?? <>Your company’s mail, calendar and files, in&nbsp;one calm place.</>}
        </h2>
      </div>
      {/* Bleeds off the right edge; clipped at the top of the facts with a hard edge (no fades). */}
      <div className="relative -me-12 min-h-[240px] flex-1 overflow-hidden xl:-me-16">
        <ProductShot name={shot} theme={theme} className="absolute start-0 top-0 w-[880px] xl:w-[1040px]" />
      </div>
      <FactList facts={facts} />
    </div>
  )
}

/** Phones and small tablets: the panel collapses into a short strip under the form. */
export function BrandStrip({ facts }: { facts?: Fact[] }) {
  return (
    <section className="flex flex-col gap-6 border-t pt-8 lg:hidden" aria-label="About Compact" data-brand-strip>
      <DeskIllustration className="mx-auto w-full max-w-[320px]" />
      <FactList facts={facts} columns={false} />
    </section>
  )
}
