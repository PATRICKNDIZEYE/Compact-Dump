// Operator API v2 layer. These endpoints do not exist on the v1 gateway. Until they do, every page that needs one asks first:
// a 404 means "this server does not have it yet" and the page shows a calm unavailable state. Nothing here ever invents data:
// all sample data lives in mock/ and is only served by the local mock server.
import { keepPreviousData, useQuery, type QueryKey } from '@tanstack/react-query';
import { API, ApiError, request } from './client';
import type { Get, Schemas, Strict } from './types';

export type V2<T> = { available: true; data: T } | { available: false };
type Q = Record<string, string | number | boolean | undefined | null>;

/** GET that turns "no such route" into `{ available: false }` instead of an error. */
export async function v2Get<T>(path: string, query?: Q, signal?: AbortSignal): Promise<V2<T>> {
  try { return { available: true, data: await request<T>(`${API}${path}`, { query, signal }) }; }
  catch (e) { if (e instanceof ApiError && e.status === 404) return { available: false }; throw e; }
}
export const v2Send = <R = void>(method: 'POST' | 'PUT' | 'PATCH' | 'DELETE', path: string, body?: unknown) => request<R>(`${API}${path}`, { method, body: body === undefined && method === 'DELETE' ? undefined : (body ?? {}) });

/** Query hook for a v2 GET. `data` is `V2<T>`; use `<V2State>` to render loading, error and unavailable consistently. */
export function useV2<T>(key: QueryKey, path: string, query?: Q, o: { enabled?: boolean; refetchMs?: number | false; keepPrevious?: boolean } = {}) {
  return useQuery({
    queryKey: ['v2', ...key], queryFn: ({ signal }) => v2Get<T>(path, query, signal), enabled: o.enabled,
    staleTime: 15_000, refetchInterval: o.refetchMs || false, placeholderData: o.keepPrevious ? keepPreviousData : undefined,
  });
}

// ---- Core shapes (staff, roles, approvals), straight from the generated schema.
export type StaffMember = Strict<Schemas['StaffMember']>;
export type StaffList = Get<'/op/v1/staff'>;
export type RolesResponse = Get<'/op/v1/staff/roles'>;
export type Approval = Strict<Schemas['Approval']>;
export type ApprovalStatus = Approval['status'];
export type ApprovalKind = Approval['kind'];
export const APPROVAL_LABEL: Record<ApprovalKind, string> = { 'workspace.delete': 'Delete organization', 'workspace.transfer_ownership': 'Transfer ownership' };
export const APPROVAL_STATUS_LABEL: Record<ApprovalStatus, string> = { pending: 'Awaiting approval', approved: 'Approved and done', rejected: 'Rejected', cancelled: 'Cancelled', expired: 'Expired', failed: 'Approved, but it failed' };

export const v2 = {
  decideApproval: (id: string, decision: 'approve' | 'reject' | 'cancel', note?: string) => v2Send<{ approval: Approval }>('POST', `/approvals/${encodeURIComponent(id)}/${decision}`, { note: note || undefined }),
};

export const useStaff = () => useV2<StaffList>(['staff'], '/staff');
export const useRoles = () => useV2<RolesResponse>(['roles'], '/staff/roles');
/** Four-eyes requests (default pending). `available` false means this server has no approval flow. */
export const useApprovals = (status: ApprovalStatus | 'all' = 'pending') => useV2<{ approvals: Approval[]; ttlSeconds: number }>(['approvals', status], '/approvals', { status }, { refetchMs: 30_000 });
