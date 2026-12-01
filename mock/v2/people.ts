// Mock Operator API: people and domains across organizations, derived from the seeded workspaces (GET /people, GET /domains).
import { iso } from '../data';
import { paged, type V2Module } from './index';

const DAY = 86_400_000;
const hash = (s: string) => { let h = 2166136261; for (const c of s) h = Math.imul(h ^ c.charCodeAt(0), 16777619); return h >>> 0; };

export const people: V2Module = {
  name: 'people',
  handle(ctx) {
    if (ctx.method !== 'GET') return false;
    const now = ctx.now(); const q = ctx.q;
    if (ctx.path === '/op/v1/people') {
      const term = (q.get('q') ?? '').trim().toLowerCase(); const st = q.get('status'); const tf = q.get('twoFactor'); const role = q.get('role'); const wid = q.get('workspace');
      const all = ctx.db().workspaces.flatMap((w) => w.people.map((p) => ({
        email: p.email, name: p.name, role: p.role, status: w.ws.status === 'active' ? (p.suspended ? 'suspended' : 'active') : 'organization_closed', twoFactor: p.twoFactor,
        lastSignInAt: hash(p.email) % 7 === 0 ? null : iso(now - (hash(p.email) % (9 * DAY))), usedBytes: p.usedBytes, quotaBytes: p.quotaBytes ?? 5e10, createdAt: p.createdAt,
        organization: { id: w.ws.id, name: w.ws.name, primaryDomain: w.ws.primaryDomain, status: w.ws.status },
      })));
      const rows = all.filter((p) => (!wid || p.organization.id === wid) && (!term || [p.email, p.name, p.organization.name, p.organization.primaryDomain].some((v) => v?.toLowerCase().includes(term))) && (!st || p.status === st) && (!tf || (tf === 'true') === p.twoFactor) && (!role || p.role === role))
        .sort((a, b) => a.organization.name.localeCompare(b.organization.name) || a.email.localeCompare(b.email));
      const counts = { active: all.filter((p) => p.status === 'active').length, suspended: all.filter((p) => p.status === 'suspended').length, organizationClosed: all.filter((p) => p.status === 'organization_closed').length, withoutTwoFactor: all.filter((p) => !p.twoFactor).length };
      ctx.send(200, { ...paged(ctx, 'people', rows), counts, lastSignInSource: 'Web app sign-ins only; mail clients are not counted.' }); return true;
    }
    if (ctx.path === '/op/v1/domains') {
      const term = (q.get('q') ?? '').trim().toLowerCase(); const st = q.get('status'); const proof = q.get('proof'); const problems = q.get('problems') === 'true'; const wid = q.get('workspace');
      const all = ctx.db().workspaces.flatMap((w) => w.domains.map((d) => {
        const lapsing = d.primary && w.ws.claim.pending && !w.ws.claim.expired && (w.ws.claim.daysLeft ?? 9) <= 2;
        const regs = d.deliverability?.regressions.length ?? 0; const failing = !!d.records && d.records.list.some((r) => r.required && r.status !== 'ok') && d.verified;
        return {
          domain: d.domain, primary: d.primary, provisioned: d.provisioned, verified: d.verified, status: d.status, proof: d.primary ? w.ws.domain.proof : 'email', records: d.records ? { ok: d.records.ok, total: d.records.total, list: d.records.list } : { ok: null, total: null, list: [] },
          mxLiveAt: d.mxLiveAt ?? null, checkedAt: d.checkedAt ?? null, deliverability: { regressions: d.deliverability?.regressions ?? [] }, problems: { recordsFailing: failing, regressions: regs, claimLapsingSoon: lapsing },
          organization: { id: w.ws.id, name: w.ws.name, status: w.ws.status },
        };
      }));
      const rows = all.filter((d) => (!wid || d.organization.id === wid) && (!term || [d.domain, d.organization.name].some((v) => v.toLowerCase().includes(term))) && (!st || d.status === st) && (!proof || d.proof === proof) && (!problems || d.problems.recordsFailing || d.problems.regressions > 0 || d.problems.claimLapsingSoon))
        .sort((a, b) => a.domain.localeCompare(b.domain));
      const { total, domains } = paged(ctx, 'domains', rows); ctx.send(200, { total, domains }); return true;
    }
    return false;
  },
};
