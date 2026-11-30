// Typed client for the workspace admin API (`/api/v1/admin/*`, see CONTRACT.md). Cookie session + CSRF header.
import { authHeaders } from './jmap';

export interface AdminUser {
  id: string; email: string; name: string; usedBytes?: number; quotaBytes?: number;
  status: 'active' | 'suspended'; role: 'owner' | 'admin' | 'member'; twoFactor: boolean; lastSignIn: string | null;
  aliases: string[]; createdAt?: string;
}
export interface DnsRecord { type: string; name: string; value: string; purpose: string; status: 'ok' | 'missing' | 'unknown' }
export interface SessionRow { id: string; email: string; ip: string; agent: string; createdAt: string; lastSeen: string; current: boolean }
export interface SignInRow { at: string; email: string; ip: string; agent: string; result: string }
export interface Group { id: string; email: string; name: string; members: string[] }
export interface UserDetail extends AdminUser {
  groups: Group[]; sharedInboxes: { id: string; email: string; name: string }[];
  sessions: SessionRow[]; signins: SignInRow[]; twoFactorRequired: boolean; isYou: boolean;
}
export interface MailDay { date: string; received: number; sent: number }
export interface MailStats {
  days: MailDay[]; totals: { received: number; sent: number; bounced: number };
  users: { email: string; received: number; sent: number }[]; mailboxes: number; unavailable: number; generatedAt: string;
  error?: string;
}
export interface Overview {
  domain: string; domains?: number;
  users: { total: number; active: number; suspended: number; admins: number; twoFactor: number };
  storage: { usedBytes: number; quotaBytes: number; unlimited: number };
  groups: number; sharedInboxes: number; mail: MailStats;
  dns: { records: DnsRecord[]; ok: number; total: number; checkedAt?: string; error?: string };
  twoFactorPolicy: TwoFactorPolicy; requiredWithoutTwoFactor: string[];
  nearQuota: { id: string; email: string; usedBytes: number; quotaBytes: number }[];
  deliverability: { regressions: Regression[] }; dmarcCollecting: boolean;
}
export interface Regression { id: string; label: string; status: CheckStatus; detail: string; since: string }
export type CheckStatus = 'ok' | 'warn' | 'fail' | 'unknown';
export interface DeliverabilityCheck {
  id: string; label: string; required: boolean; status: CheckStatus; detail: string; since?: string; checkedAt?: string;
  regressed?: boolean; regressedSince?: string | null; history: { at: string; status: CheckStatus }[];
}
export interface DmarcSource { ip: string; messages: number; dkimPass: number; spfPass: number; aligned: number; failed: number; actioned: number; lastReport: string }
export interface DmarcSummary {
  enabled: boolean; suggestedAddress?: string; address?: string; rua?: string; reports?: number; lastReportReceived?: string | null;
  lastChecked?: string | null; error?: string | null; days?: number; sources?: DmarcSource[];
}
export interface Deliverability {
  domain: string; checkedAt: string | null; nextCheckAt: string | null; intervalMinutes: number; checks: DeliverabilityCheck[];
  changes: { at: string; id: string; label: string; from: CheckStatus; to: CheckStatus; detail: string }[]; dmarc: DmarcSummary;
}
export interface ErrorGroup {
  fingerprint: string; source: 'client' | 'server'; message: string; stack: string; route: string; version: string; agent: string;
  user: string; count: number; firstSeen: string; lastSeen: string;
}
export interface SystemHealth {
  gateway: { version: string; build: string; startedAt: string; uptimeSeconds: number; production: boolean };
  stalwart: { reachable: boolean; latencyMs: number };
  queue: { available: boolean; messages?: number; reason?: string };
  backup: { configured: boolean; found?: boolean; readable?: boolean; ok?: boolean; at?: string | null; ageHours?: number | null; file?: string; bytes?: number; encrypted?: boolean; verified?: boolean; lastError?: { at: string; error: string } | null };
  errors: { groups: ErrorGroup[]; last24h: number; retentionDays: number };
}
export type TwoFactorPolicy = 'off' | 'admins' | 'everyone';
export interface SecurityPolicy {
  twoFactor: TwoFactorPolicy; minPasswordLength: number; available: boolean; protectsMailApps: boolean;
  people: number; withoutTwoFactor: string[]; adminsWithoutTwoFactor: string[];
}
export interface AuditEvent { id: number; at: string; actor: string; action: string; target: string; result: string; ip: string }
export interface Reports {
  days: number; mail: MailStats; signins: { ok: number; failed: number };
  storage: { id: string; email: string; name: string; usedBytes: number; quotaBytes: number | null }[];
}
export interface ImportResult { email: string; id?: string; status: string; message?: string; tempPassword?: string }
export interface SharedInbox { id: string; email: string; name: string; members: string[] }

export class AdminError extends Error {
  constructor(message: string, public readonly status: number, public readonly code?: string) { super(message); }
}

const MESSAGES: Record<string, string> = {
  not_admin: 'Only workspace admins can do this.',
  confirm_mismatch: 'The address you typed doesn’t match.',
  cannot_delete_self: 'You can’t remove your own account.',
  cannot_suspend_self: 'You can’t suspend your own account.',
  already_exists: 'That address is already in use.',
  invalid_local_part: 'Use letters, numbers, dots, dashes or underscores.',
  secret_key_missing: 'Two-step sign-in isn’t available on this server yet (FLLARE_SECRET_KEY is not set).',
};

export async function req<T>(method: string, path: string, body?: unknown, extra: Record<string, string> = {}): Promise<T> {
  const res = await fetch(`/api/v1/admin${path}`, {
    method,
    headers: { ...authHeaders(), ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}), ...extra },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  if (res.status === 204) return undefined as T;
  const json = (await res.json().catch(() => ({}))) as { error?: { code?: string; message?: string } } & T;
  if (!res.ok) {
    const code = json.error?.code;
    const fallback = res.status === 409 ? MESSAGES.already_exists! : res.status === 422 ? MESSAGES.invalid_local_part! : `Request failed (${res.status}).`;
    const raw = json.error?.message;
    throw new AdminError((code && MESSAGES[code]) || (raw ? raw.charAt(0).toUpperCase() + raw.slice(1) + '.' : fallback), res.status, code);
  }
  return json;
}

const id = (s: string) => encodeURIComponent(s);
const qs = (o: Record<string, string | number | undefined>) => {
  const p = Object.entries(o).filter(([, v]) => v !== undefined && v !== '').map(([k, v]) => `${k}=${encodeURIComponent(String(v))}`);
  return p.length ? `?${p.join('&')}` : '';
};

export const admin = {
  me: () => req<{ isAdmin: boolean; domain: string; domains?: string[]; role?: string; serverAdmin?: boolean; operator?: boolean; workspace?: { id: string; name: string; primaryDomain: string } | null }>('GET', '/me'),
  overview: (refresh = false) => req<Overview>('GET', `/overview${refresh ? '?refresh=1' : ''}`),
  users: () => req<AdminUser[]>('GET', '/users'),
  user: (uid: string) => req<UserDetail>('GET', `/users/${id(uid)}`),
  create: (localPart: string, name: string, domain?: string) => req<{ user: AdminUser; tempPassword: string }>('POST', '/users', { localPart, name, ...(domain ? { domain } : {}) }),
  update: (uid: string, patch: { name?: string; quotaBytes?: number | null }) => req<AdminUser>('PATCH', `/users/${id(uid)}`, patch),
  aliases: (uid: string, aliases: string[]) => req<AdminUser>('PUT', `/users/${id(uid)}/aliases`, { aliases }),
  reset: (uid: string) => req<{ tempPassword: string }>('POST', `/users/${id(uid)}/reset-password`, {}),
  suspend: (uid: string) => req<{ signedOut: number }>('POST', `/users/${id(uid)}/suspend`, {}),
  unsuspend: (uid: string) => req<object>('POST', `/users/${id(uid)}/unsuspend`, {}),
  signOut: (uid: string) => req<{ signedOut: number }>('POST', `/users/${id(uid)}/sign-out`, {}),
  resetTwoFactor: (uid: string) => req<{ signedOut: number }>('POST', `/users/${id(uid)}/reset-2fa`, {}),
  remove: (uid: string, email: string) => req<void>('DELETE', `/users/${id(uid)}`, undefined, { 'x-fllare-confirm': email }),
  import: (users: { localPart: string; name: string }[]) => req<{ results: ImportResult[] }>('POST', '/users/import', { users }),
  dns: () => req<{ domain: string; records: DnsRecord[] }>('GET', '/dns'),
  groups: () => req<Group[]>('GET', '/groups'),
  createGroup: (localPart: string, name: string, members: string[]) => req<Group>('POST', '/groups', { localPart, name, members }),
  updateGroup: (gid: string, patch: { name?: string; members?: string[] }) => req<Group>('PUT', `/groups/${id(gid)}`, patch),
  deleteGroup: (gid: string, email: string) => req<void>('DELETE', `/groups/${id(gid)}`, undefined, { 'x-fllare-confirm': email }),
  sharedInboxes: () => req<SharedInbox[]>('GET', '/shared-inboxes'),
  createSharedInbox: (localPart: string, name: string, members: string[]) => req<SharedInbox>('POST', '/shared-inboxes', { localPart, name, members }),
  setSharedMembers: (sid: string, members: string[]) => req<SharedInbox>('PUT', `/shared-inboxes/${id(sid)}/members`, { members }),
  deleteSharedInbox: (sid: string, email: string) => req<void>('DELETE', `/shared-inboxes/${id(sid)}`, undefined, { 'x-fllare-confirm': email }),
  security: () => req<SecurityPolicy>('GET', '/security'),
  setSecurity: (patch: { twoFactor?: TwoFactorPolicy; minPasswordLength?: number }) => req<SecurityPolicy>('PUT', '/security', patch),
  storage: () => req<{ defaultQuotaBytes: number; withoutLimit: string[] }>('GET', '/storage'),
  setStorage: (patch: { defaultQuotaBytes?: number; applyToUnlimited?: boolean }) => req<{ defaultQuotaBytes: number; withoutLimit: string[] }>('PUT', '/storage', patch),
  signins: (o: { email?: string; days?: number } = {}) => req<SignInRow[]>('GET', `/signins${qs(o)}`),
  sessions: () => req<SessionRow[]>('GET', '/sessions'),
  revokeSession: (sid: string) => req<void>('DELETE', `/sessions/${id(sid)}`),
  audit: (o: { actor?: string; action?: string; target?: string; from?: number; to?: number; before?: number; limit?: number }) =>
    req<{ events: AuditEvent[]; actions: string[]; nextBefore: number | null }>('GET', `/audit${qs(o)}`),
  system: () => req<SystemHealth>('GET', '/system'),
  dismissError: (fingerprint: string) => req<void>('DELETE', `/system/errors/${id(fingerprint)}`),
  deliverability: () => req<Deliverability>('GET', '/deliverability'),
  checkDeliverability: () => req<Deliverability>('POST', '/deliverability/check', {}),
  enableDmarc: () => req<DmarcSummary>('PUT', '/dmarc', {}),
  disableDmarc: () => req<void>('DELETE', '/dmarc'),
  fetchDmarc: () => req<{ messages: number; stored: number; duplicates: number; skipped: number; dmarc: DmarcSummary }>('POST', '/dmarc/fetch', {}),
  reports: (days: number, refresh = false) => req<Reports>('GET', `/reports${qs({ days, refresh: refresh ? 1 : undefined })}`),
};

export const LOCAL_PART = /^(?!\.)(?!.*\.$)[a-z0-9._-]{1,64}$/;
