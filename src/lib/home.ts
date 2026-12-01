// Pure helpers behind Home: where each alert leads, how the funnel is read, and what lands in "Needs attention".
import type { Alert, FunnelStep } from '@/lib/api/types';

export type Severity = Alert['level'];
export type AttentionItem = { key: string; level: Severity; title: string; detail: string; href: string; action: string };

/** Every alert has a page behind it (study 4.1). */
export function alertHref(a: Pick<Alert, 'kind' | 'target'>): string {
  switch (a.kind) {
    case 'engine': return '/platform/engine';
    case 'backup': return '/platform/backups';
    case 'queue': return '/mail/queue';
    case 'errors': return '/platform/health';
    case 'job': return '/platform/jobs';
    case 'deliverability': return a.target ? `/organizations/${a.target}/domains` : '/mail/deliverability';
    case 'claim': return a.target ? `/organizations/${a.target}` : '/organizations';
    default: return a.target ? `/organizations/${a.target}` : '/platform/health';
  }
}

const ACTION: Record<string, string> = { engine: 'Open engine', backup: 'Open backups', queue: 'Open queue', errors: 'Open health', job: 'Open jobs', deliverability: 'Investigate', claim: 'Open organization' };
export const alertAction = (a: Pick<Alert, 'kind'>) => ACTION[a.kind] ?? 'Open';

export type ActiveIncident = { id: string; title: string; status: 'investigating' | 'identified' | 'monitoring' | 'resolved'; severity: 'incident' | 'advisory'; components: string[]; startedAt: string; updatedAt: string; resolvedAt: string | null };
export type IncidentsResponse = { incidents: ActiveIncident[]; maintenance: { id: string; title: string; components: string[]; startsAt: string; endsAt: string; status: 'scheduled' | 'in_progress' | 'completed' }[] };

const RANK: Record<Severity, number> = { critical: 0, warning: 1, info: 2 };

export type AttentionInput = {
  alerts: Alert[]; stuck: number; waitlist: number; abuseOpen: number | null; incidents: ActiveIncident[]; approvalsForMe: number;
};
const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

export function buildAttention(i: AttentionInput): { items: AttentionItem[]; total: number } {
  const all: AttentionItem[] = [];
  for (const inc of i.incidents.filter((x) => x.status !== 'resolved')) all.push({ key: `inc-${inc.id}`, level: inc.severity === 'incident' ? 'critical' : 'warning', title: inc.title, detail: `Incident, ${inc.status}. Affects ${inc.components.join(', ') || 'the platform'}.`, href: '/platform/incidents', action: 'Open incident' });
  i.alerts.forEach((a, n) => all.push({ key: `alert-${a.kind}-${a.target ?? ''}-${n}`, level: a.level, title: a.title, detail: a.detail, href: alertHref(a), action: alertAction(a) }));
  if (i.approvalsForMe > 0) all.push({ key: 'approvals', level: 'warning', title: `${plural(i.approvalsForMe, 'request is', 'requests are')} waiting for your approval`, detail: 'Deleting an organization or moving its ownership needs a second staff member.', href: '/staff', action: 'Review' });
  if (i.abuseOpen) all.push({ key: 'abuse', level: 'warning', title: `${plural(i.abuseOpen, 'abuse report is', 'abuse reports are')} open`, detail: 'Reports of spam or phishing waiting for a decision.', href: '/safety/abuse', action: 'Open reports' });
  const onboarding = i.stuck + i.waitlist;
  if (onboarding > 0) all.push({ key: 'onboarding', level: 'info', title: `${plural(onboarding, 'signup needs', 'signups need')} action`, detail: [i.stuck ? `${plural(i.stuck, 'person is', 'people are')} stuck for more than a day` : '', i.waitlist ? `${plural(i.waitlist, 'waitlist request', 'waitlist requests')} awaiting approval` : ''].filter(Boolean).join(', ') + '.', href: '/onboarding', action: 'Open onboarding' });
  const sorted = all.map((x, idx) => ({ x, idx })).sort((a, b) => RANK[a.x.level] - RANK[b.x.level] || a.idx - b.idx).map((e) => e.x);
  return { items: sorted.slice(0, 8), total: sorted.length };
}

export type PipelineStage = { id: string; label: string; count: number; pctOfStarted: number };
const STAGES: FunnelStep['id'][] = ['started', 'email_verified', 'workspace_created', 'domain_proven', 'mail_live'];
/**
 * The funnel is five "reached at least this stage" counts, each shown against the number who started.
 * "Two or more people" is an adoption metric about organizations, so it is returned separately and never drawn as a step.
 */
export function readFunnel(steps: FunnelStep[]): { stages: PipelineStage[]; adoption: { withTeam: number; of: number } | null } {
  const by = new Map(steps.map((s) => [s.id, s]));
  const started = by.get('started')?.count ?? 0;
  const stages = STAGES.flatMap((id) => { const s = by.get(id); return s ? [{ id, label: s.label, count: s.count, pctOfStarted: started ? Math.round((s.count / started) * 100) : 0 }] : []; });
  const team = by.get('two_plus_users'); const created = by.get('workspace_created');
  return { stages, adoption: team && created ? { withTeam: Math.min(team.count, created.count), of: created.count } : null };
}
