// Mock incidents and maintenance. Active incidents are empty by default; the 'incident' scenario adds one about the mail engine.
import { iso } from '../data';
import type { Incident, IncidentStatus, Maintenance } from '../../src/lib/api/v2/incidents';
const COMPONENTS = ['Mail engine', 'Gateway', 'Outbound queue', 'Web app', 'Sign-in', 'DNS checks'] as const; // keep in step with src/lib/api/v2/incidents.ts
import type { V2Ctx, V2Module } from './index';

const HOUR = 3_600_000, DAY = 86_400_000;
let incidents: Incident[] | null = null;
let maintenance: Maintenance[] = [];
let nextId = 1060;
const SCENARIO_ID = 'INC-1050';

function seed(ctx: V2Ctx) {
  const now = ctx.now();
  incidents = [{
    id: 'INC-1041', title: 'Delayed delivery of outbound mail', status: 'resolved', severity: 'incident', components: ['Outbound queue'],
    startedAt: iso(now - 4 * DAY - 2 * HOUR), updatedAt: iso(now - 4 * DAY), resolvedAt: iso(now - 4 * DAY),
    updates: [
      { at: iso(now - 4 * DAY), status: 'resolved', message: 'The queue has drained and delivery times are back to normal.', by: 'ops@fllare.test' },
      { at: iso(now - 4 * DAY - HOUR), status: 'monitoring', message: 'A fix is in place. We are watching the queue drain.', by: 'operations@fllare.test' },
      { at: iso(now - 4 * DAY - 2 * HOUR), status: 'investigating', message: 'Outbound mail to one large provider is being deferred. We are looking into it.', by: 'ops@fllare.test' },
    ],
  }];
  maintenance = [{ id: 'MNT-310', title: 'Mail engine upgrade', components: ['Mail engine'], startsAt: iso(now + 3 * DAY), endsAt: iso(now + 3 * DAY + 2 * HOUR), status: 'scheduled', note: 'Sending and receiving continue; web sessions may reconnect once.' }];
}
const mStatus = (m: Maintenance, now: number): Maintenance['status'] => (now >= Date.parse(m.endsAt) ? 'completed' : now >= Date.parse(m.startsAt) ? 'in_progress' : 'scheduled');

export const incidentsModule: V2Module = {
  name: 'incidents',
  reset() { incidents = null; maintenance = []; nextId = 1060; },
  async handle(ctx) {
    const { path, method } = ctx; const now = ctx.now();
    if (!path.startsWith('/op/v1/incidents') && path !== '/op/v1/maintenance') return false;
    if (!incidents) seed(ctx);
    const list = incidents!;
    const has = list.some((i) => i.id === SCENARIO_ID);
    if (ctx.scenario() === 'incident' && !has) list.unshift({ id: SCENARIO_ID, title: 'Mail engine is unreachable', status: 'investigating', severity: 'incident', components: ['Mail engine'], startedAt: iso(now - 4 * 60_000), updatedAt: iso(now - 4 * 60_000), resolvedAt: null, updates: [{ at: iso(now - 4 * 60_000), status: 'investigating', message: 'Health checks to the mail engine are failing. We are investigating.', by: 'ops@fllare.test' }] });
    if (ctx.scenario() !== 'incident' && has) list.splice(list.findIndex((i) => i.id === SCENARIO_ID), 1);

    if (path === '/op/v1/incidents' && method === 'GET') {
      return ctx.send(200, { incidents: [...list].sort((a, b) => b.startedAt.localeCompare(a.startedAt)), maintenance: maintenance.map((m) => ({ ...m, status: mStatus(m, now) })) }), true;
    }
    if (path === '/op/v1/incidents' && method === 'POST') {
      if (!ctx.require('incident.manage')) return true;
      const b = await ctx.body(); const title = String(b.title ?? '').trim(); const message = String(b.message ?? '').trim();
      if (!title || !message) return ctx.err(422, 'invalid_incident', 'A title and a first update are required.'), true;
      if (!['incident', 'advisory'].includes(b.severity)) return ctx.err(422, 'invalid_severity', 'Severity must be incident or advisory.'), true;
      const components = (Array.isArray(b.components) ? b.components : []).filter((c: unknown) => (COMPONENTS as readonly string[]).includes(String(c)));
      if (!components.length) return ctx.err(422, 'components_required', 'Choose at least one affected component.'), true;
      const inc: Incident = { id: `INC-${nextId++}`, title, status: 'investigating', severity: b.severity, components, startedAt: iso(now), updatedAt: iso(now), resolvedAt: null, updates: [{ at: iso(now), status: 'investigating', message, by: ctx.op }] };
      list.unshift(inc); ctx.audit(ctx.op, 'incident.create', inc.id, 'ok', title);
      return ctx.send(201, inc), true;
    }
    const m = path.match(/^\/op\/v1\/incidents\/([^/]+)\/updates$/);
    if (m && method === 'POST') {
      if (!ctx.require('incident.manage')) return true;
      const inc = list.find((i) => i.id === m[1]); if (!inc) return ctx.err(404, 'not_found', 'Incident not found.'), true;
      const b = await ctx.body(); const message = String(b.message ?? '').trim(); const status = b.status as IncidentStatus;
      if (!['investigating', 'identified', 'monitoring', 'resolved'].includes(status) || !message) return ctx.err(422, 'invalid_update', 'A status and a message are required.'), true;
      if (inc.status === 'resolved') return ctx.err(409, 'already_resolved', 'This incident is resolved.'), true;
      inc.status = status; inc.updatedAt = iso(now); inc.resolvedAt = status === 'resolved' ? iso(now) : null; inc.updates.unshift({ at: iso(now), status, message, by: ctx.op });
      ctx.audit(ctx.op, 'incident.update', inc.id, 'ok', status);
      return ctx.send(200, inc), true;
    }
    if (path === '/op/v1/maintenance' && method === 'POST') {
      if (!ctx.require('incident.manage')) return true;
      const b = await ctx.body(); const title = String(b.title ?? '').trim();
      const s = Date.parse(b.startsAt), e = Date.parse(b.endsAt);
      if (!title || Number.isNaN(s) || Number.isNaN(e) || e <= s) return ctx.err(422, 'invalid_maintenance', 'A title and a start before the end are required.'), true;
      const components = (Array.isArray(b.components) ? b.components : []).filter((c: unknown) => (COMPONENTS as readonly string[]).includes(String(c)));
      if (!components.length) return ctx.err(422, 'components_required', 'Choose at least one affected component.'), true;
      const mt: Maintenance = { id: `MNT-${nextId++}`, title, components, startsAt: iso(s), endsAt: iso(e), status: 'scheduled', note: String(b.note ?? '') };
      maintenance.push(mt); ctx.audit(ctx.op, 'maintenance.schedule', mt.id, 'ok', title);
      return ctx.send(201, mt), true;
    }
    return false;
  },
};
export { incidentsModule as incidents };
