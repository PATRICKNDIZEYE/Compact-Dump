export function Wordmark({ height = 22 }: { height?: number }) {
  return (
    <>
      <img className="wml" src="/fllare_wordmark_light.svg" alt="Fllare" style={{ height }} />
      <img className="wmd" src="/fllare_wordmark_dark.svg" alt="Fllare" style={{ height }} />
    </>
  );
}
