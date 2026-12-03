// The Compact Keyhold mark: a solid block whose cut-out is a key. Outlined paths from the brand kit (A_keyhold/svg/symbol_*.svg).
// Light surfaces: ink block, Signature Blue key (#0007CB). Dark surfaces (`onDark`): paper block, #8C91FF key.
const BLOCK = 'M266.7 83.3H733.3C834.6 83.3 916.7 165.4 916.7 266.7V437.5H804.2V364.6H704.2V437.5H642.4C613.4 364.3 541.9 312.5 458.3 312.5C349 312.5 260.4 401.1 260.4 510.4C260.4 619.7 349 708.3 458.3 708.3C541.9 708.3 613.4 656.6 642.4 583.3H916.7V733.3C916.7 834.6 834.6 916.7 733.3 916.7H266.7C165.4 916.7 83.3 834.6 83.3 733.3V266.7C83.3 165.4 165.4 83.3 266.7 83.3ZM518.8 510.4C518.8 543.8 491.7 570.8 458.3 570.8C425 570.8 397.9 543.8 397.9 510.4C397.9 477 425 450 458.3 450C491.7 450 518.8 477 518.8 510.4Z';
const KEY = 'M642.4 583.3C613.4 656.6 541.9 708.3 458.3 708.3C349 708.3 260.4 619.7 260.4 510.4C260.4 401.1 349 312.5 458.3 312.5C541.9 312.5 613.4 364.3 642.4 437.5H704.2V364.6H804.2V437.5H916.7V583.3ZM518.8 510.4C518.8 477 491.7 450 458.3 450C425 450 397.9 477 397.9 510.4C397.9 543.8 425 570.8 458.3 570.8C491.7 570.8 518.8 543.8 518.8 510.4Z';

export function LogoMark({ className, onDark = false }: { className?: string; onDark?: boolean }) {
  return (
    <svg viewBox="80 80 840 840" className={className} role="img" aria-label="Compact" focusable="false">
      <g transform="translate(0 1000) scale(1 -1)">
        <path d={BLOCK} fill={onDark ? '#FAF9F6' : '#111111'} />
        <path d={KEY} fill={onDark ? '#8C91FF' : '#0007CB'} />
      </g>
    </svg>
  );
}
