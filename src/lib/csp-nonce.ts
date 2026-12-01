/** The per-request CSP nonce the server stamped into <meta name="csp-nonce">. Undefined in dev, where there is no CSP. */
export function cspNonce(): string | undefined {
  const v = typeof document === 'undefined' ? undefined : document.querySelector<HTMLMetaElement>('meta[name=csp-nonce]')?.content;
  return v && !v.startsWith('__') && !v.startsWith('{{') ? v : undefined;
}
