// Mail operations (Operator API): queue, deliverability, suppressions. Types come from docs/operator-api.yaml.
import { useV2, v2Send } from '@/lib/api/v2';
import type { Get, Schemas, Strict } from '@/lib/api/types';

type Org = { id: string; name: string };
export type QueueSummary = Omit<Strict<Schemas['QueueSummary']>, 'live'> & { live: QueueLive };
export type QueueLive = { available: false; reason: string } | { available: true; reason?: string; messages: number; read: number; complete: boolean; recipients: number; deferred: number; failed: number; oldestAt: string | null; oldestAgeSeconds: number | null;
  byDestination: { domain: string; recipients: number; deferred: number }[]; bySender: { organization: Org | null; messages: number }[]; reasons: { reason: string; recipients: number; example: string }[] };
export type QueuedMessage = Strict<Schemas['QueuedMessage']>;
export type QueueMessages = { total: number; read: number; matched: number; messages: QueuedMessage[] };
export type RecipientStatus = Strict<Schemas['RecipientStatus']>;
export const useQueue = (hours = 24) => useV2<QueueSummary>(['queue', hours], '/queue', { hours }, { refetchMs: 30_000 });
export const useQueueMessages = (f: { domain?: string; status?: RecipientStatus; sender?: string; limit?: number }) => useV2<QueueMessages>(['queue', 'messages', f], '/queue/messages', f, { keepPrevious: true, refetchMs: 30_000 });
export const useQueueMessage = (id: string | null) => useV2<{ message: QueuedMessage }>(['queue', 'message', id], `/queue/messages/${encodeURIComponent(id ?? '')}`, undefined, { enabled: !!id });
export const queueApi = {
  retry: (id: string, reason?: string) => v2Send<{ message: QueuedMessage | null }>('POST', `/queue/messages/${encodeURIComponent(id)}/retry`, { reason: reason || undefined }),
  cancel: (id: string, reason: string) => v2Send('DELETE', `/queue/messages/${encodeURIComponent(id)}`, { reason }),
};

export type BounceClass = Strict<Schemas['BounceClass']>;
export type Level = 'ok' | 'warning' | 'critical' | 'low_volume' | 'no_data';
export type MailStats = { available?: boolean; reason?: string; delivered?: number; bounced?: number; hardBounced?: number; complaints: number; bounceRate?: number | null; hardBounceRate?: number | null; complaintRate?: number | null; bounceLevel?: Level; complaintLevel?: Level };
export type Deliverability = {
  days: number; generatedAt: string; platform: MailStats;
  thresholds: { complaintWarning: number; complaintCritical: number; bounceWarning: number; bounceCritical: number; minimumVolume: number; source?: string };
  bounceClasses: { class: BounceClass; label: string; count: number; action: string }[];
  organizations: (MailStats & { organization: Org; dnsRegressions: number })[];
  domains: (MailStats & { domain: string })[];
  dmarc: { domain: string; organization: Org | null; reports: number; lastReportAt: string | null; messages: number; passing: number; passRate: number | null }[];
  blocklists: { lastCheckedAt: string | null; listedTargets: number; incompleteTargets: number };
  sources: { deliveryEvents: { connected: boolean; secretConfigured: boolean; lastEventAt: string | null }; complaints?: { lastPolledAt?: string | null } };
};
export type DeliveryEvent = Strict<Schemas['DeliveryEvent']>;
export type Blocklists = Omit<Strict<Schemas['Blocklists']>, 'targets'> & { targets: { target: string; kind: 'ip' | 'domain'; status: 'clean' | 'listed' | 'incomplete'; results: { list: string; name: string; status: 'clean' | 'listed' | 'error'; answer: string; detail: string; checkedAt: string; listedSince: string | null; lookupUrl?: string }[] }[] };
export type Complaint = Get<'/op/v1/deliverability/complaints'>['complaints'][number];
export const useDeliverability = (days: number) => useV2<Deliverability>(['deliverability', days], '/deliverability', { days });
export const useBounces = () => useV2<{ events: DeliveryEvent[]; nextBefore: number | null; retentionDays: number }>(['deliverability', 'events'], '/deliverability/events', { kind: 'bounced', limit: 10 });
export const useComplaints = () => useV2<{ complaints: Complaint[] }>(['deliverability', 'complaints'], '/deliverability/complaints', { limit: 10 });
export const useBlocklists = () => useV2<Blocklists>(['deliverability', 'blocklists'], '/deliverability/blocklists');
export const blocklistApi = { check: () => v2Send<Blocklists>('POST', '/deliverability/blocklists/check') };

export type Suppression = Omit<Strict<Schemas['Suppression']>, 'organization'> & { organization: Org | null };
export type SuppressionReason = Suppression['reason'];
export type SuppressionList = { total: number; counts: Record<string, number>; suppressions: Suppression[]; enforcement: string };
export type SuppressionQuery = { q?: string; reason?: SuppressionReason; workspace?: string; limit?: number; offset?: number };
export const useSuppressions = (q: SuppressionQuery) => useV2<SuppressionList>(['suppressions', q], '/suppressions', { ...q }, { keepPrevious: true });
export const suppressionApi = {
  add: (v: { workspaceId: string; address: string; reason: string }) => v2Send<{ suppression: Suppression }>('POST', '/suppressions', v),
  remove: (s: Suppression, reason: string) => v2Send('DELETE', `/suppressions/${encodeURIComponent(s.workspaceId)}/${encodeURIComponent(s.address)}`, { reason }),
};

export const REASONS: SuppressionReason[] = ['hard_bounce', 'complaint', 'manual'];
export const REASON_LABEL: Record<SuppressionReason, string> = { hard_bounce: 'Hard bounce', complaint: 'Spam complaint', manual: 'Added by staff' };
export const REASON_HELP: Record<SuppressionReason, string> = { hard_bounce: 'The address does not exist or refuses mail for good.', complaint: 'The person marked mail from this organization as spam.', manual: 'Added by a staff member. Stays until removed.' };

export const BOUNCE_LABEL: Record<string, string> = { invalid_address: 'Invalid address', invalid_domain: 'Invalid domain', mailbox_unavailable: 'Mailbox unavailable', reputation: 'Reputation', content: 'Content', technical: 'Technical', unclassified: 'Unclassified' };
export const FEEDBACK_LABEL: Record<string, string> = { abuse: 'Marked as spam', authFailure: 'Authentication failure', fraud: 'Fraud', notSpam: 'Marked not spam', virus: 'Virus', other: 'Other' };
export const STATUS_LABEL: Record<RecipientStatus, string> = { scheduled: 'Waiting for its turn', completed: 'Delivered', temporary_failure: 'Deferred, will retry', permanent_failure: 'Failed for good' };
export const LEVEL_LABEL: Record<Level, string> = { ok: 'Healthy', warning: 'Warning', critical: 'Critical', low_volume: 'Too little mail to judge', no_data: 'No data yet' };
export const levelTone = (l: Level | undefined): 'ok' | 'warn' | 'bad' | 'neutral' => (l === 'ok' ? 'ok' : l === 'warning' ? 'warn' : l === 'critical' ? 'bad' : 'neutral');

/** Seconds as "3 min", "2 h 10 min", "1 d 4 h". */
export function formatAge(sec: number | null | undefined): string {
  if (sec === null || sec === undefined) return '—';
  if (sec < 60) return `${Math.round(sec)} s`;
  const m = Math.floor(sec / 60); if (m < 60) return `${m} min`;
  const h = Math.floor(m / 60); if (h < 24) return m % 60 ? `${h} h ${m % 60} min` : `${h} h`;
  const d = Math.floor(h / 24); return h % 24 ? `${d} d ${h % 24} h` : `${d} d`;
}
/** Plain words for the failure types the engine reports. */
const ERR_TYPE: Record<string, string> = { dnsError: 'Could not look up the receiving server', unexpectedResponse: 'The receiving server answered unexpectedly', connectionError: 'Could not connect to the receiving server', tlsError: 'Secure connection failed', daneError: 'DANE check failed', mtaStsError: 'MTA-STS check failed', rateLimited: 'The receiving server is limiting how fast we send', concurrencyLimited: 'Too many connections to the receiving server', io: 'Network error', encryptionError: 'Encryption error' };
export const errorType = (t: string | null | undefined) => (t ? (ERR_TYPE[t] ?? t) : 'Waiting for the next attempt');
export const sharePct = (n: number, total: number) => (total > 0 ? Math.round((n / total) * 100) : 0);
export const formatRate = (r: number | null | undefined, digits = 2) => (r === null || r === undefined ? '—' : `${r.toFixed(digits).replace(/\.?0+$/, '')}%`);
