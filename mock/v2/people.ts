// Mock v2: people and domains across organizations, derived from the seeded workspaces.
import { iso } from '../data';
import type { DomainRow, PersonRow } from '../../src/lib/api/v2/people';
import { paged, type V2Module } from './index';

const DAY = 86_400_000, HOUR = 3_600_000;
const hash = (s: string) => { let h = 2166136261; for (const c of s) h = Math.imul(h ^ c.charCodeAt(0), 16777619); return h >>> 0; };

export const people: V2Module = {
  name: 'people',
  handle(ctx) {
    if (ctx.method !== 'GET') return false;
    const now = ctx.now();
    if (ctx.path === '/op/v1/people') {
      const term = (ctx.q.get('q') ?? '').trim().toLowerCase(); const st = ctx.q.get('status'); const tf = ctx.q.get('twoFactor'); const wid = ctx.q.get('workspaceId');
      const rows: PersonRow[] = ctx.db().workspaces.filter((w) => w.ws.status !== 'deleted' && (!wid || w.ws.id === wid)).flatMap((w) => w.people.map((p) => ({
        email: p.email, name: p.name, role: p.role as PersonRow['role'], workspaceId: w.ws.id, workspaceName: w.ws.name, suspended: p.suspended, twoFactor: p.twoFactor,
        usedBytes: p.usedBytes, quotaBytes: p.quotaBytes ?? 5e10, lastSignInAt: hash(p.email) % 7 === 0 ? null : iso(now - (hash(p.email) % (9 * DAY))), createdAt: p.createdAt ?? w.ws.createdAt,
      })))
        .filter((p) => (!term || [p.email, p.name, p.workspaceName].some((v) => v?.toLowerCase().includes(term))) && (!st || (st === 'suspended') === p.suspended) && (!tf || (tf === 'on') === p.twoFactor))
        .sort((a, b) => a.workspaceName.localeCompare(b.workspaceName) || a.email.localeCompare(b.email));
      ctx.send(200, paged(ctx, 'people', rows)); return true;
    }
    if (ctx.path === '/op/v1/domains') {
      const term = (ctx.q.get('q') ?? '').trim().toLowerCase(); const st = ctx.q.get('status'); const problem = ctx.q.get('problem');
      const all: DomainRow[] = ctx.db().workspaces.filter((w) => w.ws.status !== 'deleted').flatMap((w) => w.domains.map((d) => {
        const claim = d.primary && w.ws.claim.pending && !w.ws.claim.expired;
        return {
          domain: d.domain, workspaceId: w.ws.id, workspaceName: w.ws.name, primary: d.primary, status: d.status as DomainRow['status'], verified: d.verified, live: d.primary ? w.ws.domain.live : !!d.mxLiveAt,
          recordsOk: d.records?.ok ?? 0, recordsTotal: d.records?.total ?? 0, regressions: d.deliverability?.regressions.length ?? 0,
          claimExpiresAt: claim ? w.ws.claim.expiresAt : null, claimDaysLeft: claim ? w.ws.claim.daysLeft : null, checkedAt: d.checkedAt ?? null, mxLiveAt: d.mxLiveAt ?? null,
        };
      }));
      const isRecords = (d: DomainRow) => d.regressions > 0; const isClaim = (d: DomainRow) => d.claimExpiresAt !== null; const isNotLive = (d: DomainRow) => !d.live;
      const filtered = all.filter((d) => (!term || [d.domain, d.workspaceName].some((v) => v.toLowerCase().includes(term))) && (!st || d.status === st)
        && (!problem || (problem === 'records' ? isRecords(d) : problem === 'claim' ? isClaim(d) : isNotLive(d)))).sort((a, b) => a.domain.localeCompare(b.domain));
      ctx.send(200, { ...paged(ctx, 'domains', filtered), counts: { all: all.length, records: all.filter(isRecords).length, claim: all.filter(isClaim).length, not_live: all.filter(isNotLive).length } }); return true;
    }
    void HOUR;
    return false;
  },
};
