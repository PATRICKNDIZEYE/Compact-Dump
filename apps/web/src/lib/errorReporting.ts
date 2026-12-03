// Error reporting: uncaught errors, unhandled promise rejections and React error-boundary crashes are sent to the
// gateway (`POST /api/v1/client-errors`, see CONTRACT.md) so the workspace admin sees them under System health.
//
// What leaves the browser: the error message and stack, the screen (`/#/mail/inbox`, never a query string),
// the app build, and the browser's user agent (the header). Never mail content, never an address: the gateway
// also masks anything that looks like an email address. The signed-in user is known to the server only from the
// session cookie and stored as an opaque id.

export type ErrorKind = 'error' | 'unhandledrejection' | 'boundary'

const MAX_PER_PAGE = 20;
const SAME_AGAIN_MS = 60_000;

const version = (): string => (typeof __APP_VERSION__ === 'string' ? __APP_VERSION__ : 'dev');

/** Browser noise that says nothing about Compact. */
export function isNoise(message: string): boolean {
  return /ResizeObserver loop|Script error\.?$|Non-Error promise rejection|^Load failed$|^Failed to fetch$|NetworkError when attempting to fetch|^The operation was aborted|AbortError/i.test(message.trim());
}

const sent = new Map<string, number>();
let total = 0;

/** Should this report go out? One per page for the same fault each minute, 20 per page in all. */
export function shouldSend(kind: ErrorKind, message: string, stack: string, now = Date.now()): boolean {
  if (!message.trim() || isNoise(message) || total >= MAX_PER_PAGE) return false;
  const key = `${kind}|${message.slice(0, 120)}|${stack.split('\n').slice(0, 3).join('|')}`;
  const last = sent.get(key);
  if (last !== undefined && now - last < SAME_AGAIN_MS) return false;
  sent.set(key, now);
  total += 1;
  return true;
}

export function resetReportingForTests() { sent.clear(); total = 0; }

function describe(reason: unknown): { message: string; stack: string } {
  if (reason instanceof Error) return { message: `${reason.name}: ${reason.message}`, stack: reason.stack ?? '' };
  if (typeof reason === 'string') return { message: reason, stack: '' };
  try { return { message: JSON.stringify(reason)?.slice(0, 300) ?? String(reason), stack: '' }; } catch { return { message: String(reason), stack: '' }; }
}

export function reportError(reason: unknown, kind: ErrorKind = 'error', extra = ''): void {
  try {
    const { message, stack } = describe(reason);
    const full = extra ? `${stack}\n${extra}` : stack;
    if (!shouldSend(kind, message, full)) return;
    void fetch('/api/v1/client-errors', {
      method: 'POST',
      keepalive: true,
      headers: { 'Content-Type': 'application/json', 'x-fllare-request': '1' },
      body: JSON.stringify({ message, stack: full, kind, version: version(), route: `${location.pathname}${location.hash}`.split('?')[0] }),
    }).catch(() => undefined);
  } catch { /* reporting must never throw */ }
}

let installed = false;

/** Start listening. Safe to call more than once. */
export function installErrorReporting(): void {
  if (installed || typeof window === 'undefined') return;
  installed = true;
  window.addEventListener('error', (e) => {
    // Resource load errors (images, scripts) have no `error`; only report real script errors.
    if (e.error) reportError(e.error, 'error');
    else if (e.message) reportError(e.message, 'error');
  });
  window.addEventListener('unhandledrejection', (e) => reportError(e.reason, 'unhandledrejection'));
}
