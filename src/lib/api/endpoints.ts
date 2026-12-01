import { request, download } from './client';
import type * as T from './types';

const id = encodeURIComponent;
const post = <R = void>(path: string, body?: unknown) => request<R>(path, { method: 'POST', body: body ?? {} });

const signupQuery = (q: T.SignupQuery) => ({ ...q, status: q.status });

export const api = {
  auth: {
    login: (email: string, password: string) => post<T.LoginChallenge>('/auth/login', { email, password }),
    totp: (challenge_id: string, code: string) => post<T.Session>('/auth/totp', { challenge_id, code }),
    session: () => request<T.Session>('/auth/session'),
    logout: () => post('/auth/logout'),
  },
  overview: (signal?: AbortSignal) => request<T.Overview>('/overview', { signal }),
  search: (q: string, signal?: AbortSignal) => request<{ hits: T.SearchHit[] }>('/search', { query: { q }, signal }),
  signups: {
    list: (q: T.SignupQuery, signal?: AbortSignal) => request<T.Page<T.Signup>>('/signups', { query: signupQuery(q), signal }),
    get: (sid: string) => request<T.SignupDetail>(`/signups/${id(sid)}`),
    exportCsv: (q: T.SignupQuery) => download('/signups/export.csv', signupQuery({ ...q, page: undefined, page_size: undefined }), 'fllare-signups.csv'),
    resend: (sid: string) => post(`/signups/${id(sid)}/resend-verification`),
    block: (sid: string, reason: string) => post(`/signups/${id(sid)}/block`, { reason }),
    approve: (sid: string) => post(`/signups/${id(sid)}/approve`),
    inviteCode: (sid: string, note?: string) => post<T.CreatedInviteCode>(`/signups/${id(sid)}/invite-code`, { note }),
  },
  workspaces: {
    list: (q: T.WorkspaceQuery, signal?: AbortSignal) => request<T.Page<T.Workspace>>('/workspaces', { query: q, signal }),
    get: (wid: string) => request<T.WorkspaceDetail>(`/workspaces/${id(wid)}`),
    addNote: (wid: string, body: string) => post<T.Note>(`/workspaces/${id(wid)}/notes`, { body }),
    suspend: (wid: string, reason: string) => post(`/workspaces/${id(wid)}/suspend`, { reason }),
    restore: (wid: string) => post(`/workspaces/${id(wid)}/restore`),
    extendDomainClaim: (wid: string, domain: string, days: number) => post(`/workspaces/${id(wid)}/domains/${id(domain)}/extend-claim`, { days }),
    resetOwnerAccess: (wid: string) => post(`/workspaces/${id(wid)}/reset-owner-access`),
    transferOwnership: (wid: string, new_owner_id: string) => post(`/workspaces/${id(wid)}/transfer-ownership`, { new_owner_id }),
    softDelete: (wid: string, confirm_name: string) => post(`/workspaces/${id(wid)}/delete`, { confirm_name }),
    undelete: (wid: string) => post(`/workspaces/${id(wid)}/undelete`),
  },
  health: (signal?: AbortSignal) => request<T.Health>('/system/health', { signal }),
  settings: {
    signup: () => request<T.SignupSettings>('/settings/signup'),
    setSignupMode: (mode: T.SignupMode) => request<T.SignupSettings>('/settings/signup', { method: 'PUT', body: { mode } }),
    invites: () => request<{ items: T.InviteCode[] }>('/settings/invite-codes'),
    createInvite: (note: string, days: number | null) => post<T.CreatedInviteCode>('/settings/invite-codes', { note, days }),
    revokeInvite: (cid: string) => post(`/settings/invite-codes/${id(cid)}/revoke`),
    blocklist: () => request<{ items: T.BlockEntry[] }>('/settings/blocklist'),
    addBlock: (kind: T.BlockKind, value: string, reason: string) => post<T.BlockEntry>('/settings/blocklist', { kind, value, reason }),
    removeBlock: (bid: string) => request<void>(`/settings/blocklist/${id(bid)}`, { method: 'DELETE' }),
    operators: () => request<{ items: T.Operator[] }>('/settings/operators'),
  },
  audit: {
    list: (q: T.AuditQuery, signal?: AbortSignal) => request<T.Page<T.AuditEntry>>('/audit', { query: q, signal }),
    exportCsv: (q: T.AuditQuery) => download('/audit/export.csv', { ...q, page: undefined, page_size: undefined }, 'fllare-audit-log.csv'),
  },
};
