// THE BRAND, IN ONE PLACE (web app). The mark is not final: every logo in the app renders through
// <Wordmark/> and <BrandMark/> (./BrandMark.tsx), which read the files listed here from public/brand/.
// To swap the mark: replace the files in public/brand/ (same names), re-render the PNG icons, and, if the new
// mark has a motion, set `motion` (see ./BrandMark.tsx › BrandMotion). The marketing site's equivalent is
// apps/site/src/brand.ts. (The gateway sends plain-text mail and draws no mark.)
import type { ComponentType } from "react"

export interface BrandMotionProps { size: number; loop?: boolean; className?: string }

export const BRAND = {
  name: "Compact",
  domain: "compact.so",
  /** Full wordmark for light and dark backgrounds. */
  wordmark: { light: "/brand/wordmark_light.svg", dark: "/brand/wordmark_dark.svg" },
  /** The small square mark (top bar, favicons). */
  mark: { light: "/brand/mark_light.svg", dark: "/brand/mark_dark.svg" },
  /**
   * Hook for the final mark's motion (loading screen, sign-in success). null = no brand motion: the loading
   * screen stays a plain surface. Set it to a component that draws the mark animated (respecting reduced motion).
   */
  motion: null as ComponentType<BrandMotionProps> | null,
}
