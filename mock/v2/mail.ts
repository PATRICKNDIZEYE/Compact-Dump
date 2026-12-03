// Mock Operator API: queue, deliverability, suppressions (docs/operator-api.yaml). Numbers agree with the v1 mock: 231 queued messages, mostly one destination.
import { iso, rng, type Seed } from '../data';
import { paged, type V2Ctx, type V2Module } from './index';

const MIN = 60_000, HOUR = 3_600_000, DAY = 86_400_000;
const hex = (r: () => number, n: number) => Array.from({ length: n }, () => Math.floor(r() * 16).toString(16)).join('');
const BIG = 'bigmail.example'; const OTHERS = ['corp-mail.example', 'northpost.example', 'mailhost.example', 'fastmail-like.example', 'regional-isp.example'];
const REASONS = [{ type: 'rateLimited', code: 451, enhanced: '4.7.0', response: 'Too many messages from your IP, try again later', reason: 'smtp 4.7.0' }, { type: 'connectionError', code: null, enhanced: null, response: 'connection timed out', reason: 'connection error' }, { type: 'unexpectedResponse', code: 452, enhanced: '4.2.2', response: 'Mailbox full', reason: 'smtp 4.2.2' }];

type Msg = ReturnType<typeof buildMessages>[number];
let messages: Msg[] = []; let sup: Sup[] = []; let lastRblCheck = 0; let seeded = false;
type Sup = { workspaceId: string; organization: { id: string; name: string }; address: string; reason: 'hard_bounce' | 'complaint' | 'manual'; detail: string; createdBy: string; createdAt: string };

function buildMessages(db: Seed, now: number) {
  const r = rng(77); const orgs = db.workspaces.filter((w) => w.ws.status === 'active' && w.ws.source === 'signup');
  const heavy = orgs[2]!; const out = [];
  for (let i = 0; i < 231; i++) {
    const big = i < 190; const w = big ? heavy : orgs[Math.floor(r() * orgs.length)]!; const dom = big ? BIG : OTHERS[Math.floor(r() * OTHERS.length)]!; const rs = REASONS[big ? 0 : Math.floor(r() * REASONS.length)]!;
    const age = Math.floor((big ? 20 + r() * 400 : 5 + r() * 90) * MIN); const nrec = 1 + (r() < 0.12 ? 1 : 0);
    out.push({
      id: `q${hex(r, 12)}`, createdAt: iso(now - age), ageSeconds: Math.floor(age / 1000), nextRetry: iso(now + Math.floor((2 + r() * 30) * MIN)), sender: `${['notifications', 'billing', 'hello', 'team'][i % 4]}@${w.ws.primaryDomain}`,
      senderOrganization: { id: w.ws.id, name: w.ws.name }, size: 2000 + Math.floor(r() * 90000), flags: i % 11 === 0 ? ['has_attachments'] : [],
      recipients: Array.from({ length: nrec }, (_, k) => ({ address: `person${i}${k}@${dom}`, domain: dom, status: (r() < 0.03 ? 'permanent_failure' : 'temporary_failure') as 'temporary_failure' | 'permanent_failure', retryCount: 1 + Math.floor(r() * 6), retryDue: iso(now + Math.floor((2 + r() * 30) * MIN)), expiresAt: iso(now + 2 * DAY),
        lastError: { type: rs.type, message: rs.response, remoteHost: `mx1.${dom}`, code: rs.code, enhanced: rs.enhanced, response: rs.response } })),
      _reason: rs.reason,
    });
  }
  return out;
}
const pub = ({ _reason, ...m }: Msg) => { void _reason; return m; };

function summary(ctx: V2Ctx) {
  const now = ctx.now(); const hours = Math.min(720, Math.max(1, Number(ctx.q.get('hours') || 24)));
  const base = { checkedAt: iso(now), sampleEverySeconds: 60, historySince: iso(now - 30 * DAY), content: 'Envelope and delivery state only. Message content is never shown.' };
  const points = Math.min(72, hours * 2);
  const history = Array.from({ length: points }, (_, i) => { const m = Math.round(60 + Math.sin(i / 5) * 25 + (i > points - 8 ? (i - (points - 8)) * 22 : 0)); return { at: iso(now - (points - 1 - i) * (hours * HOUR / points)), messages: i === points - 1 ? messages.length : m, recipients: m + 4, deferred: Math.round(m * 0.7), oldestAgeSeconds: 120 + i * 40 }; });
  if (ctx.scenario() === 'incident') return { ...base, live: { available: false, reason: 'The mail engine did not answer, so the queue cannot be read right now.' }, history };
  const byDest = new Map<string, { recipients: number; deferred: number }>(); const bySender = new Map<string, { organization: { id: string; name: string }; messages: number }>(); const reasons = new Map<string, { recipients: number; example: string }>();
  let recipients = 0, failed = 0;
  for (const m of messages) { bySender.set(m.senderOrganization.id, { organization: m.senderOrganization, messages: (bySender.get(m.senderOrganization.id)?.messages ?? 0) + 1 });
    for (const rc of m.recipients) { recipients++; if (rc.status === 'permanent_failure') failed++; const d = byDest.get(rc.domain) ?? { recipients: 0, deferred: 0 }; d.recipients++; if (rc.status === 'temporary_failure') d.deferred++; byDest.set(rc.domain, d); const key = m._reason; const x = reasons.get(key) ?? { recipients: 0, example: rc.lastError.response }; x.recipients++; reasons.set(key, x); } }
  const oldest = messages.reduce((a, m) => (m.ageSeconds > a ? m.ageSeconds : a), 0);
  return { ...base, live: { available: true, messages: messages.length, read: messages.length, complete: true, recipients, deferred: recipients - failed, failed, oldestAt: iso(now - oldest * 1000), oldestAgeSeconds: oldest,
    byDestination: [...byDest].map(([domain, v]) => ({ domain, ...v })).sort((a, b) => b.recipients - a.recipients), bySender: [...bySender.values()].sort((a, b) => b.messages - a.messages), reasons: [...reasons].map(([reason, v]) => ({ reason, ...v })).sort((a, b) => b.recipients - a.recipients) }, history };
}

function stats(delivered: number, hard: number, complaints: number, soft = 0) {
  const total = delivered + hard + soft; const bounced = hard + soft; const rate = (n: number) => (total ? Math.round((n / total) * 10000) / 100 : null); const cr = total ? Math.round((complaints / total) * 10000) / 100 : null;
  const lvl = (v: number | null, w: number, c: number) => (total < 100 ? 'low_volume' : v === null ? 'no_data' : v >= c ? 'critical' : v >= w ? 'warning' : 'ok');
  return { available: true, delivered, bounced, hardBounced: hard, complaints, bounceRate: rate(bounced), hardBounceRate: rate(hard), complaintRate: cr, bounceLevel: lvl(rate(bounced), 2, 5), complaintLevel: lvl(cr, 0.1, 0.3) };
}

function deliverability(ctx: V2Ctx) {
  const db = ctx.db(); const now = ctx.now(); const days = Math.min(90, Math.max(1, Number(ctx.q.get('days') || 30)));
  const orgs = db.workspaces.filter((w) => w.ws.status !== 'deleted' && w.ws.source === 'signup' && w.ws.domain.live);
  const thresholds = { complaintWarning: 0.1, complaintCritical: 0.3, bounceWarning: 2, bounceCritical: 5, minimumVolume: 100, source: 'Complaint thresholds follow Google’s sender guidelines: keep below 0.10%, never reach 0.30%.' };
  const noEvents = ctx.scenario() === 'no_events';
  const classes = [['invalid_address', 'Invalid address', 41, 'Ask the customer to correct the recipient list.'], ['mailbox_unavailable', 'Mailbox unavailable', 22, 'Usually temporary; watch for repeats.'], ['reputation', 'Reputation', 6, 'Check the blocklists below and slow sending to that provider.'], ['content', 'Content', 4, 'Review what the organization is sending.'], ['technical', 'Technical', 9, 'Check DNS and TLS for the destination.'], ['invalid_domain', 'Invalid domain', 5, 'Ask the customer to correct the recipient list.'], ['unclassified', 'Unclassified', 3, 'Open a few events to classify them.']].map(([c, label, n, a]) => ({ class: c, label, count: noEvents ? 0 : n, action: a }));
  const per = orgs.map((w, i) => { const hard = i === 1 ? 14 : i % 5; const del = 400 + ((i * 137) % 900); const comp = i === 1 ? 4 : 0; return { ...stats(del, hard, comp, i % 3), organization: { id: w.ws.id, name: w.ws.name }, dnsRegressions: w.domains.reduce((a, d) => a + (d.deliverability?.regressions.length ?? 0), 0) }; })
    .sort((a, b) => (b.complaintRate ?? 0) - (a.complaintRate ?? 0) || (b.bounceRate ?? 0) - (a.bounceRate ?? 0));
  const platform = noEvents ? { available: false, reason: 'The mail engine’s delivery events are not connected yet, so bounce and complaint rates cannot be calculated.', complaints: 0 } : stats(11840, 96, 7, 51);
  return { days, generatedAt: iso(now), platform, thresholds, bounceClasses: classes, organizations: noEvents ? [] : per.slice(0, 12), domains: noEvents ? [] : orgs.slice(0, 8).map((w, i) => ({ domain: w.ws.primaryDomain, ...stats(300 + i * 90, i % 4, 0, 1) })),
    dmarc: orgs.slice(0, 8).map((w, i) => ({ domain: w.ws.primaryDomain, organization: { id: w.ws.id, name: w.ws.name }, reports: 4 + i, lastReportAt: iso(now - (i + 1) * 3 * HOUR), messages: 300 + i * 50, passing: 290 + i * 48 - (i === 1 ? 70 : 0), passRate: i === 1 ? 77.1 : 96.8 + (i % 3) * 0.7 })),
    blocklists: { lastCheckedAt: iso(lastRblCheck || now - 2 * HOUR), listedTargets: 0, incompleteTargets: 1 }, sources: { deliveryEvents: { connected: !noEvents, secretConfigured: true, lastEventAt: noEvents ? null : iso(now - 4 * MIN) }, complaints: { lastPolledAt: iso(now - 7 * MIN) } } };
}

function blocklists(now: number) {
  const mk = (list: string, name: string, status: 'clean' | 'listed' | 'error', at: number) => ({ list, name, status, answer: status === 'clean' ? 'NXDOMAIN' : '127.255.255.254', detail: status === 'error' ? 'Refused: query volume too high for public resolvers' : '', checkedAt: iso(at), listedSince: null, lookupUrl: 'https://check.example/lookup' });
  const at = lastRblCheck || now - 2 * HOUR;
  return { lastCheckedAt: iso(at), everySeconds: 21600, listedTargets: 0, incompleteTargets: 1, configured: { sendingIps: ['203.0.113.10', '203.0.113.11'], sendingDomains: ['compact.example'], spamhausDqs: false }, lists: [{ id: 'zen', name: 'Spamhaus ZEN', kind: 'ip' }, { id: 'spamcop', name: 'SpamCop', kind: 'ip' }, { id: 'dbl', name: 'Spamhaus DBL', kind: 'domain' }],
    notes: ['Without a Spamhaus DQS key, lookups go through public resolvers and may be refused.'],
    targets: [{ target: '203.0.113.10', kind: 'ip', status: 'clean', results: [mk('zen', 'Spamhaus ZEN', 'clean', at), mk('spamcop', 'SpamCop', 'clean', at)] }, { target: '203.0.113.11', kind: 'ip', status: 'incomplete', results: [mk('zen', 'Spamhaus ZEN', 'error', at), mk('spamcop', 'SpamCop', 'clean', at)] }, { target: 'compact.example', kind: 'domain', status: 'clean', results: [mk('dbl', 'Spamhaus DBL', 'clean', at)] }] };
}

export const mail: V2Module = {
  name: 'mail',
  reset() { seeded = false; messages = []; sup = []; lastRblCheck = 0; },
  async handle(ctx) {
    const { path, method, q } = ctx; const now = ctx.now(); const db = ctx.db();
    if (!seeded) {
      seeded = true; messages = buildMessages(db, now);
      const orgs = db.workspaces.filter((w) => w.ws.source === 'signup' && w.ws.status === 'active');
      const mk = (i: number, address: string, reason: Sup['reason'], detail: string, by: string, ago: number): Sup => ({ workspaceId: orgs[i]!.ws.id, organization: { id: orgs[i]!.ws.id, name: orgs[i]!.ws.name }, address, reason, detail, createdBy: by, createdAt: iso(now - ago) });
      sup = [mk(1, 'ghost@gone-company.example', 'hard_bounce', '550 5.1.1 user unknown', 'system', 2 * DAY), mk(1, 'old.contact@bigmail.example', 'hard_bounce', '550 5.1.1 mailbox does not exist', 'system', 3 * DAY), mk(1, 'angry.reader@regional-isp.example', 'complaint', 'Marked as spam (feedback loop)', 'system', 5 * HOUR), mk(3, 'optout@corp-mail.example', 'manual', 'Asked to stop by phone', 'support@compact.test', 9 * DAY), mk(4, 'no-reply@bounce-trap.example', 'hard_bounce', '554 5.7.1 rejected', 'system', 6 * DAY)];
    }
    if (method === 'GET' && path === '/op/v1/queue') return ctx.send(200, summary(ctx)), true;
    if (method === 'GET' && path === '/op/v1/queue/messages') {
      if (ctx.scenario() === 'incident') return ctx.err(502, 'upstream_error', 'The mail engine did not answer.'), true;
      const dom = q.get('domain'); const st = q.get('status'); const snd = (q.get('sender') ?? '').toLowerCase(); const ws = q.get('workspace'); const limit = Math.min(500, Math.max(1, Number(q.get('limit') || 100)));
      const hit = messages.filter((m) => (!ws || m.senderOrganization.id === ws) && (!snd || m.sender.toLowerCase().includes(snd)) && m.recipients.some((r) => (!dom || r.domain === dom) && (!st || r.status === st))).sort((a, b) => b.ageSeconds - a.ageSeconds);
      return ctx.send(200, { total: messages.length, read: messages.length, matched: hit.length, messages: hit.slice(0, limit).map(pub) }), true;
    }
    let m = path.match(/^\/op\/v1\/queue\/messages\/([^/]+)(\/retry)?$/);
    if (m) {
      const msg = messages.find((x) => x.id === m![1]);
      if (method === 'GET' && !m[2]) return msg ? ctx.send(200, { message: pub(msg) }) : ctx.err(404, 'not_found', 'That message is no longer queued.'), true;
      if (method === 'POST' && m[2]) {
        if (!ctx.require('queue.manage')) return true; const b = await ctx.body(); if (!msg) return ctx.err(404, 'not_found', 'That message is no longer queued.'), true;
        msg.nextRetry = iso(now); ctx.audit(ctx.op, 'queue.retry', msg.id, 'ok', msg.sender, { reason: String(b.reason ?? '') }); return ctx.send(200, { message: pub(msg) }), true;
      }
      if (method === 'DELETE' && !m[2]) {
        if (!ctx.require('queue.manage')) return true; const b = await ctx.body();
        if (!String(b.reason ?? '').trim()) return ctx.err(422, 'reason_required', 'A reason is required.'), true; if (!msg) return ctx.err(404, 'not_found', 'That message is no longer queued.'), true;
        messages = messages.filter((x) => x !== msg); ctx.audit(ctx.op, 'queue.cancel', msg.id, 'ok', msg.sender, { reason: String(b.reason) }); return ctx.send(204), true;
      }
    }
    if (method === 'GET' && path === '/op/v1/deliverability') return ctx.send(200, deliverability(ctx)), true;
    if (method === 'GET' && path === '/op/v1/deliverability/events') {
      const kind = q.get('kind'); const orgs = db.workspaces.filter((w) => w.ws.source === 'signup' && w.ws.status === 'active'); const r = rng(5);
      const ev = ctx.scenario() === 'no_events' ? [] : Array.from({ length: 40 }, (_, i) => { const bounced = kind ? kind === 'bounced' : i % 3 === 0; const w = orgs[i % 6]!; return { id: 900 - i, at: iso(now - i * 23 * MIN), kind: bounced ? 'bounced' : 'delivered', workspaceId: w.ws.id, sender: `hello@${w.ws.primaryDomain}`, recipient: `person${i}@${i % 2 ? 'bigmail.example' : 'corp-mail.example'}`, code: bounced ? 550 : 250, enhanced: bounced ? '5.1.1' : '2.0.0', class: bounced ? (['invalid_address', 'mailbox_unavailable', 'reputation', 'technical'] as const)[Math.floor(r() * 4)] : null, remoteHost: 'mx1.bigmail.example', remoteReply: bounced ? '550 5.1.1 user unknown' : '250 OK' }; });
      return ctx.send(200, { events: ev.slice(0, Math.min(1000, Number(q.get('limit') || 100))), nextBefore: null, retentionDays: 90 }), true;
    }
    if (method === 'GET' && path === '/op/v1/deliverability/complaints') {
      const orgs = db.workspaces.filter((w) => w.ws.source === 'signup' && w.ws.status === 'active');
      return ctx.send(200, { complaints: [{ receivedAt: iso(now - 5 * HOUR), feedbackType: 'abuse', workspaceId: orgs[1]!.ws.id, sender: `hello@${orgs[1]!.ws.primaryDomain}`, recipient: 'angry.reader@regional-isp.example', reporter: 'fbl@regional-isp.example', sourceIp: '203.0.113.10', userAgent: 'ExampleFBL/1.0' }, { receivedAt: iso(now - 2 * DAY), feedbackType: 'abuse', workspaceId: orgs[1]!.ws.id, sender: `hello@${orgs[1]!.ws.primaryDomain}`, recipient: '', reporter: 'fbl@bigmail.example', sourceIp: '203.0.113.10', userAgent: 'ExampleFBL/1.0' }] }), true;
    }
    if (method === 'GET' && path === '/op/v1/deliverability/blocklists') return ctx.send(200, blocklists(now)), true;
    if (method === 'POST' && path === '/op/v1/deliverability/blocklists/check') {
      if (!ctx.require('jobs.run')) return true;
      if (lastRblCheck && now - lastRblCheck < 15 * MIN) return ctx.err(429, 'checked_recently', 'Checked less than 15 minutes ago. Try again later.'), true;
      lastRblCheck = now; ctx.audit(ctx.op, 'rbl.check', 'blocklists'); return ctx.send(200, blocklists(now)), true;
    }

    if (path === '/op/v1/suppressions' && method === 'GET') {
      const reason = q.get('reason'); const term = (q.get('q') ?? '').toLowerCase(); const ws = q.get('workspace');
      const rows = sup.filter((s) => (!reason || s.reason === reason) && (!ws || s.workspaceId === ws) && (!term || s.address.includes(term))).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
      const counts: Record<string, number> = {}; for (const s of sup) counts[s.reason] = (counts[s.reason] ?? 0) + 1;
      const pg = paged(ctx, 'suppressions', rows); return ctx.send(200, { total: pg.total, suppressions: pg.suppressions, counts, enforcement: 'Sending to a suppressed address is refused for that organization (422 recipient_suppressed).' }), true;
    }
    if (path === '/op/v1/suppressions' && method === 'POST') {
      if (!ctx.require('suppressions.manage')) return true; const b = await ctx.body(); const address = String(b.address ?? '').trim().toLowerCase();
      const w = db.workspaces.find((x) => x.ws.id === b.workspaceId); if (!w) return ctx.err(404, 'not_found', 'No such organization.'), true;
      if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(address)) return ctx.err(422, 'invalid_address', 'That is not an email address.'), true;
      if (!String(b.reason ?? '').trim()) return ctx.err(422, 'reason_required', 'A reason is required.'), true;
      if (sup.some((s) => s.workspaceId === w.ws.id && s.address === address)) return ctx.err(409, 'already_suppressed', 'Already suppressed for this organization.'), true;
      const s: Sup = { workspaceId: w.ws.id, organization: { id: w.ws.id, name: w.ws.name }, address, reason: 'manual', detail: String(b.reason), createdBy: ctx.op, createdAt: iso(now) }; sup.unshift(s);
      ctx.audit(ctx.op, 'suppression.add', address, 'ok', w.ws.name, { reason: String(b.reason) }); return ctx.send(201, { suppression: s }), true;
    }
    m = path.match(/^\/op\/v1\/suppressions\/([^/]+)\/([^/]+)$/);
    if (m && method === 'DELETE') {
      if (!ctx.require('suppressions.manage')) return true; const b = await ctx.body(); const i = sup.findIndex((s) => s.workspaceId === decodeURIComponent(m![1]!) && s.address === decodeURIComponent(m![2]!).toLowerCase());
      if (i < 0) return ctx.err(404, 'not_found', 'No such suppression.'), true; if (!String(b.reason ?? '').trim()) return ctx.err(422, 'reason_required', 'A reason is required.'), true;
      const [s] = sup.splice(i, 1); ctx.audit(ctx.op, 'suppression.remove', s!.address, 'ok', s!.organization.name, { reason: String(b.reason) }); return ctx.send(204), true;
    }
    return false;
  },
};
