// Mock Operator API: abuse cases, sending limits and restrictions (docs/operator-api.yaml).
import { iso } from '../data';
import { staff } from './core';
import type { V2Ctx, V2Module } from './index';

const HOUR = 3_600_000, DAY = 86_400_000;
const CATEGORIES = ['spam', 'phishing', 'malware', 'account_compromise', 'copyright', 'other'];
type Org = { id: string; name: string };
type Case = { id: number; source: 'mailbox' | 'manual'; status: 'open' | 'investigating' | 'resolved' | 'dismissed'; category: string; reporter: string; subject: string; summary: string; workspaceId: string | null; assignee: string | null; outcome: string | null; messageRef: string | null; createdBy: string; createdAt: string; updatedAt: string; closedAt: string | null };
type Override = { daily: number | null; hourly: number | null; reason: string; setBy: string; setAt: string };
let cases: Case[] = []; let notes = new Map<number, { id: number; author: string; text: string; createdAt: string }[]>(); let overrides = new Map<string, Override>(); let seeded = false; let nextId = 1; let nextNote = 1;
let defaults = { unverified: { daily: 50, hourly: 20 }, new: { daily: 500, hourly: 100 }, established: { daily: 2000, hourly: 300 }, newDays: 30 };
const hash = (s: string) => { let h = 2166136261; for (const c of s) h = Math.imul(h ^ c.charCodeAt(0), 16777619); return h >>> 0; };

function orgLimits(ctx: V2Ctx, w: ReturnType<V2Ctx['wsById']> & object) {
  const tier = !w.ws.domain.verified ? 'unverified' : Date.now() - Date.parse(w.ws.createdAt) < defaults.newDays * DAY ? 'new' : 'established';
  const base = defaults[tier]; const ov = overrides.get(w.ws.id) ?? null; const daily = ov?.daily ?? base.daily; const hourly = ov?.hourly ?? base.hourly;
  const h = hash(w.ws.id); const used = Math.min(Math.round(daily * (0.04 + (h % 90) / 100)), Math.round(daily * 1.0));
  void ctx;
  return { tier, daily, hourly, tierDefault: { daily: base.daily, hourly: base.hourly }, override: ov, usage: { lastHour: Math.min(hourly, Math.round(used / 9)), last24h: w.ws.id === ctx.db().workspaces[3]!.ws.id ? Math.round(daily * 0.93) : used } };
}
const caseView = (ctx: V2Ctx, c: Case) => { const w = c.workspaceId ? ctx.wsById(c.workspaceId) : undefined; return { ...c, organization: w ? ({ id: w.ws.id, name: w.ws.name } as Org) : null }; };

export const safety: V2Module = {
  name: 'safety',
  reset() { cases = []; notes = new Map(); overrides = new Map(); seeded = false; nextId = 1; nextNote = 1; defaults = { unverified: { daily: 50, hourly: 20 }, new: { daily: 500, hourly: 100 }, established: { daily: 2000, hourly: 300 }, newDays: 30 }; },
  async handle(ctx) {
    const { path, method, q } = ctx; const now = ctx.now(); const db = ctx.db();
    if (!seeded) {
      seeded = true; const orgs = db.workspaces.filter((w) => w.ws.source === 'signup' && w.ws.status === 'active'); const mk = (c: Partial<Case>): Case => ({ id: nextId++, source: 'mailbox', status: 'open', category: 'spam', reporter: 'reporter@bigmail.example', subject: '', summary: '', workspaceId: null, assignee: null, outcome: null, messageRef: null, createdBy: 'system', createdAt: iso(now - 2 * HOUR), updatedAt: iso(now - HOUR), closedAt: null, ...c });
      cases = [mk({ subject: 'Spam from a Compact address', summary: 'Received three unsolicited offers from sales@' + orgs[1]!.ws.primaryDomain + '.', workspaceId: orgs[1]!.ws.id, createdAt: iso(now - 3 * HOUR) }),
        mk({ subject: 'Phishing page linked in a newsletter', category: 'phishing', summary: 'The link leads to a fake sign-in page.', workspaceId: orgs[4]!.ws.id, status: 'investigating', assignee: 'operations@compact.test', createdAt: iso(now - 1 * DAY), updatedAt: iso(now - 4 * HOUR) }),
        mk({ subject: 'Possible compromised mailbox', category: 'account_compromise', source: 'manual', createdBy: 'support@compact.test', reporter: 'customer', summary: 'Customer reports sent mail they did not write.', workspaceId: orgs[2]!.ws.id, status: 'resolved', outcome: 'Password reset forced and sessions ended.', createdAt: iso(now - 6 * DAY), updatedAt: iso(now - 5 * DAY), closedAt: iso(now - 5 * DAY) }),
        mk({ subject: 'Report with no organization named', summary: 'Complaint about a message with an unknown sender.', createdAt: iso(now - 9 * DAY), status: 'dismissed', outcome: 'Not sent from Compact (forged header).', updatedAt: iso(now - 8 * DAY), closedAt: iso(now - 8 * DAY) })];
      notes.set(2, [{ id: nextNote++, author: 'operations@compact.test', text: 'Confirmed the landing page. Waiting for the customer to reply.', createdAt: iso(now - 4 * HOUR) }]);
      overrides.set(orgs[1]!.ws.id, { daily: 200, hourly: 40, reason: 'Spam complaints above threshold', setBy: 'ops@compact.test', setAt: iso(now - 2 * DAY) });
    }

    if (path === '/op/v1/abuse' && method === 'GET') {
      const st = q.get('status'); const cat = q.get('category'); const as = q.get('assignee'); const ws = q.get('workspace'); const term = (q.get('q') ?? '').toLowerCase(); const limit = Math.min(1000, Math.max(1, Number(q.get('limit') || 100)));
      const rows = cases.filter((c) => (!st || c.status === st) && (!cat || c.category === cat) && (!as || c.assignee === as) && (!ws || c.workspaceId === ws) && (!term || [c.subject, c.summary, c.reporter].some((v) => v.toLowerCase().includes(term)))).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
      const counts: Record<string, number> = {}; for (const c of cases) counts[c.status] = (counts[c.status] ?? 0) + 1;
      return ctx.send(200, { cases: rows.slice(0, limit).map((c) => caseView(ctx, c)), counts, intake: { mailbox: 'abuse@compact.example', lastPolledAt: iso(now - 6 * 60_000) } }), true;
    }
    if (path === '/op/v1/abuse' && method === 'POST') {
      if (!ctx.require('abuse.manage')) return true; const b = await ctx.body();
      if (!String(b.subject ?? '').trim() || String(b.subject).length > 300) return ctx.err(422, 'invalid_subject', 'A subject of 1 to 300 characters is needed.'), true;
      if (b.category !== undefined && !CATEGORIES.includes(b.category)) return ctx.err(422, 'invalid_category', 'Unknown category.'), true;
      const c: Case = { id: nextId++, source: 'manual', status: 'open', category: b.category ?? 'other', reporter: String(b.reporter ?? ''), subject: String(b.subject).trim(), summary: String(b.summary ?? ''), workspaceId: b.workspaceId ?? null, assignee: null, outcome: null, messageRef: null, createdBy: ctx.op, createdAt: iso(now), updatedAt: iso(now), closedAt: null };
      cases.unshift(c); ctx.audit(ctx.op, 'abuse.create', String(c.id), 'ok', c.subject); return ctx.send(201, { case: caseView(ctx, c) }), true;
    }
    let m = path.match(/^\/op\/v1\/abuse\/(\d+)(\/notes)?$/);
    if (m) {
      const c = cases.find((x) => x.id === Number(m![1])); if (!c) return ctx.err(404, 'not_found', 'No such case.'), true;
      if (method === 'GET' && !m[2]) return ctx.send(200, { case: caseView(ctx, c), notes: [...(notes.get(c.id) ?? [])].sort((a, b) => b.id - a.id) }), true;
      if (method === 'POST' && m[2]) {
        if (!ctx.require('abuse.comment')) return true; const b = await ctx.body(); const text = String(b.text ?? '').trim(); if (!text || text.length > 4000) return ctx.err(422, 'invalid_note', 'A note needs 1 to 4,000 characters.'), true;
        const list = notes.get(c.id) ?? []; list.push({ id: nextNote++, author: ctx.op, text, createdAt: iso(now) }); notes.set(c.id, list); ctx.audit(ctx.op, 'abuse.note', String(c.id)); return ctx.send(201, { notes: [...list].sort((a, b) => b.id - a.id) }), true;
      }
      if (method === 'PATCH' && !m[2]) {
        if (!ctx.require('abuse.manage')) return true; const b = await ctx.body();
        if (b.status !== undefined && !['open', 'investigating', 'resolved', 'dismissed'].includes(b.status)) return ctx.err(422, 'invalid_status', 'Unknown status.'), true;
        if (b.category !== undefined && !CATEGORIES.includes(b.category)) return ctx.err(422, 'invalid_category', 'Unknown category.'), true;
        if (b.assignee && !staff().some((s) => s.active && s.email === b.assignee)) return ctx.err(422, 'not_staff', 'The assignee must be an active staff member.'), true;
        const closing = b.status === 'resolved' || b.status === 'dismissed'; const outcome = b.outcome !== undefined ? String(b.outcome).trim() : c.outcome;
        if (closing && !outcome) return ctx.err(422, 'outcome_required', 'Say what was done before closing the case.'), true;
        const before = { status: c.status, assignee: c.assignee };
        for (const k of ['status', 'assignee', 'workspaceId', 'category'] as const) if (b[k] !== undefined) (c as Record<string, unknown>)[k] = b[k];
        if (b.outcome !== undefined) c.outcome = outcome; c.updatedAt = iso(now); c.closedAt = closing ? iso(now) : b.status ? null : c.closedAt;
        ctx.audit(ctx.op, 'abuse.update', String(c.id), 'ok', c.subject, { before, after: { status: c.status, assignee: c.assignee } }); return ctx.send(200, { case: caseView(ctx, c) }), true;
      }
    }

    if (path === '/op/v1/limits' && method === 'GET') {
      const orgs = db.workspaces.filter((w) => w.ws.status !== 'deleted').map((w) => ({ id: w.ws.id, name: w.ws.name, primaryDomain: w.ws.primaryDomain, status: w.ws.status, limits: orgLimits(ctx, w) })).sort((a, b) => b.limits.usage.last24h / (b.limits.daily || 1) - a.limits.usage.last24h / (a.limits.daily || 1));
      return ctx.send(200, { defaults, organizations: orgs, enforcement: 'Sends over a limit are refused with 429 sending_limit. SMTP clients that connect straight to the mail engine are not counted.' }), true;
    }
    if (path === '/op/v1/limits/defaults' && method === 'PUT') {
      if (!ctx.require('limits.manage')) return true; const b = await ctx.body();
      if (!String(b.reason ?? '').trim()) return ctx.err(422, 'reason_required', 'A reason is required.'), true;
      const next = JSON.parse(JSON.stringify(defaults)) as typeof defaults;
      for (const t of ['unverified', 'new', 'established'] as const) if (b[t] !== undefined) for (const k of ['daily', 'hourly'] as const) if (b[t][k] !== undefined) { const n = b[t][k]; if (!Number.isInteger(n) || n < 0 || n > 1_000_000) return ctx.err(422, 'invalid_limit', 'Limits are whole numbers from 0 to 1,000,000.'), true; next[t][k] = n; }
      if (b.newDays !== undefined) { if (!Number.isInteger(b.newDays) || b.newDays < 0 || b.newDays > 365) return ctx.err(422, 'invalid_days', 'Days are 0 to 365.'), true; next.newDays = b.newDays; }
      ctx.audit(ctx.op, 'limits.defaults', 'defaults', 'ok', '', { reason: String(b.reason), before: defaults, after: next }); defaults = next; return ctx.send(200, { defaults }), true;
    }
    m = path.match(/^\/op\/v1\/workspaces\/([^/]+)\/limits$/);
    if (m) {
      const w = ctx.wsById(m[1]!); if (!w) return ctx.err(404, 'not_found', 'Organization not found.'), true;
      if (method === 'GET') return ctx.send(200, { limits: orgLimits(ctx, w) }), true;
      if (!ctx.require('limits.manage')) return true; const b = await ctx.body(); const reason = String(b.reason ?? '').trim();
      if (!reason) return ctx.err(422, 'reason_required', 'A reason is required.'), true;
      if (method === 'PUT') {
        for (const k of ['daily', 'hourly'] as const) if (b[k] !== undefined && b[k] !== null && (!Number.isInteger(b[k]) || b[k] < 0 || b[k] > 1_000_000)) return ctx.err(422, 'invalid_limit', 'Limits are whole numbers from 0 to 1,000,000.'), true;
        const before = overrides.get(w.ws.id) ?? null; const ov: Override = { daily: b.daily ?? null, hourly: b.hourly ?? null, reason, setBy: ctx.op, setAt: iso(now) };
        if (ov.daily === null && ov.hourly === null) overrides.delete(w.ws.id); else overrides.set(w.ws.id, ov);
        ctx.audit(ctx.op, 'limits.set', w.ws.name, 'ok', '', { reason, before, after: ov }); return ctx.send(200, { limits: orgLimits(ctx, w) }), true;
      }
      if (method === 'DELETE') { if (!overrides.has(w.ws.id)) return ctx.err(404, 'not_found', 'There is no override to remove.'), true; const before = overrides.get(w.ws.id); overrides.delete(w.ws.id); ctx.audit(ctx.op, 'limits.reset', w.ws.name, 'ok', '', { reason, before }); return ctx.send(200, { limits: orgLimits(ctx, w) }), true; }
    }

    if (path === '/op/v1/restrictions' && method === 'GET') {
      const ws = db.workspaces;
      return ctx.send(200, {
        signupBlocks: db.blocks,
        suspendedOrganizations: ws.filter((w) => w.ws.status === 'suspended' || w.ws.status === 'claim_expired').map((w) => ({ id: w.ws.id, name: w.ws.name, primaryDomain: w.ws.primaryDomain, kind: w.ws.status as 'suspended' | 'claim_expired', suspension: w.ws.suspension })),
        suspendedPeople: ws.filter((w) => w.ws.status === 'active').flatMap((w) => w.people.filter((p) => p.suspended).map((p) => ({ email: p.email, suspendedAt: iso(now - 4 * DAY), suspendedBy: w.ws.owner, source: 'workspace_admin' as const }))),
        sendingLimitOverrides: [...overrides.keys()].flatMap((id) => { const w = ctx.wsById(id); return w ? [{ id, name: w.ws.name, primaryDomain: w.ws.primaryDomain, limits: orgLimits(ctx, w) }] : []; }),
      }), true;
    }
    return false;
  },
};
