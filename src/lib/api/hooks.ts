import { keepPreviousData, useMutation, useQuery, useQueryClient, type QueryKey } from '@tanstack/react-query';
import { api } from './endpoints';
import { ApiError } from './client';
import { useToast } from '@/lib/toast';
import type * as T from './types';

export const qk = {
  overview: ['overview'] as const,
  signups: (q: T.SignupQuery) => ['signups', q] as const,
  signup: (id: string) => ['signup', id] as const,
  workspaces: (q: T.WorkspaceQuery) => ['workspaces', q] as const,
  workspace: (id: string) => ['workspace', id] as const,
  health: ['health'] as const,
  signupMode: ['settings', 'signup'] as const,
  invites: ['settings', 'invites'] as const,
  blocklist: ['settings', 'blocklist'] as const,
  operators: ['settings', 'operators'] as const,
  audit: (q: T.AuditQuery) => ['audit', q] as const,
  search: (q: string) => ['search', q] as const,
};

export const useOverview = () => useQuery({ queryKey: qk.overview, queryFn: ({ signal }) => api.overview(signal), refetchInterval: 60_000 });
export const useHealth = (poll = true) => useQuery({ queryKey: qk.health, queryFn: ({ signal }) => api.health(signal), refetchInterval: poll ? 30_000 : false });
export const useSignups = (q: T.SignupQuery) => useQuery({ queryKey: qk.signups(q), queryFn: ({ signal }) => api.signups.list(q, signal), placeholderData: keepPreviousData });
export const useSignup = (id: string | null) => useQuery({ queryKey: qk.signup(id ?? ''), queryFn: () => api.signups.get(id!), enabled: !!id });
export const useWorkspaces = (q: T.WorkspaceQuery) => useQuery({ queryKey: qk.workspaces(q), queryFn: ({ signal }) => api.workspaces.list(q, signal), placeholderData: keepPreviousData });
export const useWorkspace = (id: string) => useQuery({ queryKey: qk.workspace(id), queryFn: () => api.workspaces.get(id) });
export const useAudit = (q: T.AuditQuery) => useQuery({ queryKey: qk.audit(q), queryFn: ({ signal }) => api.audit.list(q, signal), placeholderData: keepPreviousData });
export const useSearch = (q: string) => useQuery({ queryKey: qk.search(q), queryFn: ({ signal }) => api.search(q, signal), enabled: q.trim().length >= 2, staleTime: 10_000 });

export function errorMessage(e: unknown): string {
  if (e instanceof ApiError) return e.requestId ? `${e.message} (ref ${e.requestId})` : e.message;
  return e instanceof Error ? e.message : 'Something went wrong.';
}

type ActionOpts<V, R> = {
  /** Toast text on success. */
  success: string | ((r: R, v: V) => string);
  /** Query keys to refetch afterwards. */
  invalidate?: QueryKey[];
  /** Dialogs show the error inline, so they turn the toast off. */
  toastError?: boolean;
};

/** One shape for every operator action: real pending state, success toast, error surfaced, caches refreshed. */
export function useAction<V = void, R = unknown>(fn: (v: V) => Promise<R>, o: ActionOpts<V, R>) {
  const qc = useQueryClient(); const toast = useToast();
  return useMutation<R, unknown, V>({
    mutationFn: fn,
    onSuccess: async (r, v) => {
      await Promise.all((o.invalidate ?? []).map((k) => qc.invalidateQueries({ queryKey: k })));
      toast.success(typeof o.success === 'function' ? o.success(r, v) : o.success);
    },
    onError: (e) => { if (o.toastError !== false) toast.error(errorMessage(e)); },
  });
}
