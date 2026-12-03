// Compact's auth illustrations: original line art in the paper / ink / one-blue language (see
// Fllare_Design/auth_rebrand/DIRECTION.md). Shapes are drawn with theme tokens, so they follow light and dark;
// ink strokes 1.5px, paper fills, and exactly one shape per drawing in the accent. The envelope flap takes the
// slanted cut of the lit-L logo. No gradients, shadows, people or places.
import type { SVGProps } from "react"

const INK = "var(--foreground)"
const CARD = "var(--card)"
const PAPER = "var(--background)"
const PANEL = "var(--muted)"
const LINE = "var(--border)"
const STRONG = "var(--line-strong)"
const BLUE = "var(--brand)"

type ArtProps = SVGProps<SVGSVGElement> & { title?: string }

function Art({ title, children, viewBox, ...rest }: ArtProps & { viewBox: string }) {
  return (
    <svg viewBox={viewBox} fill="none" strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} role={title ? "img" : undefined}
      aria-hidden={title ? undefined : true} focusable="false" {...rest}>
      {title && <title>{title}</title>}
      {children}
    </svg>
  )
}

/** An envelope whose flap's right half is "lit" in the accent: the logo's mark, folded into mail. */
function Envelope({ x, y, w, h, lit = true }: { x: number; y: number; w: number; h: number; lit?: boolean }) {
  const cx = x + w / 2
  const fy = y + h * 0.58
  return (
    <g>
      <rect x={x} y={y} width={w} height={h} rx={6} fill={CARD} stroke={INK} />
      <path d={`M${x + 1} ${y + h - 1} L${cx - w * 0.12} ${fy - 6}`} stroke={STRONG} />
      <path d={`M${x + w - 1} ${y + h - 1} L${cx + w * 0.12} ${fy - 6}`} stroke={STRONG} />
      <path d={`M${x} ${y + 3} L${cx} ${fy} L${x + w} ${y + 3}`} fill={CARD} stroke={INK} />
      {lit && <path d={`M${cx} ${y + 0.75} L${x + w - 3} ${y + 0.75} L${cx} ${fy - 1.5} Z`} fill={BLUE} />}
      <path d={`M${x} ${y + 3} L${cx} ${fy} L${x + w} ${y + 3}`} stroke={INK} />
    </g>
  )
}

/**
 * The brand panel's composition: an inbox, a week of calendar, a file and an envelope on one desk.
 * Everything drawn here is something Compact does.
 */
export function DeskIllustration(props: ArtProps) {
  const rows = [
    { t: 104, s: 150 }, { t: 88, s: 128 }, { t: 118, s: 140 }, { t: 76, s: 116 },
  ]
  return (
    <Art viewBox="0 0 480 320" {...props}>
      {/* Inbox */}
      <rect x={24} y={56} width={248} height={200} rx={8} fill={CARD} stroke={INK} />
      <rect x={40} y={68} width={44} height={8} rx={4} fill={INK} />
      <rect x={214} y={68} width={42} height={8} rx={4} fill={LINE} />
      <path d="M24 88 H272" stroke={INK} />
      <rect x={25} y={89} width={246} height={41} fill={PANEL} />
      <rect x={24} y={88} width={3} height={42} fill={INK} />
      {rows.map((r, i) => {
        const y = 88 + i * 42
        return (
          <g key={i}>
            {i > 0 && <path d={`M24 ${y} H272`} stroke={LINE} />}
            <circle cx={48} cy={y + 21} r={8} fill={PAPER} stroke={INK} />
            <rect x={66} y={y + 13} width={r.t} height={6} rx={3} fill={i < 2 ? INK : STRONG} />
            <rect x={66} y={y + 25} width={r.s} height={5} rx={2.5} fill={LINE} />
            <rect x={236} y={y + 13} width={20} height={5} rx={2.5} fill={LINE} />
          </g>
        )
      })}
      {/* Calendar week */}
      <rect x={232} y={24} width={200} height={136} rx={8} fill={CARD} stroke={INK} />
      <rect x={246} y={34} width={52} height={7} rx={3.5} fill={INK} />
      <rect x={392} y={34} width={26} height={7} rx={3.5} fill={LINE} />
      <path d="M232 50 H432" stroke={INK} />
      {[272, 312, 352, 392].map((x) => <path key={x} d={`M${x} 50 V160`} stroke={LINE} />)}
      {[80, 110, 140].map((y) => <path key={y} d={`M232 ${y} H432`} stroke={LINE} />)}
      <rect x={316} y={84} width={32} height={44} rx={4} fill={INK} />
      <rect x={321} y={90} width={18} height={4} rx={2} fill={PAPER} />
      <rect x={321} y={98} width={12} height={3} rx={1.5} fill={STRONG} />
      <rect x={276} y={114} width={32} height={22} rx={4} fill={PANEL} stroke={INK} />
      <rect x={396} y={56} width={32} height={18} rx={4} fill={PANEL} stroke={INK} />
      {/* File */}
      <path d="M320 176 H420 L440 196 V280 A8 8 0 0 1 432 288 H320 A8 8 0 0 1 312 280 V184 A8 8 0 0 1 320 176 Z" fill={CARD} stroke={INK} />
      <path d="M420 176 V196 H440" stroke={INK} />
      <rect x={328} y={192} width={30} height={14} rx={3} fill={PANEL} stroke={INK} />
      <rect x={328} y={220} width={92} height={5} rx={2.5} fill={STRONG} />
      <rect x={328} y={233} width={78} height={5} rx={2.5} fill={LINE} />
      <rect x={328} y={246} width={86} height={5} rx={2.5} fill={LINE} />
      <rect x={328} y={259} width={54} height={5} rx={2.5} fill={LINE} />
      {/* Envelope, flap lit */}
      <Envelope x={136} y={196} w={176} h={104} />
    </Art>
  )
}

/** "Check your inbox": an envelope with a six-digit code slip. */
export function CodeIllustration(props: ArtProps) {
  return (
    <Art viewBox="0 0 160 112" {...props}>
      <rect x={40} y={10} width={80} height={56} rx={6} fill={CARD} stroke={INK} />
      {[0, 1, 2, 3, 4, 5].map((i) => <rect key={i} x={50 + i * 10.5} y={30} width={7} height={12} rx={2} fill={i < 3 ? INK : LINE} />)}
      <rect x={50} y={52} width={40} height={4} rx={2} fill={LINE} />
      <Envelope x={24} y={44} w={112} h={62} />
    </Art>
  )
}

/** A key turning in a lock: two-step sign-in, recovery codes, passwords. */
export function KeyIllustration(props: ArtProps) {
  return (
    <Art viewBox="0 0 160 112" {...props}>
      <rect x={30} y={44} width={68} height={58} rx={8} fill={CARD} stroke={INK} />
      <path d="M44 44 V32 A20 20 0 0 1 84 32 V44" stroke={INK} />
      <circle cx={64} cy={68} r={6} fill={PANEL} stroke={INK} />
      <path d="M64 74 V86" stroke={INK} />
      <rect x={92} y={20} width={44} height={72} rx={8} fill={CARD} stroke={INK} />
      <rect x={100} y={30} width={28} height={40} rx={3} fill={PANEL} />
      {[0, 1, 2].map((i) => <rect key={i} x={103 + i * 8.5} y={44} width={5.5} height={10} rx={1.5} fill={i === 1 ? BLUE : INK} />)}
      <circle cx={114} cy={80} r={3} fill={LINE} stroke={INK} />
    </Art>
  )
}

/** An invitation: an envelope opening onto a seat at a table of avatars. */
export function InviteIllustration(props: ArtProps) {
  return (
    <Art viewBox="0 0 160 112" {...props}>
      <rect x={60} y={14} width={84} height={64} rx={8} fill={CARD} stroke={INK} />
      {[0, 1, 2].map((i) => (
        <g key={i}>
          <circle cx={76} cy={30 + i * 16} r={5} fill={PAPER} stroke={INK} />
          <rect x={86} y={27 + i * 16} width={i === 2 ? 30 : 44} height={5} rx={2.5} fill={i === 2 ? STRONG : LINE} />
        </g>
      ))}
      <path d="M71 61 h10" stroke={INK} strokeDasharray="2 3" />
      <Envelope x={14} y={48} w={88} h={52} />
    </Art>
  )
}

/** A domain bar with DNS rows: "Your company domain". */
export function DomainIllustration(props: ArtProps) {
  return (
    <Art viewBox="0 0 160 112" {...props}>
      <rect x={14} y={12} width={132} height={88} rx={8} fill={CARD} stroke={INK} />
      <path d="M14 32 H146" stroke={INK} />
      <circle cx={26} cy={22} r={3} fill={LINE} /><circle cx={36} cy={22} r={3} fill={LINE} />
      <rect x={48} y={17} width={86} height={10} rx={5} fill={PANEL} stroke={INK} />
      <rect x={56} y={20.5} width={40} height={3} rx={1.5} fill={INK} />
      {[0, 1, 2].map((i) => (
        <g key={i}>
          <rect x={26} y={44 + i * 16} width={18} height={8} rx={2} fill={PANEL} stroke={INK} strokeWidth={1} />
          <rect x={52} y={46 + i * 16} width={i === 1 ? 50 : 64} height={4} rx={2} fill={i === 0 ? INK : LINE} />
          {i === 0 ? <circle cx={128} cy={48} r={5} fill={BLUE} /> : <circle cx={128} cy={48 + i * 16} r={5} fill={CARD} stroke={STRONG} strokeDasharray="2 2" />}
        </g>
      ))}
      <path d="M125.5 48 l2 2 l3.5 -4" stroke={PAPER} />
    </Art>
  )
}

/** A closed envelope with a clock: the session ended, sign in again. */
export function PausedIllustration(props: ArtProps) {
  return (
    <Art viewBox="0 0 160 112" {...props}>
      <Envelope x={22} y={34} w={96} h={60} lit={false} />
      <circle cx={114} cy={38} r={22} fill={CARD} stroke={INK} />
      <path d="M114 26 V38 L122 44" stroke={INK} />
      <circle cx={114} cy={38} r={2} fill={BLUE} />
    </Art>
  )
}

/** A workspace door, closed: suspended or paused. */
export function ClosedIllustration(props: ArtProps) {
  return (
    <Art viewBox="0 0 160 112" {...props}>
      <rect x={44} y={10} width={72} height={94} rx={6} fill={CARD} stroke={INK} />
      <rect x={54} y={20} width={52} height={74} rx={3} fill={PANEL} stroke={INK} />
      <rect x={70} y={48} width={20} height={18} rx={3} fill={CARD} stroke={INK} />
      <path d="M74 48 V43 A6 6 0 0 1 86 43 V48" stroke={INK} />
      <circle cx={80} cy={57} r={2} fill={BLUE} />
      <path d="M20 104 H140" stroke={STRONG} />
    </Art>
  )
}

/** Two halves of a link that didn't meet: a sign-in or invitation that failed. */
export function BrokenLinkIllustration(props: ArtProps) {
  return (
    <Art viewBox="0 0 160 112" {...props}>
      <rect x={18} y={40} width={58} height={32} rx={16} fill={CARD} stroke={INK} />
      <rect x={30} y={52} width={30} height={8} rx={4} fill={PANEL} stroke={INK} />
      <rect x={84} y={40} width={58} height={32} rx={16} fill={CARD} stroke={INK} />
      <rect x={100} y={52} width={30} height={8} rx={4} fill={PANEL} stroke={INK} />
      <path d="M80 24 V32 M68 28 l4 6 M92 28 l-4 6 M80 88 V80 M68 84 l4 -6 M92 84 l-4 -6" stroke={BLUE} />
    </Art>
  )
}

/** A document with a margin rule and a section mark: the legal pages. */
export function DocumentIllustration(props: ArtProps) {
  return (
    <Art viewBox="0 0 160 112" {...props}>
      <path d="M44 8 H104 L120 24 V100 A6 6 0 0 1 114 106 H44 A6 6 0 0 1 38 100 V14 A6 6 0 0 1 44 8 Z" fill={CARD} stroke={INK} />
      <path d="M104 8 V24 H120" stroke={INK} />
      <path d="M52 22 V94" stroke={LINE} />
      <rect x={60} y={30} width={40} height={6} rx={3} fill={INK} />
      {[44, 54, 64, 74, 84].map((y, i) => <rect key={y} x={60} y={y} width={[48, 42, 46, 30, 40][i]} height={4} rx={2} fill={i === 3 ? BLUE : LINE} />)}
    </Art>
  )
}
