import { config } from '@/lib/config';

export class ApiError extends Error {
  constructor(public status: number, public code: string, message: string, public requestId: string | null = null, public retryAfter: number | null = null) {
    super(message);
    this.name = 'ApiError';
  }
  get isNetwork() { return this.status === 0; }
}

type Query = Record<string, string | number | boolean | undefined | null>;
export type RequestOpts = { method?: string; query?: Query; body?: unknown; signal?: AbortSignal; headers?: Record<string, string> };

// Called when the API says the session is gone (401 not_signed_in / session_expired). The auth provider sends the operator to sign-in.
const unauthorized = new Set<(e: ApiError) => void>();
export const onUnauthorized = (fn: (e: ApiError) => void) => { unauthorized.add(fn); return () => { unauthorized.delete(fn); }; };

// Called after every successful authenticated response: the gateway's 30-minute idle clock restarts on each request.
const activity = new Set<(at: number) => void>();
export const onApiActivity = (fn: (at: number) => void) => { activity.add(fn); return () => { activity.delete(fn); }; };

export const API = '/op/v1';
const AUTH_PATHS = [`${API}/auth/login`];

export function buildUrl(path: string, query?: Query, base = config.apiBase): string {
  const qs = new URLSearchParams();
  for (const [k, v] of Object.entries(query ?? {})) {
    if (v === undefined || v === null || v === '' || v === false) continue;
    qs.set(k, String(v));
  }
  const s = qs.toString();
  return `${base}${path}${s ? `?${s}` : ''}`;
}

async function toError(r: Response): Promise<ApiError> {
  let code = 'http_error', message = `Request failed (${r.status})`;
  try {
    const j = (await r.json()) as { error?: { code?: string; message?: string } };
    if (j.error) { code = j.error.code ?? code; message = j.error.message ?? message; }
  } catch { /* non-JSON error body */ }
  const ra = Number(r.headers.get('retry-after'));
  return new ApiError(r.status, code, message, r.headers.get('x-request-id'), Number.isFinite(ra) && ra > 0 ? ra : null);
}

async function send(path: string, opts: RequestOpts): Promise<Response> {
  const method = (opts.method ?? 'GET').toUpperCase();
  const headers: Record<string, string> = { Accept: 'application/json', ...opts.headers };
  if (opts.body !== undefined) headers['Content-Type'] = 'application/json';
  // The gateway requires this header on every write (on top of SameSite=Strict and the Origin check).
  if (method !== 'GET' && method !== 'HEAD') headers['x-fllare-op'] = '1';
  let r: Response;
  try {
    r = await fetch(buildUrl(path, opts.query), { method, headers, credentials: 'include', signal: opts.signal, body: opts.body === undefined ? undefined : JSON.stringify(opts.body) });
  } catch (e) {
    if ((e as Error).name === 'AbortError') throw e;
    throw new ApiError(0, 'network', 'Cannot reach the Operator API. Check your VPN or network connection.');
  }
  if (!r.ok) {
    const err = await toError(r);
    // 401 from sign-in is a wrong password or code; anywhere else it means the session ended.
    if (r.status === 401 && !AUTH_PATHS.includes(path)) unauthorized.forEach((f) => f(err));
    throw err;
  }
  if (!AUTH_PATHS.includes(path)) activity.forEach((f) => f(Date.now()));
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
  const named = /filename="?([^";]+)"?/.exec(r.headers.get('content-disposition') ?? '')?.[1];
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url; a.download = named ?? filename;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
