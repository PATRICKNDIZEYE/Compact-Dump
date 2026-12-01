// Trust and safety (Operator API): abuse cases, sending limits, restrictions. Types come from docs/operator-api.yaml.
import { useV2, v2Send } from '../v2';
import type { Schemas, Strict } from '../types';

type Org = { id: string; name: string };
export type AbuseCase = Omit<Strict<Schemas['AbuseCase']>, 'organization'> & { organization: Org | null };
export type AbuseStatus = AbuseCase['status'];
export type AbuseCategory = Schemas['AbuseCategory'];
export type AbuseNote = Strict<Schemas['Note']>;
export type AbuseList = { cases: AbuseCase[]; counts: Record<string, number>; intake: { mailbox: string | null; lastPolledAt: string | null } };
export type AbuseQuery = { status?: AbuseStatus; category?: AbuseCategory; q?: string; limit?: number };

export const STATUSES: AbuseStatus[] = ['open', 'investigating', 'resolved', 'dismissed'];
export const ABUSE_STATUS_LABEL: Record<AbuseStatus, string> = { open: 'Open', investigating: 'Investigating', resolved: 'Resolved', dismissed: 'Dismissed' };
export const CATEGORY_LABEL: Record<AbuseCategory, string> = { spam: 'Spam', phishing: 'Phishing', malware: 'Malware', account_compromise: 'Compromised account', copyright: 'Copyright', other: 'Other' };
export const SOURCE_LABEL: Record<AbuseCase['source'], string> = { mailbox: 'Abuse mailbox', manual: 'Opened by staff' };

export const useAbuseCases = (q: AbuseQuery) => useV2<AbuseList>(['abuse', q], '/abuse', q, { keepPrevious: true });
export const useAbuseCase = (id: number | null) => useV2<{ case: AbuseCase; notes: AbuseNote[] }>(['abuse', 'case', id], `/abuse/${id}`, undefined, { enabled: id !== null });
export const abuseApi = {
  open: (v: { subject: string; summary?: string; reporter?: string; workspaceId?: string; category?: AbuseCategory }) => v2Send<{ case: AbuseCase }>('POST', '/abuse', v),
  patch: (id: number, v: Partial<{ status: AbuseStatus; assignee: string | null; workspaceId: string | null; category: AbuseCategory; outcome: string }>) => v2Send<{ case: AbuseCase }>('PATCH', `/abuse/${id}`, v),
  note: (id: number, text: string) => v2Send<{ notes: AbuseNote[] }>('POST', `/abuse/${id}/notes`, { text }),
};

export type LimitPair = { daily: number; hourly: number };
export type Tier = 'unverified' | 'new' | 'established';
export type OrgLimits = { tier: Tier; daily: number; hourly: number; tierDefault: LimitPair; override: { daily: number | null; hourly: number | null; reason: string; setBy: string; setAt: string } | null; usage: { lastHour: number; last24h: number } };
export type LimitDefaults = { unverified: LimitPair; new: LimitPair; established: LimitPair; newDays: number };
export type LimitsResponse = { defaults: LimitDefaults; organizations: { id: string; name: string; primaryDomain: string; status: string; limits: OrgLimits }[]; enforcement: string };
export const TIER_LABEL: Record<Tier, string> = { unverified: 'Domain not proven', new: 'New', established: 'Established' };
export const useLimits = () => useV2<LimitsResponse>(['limits'], '/limits');
export const limitsApi = {
  setOrg: (id: string, v: { daily: number | null; hourly: number | null; reason: string }) => v2Send<{ limits: OrgLimits }>('PUT', `/workspaces/${encodeURIComponent(id)}/limits`, v),
  resetOrg: (id: string, reason: string) => v2Send<{ limits: OrgLimits }>('DELETE', `/workspaces/${encodeURIComponent(id)}/limits`, { reason }),
  setDefaults: (v: Partial<LimitDefaults> & { reason: string }) => v2Send<{ defaults: LimitDefaults }>('PUT', '/limits/defaults', v),
};

export type Restrictions = {
  signupBlocks: Strict<Schemas['BlockEntry']>[];
  suspendedOrganizations: { id: string; name: string; primaryDomain: string; kind: 'suspended' | 'claim_expired'; suspension: { at: string | null; by: string | null; reason: string | null } | null }[];
  suspendedPeople: { email: string; suspendedAt: string; suspendedBy: string; source: 'workspace_admin' }[];
  sendingLimitOverrides: { id: string; name: string; primaryDomain: string; limits: OrgLimits }[];
};
export const useRestrictions = () => useV2<Restrictions>(['restrictions'], '/restrictions');

/** Parses a limit field: empty means "the tier's default" (null); anything else must be a whole number from 0 to 1,000,000. */
export function parseLimit(v: string): { ok: true; value: number | null } | { ok: false } {
  const t = v.trim(); if (t === '') return { ok: true, value: null };
  if (!/^\d+$/.test(t)) return { ok: false };
  const n = Number(t); return n <= 1_000_000 ? { ok: true, value: n } : { ok: false };
}
