// Flat CSS-clip motion for the Compact Dispatch mark ("Send through"):
// Signature Blue enters the counter bowl from the left and shoots forward along the negative-space arrow.
// Honours `prefers-reduced-motion: reduce` (shows the clean static mark).
import type { BrandMotionProps } from "./brand"

const C_PATH =
  "M275 83.3H725C830.9 83.3 916.7 169.1 916.7 275V391.7L533.3 254.2V345.8H358.3C307.7 345.8 266.7 386.9 266.7 437.5V562.5C266.7 613.1 307.7 654.2 358.3 654.2H533.3V745.8L916.7 608.3V725C916.7 830.9 830.9 916.7 725 916.7H275C169.1 916.7 83.3 830.9 83.3 725V275C83.3 169.1 169.1 83.3 275 83.3Z"
const ARROW_PATH =
  "M358.3 345.8H533.3V254.2L916.7 391.7V608.3L533.3 745.8V654.2H358.3C307.7 654.2 266.7 613.1 266.7 562.5V437.5C266.7 386.9 307.7 345.8 358.3 345.8Z"

export function DispatchMotion({ size = 44, loop = false, className }: BrandMotionProps) {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 -1000 1000 1000"
      width={size}
      height={size}
      className={className}
      aria-hidden="true"
      focusable="false"
    >
      <style>{`
        .cm-disp-arrow { fill: var(--brand, #0007CB); }
        @media (prefers-reduced-motion: no-preference) {
          .cm-disp-once { animation: cmDispOnce 780ms cubic-bezier(0.2, 0.85, 0.2, 1) both; }
          .cm-disp-loop { animation: cmDispLoop 2.4s infinite; }
        }
        @keyframes cmDispOnce {
          from { clip-path: inset(0 100% 0 0); }
          to   { clip-path: inset(0 0 0 0); }
        }
        @keyframes cmDispLoop {
          0%, 12%  { clip-path: inset(0 100% 0 0); animation-timing-function: cubic-bezier(0.2, 0.85, 0.2, 1); }
          45%, 76% { clip-path: inset(0 0 0 0); animation-timing-function: cubic-bezier(0.65, 0, 0.85, 0.35); }
          96%, 100%{ clip-path: inset(0 0 0 100%); }
        }
      `}</style>
      <g transform="scale(1 -1)">
        <path d={C_PATH} fill="currentColor" />
        <path d={ARROW_PATH} className={`cm-disp-arrow ${loop ? "cm-disp-loop" : "cm-disp-once"}`} />
      </g>
    </svg>
  )
}
