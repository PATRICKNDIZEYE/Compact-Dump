// The small print under every public page: the legal documents and a way back into the cookie settings.
import type { ReactNode } from "react"
import { openCookieSettings } from "@/consent/consent"
import { cn } from "@/lib/utils"

export const LEGAL_LINKS: { href: string; label: string }[] = [
  { href: "/legal/terms", label: "Terms" },
  { href: "/legal/privacy", label: "Privacy" },
  { href: "/legal/cookies", label: "Cookies" },
  { href: "/legal/security", label: "Security" },
  { href: "/legal", label: "Legal" },
]

const link = "rounded-sm underline-offset-4 outline-none hover:text-foreground hover:underline focus-visible:ring-2 focus-visible:ring-ring"

export function AuthFooter({ extra, className }: { extra?: ReactNode; className?: string }) {
  return (
    <footer className={cn("flex flex-wrap items-center gap-x-4 gap-y-2 text-xs text-muted-foreground print:hidden", className)} data-auth-footer>
      <span>© {new Date().getFullYear()} Compact</span>
      <nav aria-label="Legal" className="contents">
        {LEGAL_LINKS.map((l) => <a key={l.href} href={l.href} className={link}>{l.label}</a>)}
        <button type="button" onClick={openCookieSettings} className={link} data-cookie-settings-link>Cookie settings</button>
      </nav>
      {extra}
    </footer>
  )
}
