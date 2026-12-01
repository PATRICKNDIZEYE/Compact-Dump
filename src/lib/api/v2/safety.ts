// Trust and safety (Operator API v2): abuse reports and sending limits.
import { useV2, v2Send } from '../v2';

export type AbuseSource = 'feedback_loop' | 'abuse_mailbox' | 'detection' | 'staff';
export type AbuseStatus = 'open' | 'investigating' | 'resolved';
export type AbuseOutcome = 'no_action' | 'warned' | 'limited' | 'suspended';
export type AbuseReport = {
  id: string; source: AbuseSource; summary: string; status: AbuseStatus;
  workspaceId: string | null; workspaceName: string | null; outcome: AbuseOutcome | null;
  assignee: string | null; openedAt: string; updatedAt: string;
};
export type AbuseList = { total: number; limit: number; offset: number; counts: Record<AbuseStatus, number>; reports: AbuseReport[] };
export type AbuseQuery = { status?: AbuseStatus; q?: string; limit?: number; offset?: number };

export const SOURCE_LABEL: Record<AbuseSource, string> = { feedback_loop: 'Provider feedback loop', abuse_mailbox: 'Abuse mailbox', detection: 'Automatic detection', staff: 'Reported by staff' };
export const OUTCOME_LABEL: Record<AbuseOutcome, string> = { no_action: 'No action needed', warned: 'Customer warned', limited: 'Sending limited', suspended: 'Organization suspended' };
export const ABUSE_STATUS_LABEL: Record<AbuseStatus, string> = { open: 'Open', investigating: 'Investigating', resolved: 'Resolved' };

export const useAbuseReports = (q: AbuseQuery) => useV2<AbuseList>(['abuse', q], '/abuse-reports', q, { keepPrevious: true });
export const setAbuseStatus = (id: string, v: { status: AbuseStatus; outcome?: AbuseOutcome; note?: string }) => v2Send<AbuseReport>('POST', `/abuse-reports/${encodeURIComponent(id)}/status`, v);

export type LimitRow = { workspaceId: string; name: string; dailyLimit: number | null; effectiveLimit: number; sent24h: number; usedPercent: number; reason: string | null; setBy: string | null; updatedAt: string | null };
export type LimitsResponse = { defaults: { unverifiedDaily: number; verifiedDaily: number }; organizations: LimitRow[] };
export const useSendingLimits = () => useV2<LimitsResponse>(['limits'], '/sending-limits');
export const setSendingLimit = (workspaceId: string, v: { dailyLimit: number | null; reason: string }) => v2Send<LimitRow>('PUT', `/sending-limits/${encodeURIComponent(workspaceId)}`, v);
