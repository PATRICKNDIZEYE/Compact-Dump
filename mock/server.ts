// Local stand-in for the gateway's Operator API (internal listener, default :4100). Same shape as src/lib/api/types.ts.
// Real behaviours: password + TOTP sign-in, cookie session, CSRF header, 401 on expiry, audit trail on every action.
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { randomBytes } from 'node:crypto';
import type * as T from '../src/lib/api/types';
import { seed, iso, T_STEPS, type Seed } from './data';
import { verifyTotp } from './totp';

const PORT = Number(process.env.MOCK_PORT || 4100);
const LATENCY = Number(process.env.MOCK_LATENCY ?? 120);
const OP_EMAIL = 'ops@fllare.test', OP_PASSWORD = 'fllare-ops-1';
const SESSION_TTL = 8 * 3600_000;
const COOKIE = 'fllare_op'; // the real listener uses __Host-fllare_op (Secure); plain here so http://localhost works in every browser

let db: Seed = seed();
let signupMode: T.SignupSettings = { mode: 'approval', updated_at: iso(Date.now() - 9 * 86400_000), updated_by: 'Rita Mukamana' };
let scenario: 'normal' | 'incident' = 'normal';
const extraSignupEvents = new Map<string, T.TimelineEvent[]>();
const sessions = new Map<string, { csrf: string; expires: number; operator: T.Operator }>();
const challenges = new Map<string, { email: string; fails: number }>();
let failRule: { prefix: string; status: number; left: number } | null = null;
const loginFails = new Map<string, number>();
const me = () => db.operators[0]!;

const uid = (p: string) => `${p}_${randomBytes(4).toString('hex')}`;
const DAY = 86400_000;

function send(res: ServerResponse, status: number, body?: unknown, headers: Record<string, string> = {}) {
  const h = { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', 'X-Request-Id': uid('req'), ...headers };
  res.writeHead(status, h);
  res.end(body === undefined ? undefined : typeof body === 'string' ? body : JSON.stringify(body));
}
const err = (res: ServerResponse, status: number, code: string, message: string, fields?: Record<string, string>) => send(res, status, { error: { code, message, fields } });
async function readBody(req: IncomingMessage): Promise<any> {
  const chunks: Buffer[] = []; for await (const c of req) chunks.push(c as Buffer);
  if (!chunks.length) return {};
  try { return JSON.parse(Buffer.concat(chunks).toString('utf8')); } catch { return {}; }
}
function cookieOf(req: IncomingMessage, name: string) {
  return (req.headers.cookie ?? '').split(/;\s*/).map((c) => c.split('=')).find(([k]) => k === name)?.[1];
}
const setCookie = (id: string, maxAge: number) => `${COOKIE}=${id}; HttpOnly; SameSite=Strict; Path=/; Max-Age=${maxAge}`;

function recordAudit(action: string, target_type: string, target_id: string | null, target_label: string | null, detail: string | null = null) {
  db.audit.unshift({ id: uid('aud'), at: iso(Date.now()), actor: me().name, action, target_type, target_id, target_label, ip: '10.8.0.14', detail });
}
function paginate<X>(all: X[], q: URLSearchParams, max = 100): T.Page<X> {
  const page_size = Math.min(max, Math.max(1, Number(q.get('page_size') || 25)));
  const page = Math.max(1, Number(q.get('page') || 1));
  return { items: all.slice((page - 1) * page_size, page * page_size), total: all.length, page, page_size };
}
const csvCell = (v: unknown) => { const s = String(v ?? ''); return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
const toCsv = (rows: Record<string, unknown>[]) => { const cols = Object.keys(rows[0] ?? {}); return [cols.join(','), ...rows.map((r) => cols.map((c) => csvCell(r[c])).join(','))].join('\n') + '\n'; };

// ---- filtering
function filterSignups(q: URLSearchParams): T.Signup[] {
  const term = (q.get('q') ?? '').trim().toLowerCase();
  const statuses = (q.get('status') ?? '').split(',').filter(Boolean);
  const step = q.get('step'); const from = q.get('from'); const to = q.get('to');
  let list = db.signups.filter((s) =>
    (!term || [s.email, s.company_name, s.domain, s.id].some((v) => v?.toLowerCase().includes(term))) &&
    (!statuses.length || statuses.includes(s.status)) && (!step || s.last_step === step) &&
    (!from || s.started_at >= from) && (!to || s.started_at <= to + 'T23:59:59.999Z'));
  const [key = 'started_at', dir = 'desc'] = (q.get('sort') ?? 'started_at:desc').split(':');
  if (['started_at', 'last_activity_at', 'email', 'company_name', 'status', 'last_step'].includes(key)) {
    list = [...list].sort((a, b) => String((a as any)[key] ?? '').localeCompare(String((b as any)[key] ?? '')) * (dir === 'asc' ? 1 : -1));
  }
  return list;
}
function filterAudit(q: URLSearchParams) {
  const term = (q.get('q') ?? '').toLowerCase(); const actor = q.get('actor'); const action = q.get('action'); const from = q.get('from'); const to = q.get('to');
  return db.audit.filter((a) => (!term || [a.target_label, a.action, a.detail, a.actor].some((v) => v?.toLowerCase().includes(term))) && (!actor || a.actor === actor) && (!action || a.action === action) && (!from || a.at >= from) && (!to || a.at <= to + 'T23:59:59.999Z'));
}
const wsEffective = (w: T.Workspace): T.Workspace => w;

function signupDetail(s: T.Signup): T.SignupDetail {
  const d = db.details.get(s.id)!;
  const idx = T_STEPS.indexOf(s.last_step);
  const t0 = Date.parse(s.started_at), t1 = Date.parse(s.last_activity_at);
  const events: T.TimelineEvent[] = T_STEPS.slice(0, idx + 1).map((st, i) => ({
    id: `${s.id}_${st}`, at: iso(t0 + ((t1 - t0) * i) / Math.max(1, idx)), title: db.STEP_LABEL[st], detail: st === 'verify' && !s.email_verified ? 'Code sent, not entered' : null, actor: null, kind: 'step',
  }));
  if (d.resend) events.push({ id: `${s.id}_rs`, at: iso(t0 + 600_000), title: `Verification email resent (${d.resend}×)`, detail: null, actor: null, kind: 'email' });
  for (const e of extraSignupEvents.get(s.id) ?? []) events.push(e);
  events.sort((a, b) => b.at.localeCompare(a.at));
  return { ...s, answers: d.answers, timeline: events, flags: d.flags, ip: d.ip, user_agent: d.ua, resend_count: d.resend };
}
function addSignupEvent(id: string, title: string, detail: string | null = null) {
  const l = extraSignupEvents.get(id) ?? []; l.push({ id: uid('ev'), at: iso(Date.now()), title, detail, actor: me().name, kind: 'operator' }); extraSignupEvents.set(id, l);
}
function addWsEvent(id: string, title: string, detail: string | null = null) {
  db.wsTimeline.get(id)!.unshift({ id: uid('tl'), at: iso(Date.now()), title, detail, actor: me().name, kind: 'operator' });
}

function overview(): T.Overview {
  const now = Date.now();
  const day = (n: number) => iso(now - n * DAY).slice(0, 10);
  const inLast = (n: number) => db.signups.filter((s) => Date.parse(s.started_at) > now - n * DAY);
  const count = (st: T.SignupStep) => db.signups.filter((s) => T_STEPS.indexOf(s.last_step) >= T_STEPS.indexOf(st) && s.status !== 'blocked').length;
  const series = (seedv: number, base: number, amp: number) => Array.from({ length: 14 }, (_, i) => Math.round(base + Math.sin(i * 0.9 + seedv) * amp + i * (amp / 14)));
  const active = db.wsList.filter((w) => w.status === 'active').length;
  const total7 = inLast(7).length, prev7 = db.signups.filter((s) => { const t = Date.parse(s.started_at); return t <= now - 7 * DAY && t > now - 14 * DAY; }).length;
  const completed = db.signups.filter((s) => s.status === 'completed').length;
  const trend = (id: string, label: string, base: number, amp: number, k: number): T.Trend => ({ id, label, points: Array.from({ length: 30 }, (_, i) => ({ date: day(29 - i), value: Math.max(0, Math.round(base + Math.sin(i * 0.6 + k) * amp + i * (amp / 25))) })) });
  const alerts: T.Alert[] = [];
  if (scenario === 'incident') alerts.push({ id: 'al_engine', severity: 'critical', title: 'Mail engine is unreachable', body: 'Health probe to the mail engine has failed for 4 minutes. Inbound mail is queuing at the edge.', href: '/health', raised_at: iso(now - 4 * 60_000) });
  alerts.push(
    { id: 'al_queue', severity: 'warning', title: 'Outbound queue is deferring mail', body: '214 messages deferred, oldest 9 minutes. Mostly one destination (gmail.com, 4xx).', href: '/health', raised_at: iso(now - 38 * 60_000) },
    { id: 'al_review', severity: 'info', title: `${db.signups.filter((s) => s.status === 'pending_review').length} signups waiting for review`, body: 'Signup mode is "approval". The oldest has waited since yesterday.', href: '/signups?status=pending_review', raised_at: iso(now - 3 * 3600_000) },
    { id: 'al_dns', severity: 'warning', title: 'Domain checks failing for 5 workspaces', body: 'SPF or DKIM no longer validates. Owners have not been contacted yet.', href: '/workspaces', raised_at: iso(now - 7 * 3600_000) },
  );
  return {
    generated_at: iso(now),
    kpis: [
      { id: 'signups_7d', label: 'Signups, 7 days', value: total7, delta_pct: prev7 ? Math.round(((total7 - prev7) / prev7) * 100) : null, period: 'vs previous 7 days', series: series(1, 6, 4), unit: 'count' },
      { id: 'activation', label: 'Signup completion', value: Math.round((completed / db.signups.length) * 1000) / 10, unit: 'percent', delta_pct: 3, period: 'vs previous 30 days', series: series(2, 30, 5) },
      { id: 'active_ws', label: 'Active workspaces', value: active, unit: 'count', delta_pct: 8, period: 'vs 30 days ago', series: series(3, 18, 4) },
      { id: 'seats', label: 'People on platform', value: db.wsList.reduce((a, w) => a + w.people_count, 0), unit: 'count', delta_pct: 11, period: 'vs 30 days ago', series: series(4, 240, 40) },
      { id: 'abandoned', label: 'Abandoned signups', value: db.signups.filter((s) => s.status === 'abandoned').length, unit: 'count', delta_pct: -4, period: 'vs previous 30 days', series: series(5, 8, 3) },
      { id: 'suspended', label: 'Suspended workspaces', value: db.wsList.filter((w) => w.status === 'suspended').length, unit: 'count', delta_pct: null, period: 'now', series: series(6, 2, 1) },
    ],
    funnel: [
      { step: 'email', label: 'Entered email', count: db.signups.length }, { step: 'verify', label: 'Verified email', count: count('verify') },
      { step: 'company', label: 'Company details', count: count('company') }, { step: 'domain', label: 'Domain claimed', count: count('domain') },
      { step: 'plan', label: 'Plan chosen', count: count('plan') }, { step: 'done', label: 'Workspace created', count: count('done') },
    ],
    trends: [trend('signups', 'Signups per day', 5, 3, 0), trend('workspaces', 'Workspaces created per day', 1, 1, 2), trend('messages', 'Messages sent per day (thousands)', 40, 10, 4)],
    alerts,
  };
}

function health(): T.Health {
  const now = Date.now(); const ago = (m: number) => iso(now - m * 60_000);
  const down = scenario === 'incident';
  const checks: T.HealthCheck[] = [
    { id: 'mail_engine', name: 'Mail engine', status: down ? 'down' : 'ok', summary: down ? 'Unreachable: connection refused' : 'Reachable, pinned version running', last_checked_at: ago(0.5), latency_ms: down ? null : 14, detail: { running_version: '0.11.8', pinned_version: '0.11.8', imap: !down, smtp: !down, jmap: !down } },
    { id: 'gateway', name: 'Gateway', status: 'ok', summary: 'Serving, p95 118 ms', last_checked_at: ago(0.5), latency_ms: 6, detail: { version: '0.4.2+a91c3e07', uptime_h: 412, p95_ms: 118 } },
    { id: 'queue', name: 'Outbound queue', status: 'degraded', summary: '214 deferred, oldest 9 min', last_checked_at: ago(1), latency_ms: null, detail: { depth: 231, deferred: 214, oldest_age_s: 540 } },
    { id: 'backups', name: 'Backups', status: 'ok', summary: 'Last backup 3 h ago, 41.2 GB', last_checked_at: ago(4), latency_ms: null, detail: { last_backup_at: ago(180), size_gb: 41.2, retention_days: 35 } },
    { id: 'restore_test', name: 'Restore test', status: 'ok', summary: 'Passed 3 days ago, restored in 14 min', last_checked_at: ago(60 * 72), latency_ms: null, detail: { last_passed_at: ago(60 * 72), duration_min: 14, rows_verified: 1_284_113 } },
    { id: 'client_errors', name: 'Client errors', status: 'degraded', summary: '3 error groups in 24 h', last_checked_at: ago(2), latency_ms: null, detail: { groups: 3, events_24h: 41 } },
    { id: 'server_5xx', name: 'Server 5xx', status: 'ok', summary: '0.02% of requests in 24 h', last_checked_at: ago(1), latency_ms: null, detail: { rate_pct: 0.02, count_24h: 37 } },
  ];
  const overall: T.HealthStatus = checks.some((c) => c.status === 'down') ? 'down' : checks.some((c) => c.status === 'degraded') ? 'degraded' : 'ok';
  return {
    generated_at: iso(now), overall, checks,
    error_groups: [
      { id: 'eg_1', kind: 'client', title: 'TypeError: Cannot read properties of undefined (reading "threadId")', count_24h: 24, first_seen_at: ago(60 * 30), last_seen_at: ago(14), sample: 'mail/ThreadList.tsx:212 in onSelect, build 0.4.2+a91c3e07' },
      { id: 'eg_2', kind: 'client', title: 'JMAP request timed out after 15000 ms', count_24h: 13, first_seen_at: ago(60 * 20), last_seen_at: ago(52), sample: 'Email/query via /jmap, mostly mobile networks' },
      { id: 'eg_3', kind: 'client', title: 'ResizeObserver loop completed with undelivered notifications', count_24h: 4, first_seen_at: ago(60 * 70), last_seen_at: ago(60 * 5), sample: 'calendar/DayGrid.tsx' },
      { id: 'eg_4', kind: 'server_5xx', title: '502 on POST /api/v1/domains/check', count_24h: 31, first_seen_at: ago(60 * 22), last_seen_at: ago(25), sample: 'upstream DNS resolver timeout (3 s)' },
      { id: 'eg_5', kind: 'server_5xx', title: '500 on GET /api/v1/files/{id}/preview', count_24h: 6, first_seen_at: ago(60 * 9), last_seen_at: ago(60 * 2), sample: 'xlsx preview: unexpected sheet XML' },
    ],
    jobs: [
      { name: 'domain-recheck', schedule: 'every 15 min', last_run_at: ago(6), last_status: 'ok', duration_ms: 8420, next_run_at: ago(-9), last_error: null },
      { name: 'queue-sweeper', schedule: 'every 5 min', last_run_at: ago(2), last_status: 'ok', duration_ms: 310, next_run_at: ago(-3), last_error: null },
      { name: 'abandoned-signup-nudge', schedule: 'hourly', last_run_at: ago(41), last_status: 'ok', duration_ms: 1204, next_run_at: ago(-19), last_error: null },
      { name: 'backup-snapshot', schedule: 'every 6 h', last_run_at: ago(180), last_status: 'ok', duration_ms: 612_000, next_run_at: ago(-180), last_error: null },
      { name: 'soft-delete-purge', schedule: 'daily 02:00 UTC', last_run_at: ago(60 * 7), last_status: 'failed', duration_ms: 2100, next_run_at: ago(-60 * 17), last_error: 'purge ws_8kd: object store timeout (retry scheduled)' },
      { name: 'audit-archive', schedule: 'daily 03:00 UTC', last_run_at: ago(60 * 6), last_status: 'ok', duration_ms: 44_800, next_run_at: ago(-60 * 18), last_error: null },
    ],
    contract_suite: { status: down ? 'unknown' : 'pass', passed: down ? 0 : 148, failed: 0, total: 148, run_at: ago(60 * 5), engine_version: '0.11.8', failures: [] },
  };
}

function reset() { db = seed(); extraSignupEvents.clear(); sessions.clear(); challenges.clear(); loginFails.clear(); failRule = null; scenario = 'normal'; signupMode = { mode: 'approval', updated_at: iso(Date.now() - 9 * DAY), updated_by: 'Rita Mukamana' }; }

async function handle(req: IncomingMessage, res: ServerResponse) {
  const url = new URL(req.url ?? '/', 'http://x');
  const path = url.pathname.replace(/\/+$/, '') || '/'; const q = url.searchParams; const method = req.method ?? 'GET';
  const m = (re: RegExp) => path.match(re);
  if (LATENCY) await new Promise((r) => setTimeout(r, LATENCY));

  // test hooks
  if (path.startsWith('/__mock/')) {
    const b = await readBody(req);
    if (path === '/__mock/reset') { reset(); return send(res, 204); }
    if (path === '/__mock/expire') { sessions.clear(); return send(res, 204); }
    if (path === '/__mock/scenario') { scenario = b.name === 'incident' ? 'incident' : 'normal'; return send(res, 204); }
    if (path === '/__mock/fail') { failRule = { prefix: b.prefix, status: b.status ?? 500, left: b.count ?? 1 }; return send(res, 204); }
    return err(res, 404, 'not_found', 'Unknown mock hook');
  }
  if (path === '/healthz') return send(res, 200, { ok: true });

  if (failRule && path.startsWith(failRule.prefix) && failRule.left > 0) { failRule.left--; return err(res, failRule.status, 'injected', 'Injected failure (mock)'); }

  // ---- auth
  if (path === '/auth/login' && method === 'POST') {
    const b = await readBody(req);
    const email = String(b.email ?? '').toLowerCase();
    if ((loginFails.get(email) ?? 0) >= 5) return err(res, 429, 'locked', 'Too many attempts. Try again in 15 minutes.');
    if (email !== OP_EMAIL || b.password !== OP_PASSWORD) { loginFails.set(email, (loginFails.get(email) ?? 0) + 1); return err(res, 401, 'invalid_credentials', 'Email or password is incorrect.'); }
    const id = uid('chl'); challenges.set(id, { email, fails: 0 });
    return send(res, 200, { challenge_id: id, mfa_required: true });
  }
  if (path === '/auth/totp' && method === 'POST') {
    const b = await readBody(req); const ch = challenges.get(String(b.challenge_id));
    if (!ch) return err(res, 401, 'challenge_expired', 'This sign-in step expired. Start again.');
    if (!/^\d{6}$/.test(String(b.code)) || !verifyTotp(String(b.code))) {
      ch.fails++; if (ch.fails >= 5) { challenges.delete(String(b.challenge_id)); return err(res, 429, 'locked', 'Too many wrong codes. Start again.'); }
      return err(res, 401, 'invalid_code', 'That code is not valid. Check the code in your authenticator app.');
    }
    challenges.delete(String(b.challenge_id));
    const sid = randomBytes(16).toString('hex'); const csrf = randomBytes(16).toString('hex'); const expires = Date.now() + SESSION_TTL;
    sessions.set(sid, { csrf, expires, operator: me() });
    recordAudit('auth.login', 'operator', me().id, me().email);
    return send(res, 200, { operator: me(), csrf_token: csrf, expires_at: iso(expires) }, { 'Set-Cookie': setCookie(sid, SESSION_TTL / 1000) });
  }
  const sid = cookieOf(req, COOKIE); const sess = sid ? sessions.get(sid) : undefined;
  if (!sess || sess.expires < Date.now()) { if (sid) sessions.delete(sid); return err(res, 401, 'unauthenticated', 'Your session has expired. Sign in again.'); }
  if (path === '/auth/session') return send(res, 200, { operator: sess.operator, csrf_token: sess.csrf, expires_at: iso(sess.expires) });
  if (method !== 'GET' && req.headers['x-csrf-token'] !== sess.csrf) return err(res, 403, 'csrf', 'Missing or invalid CSRF token.');
  if (path === '/auth/logout') { sessions.delete(sid!); return send(res, 204, undefined, { 'Set-Cookie': setCookie('', 0) }); }

  // ---- reads
  if (path === '/overview') return send(res, 200, overview());
  if (path === '/system/health') return send(res, 200, health());
  if (path === '/search') {
    const t = (q.get('q') ?? '').toLowerCase().trim(); if (!t) return send(res, 200, { hits: [] });
    const w = db.wsList.filter((x) => [x.name, x.primary_domain, x.owner.email, x.id].some((v) => v.toLowerCase().includes(t))).slice(0, 6).map((x) => ({ type: 'workspace' as const, id: x.id, title: x.name, subtitle: `${x.primary_domain} · ${x.status}` }));
    const s = db.signups.filter((x) => [x.email, x.company_name, x.domain, x.id].some((v) => v?.toLowerCase().includes(t))).slice(0, 6).map((x) => ({ type: 'signup' as const, id: x.id, title: x.email, subtitle: `${x.company_name ?? 'No company yet'} · ${x.status.replace('_', ' ')}` }));
    return send(res, 200, { hits: [...w, ...s] });
  }
  if (path === '/signups' && method === 'GET') return send(res, 200, paginate(filterSignups(q), q));
  if (path === '/signups/export.csv') {
    const rows = filterSignups(q).map((s) => ({ id: s.id, email: s.email, company: s.company_name, domain: s.domain, country: s.country, status: s.status, last_step: s.last_step, email_verified: s.email_verified, source: s.source, started_at: s.started_at, last_activity_at: s.last_activity_at }));
    recordAudit('signup.export', 'signup', null, null, `${rows.length} rows`);
    return send(res, 200, toCsv(rows), { 'Content-Type': 'text/csv; charset=utf-8' });
  }
  let mm = m(/^\/signups\/([^/]+)$/);
  if (mm && method === 'GET') { const s = db.signups.find((x) => x.id === mm![1]); return s ? send(res, 200, signupDetail(s)) : err(res, 404, 'not_found', 'Signup not found'); }
  mm = m(/^\/signups\/([^/]+)\/(resend-verification|block|approve|invite-code)$/);
  if (mm && method === 'POST') {
    const s = db.signups.find((x) => x.id === mm![1]); if (!s) return err(res, 404, 'not_found', 'Signup not found');
    const b = await readBody(req); const act = mm[2];
    if (act === 'resend-verification') {
      if (s.email_verified) return err(res, 409, 'already_verified', 'This email address is already verified.');
      if (s.status === 'blocked') return err(res, 409, 'blocked', 'This signup is blocked.');
      db.details.get(s.id)!.resend++; addSignupEvent(s.id, 'Verification email resent'); recordAudit('signup.resend', 'signup', s.id, s.email); return send(res, 204);
    }
    if (act === 'block') {
      if (!String(b.reason ?? '').trim()) return err(res, 422, 'validation', 'A reason is required.', { reason: 'Required' });
      s.status = 'blocked'; addSignupEvent(s.id, 'Signup blocked', b.reason); recordAudit('signup.block', 'signup', s.id, s.email, `Reason: ${b.reason}`); return send(res, 204);
    }
    if (act === 'approve') {
      if (s.status !== 'pending_review') return err(res, 409, 'invalid_state', 'Only signups waiting for review can be approved.');
      s.status = 'approved'; addSignupEvent(s.id, 'Signup approved'); recordAudit('signup.approve', 'signup', s.id, s.email); return send(res, 204);
    }
    const code = `FLR-${randomBytes(6).toString('hex').toUpperCase()}`;
    const inv: T.CreatedInviteCode = { id: uid('inv'), hint: `FLR-…${code.slice(-4)}`, note: b.note || s.email, created_at: iso(Date.now()), created_by: me().name, expires_at: iso(Date.now() + 14 * DAY), used_at: null, used_by: null, revoked_at: null, status: 'active', code };
    const { code: _c, ...stored } = inv; db.invites.unshift(stored); addSignupEvent(s.id, 'Invite code issued', stored.hint); recordAudit('invite.create', 'invite', inv.id, s.email); return send(res, 200, inv);
  }

  if (path === '/workspaces' && method === 'GET') {
    const t = (q.get('q') ?? '').toLowerCase().trim(); const st = q.get('status');
    const list = db.wsList.filter((w) => (!st || w.status === st) && (!t || [w.name, w.primary_domain, w.owner.email, w.id].some((v) => v.toLowerCase().includes(t)))).map(wsEffective);
    return send(res, 200, paginate(list, q));
  }
  mm = m(/^\/workspaces\/([^/]+)$/);
  if (mm && method === 'GET') {
    const w = db.wsList.find((x) => x.id === mm![1]); if (!w) return err(res, 404, 'not_found', 'Workspace not found');
    const meta = db.wsMeta.get(w.id)!;
    return send(res, 200, { ...w, domains: db.wsDomains.get(w.id)!, people: db.wsPeople.get(w.id)!, usage: db.wsUsage.get(w.id)!, timeline: db.wsTimeline.get(w.id)!, notes: db.wsNotes.get(w.id)!, ...meta } satisfies T.WorkspaceDetail);
  }
  mm = m(/^\/workspaces\/([^/]+)\/(notes|suspend|restore|reset-owner-access|transfer-ownership|delete|undelete)$/);
  if (mm && method === 'POST') {
    const w = db.wsList.find((x) => x.id === mm![1]); if (!w) return err(res, 404, 'not_found', 'Workspace not found');
    const b = await readBody(req); const meta = db.wsMeta.get(w.id)!; const act = mm[2];
    if (act === 'notes') {
      const body = String(b.body ?? '').trim(); if (!body) return err(res, 422, 'validation', 'A note cannot be empty.', { body: 'Required' });
      const n: T.Note = { id: uid('note'), at: iso(Date.now()), author: me().name, body }; db.wsNotes.get(w.id)!.unshift(n); recordAudit('workspace.note', 'workspace', w.id, w.name); return send(res, 200, n);
    }
    if (act === 'suspend') {
      if (w.status !== 'active') return err(res, 409, 'invalid_state', 'Only active workspaces can be suspended.');
      if (!String(b.reason ?? '').trim()) return err(res, 422, 'validation', 'A reason is required.', { reason: 'Required' });
      w.status = 'suspended'; meta.suspended_reason = b.reason; addWsEvent(w.id, 'Workspace suspended', b.reason); recordAudit('workspace.suspend', 'workspace', w.id, w.name, `Reason: ${b.reason}`); return send(res, 204);
    }
    if (act === 'restore') {
      if (w.status !== 'suspended') return err(res, 409, 'invalid_state', 'Only suspended workspaces can be restored.');
      w.status = 'active'; meta.suspended_reason = null; addWsEvent(w.id, 'Workspace restored'); recordAudit('workspace.restore', 'workspace', w.id, w.name); return send(res, 204);
    }
    if (act === 'reset-owner-access') { addWsEvent(w.id, 'Owner access reset', `Recovery email sent to ${w.owner.email}`); recordAudit('workspace.reset_owner', 'workspace', w.id, w.name); return send(res, 204); }
    if (act === 'transfer-ownership') {
      const people = db.wsPeople.get(w.id)!; const next = people.find((p) => p.id === b.new_owner_id && p.status === 'active');
      if (!next || next.role === 'owner') return err(res, 422, 'validation', 'Choose an active member who is not already the owner.', { new_owner_id: 'Invalid' });
      people.forEach((p) => { if (p.role === 'owner') p.role = 'admin'; }); next.role = 'owner'; w.owner = { id: next.id, name: next.name, email: next.email };
      addWsEvent(w.id, 'Ownership transferred', `New owner ${next.email}`); recordAudit('workspace.transfer', 'workspace', w.id, w.name, `New owner ${next.email}`); return send(res, 204);
    }
    if (act === 'delete') {
      if (w.status === 'deleted') return err(res, 409, 'invalid_state', 'Workspace is already deleted.');
      if (b.confirm_name !== w.name) return err(res, 422, 'validation', 'Typed name does not match.', { confirm_name: 'Does not match' });
      w.status = 'deleted'; meta.deleted_at = iso(Date.now()); meta.purge_at = iso(Date.now() + 30 * DAY); addWsEvent(w.id, 'Workspace soft-deleted', 'Purge scheduled in 30 days'); recordAudit('workspace.delete', 'workspace', w.id, w.name); return send(res, 204);
    }
    if (act === 'undelete') {
      if (w.status !== 'deleted') return err(res, 409, 'invalid_state', 'Workspace is not deleted.');
      w.status = 'active'; meta.deleted_at = null; meta.purge_at = null; addWsEvent(w.id, 'Workspace restored from deletion'); recordAudit('workspace.undelete', 'workspace', w.id, w.name); return send(res, 204);
    }
  }
  mm = m(/^\/workspaces\/([^/]+)\/domains\/([^/]+)\/extend-claim$/);
  if (mm && method === 'POST') {
    const w = db.wsList.find((x) => x.id === mm![1]); const d = db.wsDomains.get(mm[1]!)?.find((x) => x.name === decodeURIComponent(mm![2]!));
    if (!w || !d) return err(res, 404, 'not_found', 'Domain not found');
    if (d.status === 'verified') return err(res, 409, 'invalid_state', 'This domain is already verified.');
    const b = await readBody(req); const days = Number(b.days);
    if (!(days >= 1 && days <= 30)) return err(res, 422, 'validation', 'Days must be between 1 and 30.', { days: 'Between 1 and 30' });
    d.claim_expires_at = iso(Math.max(Date.now(), Date.parse(d.claim_expires_at ?? iso(Date.now()))) + days * DAY); d.status = 'pending';
    addWsEvent(w.id, 'Domain claim extended', `${d.name} by ${days} days`); recordAudit('workspace.extend_claim', 'workspace', w.id, w.name, `${d.name} +${days}d`); return send(res, 204);
  }

  // ---- settings
  if (path === '/settings/signup') {
    if (method === 'GET') return send(res, 200, signupMode);
    if (method === 'PUT') {
      const b = await readBody(req); if (!['open', 'invite_only', 'approval', 'closed'].includes(b.mode)) return err(res, 422, 'validation', 'Unknown signup mode.');
      signupMode = { mode: b.mode, updated_at: iso(Date.now()), updated_by: me().name }; recordAudit('settings.signup_mode', 'settings', null, null, `Mode: ${b.mode}`); return send(res, 200, signupMode);
    }
  }
  if (path === '/settings/invite-codes') {
    if (method === 'GET') return send(res, 200, { items: db.invites });
    if (method === 'POST') {
      const b = await readBody(req); const code = `FLR-${randomBytes(6).toString('hex').toUpperCase()}`;
      const inv: T.CreatedInviteCode = { id: uid('inv'), hint: `FLR-…${code.slice(-4)}`, note: b.note || null, created_at: iso(Date.now()), created_by: me().name, expires_at: b.days ? iso(Date.now() + Number(b.days) * DAY) : null, used_at: null, used_by: null, revoked_at: null, status: 'active', code };
      const { code: _c, ...stored } = inv; db.invites.unshift(stored); recordAudit('invite.create', 'invite', inv.id, b.note || null); return send(res, 200, inv);
    }
  }
  mm = m(/^\/settings\/invite-codes\/([^/]+)\/revoke$/);
  if (mm && method === 'POST') {
    const i = db.invites.find((x) => x.id === mm![1]); if (!i) return err(res, 404, 'not_found', 'Invite code not found');
    if (i.status !== 'active') return err(res, 409, 'invalid_state', 'Only active codes can be revoked.');
    i.status = 'revoked'; i.revoked_at = iso(Date.now()); recordAudit('invite.revoke', 'invite', i.id, i.note); return send(res, 204);
  }
  if (path === '/settings/blocklist') {
    if (method === 'GET') return send(res, 200, { items: db.blocks });
    if (method === 'POST') {
      const b = await readBody(req); const value = String(b.value ?? '').trim().toLowerCase();
      if (!value) return err(res, 422, 'validation', 'A value is required.', { value: 'Required' });
      if (b.kind === 'email' && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(value)) return err(res, 422, 'validation', 'Enter a full email address.', { value: 'Not an email address' });
      if (b.kind === 'domain' && !/^[a-z0-9.-]+\.[a-z]{2,}$/.test(value)) return err(res, 422, 'validation', 'Enter a domain such as example.com.', { value: 'Not a domain' });
      if (db.blocks.some((x) => x.value === value)) return err(res, 409, 'duplicate', 'Already on the blocklist.', { value: 'Already blocked' });
      const e: T.BlockEntry = { id: uid('blk'), kind: b.kind, value, reason: String(b.reason ?? ''), created_at: iso(Date.now()), created_by: me().name }; db.blocks.unshift(e); recordAudit('blocklist.add', 'blocklist', e.id, value); return send(res, 200, e);
    }
  }
  mm = m(/^\/settings\/blocklist\/([^/]+)$/);
  if (mm && method === 'DELETE') {
    const i = db.blocks.findIndex((x) => x.id === mm![1]); if (i < 0) return err(res, 404, 'not_found', 'Entry not found');
    const [e] = db.blocks.splice(i, 1); recordAudit('blocklist.remove', 'blocklist', e!.id, e!.value); return send(res, 204);
  }
  if (path === '/settings/operators') return send(res, 200, { items: db.operators });
  if (path === '/audit') return send(res, 200, paginate(filterAudit(q), q));
  if (path === '/audit/export.csv') {
    const rows = filterAudit(q).map((a) => ({ at: a.at, actor: a.actor, action: a.action, target_type: a.target_type, target_id: a.target_id, target: a.target_label, ip: a.ip, detail: a.detail }));
    recordAudit('audit.export', 'audit', null, null, `${rows.length} rows`);
    return send(res, 200, toCsv(rows.length ? rows : [{ at: '', actor: '', action: '' }]), { 'Content-Type': 'text/csv; charset=utf-8' });
  }
  return err(res, 404, 'not_found', `No route for ${method} ${path}`);
}

createServer((req, res) => { handle(req, res).catch((e) => { console.error(e); if (!res.headersSent) err(res, 500, 'internal', 'Internal error'); }); })
  .listen(PORT, '127.0.0.1', () => console.log(`[mock] Operator API on http://127.0.0.1:${PORT}  (sign in: ${OP_EMAIL} / ${OP_PASSWORD}, TOTP secret in mock/totp.ts)`));
