// The API reports facts (reachable, digests, ages, counts). Turning them into green, amber and red is a presentation rule,
// kept here in one place so the status board, the sidebar dot and the tests agree. Thresholds mirror the gateway's own alerts.
import { formatBytes, formatDuration, formatRelative } from '@/lib/format';
import type { Health } from '@/lib/api/types';

export type Status = 'ok' | 'degraded' | 'down' | 'unknown';
export type Check = { id: string; name: string; status: Status; summary: string; details: { label: string; value: string }[]; note?: string; /** Plain-language rule shown under "How this is decided". */ rule?: string };

const BACKUP_MAX_AGE_H = 26;   // the gateway raises a backup alert past this
const QUEUE_ALERT = 100;       // and past this many queued messages
const CLIENT_GROUPS_ALERT = 5; // and for this many client error groups in the last hour

const worst = (a: Status, b: Status): Status => {
  const rank: Record<Status, number> = { ok: 0, unknown: 1, degraded: 2, down: 3 };
  return rank[b] > rank[a] ? b : a;
};

/** "17 d 4 h", "5 h 12 min" */
export function formatUptime(seconds: number): string {
  const m = Math.floor(seconds / 60), h = Math.floor(m / 60), d = Math.floor(h / 24);
  return d > 0 ? `${d} d ${h % 24} h` : h > 0 ? `${h} h ${m % 60} min` : `${m} min`;
}

export function deriveChecks(h: Health, now = Date.now()): Check[] {
  const out: Check[] = [];

  const e = h.engine ?? {};
  out.push({
    id: 'engine', name: 'Mail engine',
    status: !e.reachable ? 'down' : e.matchesPin === false ? 'degraded' : 'ok',
    summary: !e.reachable ? 'Not responding' : e.matchesPin === false ? 'Running a different version than the approved one' : 'Responding normally',
    note: e.reachable && (e.matchesPin === null || e.matchesPin === undefined) ? 'This deployment does not report which build is running, so it cannot be verified against the approved version.' : undefined,
    rule: 'Down when the engine does not answer. Degraded when it runs a different build than the approved one.',
    details: [
      { label: 'Response time', value: e.reachable ? `${e.latencyMs ?? 0} ms` : '—' },
      { label: 'Version', value: e.pinnedVersion ?? '—' },
      { label: 'Approved build', value: e.matchesPin === true ? 'Matches' : e.matchesPin === false ? 'Differs' : 'Not reported' },
    ],
  });

  const g = h.gateway ?? {};
  out.push({
    id: 'gateway', name: 'Gateway', status: 'ok', summary: `Serving requests, up ${formatUptime(g.uptimeSeconds ?? 0)}`,
    rule: 'Shown as operational whenever this console can reach it.',
    details: [{ label: 'Version', value: g.version ?? '—' }, { label: 'Build', value: g.build ?? '—' }, { label: 'Started', value: formatRelative(g.startedAt) }, { label: 'Mode', value: g.production ? 'Production' : 'Development' }],
  });

  const q = h.queue;
  out.push(!q || q.available === false
    ? { id: 'queue', name: 'Outbound queue', status: 'unknown', summary: q?.reason ?? 'Not available', details: [] }
    : { id: 'queue', name: 'Outbound queue', status: (q.messages ?? 0) > QUEUE_ALERT ? 'degraded' : 'ok', summary: `${q.messages ?? 0} message${q.messages === 1 ? '' : 's'} waiting to be delivered`, rule: `Degraded when more than ${QUEUE_ALERT} messages are queued.`, details: [{ label: 'Alert above', value: `${QUEUE_ALERT} messages` }] });

  const b = h.backup;
  if (!b || !b.configured) out.push({ id: 'backup', name: 'Backups', status: 'unknown', summary: 'Not configured', details: [], note: 'No backup marker file is configured for this gateway.' });
  else {
    const bad = !b.found || b.readable === false || b.ok === false;
    out.push({
      id: 'backup', name: 'Backups',
      status: bad ? 'down' : (b.ageHours ?? 0) > BACKUP_MAX_AGE_H ? 'degraded' : 'ok',
      summary: !b.found ? 'No backup recorded' : b.ok === false ? 'Last backup failed' : `Last backup ${b.ageHours === null || b.ageHours === undefined ? '—' : `${Math.round(b.ageHours)} h ago`}`,
      rule: `Degraded when the last backup is more than ${BACKUP_MAX_AGE_H} hours old. Down when it failed or is missing.`,
      details: [{ label: 'File', value: b.file ?? '—' }, { label: 'Size', value: b.bytes === null || b.bytes === undefined ? '—' : formatBytes(b.bytes) }, { label: 'Encrypted', value: yn(b.encrypted) }, { label: 'Verified', value: yn(b.verified) }, { label: 'Alert after', value: `${BACKUP_MAX_AGE_H} h` }, ...(b.lastError ? [{ label: 'Last error', value: String(b.lastError) }] : [])],
    });
  }

  const r = h.restoreTest;
  out.push(!r || r.available === false
    ? { id: 'restore', name: 'Restore test', status: 'unknown', summary: r?.reason ?? 'Not run yet', details: [] }
    : { id: 'restore', name: 'Restore test', status: r.ok ? 'ok' : 'down', summary: r.ok ? `Passed ${formatRelative(r.at, now)}` : `Failed ${formatRelative(r.at, now)}`, details: [{ label: 'Took', value: formatDuration((r.seconds ?? 0) * 1000) }] });

  const c = h.contractSuite;
  out.push(!c || c.available === false
    ? { id: 'contract', name: 'Engine contract suite', status: 'unknown', summary: c?.reason ?? 'Not run yet', details: [] }
    : { id: 'contract', name: 'Engine contract suite', status: c.ok ? 'ok' : 'down', summary: c.ok ? `Passed ${formatRelative(c.at, now)}` : `Failed ${formatRelative(c.at, now)}`, details: [] });

  const er = h.errors;
  if (er) {
    const s5 = er.server5xx?.lastHour ?? 0, clh = er.client?.lastHour ?? 0, cl = er.client?.groups ?? 0;
    const st: Status = s5 > 0 ? 'down' : clh >= CLIENT_GROUPS_ALERT ? 'degraded' : 'ok';
    out.push({
      id: 'errors', name: 'Errors', status: st,
      summary: s5 > 0 ? `${s5} server error${s5 === 1 ? '' : 's'} in the last hour` : clh >= CLIENT_GROUPS_ALERT ? `${clh} app errors in the last hour` : 'No server errors in the last hour',
      rule: `Down when any server error happened in the last hour. Degraded at ${CLIENT_GROUPS_ALERT} or more app (browser) errors in the last hour.`,
      details: [{ label: 'Server errors, 24 h', value: String(er.server5xx?.last24h ?? 0) }, { label: 'App errors, 24 h', value: String(er.client?.last24h ?? 0) }, { label: 'Open error groups', value: String(cl + (er.server5xx?.groups ?? 0)) }, { label: 'Kept for', value: `${er.retentionDays ?? 0} days` }],
    });
  }
  return out;
}

export function overallStatus(h: Health): Status {
  let s: Status = 'ok';
  for (const c of deriveChecks(h)) if (c.status !== 'unknown') s = worst(s, c.status);
  for (const j of h.jobs ?? []) if (j.status === 'failing' || j.status === 'stale') s = worst(s, 'degraded');
  return s;
}

const yn = (v?: boolean | null) => (v === null || v === undefined ? '—' : v ? 'Yes' : 'No');
