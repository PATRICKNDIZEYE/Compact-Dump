import { describe, expect, it } from 'vitest';
import { alertHref, buildAttention, readFunnel } from './home';

describe('alertHref', () => {
  it('sends every alert kind to a page', () => {
    expect(alertHref({ kind: 'engine', target: null })).toBe('/platform/engine');
    expect(alertHref({ kind: 'backup', target: null })).toBe('/platform/backups');
    expect(alertHref({ kind: 'queue', target: null })).toBe('/mail/queue');
    expect(alertHref({ kind: 'errors', target: null })).toBe('/platform/health');
    expect(alertHref({ kind: 'job', target: null })).toBe('/platform/jobs');
    expect(alertHref({ kind: 'claim', target: 'ws_1' })).toBe('/organizations/ws_1');
  });
  it('deliverability goes to the organization when there is one', () => {
    expect(alertHref({ kind: 'deliverability', target: 'ws_1' })).toBe('/organizations/ws_1/domains');
    expect(alertHref({ kind: 'deliverability', target: null })).toBe('/mail/deliverability');
  });
});

describe('readFunnel', () => {
  const steps = [['started', 41], ['email_verified', 25], ['workspace_created', 7], ['domain_proven', 6], ['mail_live', 6], ['two_plus_users', 7]].map(([id, count]) => ({ id, label: String(id), count })) as unknown as Parameters<typeof readFunnel>[0];
  it('keeps five stages and expresses each as a share of those who started', () => {
    const f = readFunnel(steps);
    expect(f.stages.map((s) => s.id)).toEqual(['started', 'email_verified', 'workspace_created', 'domain_proven', 'mail_live']);
    expect(f.stages.map((s) => s.pctOfStarted)).toEqual([100, 61, 17, 15, 15]);
  });
  it('reports two-or-more-people as adoption, never above the organizations created', () => {
    expect(readFunnel(steps).adoption).toEqual({ withTeam: 7, of: 7 });
  });
});

describe('buildAttention', () => {
  const base = { alerts: [], stuck: 0, waitlist: 0, abuseOpen: null, incidents: [], approvalsForMe: 0 };
  it('is empty when nothing needs attention', () => { expect(buildAttention(base)).toEqual({ items: [], total: 0 }); });
  it('orders by severity and caps at eight', () => {
    const alerts = Array.from({ length: 9 }, (_, i) => ({ level: i === 8 ? 'critical' : 'info', kind: 'queue', title: `a${i}`, detail: '', target: null })) as never;
    const r = buildAttention({ ...base, alerts });
    expect(r.items).toHaveLength(8); expect(r.total).toBe(9); expect(r.items[0]!.title).toBe('a8');
  });
  it('adds derived work: stuck signups, approvals, abuse, open incidents (not resolved ones)', () => {
    const r = buildAttention({ ...base, stuck: 2, waitlist: 1, approvalsForMe: 1, abuseOpen: 3, incidents: [{ id: 'i1', title: 'Delays', status: 'monitoring', severity: 'incident', components: ['Outbound mail'], startedAt: '', updatedAt: '', resolvedAt: null }, { id: 'i2', title: 'Old', status: 'resolved', severity: 'incident', components: [], startedAt: '', updatedAt: '', resolvedAt: 'x' }] });
    expect(r.items.map((x) => x.href)).toEqual(['/platform/incidents', '/staff', '/safety/abuse', '/onboarding']);
  });
});
