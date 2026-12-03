// Mock Operator API: jobs, engine and backups (docs/operator-api.yaml: /jobs, /engine, /backups).
import { iso } from '../data';
import { RUNNABLE, makeJobs } from '../jobs';
import type { V2Module } from './index';

const MIN = 60_000, HOUR = 3_600_000, DAY = 86_400_000;
let ran: Record<string, number> = {}; let manual: { job: string; at: number; by: string }[] = []; let events = { connected: true, url: 'http://gateway:4000/internal/engine/events' as string | null };
const hist = (now: number, every: number, fail: boolean) => Array.from({ length: 10 }, (_, i) => ({ at: iso(now - (i + 1) * every * 1000), ok: !(fail && i < 3), error: fail && i < 3 ? 'object store timeout (retry scheduled)' : null, trigger: 'schedule' as const, by: 'system', seconds: Math.round((0.2 + (i % 4) * 0.15) * 100) / 100 }));

export const platform: V2Module = {
  name: 'platform',
  reset() { ran = {}; manual = []; events = { connected: true, url: 'http://gateway:4000/internal/engine/events' }; },
  async handle(ctx) {
    const { path, method } = ctx; const now = ctx.now();
    const detail = (j: ReturnType<typeof makeJobs>[number]) => {
      const runnable = RUNNABLE.has(j.id); const mine = manual.filter((m) => m.job === j.id).map((m) => ({ at: iso(m.at), ok: true, error: null, trigger: 'manual' as const, by: m.by, seconds: 0.4 }));
      return { ...j, runnable, notRunnableReason: runnable ? null : (j.id === 'purge' || j.id === 'maintenance' ? 'It closes or deletes organizations, so it only runs on its schedule.' : 'It already runs every minute.'), failures24h: j.status === 'failing' ? 3 : 0, history: [...mine, ...hist(now, j.everySeconds, j.status === 'failing')].slice(0, 10) };
    };
    if (path === '/op/v1/jobs' && method === 'GET') return ctx.send(200, { jobs: makeJobs(now, ran).map(detail), historyKept: 'The last 100 runs of each job.' }), true;
    let m = path.match(/^\/op\/v1\/jobs\/([a-z_]+)(\/run)?$/);
    if (m) {
      const j = makeJobs(now, ran).find((x) => x.id === m![1]); if (!j) return ctx.err(404, 'not_found', 'No such job.'), true;
      if (method === 'GET' && !m[2]) return ctx.send(200, { job: detail(j) }), true;
      if (method === 'POST' && m[2]) {
        if (!ctx.require('jobs.run')) return true;
        if (!RUNNABLE.has(j.id)) return ctx.err(409, 'not_runnable', 'This job cannot be run by hand.'), true;
        ran[j.id] = now; manual.push({ job: j.id, at: now, by: ctx.op }); ctx.audit(ctx.op, 'job.run', j.id, 'ok', j.label);
        return ctx.send(200, { job: detail(makeJobs(now, ran).find((x) => x.id === j.id)!), outcome: 'Finished without errors.' }), true;
      }
    }
    const engineView = () => {
      const down = ctx.scenario() === 'incident';
      return { checkedAt: iso(now), engine: { reachable: !down, latencyMs: down ? 0 : 14, pinnedVersion: '0.11.8', pinnedImage: 'stalwartlabs/stalwart:v0.11.8', pinnedDigest: 'sha256:9f1c0d2b7a3e4c5d6e7f8091a2b3c4d5e6f708192a3b4c5d6e7f8091a2b3c4d5', runningDigest: down ? null : 'sha256:9f1c0d2b7a3e4c5d6e7f8091a2b3c4d5e6f708192a3b4c5d6e7f8091a2b3c4d5', matchesPin: down ? null : true, pinFile: 'deploy/ENGINE_VERSION' },
        contractSuite: { available: true, ok: !down, at: iso(now - 5 * HOUR), image: 'stalwartlabs/stalwart:v0.11.8', reason: '' }, queue: { available: !down, messages: 231 },
        deliveryEvents: { connected: events.connected, secretConfigured: true, lastEventAt: events.connected ? iso(now - 4 * MIN) : null, webhookId: events.connected ? 'wh_01' : null, url: events.connected ? events.url : null, presentInEngine: events.connected, enabledInEngine: events.connected, events24h: events.connected ? 1204 : 0, events: ['delivered', 'bounced'] },
        capabilities: [{ id: 'queue', label: 'Queue list, retry and cancel', available: true, how: 'Management API' }, { id: 'delivery_events', label: 'Delivered and bounced recipients', available: events.connected, how: events.connected ? 'Signed webhook' : 'Connect the delivery events below' }, { id: 'complaints', label: 'Spam complaint reports (ARF)', available: true, how: 'Report mailbox' }],
        upgradeProcedure: 'Run the engine contract suite against the new version, then change the pinned version file and redeploy. Never upgrade by pulling a floating tag.' };
    };
    if (path === '/op/v1/engine' && method === 'GET') return ctx.send(200, engineView()), true;
    if (path === '/op/v1/engine/delivery-events') {
      if (method === 'PUT') { if (!ctx.require('engine.manage')) return true; const b = await ctx.body(); if (!/^https?:\/\/.+\/internal\/engine\/events$/.test(String(b.url ?? ''))) return ctx.err(422, 'invalid_url', 'The address must end in /internal/engine/events.'), true; events = { connected: true, url: String(b.url) }; ctx.audit(ctx.op, 'engine.events_connect', 'delivery events', 'ok', String(b.url)); return ctx.send(200, engineView()), true; }
      if (method === 'DELETE') { if (!ctx.require('engine.manage')) return true; if (!events.connected) return ctx.err(404, 'not_found', 'Not connected.'), true; events = { connected: false, url: null }; ctx.audit(ctx.op, 'engine.events_disconnect', 'delivery events'); return ctx.send(204), true; }
    }
    if (path === '/op/v1/backups' && method === 'GET') {
      const h = Array.from({ length: 8 }, (_, i) => ({ at: iso(now - (3 + i * 24) * HOUR), ok: i !== 4, file: `compact-${new Date(now - (3 + i * 24) * HOUR).toISOString().slice(0, 13)}.tar.zst.age`, bytes: 44_200_000_000 - i * 90_000_000, encrypted: true, verified: i !== 4, error: i === 4 ? 'disk full on the backup volume' : '' }));
      return ctx.send(200, { last: { configured: true, found: true, ok: true, at: iso(now - 3 * HOUR), ageHours: 3, file: h[0]!.file, bytes: h[0]!.bytes, lastError: null }, history: h, historyCounts: { ok: 7, failed: 1 },
        archives: h.filter((x) => x.ok).slice(0, 5).map((x) => ({ file: x.file, bytes: x.bytes, modifiedAt: x.at, encrypted: true })), directory: '/var/backups/compact', restoreTest: { available: true, ok: true, at: iso(now - 3 * DAY), seconds: 840, reason: '' }, note: null }), true;
    }
    return false;
  },
};
