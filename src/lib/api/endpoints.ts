import { API, download, request } from './client';
import type * as T from './types';

const id = encodeURIComponent;
const p = (path: string) => `${API}${path}`;
const post = <R = void>(path: string, body?: unknown) => request<R>(p(path), { method: 'POST', body: body ?? {} });

export const api = {
  auth: {
    /** `code` may be empty: a correct password then answers 401 two_factor_required, which tells the UI to ask for the code. */
    login: (email: string, password: string, code: string) => request<T.Session>(p('/auth/login'), { method: 'POST', body: { email, password, code } }),
    me: () => request<T.Session>(p('/auth/me')),
    logout: () => post('/auth/logout'),
  },
  overview: (signal?: AbortSignal) => request<T.Overview>(p('/overview'), { signal }),
  signups: {
    list: (q: T.SignupQuery, signal?: AbortSignal) => request<T.SignupList>(p('/signups'), { query: q, signal }),
    get: (sid: string) => request<T.SignupDetail>(p(`/signups/${id(sid)}`)),
    exportCsv: (q: T.SignupQuery) => download(p('/signups.csv'), { ...q, limit: undefined, offset: undefined }, 'compact-signups.csv'),
    resend: (sid: string) => post<T.Delivery>(`/signups/${id(sid)}/resend`),
    block: (sid: string, kind: 'email' | 'domain', note?: string) => post<{ kind: string; value: string }>(`/signups/${id(sid)}/block`, { kind, note: note || undefined }),
    approve: (sid: string) => post<T.ApproveResult>(`/signups/${id(sid)}/approve`),
  },
  workspaces: {
    list: (q: T.WorkspaceQuery, signal?: AbortSignal) => request<T.WorkspaceList>(p('/workspaces'), { query: q, signal }),
    get: (wid: string) => request<T.WorkspaceDetail>(p(`/workspaces/${id(wid)}`)),
    timeline: (wid: string) => request<{ events: T.TimelineEvent[] }>(p(`/workspaces/${id(wid)}/timeline`), { query: { limit: 200 } }),
    notes: (wid: string) => request<{ notes: T.Note[] }>(p(`/workspaces/${id(wid)}/notes`)),
    addNote: (wid: string, text: string) => post<{ notes: T.Note[] }>(`/workspaces/${id(wid)}/notes`, { text }),
    exportCsv: (q: T.WorkspaceQuery) => download(p('/workspaces.csv'), { ...q }, 'compact-workspaces.csv'),
    suspend: (wid: string, reason: string) => post<T.ActionResult & { sessionsEnded: number }>(`/workspaces/${id(wid)}/suspend`, { reason }),
    restore: (wid: string) => post<T.ActionResult>(`/workspaces/${id(wid)}/restore`),
    extendClaim: (wid: string, days: number) => post<T.ActionResult & { claimExpiresAt: string }>(`/workspaces/${id(wid)}/extend-claim`, { days }),
    resetOwnerAccess: (wid: string, resetTwoFactor: boolean) => post<T.ActionResult & { sentTo: string; delivery: string; twoFactorReset: boolean }>(`/workspaces/${id(wid)}/reset-owner-access`, { resetTwoFactor }),
    /** Four eyes: answers 202 with a pending approval; a second Owner approves it under Staff. */
    transferOwnership: (wid: string, email: string, reason: string) => post<{ approval: T.Approval }>(`/workspaces/${id(wid)}/transfer-ownership`, { email, reason }),
    /** Soft-delete. The gateway wants the exact workspace name in a header on top of the click. */
    softDelete: (wid: string, name: string, reason: string) => request<{ approval: T.Approval }>(p(`/workspaces/${id(wid)}`), { method: 'DELETE', headers: { 'x-fllare-confirm': encodeHeader(name) }, body: { reason } }),
    undelete: (wid: string) => post<T.ActionResult>(`/workspaces/${id(wid)}/undelete`),
  },
  health: (signal?: AbortSignal) => request<T.Health>(p('/system'), { signal }),
  dismissError: (fingerprint: string) => request<void>(p(`/system/errors/${id(fingerprint)}`), { method: 'DELETE' }),
  settings: {
    get: () => request<T.Settings>(p('/settings')),
    setSignupMode: (mode: T.SignupMode | null) => request<T.Settings>(p('/settings/signup-mode'), { method: 'PUT', body: { mode } }),
    invites: () => request<{ invites: T.Invite[]; signupMode: string }>(p('/invites')),
    createInvite: (v: { note?: string; days?: number; email?: string }) => post<T.CreatedInvite>('/invites', v),
    revokeInvite: (iid: string) => request<void>(p(`/invites/${id(iid)}`), { method: 'DELETE' }),
    blocklist: () => request<T.BlocklistResponse>(p('/blocklist')),
    addBlock: (kind: T.BlockKind, value: string, note?: string) => post<{ entries: T.BlockEntry[] }>('/blocklist', { kind, value, note: note || undefined }),
    removeBlock: (kind: T.BlockKind, value: string) => request<void>(p(`/blocklist/${id(kind)}/${id(value)}`), { method: 'DELETE' }),
  },
  audit: {
    list: (q: T.AuditQuery & { before?: number; limit?: number }, signal?: AbortSignal) => request<T.AuditPage>(p('/audit'), { query: { ...q, limit: q.limit ?? 50 }, signal }),
    exportCsv: (q: T.AuditQuery) => download(p('/audit.csv'), { ...q }, 'compact-audit-log.csv'),
  },
};

/** HTTP header values must be Latin-1: workspace names with other characters are sent percent-encoded only when needed. */
export function encodeHeader(name: string): string {
  // eslint-disable-next-line no-control-regex
  return /^[\x20-\x7e]*$/.test(name) ? name : unescape(encodeURIComponent(name));
}
