// The production Content-Security-Policy. docker/Caddyfile sends the same policy (a unit test keeps them identical),
// and `vite preview` sends it too so the e2e suite runs the built app under the real policy.
//
// `{NONCE}` is replaced per request. Radix (scroll lock) injects one small <style> element at runtime; it carries the nonce.
export const CSP_TEMPLATE = [
  "default-src 'none'",
  "script-src 'self'",
  "style-src 'self'",
  "style-src-elem 'self' 'nonce-{NONCE}'",
  "style-src-attr 'unsafe-inline'",
  "img-src 'self' data:",
  "font-src 'self'",
  "connect-src 'self'",
  "manifest-src 'self'",
  "base-uri 'none'",
  "form-action 'self'",
  "frame-ancestors 'none'",
].join('; ');
export const buildCsp = (nonce: string) => CSP_TEMPLATE.replace('{NONCE}', nonce);
