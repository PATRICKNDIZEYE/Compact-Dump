// Mock mail operations: delivery queue, deliverability, suppressions. Deterministic, derived from the seeded organizations.
import { randomBytes } from 'node:crypto';
import { iso, rng } from '../data';
import { paged, type V2Ctx, type V2Module } from './index';

const DAY = 86_400_000;
type Reason = 'hard_bounce' | 'soft_bounce' | 'complaint' | 'manual';
type Sup = { id: string; address: string; reason: Reason; scope: 'platform' | 'organization' | 'domain'; workspaceId: string | null; workspaceName: string | null; createdAt: string; expiresAt: string | null; note: string; readOnly: boolean };
let sups: Sup[] | null = null;

function seedSuppressions(ctx: V2Ctx): Sup[] {
  const r = rng(777); const now = ctx.now(); const out: Sup[] = [];
  const orgs = ctx.db().workspaces.filter((w) => w.ws.status === 'active' && w.ws.source === 'signup');
  const names = ['accounts', 'billing', 'hello', 'jobs', 'press', 'sales', 'info', 'ops', 'finance', 'legal', 'team', 'noreply'];
  const external = ['customer-mail.example', 'partner-corp.example', 'oldcompany.example', 'retail-shop.example', 'university.example'];
  for (let i = 0; i < 42; i++) {
    const w = orgs[Math.floor(r() * orgs.length)]!;
    const roll = r(); const reason: Reason = roll < 0.5 ? 'hard_bounce' : roll < 0.7 ? 'soft_bounce' : roll < 0.9 ? 'complaint' : 'manual';
    const created = now - Math.floor(r() * (reason === 'soft_bounce' ? 0.8 : reason === 'hard_bounce' ? 6 : 40) * DAY);
    const ttl = reason === 'hard_bounce' ? 7 * DAY : reason === 'soft_bounce' ? DAY : null;
    out.push({
      id: `sup_${i.toString(16).padStart(6, '0')}`, address: `${names[Math.floor(r() * names.length)]}${i}@${external[Math.floor(r() * external.length)]}`, reason,
      scope: reason === 'manual' ? 'platform' : i % 5 === 0 ? 'domain' : 'organization', workspaceId: reason === 'manual' ? null : w.ws.id, workspaceName: reason === 'manual' ? null : w.ws.name,
      createdAt: iso(created), expiresAt: ttl ? iso(created + ttl) : null,
      note: reason === 'manual' ? 'Requested by the recipient by phone' : reason === 'complaint' ? 'Reported as spam through the recipient’s mail provider' : reason === 'hard_bounce' ? 'Mailbox does not exist' : 'Mailbox full', readOnly: reason === 'complaint',
    });
  }
  return out.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

function queue(ctx: V2Ctx) {
  const now = ctx.now(); const total = 231;
  const orgs = ctx.db().workspaces.filter((w) => w.ws.status === 'active' && w.ws.source === 'signup');
  const dest = [
    { domain: 'gmail.com', messages: 164, oldestAgeSeconds: 2 * 3600 + 14 * 60, topReason: 'rate_limited' },
    { domain: 'outlook.com', messages: 31, oldestAgeSeconds: 18 * 60, topReason: 'greylisted' },
    { domain: 'yahoo.com', messages: 17, oldestAgeSeconds: 9 * 60, topReason: 'rate_limited' },
    { domain: 'icloud.com', messages: 9, oldestAgeSeconds: 4 * 60, topReason: 'connection_timeout' },
    { domain: 'proton.me', messages: 6, oldestAgeSeconds: 3 * 60, topReason: 'greylisted' },
    { domain: 'other destinations', messages: 4, oldestAgeSeconds: 90, topReason: 'mailbox_busy' },
  ];
  const shares = [138, 41, 22, 14, 9, 7]; // sums to 231
  const byOrganization = orgs.slice(0, shares.length).map((w, i) => ({ workspaceId: w.ws.id, name: w.ws.name, messages: shares[i]! }));
  return { checkedAt: iso(now), messages: total, oldestAgeSeconds: dest[0]!.oldestAgeSeconds, alertAbove: 100, sent: { last24h: 950, last7d: 8578 }, byDestination: dest, byOrganization };
}

function deliverability(ctx: V2Ctx) {
  const now = ctx.now(); const r = rng(4242);
  const W = ctx.db().workspaces.filter((w) => w.ws.status === 'active');
  const trend = Array.from({ length: 30 }, (_, i) => {
    const day = iso(now - (29 - i) * DAY).slice(0, 10); const delivered = Math.round(900 + Math.sin(i * 0.6) * 300 + i * 12);
    return { day, complaintRate: +(0.03 + r() * 0.05 + (i > 24 ? 0.03 : 0)).toFixed(3), hardBounceRate: +(0.9 + r() * 0.7).toFixed(2), delivered, deferred: Math.round(delivered * (0.02 + r() * 0.03)) };
  });
  const withRegression = W.filter((w) => w.domains.some((d) => d.deliverability.regressions.length));
  const atRisk = [
    ...withRegression.map((w) => ({ workspaceId: w.ws.id, name: w.ws.name, domain: w.ws.primaryDomain, sent7d: w.usage.sent30d > 0 ? Math.round(w.usage.sent30d / 4) : 120, complaintRate: 0.14, bounceRate: 3.8, regression: 'SPF used to pass and now fails' })),
    ...W.filter((w) => w.ws.source === 'signup' && !withRegression.includes(w)).slice(3, 5).map((w, i) => ({ workspaceId: w.ws.id, name: w.ws.name, domain: w.ws.primaryDomain, sent7d: 640 - i * 210, complaintRate: i ? 0.06 : 0.11, bounceRate: i ? 2.6 : 3.1, regression: null as string | null })),
  ].sort((a, b) => b.complaintRate - a.complaintRate);
  const live = W.map((w) => w.domains[0]!).filter((d) => d.records);
  const failing = live.filter((d) => d.records!.list.some((x) => x.required && x.status !== 'ok')).length;
  const classes: [string, string, number, string][] = [
    ['invalid_address', 'Invalid address', 212, 'Nothing to fix on our side. The address is added to suppressions automatically.'],
    ['mailbox_unavailable', 'Mailbox unavailable', 74, 'Usually a full or disabled mailbox. Customers can retry later.'],
    ['technical', 'Technical', 31, 'Check the receiving domain’s DNS and our outbound connectivity.'],
    ['reputation', 'Reputation', 12, 'Check blocklist status and recent complaint rates for the sending organization.'],
    ['frequency', 'Frequency or volume too high', 9, 'Slow the sender down with a sending limit.'],
    ['content', 'Content', 6, 'Review the message content that was rejected as spam-like.'],
    ['unclassified', 'Unclassified', 4, 'Read the raw response in the engine logs.'],
  ];
  return {
    checkedAt: iso(now), thresholds: { complaintWarn: 0.1, complaintCritical: 0.3 }, complaintRate: trend.at(-1)!.complaintRate, hardBounceRate: trend.at(-1)!.hardBounceRate,
    blocklist: { listed: 0, monitored: 4 }, authentication: { passing: live.length - failing, total: live.length }, trend,
    bounceClasses: classes.map(([id, label, count, suggestedAction]) => ({ id, label, count, suggestedAction })), atRisk,
    rbl: [{ target: '203.0.113.10', kind: 'ip' as const }, { target: '203.0.113.11', kind: 'ip' as const }, { target: 'mail.fllare.example', kind: 'domain' as const }, { target: 'fllare.example', kind: 'domain' as const }].map((x, i) => ({ ...x, checkedAt: iso(now - (6 + i) * 60_000), listed: false })),
  };
}

export const mail: V2Module = {
  name: 'mail',
  reset() { sups = null; },
  async handle(ctx) {
    const { path, method, q } = ctx;
    if (path === '/op/v1/mail/queue' && method === 'GET') return ctx.send(200, queue(ctx)), true;
    if (path === '/op/v1/deliverability' && method === 'GET') return ctx.send(200, deliverability(ctx)), true;
    if (!path.startsWith('/op/v1/suppressions')) return false;
    sups ??= seedSuppressions(ctx);
    const now = ctx.now();
    if (path === '/op/v1/suppressions' && method === 'GET') {
      const term = (q.get('q') ?? '').trim().toLowerCase(); const reason = q.get('reason'); const scope = q.get('scope');
      const live = sups;
      const counts = { hard_bounce: 0, soft_bounce: 0, complaint: 0, manual: 0 }; for (const s of live) counts[s.reason]++;
      const rows = live.filter((s) => (!term || [s.address, s.workspaceName, s.note].some((v) => v?.toLowerCase().includes(term))) && (!reason || s.reason === reason) && (!scope || s.scope === scope));
      return ctx.send(200, { ...paged(ctx, 'suppressions', rows), counts }), true;
    }
    if (path === '/op/v1/suppressions' && method === 'POST') {
      if (!ctx.require('suppression.manage')) return true;
      const b = await ctx.body(); const address = String(b.address ?? '').trim().toLowerCase();
      if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(address)) return ctx.err(422, 'invalid_value', 'Enter a full email address.'), true;
      if (sups.some((s) => s.address === address)) return ctx.err(409, 'already_suppressed', 'That address is already suppressed.'), true;
      const row: Sup = { id: `sup_${randomBytes(3).toString('hex')}`, address, reason: 'manual', scope: 'platform', workspaceId: null, workspaceName: null, createdAt: iso(now), expiresAt: null, note: String(b.note ?? ''), readOnly: false };
      sups.unshift(row); ctx.audit(ctx.op, 'suppression.added', address, 'ok', row.note); return ctx.send(201, row), true;
    }
    const m = path.match(/^\/op\/v1\/suppressions\/([^/]+)$/);
    if (m && method === 'DELETE') {
      if (!ctx.require('suppression.manage')) return true;
      const i = sups.findIndex((s) => s.id === m[1]); if (i < 0) return ctx.err(404, 'not_found', 'No such suppression.'), true;
      if (sups[i]!.readOnly) return ctx.err(409, 'read_only', 'Spam complaint suppressions cannot be removed here. The recipient has to ask to be reinstated.'), true;
      const [gone] = sups.splice(i, 1); ctx.audit(ctx.op, 'suppression.removed', gone!.address); ctx.send(204); return true;
    }
    return false;
  },
};
