// Mock Operator API: incidents and maintenance (docs/operator-api.yaml: /incidents).
import { iso } from '../data';
import type { V2Module } from './index';

const HOUR = 3_600_000, DAY = 86_400_000;
const COMPONENTS = [['mail_delivery', 'Mail delivery'], ['mail_receiving', 'Mail receiving'], ['web_app', 'Web app'], ['mail_apps', 'Mail apps (IMAP, SMTP)'], ['calendar_contacts', 'Calendar and contacts'], ['admin_console', 'Admin console'], ['signup', 'Sign-up'], ['api', 'API']] as const;
const label = (id: string) => COMPONENTS.find(([k]) => k === id)?.[1] ?? id;
type Upd = { id: number; at: string; status: string; message: string; public: boolean; author: string };
type Inc = { id: number; kind: 'incident' | 'maintenance'; title: string; status: string; impact: string; components: string[]; public: boolean; publicTitle: string | null; startedAt: string | null; resolvedAt: string | null; scheduledStart: string | null; scheduledEnd: string | null; createdBy: string; createdAt: string; updatedAt: string; updates: Upd[] };
let items: Inc[] = []; let seeded = false; let nextId = 1; let nextUpd = 1; let scenarioApplied = false;
const CLOSED = new Set(['resolved', 'completed', 'cancelled']);

function view(i: Inc) {
  const ups = [...i.updates].sort((a, b) => b.id - a.id);
  return { id: i.id, kind: i.kind, title: i.title, status: i.status, impact: i.impact, active: !CLOSED.has(i.status), components: i.components.map((c) => ({ id: c, label: label(c) })), public: i.public, publicTitle: i.publicTitle, startedAt: i.startedAt, resolvedAt: i.resolvedAt,
    scheduledStart: i.scheduledStart, scheduledEnd: i.scheduledEnd, createdBy: i.createdBy, createdAt: i.createdAt, updatedAt: i.updatedAt, latestUpdate: ups[0] ?? null, updates: ups };
}
const upd = (status: string, message: string, at: number, author: string, pub = false): Upd => ({ id: nextUpd++, at: iso(at), status, message, public: pub, author });

export const incidents: V2Module = {
  name: 'incidents',
  reset() { items = []; seeded = false; nextId = 1; nextUpd = 1; scenarioApplied = false; },
  async handle(ctx) {
    const { path, method, q } = ctx; const now = ctx.now();
    if (!path.startsWith('/op/v1/incidents')) return false;
    if (!seeded) {
      seeded = true; const op = 'ops@compact.test';
      items.push({ id: nextId++, kind: 'incident', title: 'Delayed delivery to one large provider', status: 'resolved', impact: 'minor', components: ['mail_delivery'], public: true, publicTitle: 'Delayed delivery to some recipients', startedAt: iso(now - 6 * DAY), resolvedAt: iso(now - 6 * DAY + 5 * HOUR), scheduledStart: null, scheduledEnd: null, createdBy: op, createdAt: iso(now - 6 * DAY), updatedAt: iso(now - 6 * DAY + 5 * HOUR),
        updates: [upd('investigating', 'Messages to one provider are being deferred.', now - 6 * DAY, op, true), upd('identified', 'The provider is rate limiting our sending addresses.', now - 6 * DAY + 2 * HOUR, op, true), upd('resolved', 'Delivery is back to normal.', now - 6 * DAY + 5 * HOUR, op, true)] });
      items.push({ id: nextId++, kind: 'maintenance', title: 'Mail engine upgrade', status: 'scheduled', impact: 'none', components: ['mail_delivery', 'mail_receiving'], public: true, publicTitle: null, startedAt: null, resolvedAt: null, scheduledStart: iso(now + 5 * DAY), scheduledEnd: iso(now + 5 * DAY + 2 * HOUR), createdBy: op, createdAt: iso(now - DAY), updatedAt: iso(now - DAY),
        updates: [upd('scheduled', 'Mail may be briefly delayed while the engine restarts.', now - DAY, op, true)] });
    }
    if (ctx.scenario() === 'incident' && !scenarioApplied) { scenarioApplied = true; items.unshift({ id: nextId++, kind: 'incident', title: 'Mail engine is not responding', status: 'investigating', impact: 'major', components: ['mail_delivery', 'mail_receiving'], public: false, publicTitle: null, startedAt: iso(now - 20 * 60_000), resolvedAt: null, scheduledStart: null, scheduledEnd: null, createdBy: 'system', createdAt: iso(now - 20 * 60_000), updatedAt: iso(now - 5 * 60_000), updates: [upd('investigating', 'The engine health probe has been failing for 20 minutes.', now - 20 * 60_000, 'system')] }); }
    if (ctx.scenario() === 'normal' && scenarioApplied) { scenarioApplied = false; items = items.filter((i) => i.createdBy !== 'system'); }

    if (path === '/op/v1/incidents/public' && method === 'GET') {
      const pub = items.filter((i) => i.public); const active = pub.filter((i) => !CLOSED.has(i.status) && i.kind === 'incident');
      return ctx.send(200, { generatedAt: iso(now), overall: active.length ? 'degraded_performance' : 'operational', components: COMPONENTS.map(([id, l]) => ({ id, label: l, status: active.some((i) => i.components.includes(id)) ? 'degraded_performance' : 'operational' })), active: active.map((i) => ({ id: i.id, title: i.publicTitle ?? i.title, status: i.status })), scheduled: pub.filter((i) => i.kind === 'maintenance' && i.status === 'scheduled').map((i) => ({ id: i.id, title: i.publicTitle ?? i.title, scheduledStart: i.scheduledStart, scheduledEnd: i.scheduledEnd })), recent: pub.filter((i) => i.kind === 'incident' && CLOSED.has(i.status)).map((i) => ({ id: i.id, title: i.publicTitle ?? i.title, resolvedAt: i.resolvedAt })) }), true;
    }
    if (path === '/op/v1/incidents' && method === 'GET') {
      const st = q.get('status') ?? 'all'; const kind = q.get('kind');
      const rows = items.filter((i) => (!kind || i.kind === kind) && (st === 'all' || (st === 'active') === !CLOSED.has(i.status))).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
      return ctx.send(200, { incidents: rows.map(view), components: COMPONENTS.map(([id, l]) => ({ id, label: l })), statuses: { incident: ['investigating', 'identified', 'monitoring', 'resolved'], maintenance: ['scheduled', 'in_progress', 'completed', 'cancelled'] }, impacts: ['none', 'minor', 'major', 'critical'] }), true;
    }
    if (path === '/op/v1/incidents' && method === 'POST') {
      if (!ctx.require('incidents.manage')) return true; const b = await ctx.body(); const kind = b.kind === 'maintenance' ? 'maintenance' : b.kind === undefined || b.kind === 'incident' ? 'incident' : null;
      if (!kind) return ctx.err(422, 'invalid_kind', 'kind must be incident or maintenance'), true;
      if (!String(b.title ?? '').trim() || !String(b.message ?? '').trim()) return ctx.err(422, 'invalid_text', 'A title and a message are needed.'), true;
      const comps: string[] = Array.isArray(b.components) ? b.components : []; if (!comps.length || comps.some((c) => !COMPONENTS.some(([k]) => k === c))) return ctx.err(422, 'invalid_components', 'Choose at least one known component.'), true;
      const impact = String(b.impact ?? (kind === 'incident' ? 'minor' : 'none')); if (!['none', 'minor', 'major', 'critical'].includes(impact)) return ctx.err(422, 'invalid_impact', 'Unknown impact.'), true;
      const status = String(b.status ?? (kind === 'incident' ? 'investigating' : 'scheduled')); const ok = kind === 'incident' ? ['investigating', 'identified', 'monitoring', 'resolved'] : ['scheduled', 'in_progress', 'completed', 'cancelled']; if (!ok.includes(status)) return ctx.err(422, 'invalid_status', 'Unknown status.'), true;
      if (kind === 'maintenance') { const a = Date.parse(b.scheduledStart), z = Date.parse(b.scheduledEnd); if (!Number.isFinite(a) || !Number.isFinite(z)) return ctx.err(422, 'invalid_time', 'Give a start and an end time.'), true; if (z <= a) return ctx.err(422, 'invalid_window', 'The end must be after the start.'), true; }
      const i: Inc = { id: nextId++, kind, title: String(b.title).trim(), status, impact, components: comps, public: b.public === true, publicTitle: b.publicTitle ? String(b.publicTitle) : null, startedAt: kind === 'incident' ? iso(now) : null, resolvedAt: CLOSED.has(status) ? iso(now) : null, scheduledStart: kind === 'maintenance' ? iso(Date.parse(b.scheduledStart)) : null, scheduledEnd: kind === 'maintenance' ? iso(Date.parse(b.scheduledEnd)) : null, createdBy: ctx.op, createdAt: iso(now), updatedAt: iso(now), updates: [] };
      i.updates.push(upd(status, String(b.message), now, ctx.op, i.public)); items.unshift(i); ctx.audit(ctx.op, 'incident.create', String(i.id), 'ok', i.title); return ctx.send(201, { incident: view(i) }), true;
    }
    const m = path.match(/^\/op\/v1\/incidents\/(\d+)(\/updates)?$/);
    if (m) {
      const i = items.find((x) => x.id === Number(m[1])); if (!i) return ctx.err(404, 'not_found', 'No such incident.'), true;
      if (method === 'GET' && !m[2]) return ctx.send(200, { incident: view(i) }), true;
      if (method === 'POST' && m[2]) {
        if (!ctx.require('incidents.manage')) return true; const b = await ctx.body();
        if (!String(b.message ?? '').trim()) return ctx.err(422, 'invalid_text', 'A message is needed.'), true;
        const status = String(b.status ?? i.status); if (!(i.kind === 'incident' ? ['investigating', 'identified', 'monitoring', 'resolved'] : ['scheduled', 'in_progress', 'completed', 'cancelled']).includes(status)) return ctx.err(422, 'invalid_status', 'Unknown status.'), true;
        i.status = status; i.updatedAt = iso(now); if (CLOSED.has(status)) i.resolvedAt = iso(now); i.updates.push(upd(status, String(b.message), now, ctx.op, b.public ?? i.public)); ctx.audit(ctx.op, 'incident.update', String(i.id), 'ok', status); return ctx.send(201, { incident: view(i) }), true;
      }
      if (method === 'PATCH' && !m[2]) {
        if (!ctx.require('incidents.manage')) return true; const b = await ctx.body();
        if (b.impact !== undefined && !['none', 'minor', 'major', 'critical'].includes(b.impact)) return ctx.err(422, 'invalid_impact', 'Unknown impact.'), true;
        for (const k of ['title', 'impact', 'public', 'publicTitle'] as const) if (b[k] !== undefined) (i as Record<string, unknown>)[k] = b[k];
        i.updatedAt = iso(now); ctx.audit(ctx.op, 'incident.update', String(i.id), 'ok', 'details'); return ctx.send(200, { incident: view(i) }), true;
      }
    }
    return false;
  },
};
