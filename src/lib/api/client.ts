import { config } from '@/lib/config';

export class ApiError extends Error {
  constructor(public status: number, public code: string, message: string, public requestId: string | null = null, public fields?: Record<string, string>) {
    super(message);
    this.name = 'ApiError';
  }
  get isNetwork() { return this.status === 0; }
}

type Query = Record<string, string | number | boolean | string[] | undefined | null>;
export type RequestOpts = { method?: string; query?: Query; body?: unknown; signal?: AbortSignal };

let csrfToken: string | null = null;
export const setCsrfToken = (t: string | null) => { csrfToken = t; };

// Called when the API says the session is gone (401). The auth provider subscribes and sends the operator to sign-in.
const unauthorized = new Set<(e: ApiError) => void>();
export const onUnauthorized = (fn: (e: ApiError) => void) => { unauthorized.add(fn); return () => { unauthorized.delete(fn); }; };

export function buildUrl(path: string, query?: Query, base = config.apiBase): string {
  const qs = new URLSearchParams();
  for (const [k, v] of Object.entries(query ?? {})) {
    if (v === undefined || v === null || v === '') continue;
    if (Array.isArray(v)) { if (v.length) qs.set(k, v.join(',')); } else qs.set(k, String(v));
  }
  const s = qs.toString();
  return `${base}${path}${s ? `?${s}` : ''}`;
}

async function toError(r: Response): Promise<ApiError> {
  let code = 'http_error', message = `Request failed (${r.status})`, fields: Record<string, string> | undefined;
  try {
    const j = (await r.json()) as { error?: { code?: string; message?: string; fields?: Record<string, string> } };
    if (j.error) { code = j.error.code ?? code; message = j.error.message ?? message; fields = j.error.fields; }
  } catch { /* non-JSON error body */ }
  return new ApiError(r.status, code, message, r.headers.get('x-request-id'), fields);
}

async function send(path: string, opts: RequestOpts): Promise<Response> {
  const method = (opts.method ?? 'GET').toUpperCase();
  const headers: Record<string, string> = { Accept: 'application/json' };
  if (opts.body !== undefined) headers['Content-Type'] = 'application/json';
  if (method !== 'GET' && csrfToken) headers['X-CSRF-Token'] = csrfToken;
  let r: Response;
  try {
    r = await fetch(buildUrl(path, opts.query), { method, headers, credentials: 'include', signal: opts.signal, body: opts.body === undefined ? undefined : JSON.stringify(opts.body) });
  } catch (e) {
    if ((e as Error).name === 'AbortError') throw e;
    throw new ApiError(0, 'network', 'Cannot reach the Operator API. Check your VPN or network connection.');
  }
  if (!r.ok) {
    const err = await toError(r);
    // A 401 on the sign-in endpoints is a wrong password, not an expired session.
    if (r.status === 401 && !path.startsWith('/auth/login') && !path.startsWith('/auth/totp')) unauthorized.forEach((f) => f(err));
    throw err;
  }
  return r;
}

export async function request<T>(path: string, opts: RequestOpts = {}): Promise<T> {
  const r = await send(path, opts);
  if (r.status === 204) return undefined as T;
  return (await r.json()) as T;
}

/** Fetches a CSV through the API (cookie + errors handled) and hands it to the browser as a download. */
export async function download(path: string, query: Query, filename: string): Promise<void> {
  const r = await send(path, { query });
  const blob = await r.blob();
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url; a.download = filename;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
