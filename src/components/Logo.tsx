// The Fllare lit-L mark, from design/logo_svg in the product repo. `onDark` picks the light-ink variant.
export function LogoMark({ className, onDark = false }: { className?: string; onDark?: boolean }) {
  const ink = onDark ? '#EDEDED' : '#0A0A0A';
  return (
    <svg viewBox="480 120 780 1490" className={className} role="img" aria-label="Fllare" focusable="false">
      <g transform="translate(479 1610) scale(1 -1)">
        <path d="M0 0 L356 0 L356 1150 L16 1490 L0 1490 Z" fill={ink} />
        <path d="M416 0 L772 0 L772 1186 L416 830 Z" fill={ink} />
        <path d="M416 870 L416 1150 L756 1490 L772 1490 L772 1226 Z" fill="#FF5A1F" />
      </g>
    </svg>
  );
}
