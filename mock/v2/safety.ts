// Mock trust and safety: abuse reports and sending limits.
import { iso } from '../data';
import type { AbuseOutcome, AbuseReport, AbuseStatus, LimitRow } from '../../src/lib/api/v2/safety';
import { paged, type V2Ctx, type V2Module } from './index';

const HOUR = 3_600_000, DAY = 86_400_000;
const VERIFIED_DAILY = 2000, UNVERIFIED_DAILY = 20;
let reports: AbuseReport[] | null = null;
let overrides = new Map<string, { dailyLimit: number; reason: string; setBy: string; updatedAt: string }>();

function seedReports(ctx: V2Ctx): AbuseReport[] {
  const ws = ctx.db().workspaces; const now = ctx.now();
  const w = (i: number) => ws[i]!.ws;
  const mk = (n: number, source: AbuseReport['source'], summary: string, status: AbuseStatus, wi: number | null, ageH: number, outcome: AbuseOutcome | null = null, assignee: string | null = null): AbuseReport => ({
    id: `ABU-${2300 + n}`, source, summary, status, workspaceId: wi === null ? null : w(wi).id, workspaceName: wi === null ? null : w(wi).name, outcome, assignee, openedAt: iso(now - ageH * HOUR), updatedAt: iso(now - Math.max(1, ageH - 3) * HOUR),
  });
  return [
    mk(1, 'feedback_loop', 'Spam complaints from a large provider: 14 complaints on one campaign in 24 hours', 'open', 2, 5),
    mk(2, 'abuse_mailbox', 'Recipient forwarded a message reported as phishing to the abuse mailbox', 'open', 8, 11),
    mk(3, 'detection', 'Sending volume jumped to 40 times the 7-day average for an unverified domain', 'open', 13, 2),
    mk(4, 'staff', 'Support noticed look-alike sender names in outbound mail', 'investigating', 16, 30, null, 'support@fllare.test'),
    mk(5, 'feedback_loop', 'Repeated complaints after an earlier warning', 'investigating', 5, 52, null, 'ops@fllare.test'),
    mk(6, 'abuse_mailbox', 'Report of unsolicited bulk mail to a purchased list', 'resolved', 11, 140, 'suspended', 'ops@fllare.test'),
    mk(7, 'detection', 'Burst of bounces to non-existent addresses', 'resolved', 20, 200, 'limited', 'operations@fllare.test'),
    mk(8, 'feedback_loop', 'Single complaint, legitimate newsletter with a working unsubscribe link', 'resolved', 3, 260, 'no_action', 'support@fllare.test'),
    mk(9, 'abuse_mailbox', 'Reported impersonation of a bank', 'resolved', 17, 330, 'warned', 'ops@fllare.test'),
  ];
}

function limitRows(ctx: V2Ctx): LimitRow[] {
  return ctx.db().workspaces.filter((w) => w.ws.status !== 'deleted').map((w) => {
    const ov = overrides.get(w.ws.id); const def = w.ws.domain.verified ? VERIFIED_DAILY : UNVERIFIED_DAILY;
    const effective = ov?.dailyLimit ?? def; const sent = Math.min(w.usage.sent24h, effective);
    return { workspaceId: w.ws.id, name: w.ws.name, dailyLimit: ov?.dailyLimit ?? null, effectiveLimit: effective, sent24h: sent, usedPercent: Math.round((sent / effective) * 1000) / 10, reason: ov?.reason ?? null, setBy: ov?.setBy ?? null, updatedAt: ov?.updatedAt ?? null };
  }).sort((a, b) => b.usedPercent - a.usedPercent || a.name.localeCompare(b.name));
}

export const safety: V2Module = {
  name: 'safety',
  reset() { reports = null; overrides = new Map(); },
  async handle(ctx) {
    const { path, method, q } = ctx;
    if (path === '/op/v1/abuse-reports' && method === 'GET') {
      reports ??= seedReports(ctx);
      const term = (q.get('q') ?? '').trim().toLowerCase(); const st = q.get('status');
      const counts = { open: 0, investigating: 0, resolved: 0 }; for (const r of reports) counts[r.status]++;
      const rows = reports.filter((r) => (!st || r.status === st) && (!term || [r.id, r.summary, r.workspaceName].some((v) => v?.toLowerCase().includes(term)))).sort((a, b) => b.openedAt.localeCompare(a.openedAt));
      return ctx.send(200, { ...paged(ctx, 'reports', rows), counts }), true;
    }
    const m = path.match(/^\/op\/v1\/abuse-reports\/([^/]+)\/status$/);
    if (m && method === 'POST') {
      reports ??= seedReports(ctx);
      if (!ctx.require('abuse.manage')) return true;
      const r = reports.find((x) => x.id === m[1]); if (!r) return ctx.err(404, 'not_found', 'Report not found.'), true;
      const b = await ctx.body();
      if (!['open', 'investigating', 'resolved'].includes(b.status)) return ctx.err(422, 'invalid_status', 'Status must be open, investigating or resolved.'), true;
      if (b.status === 'resolved' && !['no_action', 'warned', 'limited', 'suspended'].includes(b.outcome)) return ctx.err(422, 'outcome_required', 'Choose an outcome to resolve a report.'), true;
      r.status = b.status; r.outcome = b.status === 'resolved' ? b.outcome : null; r.updatedAt = iso(ctx.now()); if (b.status !== 'open') r.assignee = ctx.op;
      ctx.audit(ctx.op, 'abuse.status', r.id, 'ok', `${b.status}${b.outcome ? ` (${b.outcome})` : ''}${b.note ? `: ${b.note}` : ''}`);
      return ctx.send(200, r), true;
    }

    if (path === '/op/v1/sending-limits' && method === 'GET') {
      if (!overrides.size) { // seed two restricted organizations
        const ws = ctx.db().workspaces; const t = ctx.now();
        overrides.set(ws[5]!.ws.id, { dailyLimit: 100, reason: 'Spam complaints above threshold', setBy: 'ops@fllare.test', updatedAt: iso(t - 3 * DAY) });
        overrides.set(ws[12]!.ws.id, { dailyLimit: 500, reason: 'New account with a sudden volume spike', setBy: 'operations@fllare.test', updatedAt: iso(t - 1 * DAY) });
      }
      return ctx.send(200, { defaults: { unverifiedDaily: UNVERIFIED_DAILY, verifiedDaily: VERIFIED_DAILY }, organizations: limitRows(ctx) }), true;
    }
    const l = path.match(/^\/op\/v1\/sending-limits\/([^/]+)$/);
    if (l && method === 'PUT') {
      if (!ctx.require('limits.edit')) return true;
      const w = ctx.wsById(decodeURIComponent(l[1]!)); if (!w) return ctx.err(404, 'not_found', 'Organization not found.'), true;
      const b = await ctx.body(); const reason = String(b.reason ?? '').trim();
      if (b.dailyLimit !== null && !(Number.isInteger(b.dailyLimit) && b.dailyLimit >= 0 && b.dailyLimit <= 1_000_000)) return ctx.err(422, 'invalid_limit', 'The limit must be a whole number from 0 to 1,000,000, or empty for the default.'), true;
      if (!reason) return ctx.err(422, 'reason_required', 'A reason is required.'), true;
      if (b.dailyLimit === null) overrides.delete(w.ws.id); else overrides.set(w.ws.id, { dailyLimit: b.dailyLimit, reason, setBy: ctx.op, updatedAt: iso(ctx.now()) });
      ctx.audit(ctx.op, 'limits.set', w.ws.name, 'ok', `${b.dailyLimit ?? 'default'}: ${reason}`);
      return ctx.send(200, limitRows(ctx).find((r) => r.workspaceId === w.ws.id)), true;
    }
    return false;
  },
};
