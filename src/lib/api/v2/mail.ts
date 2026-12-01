// Mail operations (Operator API v2): delivery queue, deliverability, suppressions. Shapes are the contract the v2 gateway must match.
import { useV2, v2Send } from '@/lib/api/v2';

export type QueueDestination = { domain: string; messages: number; oldestAgeSeconds: number; topReason: string };
export type MailQueue = {
  checkedAt: string; messages: number; oldestAgeSeconds: number; alertAbove: number;
  sent: { last24h: number; last7d: number };
  byDestination: QueueDestination[];
  byOrganization: { workspaceId: string; name: string; messages: number }[];
};
export const useMailQueue = () => useV2<MailQueue>(['mail', 'queue'], '/mail/queue', undefined, { refetchMs: 30_000 });

export type BounceClass = { id: string; label: string; count: number; suggestedAction: string };
export type Deliverability = {
  checkedAt: string;
  thresholds: { complaintWarn: number; complaintCritical: number };
  /** Percent of delivered mail reported as spam (0.04 means 0.04%). */
  complaintRate: number; hardBounceRate: number;
  blocklist: { listed: number; monitored: number };
  authentication: { passing: number; total: number };
  trend: { day: string; complaintRate: number; hardBounceRate: number; delivered: number; deferred: number }[];
  bounceClasses: BounceClass[];
  atRisk: { workspaceId: string; name: string; domain: string; sent7d: number; complaintRate: number; bounceRate: number; regression: string | null }[];
  rbl: { target: string; kind: 'ip' | 'domain'; checkedAt: string; listed: boolean }[];
};
export const useDeliverability = () => useV2<Deliverability>(['mail', 'deliverability'], '/deliverability', { scope: 'platform' });

export type SuppressionReason = 'hard_bounce' | 'soft_bounce' | 'complaint' | 'manual';
export type SuppressionScope = 'platform' | 'organization' | 'domain';
export type Suppression = {
  id: string; address: string; reason: SuppressionReason; scope: SuppressionScope;
  workspaceId: string | null; workspaceName: string | null; createdAt: string; expiresAt: string | null; note: string; readOnly: boolean;
};
export type SuppressionList = { total: number; limit: number; offset: number; counts: Record<SuppressionReason, number>; suppressions: Suppression[] };
export type SuppressionQuery = { q?: string; reason?: SuppressionReason; scope?: SuppressionScope; limit?: number; offset?: number };
export const useSuppressions = (q: SuppressionQuery) => useV2<SuppressionList>(['mail', 'suppressions', q], '/suppressions', { ...q }, { keepPrevious: true });
export const suppressionApi = {
  add: (v: { address: string; note?: string }) => v2Send<Suppression>('POST', '/suppressions', { address: v.address, reason: 'manual', note: v.note ?? '' }),
  remove: (id: string) => v2Send('DELETE', `/suppressions/${encodeURIComponent(id)}`),
};

export const REASONS: SuppressionReason[] = ['hard_bounce', 'soft_bounce', 'complaint', 'manual'];
export const REASON_LABEL: Record<SuppressionReason, string> = { hard_bounce: 'Hard bounce', soft_bounce: 'Soft bounce', complaint: 'Spam complaint', manual: 'Added by staff' };
export const REASON_HELP: Record<SuppressionReason, string> = {
  hard_bounce: 'The address does not exist. Kept for 7 days, longer if the domain itself is gone.', soft_bounce: 'The mailbox was full or busy. Kept for 24 hours.',
  complaint: 'The person marked mail as spam. Never expires and cannot be removed here.', manual: 'Added by a staff member. Stays until removed.',
};
export const SCOPE_LABEL: Record<SuppressionScope, string> = { platform: 'Whole platform', organization: 'One organization', domain: 'One sending domain' };

/** Seconds as "3 min", "2 h 10 min", "1 d 4 h". */
export function formatAge(sec: number): string {
  if (sec < 60) return `${Math.round(sec)} s`;
  const m = Math.floor(sec / 60); if (m < 60) return `${m} min`;
  const h = Math.floor(m / 60); if (h < 24) return m % 60 ? `${h} h ${m % 60} min` : `${h} h`;
  const d = Math.floor(h / 24); return h % 24 ? `${d} d ${h % 24} h` : `${d} d`;
}
/** Plain words for the deferral reasons the engine reports. */
export const DEFER_REASON: Record<string, string> = {
  rate_limited: 'The receiving server is limiting how fast we send', greylisted: 'Greylisted: asked to try again later', mailbox_busy: 'Recipient mailbox is busy or full',
  connection_timeout: 'Connection to the receiving server timed out', dns_failure: 'Could not look up the receiving server',
};
export const deferReason = (r: string) => DEFER_REASON[r] ?? r.replace(/_/g, ' ').replace(/^./, (c) => c.toUpperCase());
/** Share of a total, as a whole percent. */
export const sharePct = (n: number, total: number) => (total > 0 ? Math.round((n / total) * 100) : 0);
export type RateTone = 'ok' | 'warn' | 'bad';
export const complaintTone = (rate: number, t: { complaintWarn: number; complaintCritical: number }): RateTone => (rate >= t.complaintCritical ? 'bad' : rate >= t.complaintWarn ? 'warn' : 'ok');
