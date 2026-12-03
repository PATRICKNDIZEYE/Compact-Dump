// The Compact Dispatch mark: a 20×20 continuous-corner C block whose negative-space counter and 23.8° jaws form
// a forward dispatch arrow. Light surfaces: ink C (#111111), Signature Blue arrow (#0007CB). Dark surfaces (`onDark`):
// paper C (#FAF9F6), #8C91FF arrow.
const C_BLOCK = 'M275 83.3H725C830.9 83.3 916.7 169.1 916.7 275V391.7L533.3 254.2V345.8H358.3C307.7 345.8 266.7 386.9 266.7 437.5V562.5C266.7 613.1 307.7 654.2 358.3 654.2H533.3V745.8L916.7 608.3V725C916.7 830.9 830.9 916.7 725 916.7H275C169.1 916.7 83.3 830.9 83.3 725V275C83.3 169.1 169.1 83.3 275 83.3Z';
const ARROW = 'M358.3 345.8H533.3V254.2L916.7 391.7V608.3L533.3 745.8V654.2H358.3C307.7 654.2 266.7 613.1 266.7 562.5V437.5C266.7 386.9 307.7 345.8 358.3 345.8Z';

export function LogoMark({ className, onDark = false }: { className?: string; onDark?: boolean }) {
  return (
    <svg viewBox="80 80 840 840" className={className} role="img" aria-label="Compact" focusable="false">
      <g transform="translate(0 1000) scale(1 -1)">
        <path d={C_BLOCK} fill={onDark ? '#FAF9F6' : '#111111'} />
        <path d={ARROW} fill={onDark ? '#8C91FF' : '#0007CB'} />
      </g>
    </svg>
  );
}
