// The only components that draw the brand. Everything reads ./brand.ts, so the mark swaps in one place.
import { BRAND } from "./brand"

/** The full wordmark, sized by height; follows the theme (one image per theme, toggled by CSS). */
export function Wordmark({ height = 22 }: { height?: number }) {
  return (
    <>
      <img className="wml" src={BRAND.wordmark.light} alt={BRAND.name} style={{ height }} />
      <img className="wmd" src={BRAND.wordmark.dark} alt={BRAND.name} style={{ height }} />
    </>
  )
}

/** The small square mark. Decorative by default (pass `label` when it stands alone as a link or image). */
export function BrandMark({ dark, className, label }: { dark: boolean; className?: string; label?: string }) {
  return <img src={dark ? BRAND.mark.dark : BRAND.mark.light} alt={label ?? ""} className={className} />
}

/** The brand's motion for loading and sign-in, when the mark has one (BRAND.motion); otherwise nothing. */
export function BrandMotion({ size = 44, loop, className }: { size?: number; loop?: boolean; className?: string }) {
  const M = BRAND.motion
  return M ? <M size={size} loop={loop} className={className} /> : null
}

/** The loading screen: a plain surface, plus the brand motion once the final mark provides one. */
export function BootScreen() {
  return (
    <div className="boot grid place-items-center" role="status" aria-label="Loading" data-boot>
      <BrandMotion loop />
    </div>
  )
}
