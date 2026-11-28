import { authHeaders } from './jmap';

export interface AdminUser { id: string; email: string; name: string; usedBytes?: number; quotaBytes?: number }
export interface DnsRecord { type: string; name: string; value: string; purpose: string; status: 'ok' | 'missing' | 'unknown' }

export class AdminError extends Error {
  constructor(message: string, public readonly status: number, public readonly code?: string) { super(message); }
}

const MESSAGES: Record<string, string> = {
  not_admin: 'Only workspace admins can do this.',
  confirm_mismatch: 'The email you typed doesn’t match.',
  cannot_delete_self: 'You can’t remove your own account.',
};

async function req<T>(method: string, path: string, body?: unknown, extra: Record<string, string> = {}): Promise<T> {
  const res = await fetch(`/api/v1/admin${path}`, {
    method,
    headers: { ...authHeaders(), ...(body ? { 'Content-Type': 'application/json' } : {}), ...extra },
    body: body ? JSON.stringify(body) : undefined,
  });
  if (res.status === 204) return undefined as T;
  const json = (await res.json().catch(() => ({}))) as { error?: { code?: string; message?: string } } & T;
  if (!res.ok) {
    const code = json.error?.code;
    const fallback = res.status === 409 ? 'That address is already in use.'
      : res.status === 422 ? 'Use letters, numbers, dots, dashes or underscores.'
      : `Request failed (${res.status}).`;
    throw new AdminError((code && MESSAGES[code]) || json.error?.message || fallback, res.status, code);
  }
  return json;
}

export const admin = {
  me: () => req<{ isAdmin: boolean; domain: string }>('GET', '/me'),
  users: () => req<AdminUser[]>('GET', '/users'),
  create: (localPart: string, name: string) => req<{ user: AdminUser; tempPassword: string }>('POST', '/users', { localPart, name }),
  reset: (id: string) => req<{ tempPassword: string }>('POST', `/users/${encodeURIComponent(id)}/reset-password`, {}),
  remove: (id: string, email: string) => req<void>('DELETE', `/users/${encodeURIComponent(id)}`, undefined, { 'x-fllare-confirm': email }),
  dns: () => req<{ domain: string; records: DnsRecord[] }>('GET', '/dns'),
};

export const LOCAL_PART = /^(?!\.)(?!.*\.$)[a-z0-9._-]{1,64}$/;
