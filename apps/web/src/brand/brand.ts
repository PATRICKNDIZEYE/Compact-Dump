// THE BRAND, IN ONE PLACE (web app). Every logo in the app renders through <Wordmark/>, <BrandMark/> and
// <BrandMotion/> (./BrandMark.tsx), which read the files and motion component listed here.
// Locked identity: Compact — "Dispatch" (Round 2, Shortlist A).
import type { ComponentType } from "react"
import { DispatchMotion } from "./DispatchMotion"

export interface BrandMotionProps { size: number; loop?: boolean; className?: string }

export const BRAND = {
  name: "Compact",
  domain: "mail.runcompact.com",
  /** Full custom wordmark for light and dark backgrounds. */
  wordmark: { light: "/brand/wordmark_light.svg", dark: "/brand/wordmark_dark.svg" },
  /** The standalone Dispatch mark (top bar, favicons). */
  mark: { light: "/brand/mark_light.svg", dark: "/brand/mark_dark.svg" },
  /** Flat "Send through" Dispatch animation (boot screen, sign-in success); honours prefers-reduced-motion. */
  motion: DispatchMotion as ComponentType<BrandMotionProps> | null,
}
