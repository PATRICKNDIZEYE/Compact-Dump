// A real screenshot of Compact (captured from the running app with the demo workspace by
// qa/auth_product_shots.mjs), framed flat: hairline border, no shadow. AVIF and WebP with a PNG fallback,
// responsive widths, lazy, and swapped for the dark capture in dark mode.
import { cn } from "@/lib/utils"

export type ShotName = "mail" | "calendar"

const ALT: Record<ShotName, string> = {
  mail: "Compact Mail: an inbox with labels and an open conversation about a quarterly budget.",
  calendar: "Compact Calendar: a week view with meetings, the next events and quick-meeting scheduling.",
}

function srcset(name: string, ext: string) {
  return [960, 1440, 1920].map((w) => `/auth/${name}-${w}.${ext} ${w}w`).join(", ")
}

export function ProductShot({ name, theme, sizes = "(min-width: 1280px) 1040px, 880px", className, eager }: {
  name: ShotName; theme: string; sizes?: string; className?: string; eager?: boolean
}) {
  const file = `${name}-${theme === "t-dark" ? "dark" : "light"}`
  return (
    <picture className={cn("block overflow-hidden rounded-lg border bg-card", className)} data-product-shot={name}>
      <source type="image/avif" srcSet={srcset(file, "avif")} sizes={sizes} />
      <source type="image/webp" srcSet={srcset(file, "webp")} sizes={sizes} />
      <img src={`/auth/${file}-960.png`} alt={ALT[name]} width={1440} height={900} loading={eager ? "eager" : "lazy"} decoding="async"
        className="block h-auto w-full select-none" draggable={false} />
    </picture>
  )
}
