// Operator API v2 layer. These endpoints do not exist on the v1 gateway. Until they do, every page that needs one asks first:
// a 404 means "this server does not have it yet" and the page shows a calm unavailable state. Nothing here ever invents data:
// all sample data lives in mock/ and is only served by the local mock server.
import { keepPreviousData, useQuery, type QueryKey } from '@tanstack/react-query';
import { API, ApiError, request } from './client';
import type { Role } from '@/lib/permissions';

export type V2<T> = { available: true; data: T } | { available: false };
type Q = Record<string, string | number | boolean | undefined | null>;

/** GET that turns "no such route" into `{ available: false }` instead of an error. */
export async function v2Get<T>(path: string, query?: Q, signal?: AbortSignal): Promise<V2<T>> {
  try { return { available: true, data: await request<T>(`${API}${path}`, { query, signal }) }; }
  catch (e) { if (e instanceof ApiError && e.status === 404) return { available: false }; throw e; }
}
export const v2Send = <R = void>(method: 'POST' | 'PUT' | 'DELETE', path: string, body?: unknown) => request<R>(`${API}${path}`, { method, body: method === 'DELETE' ? undefined : (body ?? {}) });

/** Query hook for a v2 GET. `data` is `V2<T>`; use `<V2State>` to render loading, error and unavailable consistently. */
export function useV2<T>(key: QueryKey, path: string, query?: Q, o: { enabled?: boolean; refetchMs?: number | false; keepPrevious?: boolean } = {}) {
  return useQuery({
    queryKey: ['v2', ...key], queryFn: ({ signal }) => v2Get<T>(path, query, signal), enabled: o.enabled,
    staleTime: 15_000, refetchInterval: o.refetchMs || false, placeholderData: o.keepPrevious ? keepPreviousData : undefined,
  });
}

// ---- Core v2 shapes (staff, roles, approvals). Area-specific shapes live in src/lib/api/v2/*.ts.
export type StaffMember = { email: string; role: Role; twoFactor: boolean; status: 'active' | 'disabled'; lastSignInAt: string | null };
export type RoleDef = { id: Role; label: string; summary: string };
export type PermissionDef = { id: string; label: string; group: string; roles: Role[] };
export type RolesResponse = { roles: RoleDef[]; permissions: PermissionDef[] };

export type ApprovalAction = 'workspace.delete' | 'workspace.transfer_ownership';
export type ApprovalStatus = 'pending' | 'executed' | 'rejected' | 'cancelled' | 'expired';
export type Approval = {
  id: string; action: ApprovalAction; status: ApprovalStatus;
  workspaceId: string; workspaceName: string; params: { email?: string };
  reason: string; requestedBy: string; requestedAt: string; expiresAt: string;
  decidedBy: string | null; decidedAt: string | null; note: string | null;
};
export const APPROVAL_LABEL: Record<ApprovalAction, string> = { 'workspace.delete': 'Delete organization', 'workspace.transfer_ownership': 'Transfer ownership' };

export const v2 = {
  staff: () => v2Get<{ staff: StaffMember[]; source: string }>('/staff'),
  roles: () => v2Get<RolesResponse>('/roles'),
  approvals: (status?: ApprovalStatus) => v2Get<{ approvals: Approval[] }>('/approvals', { status }),
  requestApproval: (v: { action: ApprovalAction; workspaceId: string; reason: string; params?: { email?: string } }) => v2Send<Approval>('POST', '/approvals', v),
  decideApproval: (id: string, decision: 'approve' | 'reject' | 'cancel', note?: string) => v2Send<Approval>('POST', `/approvals/${encodeURIComponent(id)}/${decision}`, { note: note || undefined }),
};

export const useStaff = () => useV2<{ staff: StaffMember[]; source: string }>(['staff'], '/staff');
export const useRoles = () => useV2<RolesResponse>(['roles'], '/roles');
/** Pending approvals. `available` false means this server has no four-eyes approval flow yet. */
export const useApprovals = (status: ApprovalStatus | undefined = 'pending') => useV2<{ approvals: Approval[] }>(['approvals', status ?? 'all'], '/approvals', { status }, { refetchMs: 30_000 });
