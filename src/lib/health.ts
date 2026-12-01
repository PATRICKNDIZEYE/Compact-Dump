// The API reports facts (reachable, digests, ages, counts). Turning them into green, amber and red is a presentation rule,
// kept here in one place so the status board, the sidebar dot and the tests agree. Thresholds mirror the gateway's own alerts.
import { formatBytes, formatDuration, formatRelative } from '@/lib/format';
import type { Health } from '@/lib/api/types';

export type Status = 'ok' | 'degraded' | 'down' | 'unknown';
export type Check = { id: string; name: string; status: Status; summary: string; details: { label: string; value: string }[]; note?: string };

const BACKUP_MAX_AGE_H = 26;   // the gateway raises a backup alert past this
const QUEUE_ALERT = 100;       // and past this many queued messages
const CLIENT_GROUPS_ALERT = 5; // and for this many client error groups in the last hour

const worst = (a: Status, b: Status): Status => {
  const rank: Record<Status, number> = { ok: 0, unknown: 1, degraded: 2, down: 3 };
  return rank[b] > rank[a] ? b : a;
};

export function deriveChecks(h: Health, now = Date.now()): Check[] {
  const out: Check[] = [];

  const e = h.engine ?? {};
  out.push({
    id: 'engine', name: 'Mail engine',
    status: !e.reachable ? 'down' : e.matchesPin === false ? 'degraded' : 'ok',
    summary: !e.reachable ? 'Unreachable' : e.matchesPin === false ? 'Running image differs from the pinned image' : e.matchesPin === true ? 'Reachable, running the pinned image' : 'Reachable (running image not reported)',
    note: e.matchesPin === null || e.matchesPin === undefined ? 'The deployment does not report the running digest, so the pin cannot be verified.' : undefined,
    details: [
      { label: 'Latency', value: e.reachable ? `${e.latencyMs ?? 0} ms` : '—' },
      { label: 'Pinned version', value: e.pinnedVersion ?? '—' },
      { label: 'Pinned image', value: e.pinnedImage ?? '—' },
      { label: 'Pinned digest', value: short(e.pinnedDigest) },
      { label: 'Running digest', value: short(e.runningDigest) },
    ],
  });

  const g = h.gateway ?? {};
  out.push({
    id: 'gateway', name: 'Gateway', status: 'ok', summary: `Serving, up ${formatDuration((g.uptimeSeconds ?? 0) * 1000)}`,
    details: [{ label: 'Version', value: g.version ?? '—' }, { label: 'Build', value: g.build ?? '—' }, { label: 'Started', value: formatRelative(g.startedAt) }, { label: 'Mode', value: g.production ? 'Production' : 'Development' }],
  });

  const q = h.queue;
  out.push(!q || q.available === false
    ? { id: 'queue', name: 'Outbound queue', status: 'unknown', summary: q?.reason ?? 'Not available', details: [] }
    : { id: 'queue', name: 'Outbound queue', status: (q.messages ?? 0) > QUEUE_ALERT ? 'degraded' : 'ok', summary: `${q.messages ?? 0} message${q.messages === 1 ? '' : 's'} queued`, details: [{ label: 'Alert above', value: String(QUEUE_ALERT) }] });

  const b = h.backup;
  if (!b || !b.configured) out.push({ id: 'backup', name: 'Backups', status: 'unknown', summary: 'Not configured', details: [], note: 'No backup marker file is configured for this gateway.' });
  else {
    const bad = !b.found || b.readable === false || b.ok === false;
    out.push({
      id: 'backup', name: 'Backups',
      status: bad ? 'down' : (b.ageHours ?? 0) > BACKUP_MAX_AGE_H ? 'degraded' : 'ok',
      summary: !b.found ? 'No backup recorded' : b.ok === false ? 'Last backup failed' : `Last backup ${b.ageHours === null || b.ageHours === undefined ? '—' : `${Math.round(b.ageHours)} h ago`}`,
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
    : { id: 'contract', name: 'Engine contract suite', status: c.ok ? 'ok' : 'down', summary: c.ok ? `Passed ${formatRelative(c.at, now)}` : `Failed ${formatRelative(c.at, now)}`, details: [{ label: 'Engine image', value: c.image ?? '—' }] });

  const er = h.errors;
  if (er) {
    const s5 = er.server5xx?.lastHour ?? 0, cl = er.client?.groups ?? 0;
    out.push({
      id: 'errors', name: 'Errors',
      status: s5 > 0 ? 'down' : (er.client?.lastHour ?? 0) >= CLIENT_GROUPS_ALERT ? 'degraded' : 'ok',
      summary: `${er.server5xx?.last24h ?? 0} server 5xx and ${er.client?.last24h ?? 0} client errors in 24 h`,
      details: [{ label: 'Server 5xx, last hour', value: String(s5) }, { label: 'Client errors, last hour', value: String(er.client?.lastHour ?? 0) }, { label: 'Client error groups', value: String(cl) }, { label: 'Kept for', value: `${er.retentionDays ?? 0} days` }],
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

const short = (d?: string | null) => (d ? (d.length > 24 ? `${d.slice(0, 19)}…` : d) : '—');
const yn = (v?: boolean | null) => (v === null || v === undefined ? '—' : v ? 'Yes' : 'No');
