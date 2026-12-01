import { keepPreviousData, useInfiniteQuery, useMutation, useQuery, useQueryClient, type QueryKey } from '@tanstack/react-query';
import { api } from './endpoints';
import { ApiError } from './client';
import { pollWhileActive } from '@/lib/activity';
import { useToast } from '@/lib/toast';
import type * as T from './types';

export const qk = {
  overview: ['overview'] as const,
  signups: (q: T.SignupQuery) => ['signups', q] as const,
  signup: (id: string) => ['signup', id] as const,
  workspaces: (q: T.WorkspaceQuery) => ['workspaces', q] as const,
  workspace: (id: string) => ['workspace', id] as const,
  timeline: (id: string) => ['workspace', id, 'timeline'] as const,
  notes: (id: string) => ['workspace', id, 'notes'] as const,
  health: ['health'] as const,
  settings: ['settings'] as const,
  invites: ['settings', 'invites'] as const,
  blocklist: ['settings', 'blocklist'] as const,
  audit: (q: T.AuditQuery) => ['audit', q] as const,
};

export const useOverview = () => useQuery({ queryKey: qk.overview, queryFn: ({ signal }) => api.overview(signal), refetchInterval: pollWhileActive(60_000) });
export const useHealth = (poll = true) => useQuery({ queryKey: qk.health, queryFn: ({ signal }) => api.health(signal), refetchInterval: poll ? pollWhileActive(30_000) : false });
export const useSignups = (q: T.SignupQuery) => useQuery({ queryKey: qk.signups(q), queryFn: ({ signal }) => api.signups.list(q, signal), placeholderData: keepPreviousData });
export const useSignup = (id: string | null) => useQuery({ queryKey: qk.signup(id ?? ''), queryFn: () => api.signups.get(id!), enabled: !!id });
export const useWorkspaces = (q: T.WorkspaceQuery) => useQuery({ queryKey: qk.workspaces(q), queryFn: ({ signal }) => api.workspaces.list(q, signal), placeholderData: keepPreviousData });
export const useWorkspace = (id: string) => useQuery({ queryKey: qk.workspace(id), queryFn: () => api.workspaces.get(id) });
export const useTimeline = (id: string) => useQuery({ queryKey: qk.timeline(id), queryFn: () => api.workspaces.timeline(id) });
export const useNotes = (id: string) => useQuery({ queryKey: qk.notes(id), queryFn: () => api.workspaces.notes(id) });
export const useSettings = () => useQuery({ queryKey: qk.settings, queryFn: api.settings.get });

/** Audit log pages are cursors (`before` = last event id), so it is an infinite query with a "Load older" button. */
export const useAudit = (q: T.AuditQuery) => useInfiniteQuery({
  queryKey: qk.audit(q),
  queryFn: ({ pageParam, signal }) => api.audit.list({ ...q, before: pageParam }, signal),
  initialPageParam: undefined as number | undefined,
  getNextPageParam: (last) => last.nextBefore ?? undefined,
});

/** Palette search: the API has no global search, so it uses the `q` filter of the workspace and signup lists. */
export const usePaletteSearch = (term: string) => {
  const on = term.trim().length >= 2;
  const ws = useQuery({ queryKey: ['palette', 'ws', term], queryFn: ({ signal }) => api.workspaces.list({ q: term }, signal), enabled: on, staleTime: 10_000 });
  const su = useQuery({ queryKey: ['palette', 'su', term], queryFn: ({ signal }) => api.signups.list({ q: term, limit: 6 }, signal), enabled: on, staleTime: 10_000 });
  return { workspaces: ws.data?.workspaces.slice(0, 6) ?? [], signups: su.data?.signups ?? [], loading: on && (ws.isFetching || su.isFetching), failed: ws.isError && su.isError };
};

export function errorMessage(e: unknown): string {
  if (e instanceof ApiError) return e.requestId ? `${e.message} (ref ${e.requestId})` : e.message;
  return e instanceof Error ? e.message : 'Something went wrong.';
}

type ActionOpts<V, R> = {
  success: string | ((r: R, v: V) => string);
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
