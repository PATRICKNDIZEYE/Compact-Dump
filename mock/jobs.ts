// Background job definitions shared by GET /system (v1 summary) and GET /jobs (detail).
import { iso } from './data';

export type JobId = 'mail_scheduler' | 'domain_checks' | 'deliverability' | 'dmarc' | 'import' | 'maintenance' | 'purge' | 'queue_monitor' | 'complaints' | 'abuse_mailbox' | 'rbl' | 'audit_retention';
export type JobRow = { id: JobId; label: string; everySeconds: number; status: 'ok' | 'failing' | 'stale' | 'not_run' | 'not_configured'; lastRunAt: string | null; lastOkAt: string | null; lastError: string | null; runs: number };
export const RUNNABLE = new Set(['queue_monitor', 'rbl', 'complaints', 'abuse_mailbox', 'dmarc', 'deliverability', 'audit_retention']);

export function makeJobs(now: number, ran: Record<string, number> = {}): JobRow[] {
  const ago = (m: number) => iso(now - m * 60_000); const ok = (id: JobId, label: string, every: number, mins: number, runs: number): JobRow => ({ id, label, everySeconds: every, status: 'ok', lastRunAt: ran[id] ? iso(ran[id]!) : ago(mins), lastOkAt: ran[id] ? iso(ran[id]!) : ago(mins), lastError: null, runs: runs + (ran[id] ? 1 : 0) });
  return [
    ok('mail_scheduler', 'Snooze and reminders', 30, 0.3, 48211), ok('domain_checks', 'Domain checks', 60, 0.6, 24102), ok('deliverability', 'Deliverability checks', 60, 0.7, 24101), ok('dmarc', 'DMARC reports', 600, 4, 2410),
    ok('import', 'Mail import', 60, 0.5, 24100), ok('maintenance', 'Retention and claim expiry', 3600, 22, 402),
    { id: 'purge', label: 'Purge deleted organizations', everySeconds: 3600, status: 'failing', lastRunAt: ago(22), lastOkAt: ago(60 * 26), lastError: 'purge ws_8kd: object store timeout (retry scheduled)', runs: 402 },
    ok('queue_monitor', 'Queue sampling', 60, 0.4, 24090), ok('complaints', 'Spam complaint reports', 600, 5, 2400),
    { id: 'abuse_mailbox', label: 'Abuse mailbox', everySeconds: 300, status: 'ok', lastRunAt: ago(6), lastOkAt: ago(6), lastError: null, runs: 4800 + (ran.abuse_mailbox ? 1 : 0) },
    ok('rbl', 'Blocklist checks', 21600, 120, 80), ok('audit_retention', 'Audit retention', 3600, 31, 402),
  ];
}
