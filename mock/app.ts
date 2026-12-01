// Local stand-in for the gateway's Operator API (docs/operator-api.yaml). Same paths, shapes, headers and error codes.
// Real behaviours: password + TOTP sign-in (single-use codes, lockout), the __Host-fllare_op cookie, the x-fllare-op write
// header, an Origin check, 30 min idle and 12 h max sessions, 401 on expiry, and an audit trail of every action.
// `src/lib/api/contract.test.ts` validates these responses against the OpenAPI file, so the mock cannot drift from it.
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import { randomBytes } from 'node:crypto';
import type * as T from '../src/lib/api/types';
import { seed, iso, type Seed, type WsInternal } from './data';
import { totp, verifyTotp } from './totp';
import { ROLE_LABEL, ROLE_PERMISSIONS, type Permission, type Role } from '../src/lib/permissions';
import { handleV2, resetV2, type V2Ctx } from './v2';
import { createApproval, staff, staffRole } from './v2/core';

const DAY = 86_400_000;
const COOKIE = '__Host-fllare_op';
const FREE_MAIL = ['gmail.com', 'yahoo.com', 'outlook.com', 'hotmail.com', 'icloud.com', 'proton.me'];

/** Which permission a write needs (x-permission in docs/operator-api.yaml). Reads need only `view`. */
function requiredPermission(method: string, path: string): Permission | null {
  if (method === 'GET' || method === 'HEAD' || path === '/op/v1/auth/logout') return null;
  const m = (re: RegExp) => re.test(path);
  if (m(/\/approvals\//)) return null; // decided by the approval's own permission
  if (m(/\/signups\/[^/]+\/resend$/)) return 'signups.resend';
  if (m(/\/signups\/[^/]+\/approve$/) || m(/\/signups\/[^/]+\/block$/)) return 'signups.approve';
  if (m(/\/blocklist(\/|$)/)) return 'blocks.manage';
  if (m(/\/invites(\/|$)/)) return 'invites.manage';
  if (m(/\/workspaces\/[^/]+\/notes$/)) return 'notes.write';
  if (m(/\/workspaces\/[^/]+\/(suspend|restore|undelete)$/)) return 'organizations.suspend';
  if (m(/\/extend-claim$/)) return 'organizations.claims';
  if (m(/\/reset-owner-access$/)) return 'organizations.reset_access';
  if (m(/\/transfer-ownership$/)) return 'organizations.transfer';
  if (method === 'DELETE' && m(/\/workspaces\/[^/]+$/)) return 'organizations.delete';
  if (m(/\/settings\/(signup-mode|audit-retention)$/)) return 'settings.manage';
  if (m(/\/system\/errors\//)) return 'errors.dismiss';
  return null; // v2 modules check their own permissions with ctx.require
}

export type MockOptions = { port?: number; latency?: number; idleSeconds?: number; origins?: string[] };

export function createMock(opts: MockOptions = {}): { server: Server; listen: () => Promise<number>; reset: () => void } {
  const LATENCY = opts.latency ?? Number(process.env.MOCK_LATENCY ?? 120);
  const IDLE = (opts.idleSeconds ?? Number(process.env.MOCK_IDLE ?? 1800)) * 1000;
  const MAX = 43_200_000;
  const ORIGINS = opts.origins ?? (process.env.MOCK_ORIGINS?.split(',') ?? ['http://127.0.0.1:5180', 'http://127.0.0.1:5181', 'http://localhost:5180', 'http://localhost:5181']);

  let db: Seed = seed();
  let signupMode: { override: T.SignupMode | null } = { override: 'invite' };
  const ENV_MODE: T.SignupMode = 'open';
  let scenario: 'normal' | 'incident' | 'no_events' = 'normal';
  let nextAuditId = 1000;
  const requests: T.AuditEvent[] = [];
  const sessions = new Map<string, { email: string; created: number; seen: number }>();
  const usedCodes = new Set<string>();
  let failRule: { prefix: string; status: number; left: number } | null = null;
  const fails = new Map<string, number>();
  let created = 0; let retentionMonths = 18;

  const uid = () => randomBytes(4).toString('hex');
  let reqId = 'req_none';
  function send(res: ServerResponse, status: number, body?: unknown, headers: Record<string, string> = {}) {
    res.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', 'X-Frame-Options': 'DENY', 'X-Request-Id': reqId, ...headers });
    res.end(body === undefined ? undefined : typeof body === 'string' ? body : JSON.stringify(body));
  }
  const err = (res: ServerResponse, status: number, code: string, message: string, headers: Record<string, string> = {}) => send(res, status, { error: { code, message } }, headers);
  async function readBody(req: IncomingMessage): Promise<any> {
    const chunks: Buffer[] = []; for await (const c of req) chunks.push(c as Buffer);
    if (!chunks.length) return {};
    try { return JSON.parse(Buffer.concat(chunks).toString('utf8')); } catch { return {}; }
  }
  const cookieOf = (req: IncomingMessage) => (req.headers.cookie ?? '').split(/;\s*/).map((c) => c.split('=')).find(([k]) => k === COOKIE)?.[1];
  const setCookie = (id: string, maxAge: number) => `${COOKIE}=${id}; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=${maxAge}`;

  type AuditExtra = { reason?: string; before?: unknown; after?: unknown; targetType?: string };
  const TARGET_TYPE: [RegExp, string][] = [[/^(workspace|workspaces)\./, 'organization'], [/^signup/, 'signup'], [/^(blocklist)/, 'block'], [/^invite/, 'invite'], [/^settings/, 'settings'], [/^staff/, 'staff'], [/^approval/, 'approval'], [/^suppression/, 'suppression'], [/^queue/, 'queued_message'], [/^abuse/, 'abuse_case'], [/^incident/, 'incident'], [/^job|^rbl/, 'job'], [/^engine/, 'engine'], [/^audit/, 'audit'], [/^system/, 'error_group'], [/^limits/, 'organization'], [/^request$/, 'request']];
  function audit(operator: string, action: string, target: string, result = 'ok', detail = '', extra: AuditExtra = {}) {
    const role = staffRole(operator) ?? '';
    db.audit.push({ id: ++nextAuditId, at: iso(Date.now()), operator, role, ip: '10.8.0.14', action, targetType: extra.targetType ?? TARGET_TYPE.find(([re]) => re.test(action))?.[1] ?? '', target, result, detail, reason: extra.reason ?? '', before: extra.before ?? null, after: extra.after ?? null, requestId: reqId });
  }
  const csvCell = (v: unknown) => { const s = String(v ?? ''); const t = /^[=+\-@]/.test(s) ? `'${s}` : s; return /[",\n]/.test(t) ? `"${t.replace(/"/g, '""')}"` : t; };
  const toCsv = (cols: string[], rows: Record<string, unknown>[]) => [cols.join(','), ...rows.map((r) => cols.map((c) => csvCell(r[c])).join(','))].join('\n') + '\n';
  const dayOnly = (s: string) => s.slice(0, 10);

  // ---- filters
  function filterSignups(q: URLSearchParams) {
    const term = (q.get('q') ?? '').trim().toLowerCase(); const st = q.get('status'); const choice = q.get('choice'); const from = q.get('from'); const to = q.get('to');
    return db.signups.filter((s) =>
      (!term || [s.contact, s.name, s.domain, s.company?.companyName, s.workspaceId].some((v) => v?.toLowerCase().includes(term))) && (!st || s.status === st) && (!choice || s.domainChoice === choice) &&
      (!from || dayOnly(s.createdAt) >= from) && (!to || dayOnly(s.createdAt) <= to));
  }
  function filterWorkspaces(q: URLSearchParams) {
    const term = (q.get('q') ?? '').trim().toLowerCase(); const st = q.get('status');
    return db.workspaces.filter(({ ws }) =>
      (!st || (st === 'pending' ? ws.claim.pending && !ws.claim.expired : ws.status === st)) && (!term || [ws.name, ws.primaryDomain, ws.owner, ws.contact, ws.id].some((v) => v?.toLowerCase().includes(term)))).map((w) => w.ws);
  }
  function filterAudit(q: URLSearchParams) {
    const term = (q.get('q') ?? '').toLowerCase(); const op = q.get('operator'); const action = q.get('action'); const from = q.get('from'); const to = q.get('to');
    const role = q.get('role'); const result = q.get('result'); const tt = q.get('targetType'); const target = q.get('target'); const rid = q.get('requestId');
    const withReq = q.get('includeRequests') === 'true' || action === 'request';
    const pool = withReq ? [...db.audit, ...requests] : db.audit;
    return pool.filter((a) => (!term || [a.target, a.detail, a.reason].some((v) => v.toLowerCase().includes(term))) && (!op || a.operator === op) && (!role || a.role === role) && (!result || a.result === result) && (!tt || a.targetType === tt) && (!target || a.target === target) && (!rid || a.requestId === rid) && (!action || a.action === action || a.action.startsWith(action)) && (!from || dayOnly(a.at) >= from) && (!to || dayOnly(a.at) <= to)).sort((a, b) => b.id - a.id);
  }
  const wsById = (id: string): WsInternal | undefined => db.workspaces.find((w) => w.ws.id === id);
  const result = (w: WsInternal) => ({ workspace: { id: w.ws.id, name: w.ws.name, primaryDomain: w.ws.primaryDomain, status: w.ws.status } });
  const wsEvent = (w: WsInternal, op: string, action: string, detail = '') => w.timeline.unshift({ at: iso(Date.now()), kind: 'operator', actor: op, action, target: w.ws.name, result: 'ok', detail });

  function overview(): T.Overview {
    const now = Date.now(); const day = (n: number) => iso(now - n * DAY).slice(0, 10);
    const perDay = Array.from({ length: 30 }, (_, i) => { const d = day(29 - i); return { day: d, signups: db.signups.filter((s) => dayOnly(s.createdAt) === d).length }; });
    const sentPerDay = Array.from({ length: 30 }, (_, i) => ({ day: day(29 - i), sent: Math.max(0, Math.round(900 + Math.sin(i * 0.6) * 300 + i * 12)) }));
    const in30 = db.signups.filter((s) => Date.parse(s.createdAt) > now - 30 * DAY && s.status !== 'waitlist' && s.status !== 'approved');
    const reached = (f: (s: T.Signup) => boolean) => in30.filter(f).length;
    const W = db.workspaces.map((w) => w.ws);
    const alerts: T.Alert[] = [];
    if (scenario === 'incident') alerts.push({ level: 'critical', kind: 'engine', title: 'Mail engine is unreachable', detail: 'The health probe to the mail engine has failed for 4 minutes.', target: null });
    alerts.push({ level: 'warning', kind: 'queue', title: 'Outbound queue is over 100 messages', detail: '231 messages queued, mostly one destination.', target: null });
    const dl = db.workspaces.find((w) => w.domains.some((d) => d.deliverability.regressions.length));
    if (dl) alerts.push({ level: 'warning', kind: 'deliverability', title: `${dl.ws.name}: SPF used to pass and now fails`, detail: 'Another SPF record conflicts with Fllare’s.', target: dl.ws.id });
    const cl = db.workspaces.find((w) => w.ws.claim.pending && !w.ws.claim.expired);
    if (cl) alerts.push({ level: 'info', kind: 'claim', title: `${cl.ws.name}: domain claim lapses in 3 days`, detail: `${cl.ws.primaryDomain} is not proven yet.`, target: cl.ws.id });
    return {
      generatedAt: iso(now),
      signups: { today: perDay.at(-1)!.signups, last7d: perDay.slice(-7).reduce((a, d) => a + d.signups, 0), last30d: in30.length, perDay },
      funnel: [
        { id: 'started', label: 'Started', count: in30.length }, { id: 'email_verified', label: 'Email verified', count: reached((s) => s.verified) },
        { id: 'workspace_created', label: 'Workspace created', count: reached((s) => !!s.workspaceId) }, { id: 'domain_proven', label: 'Domain proven', count: reached((s) => !!s.workspaceId && !!db.workspaces.find((w) => w.ws.id === s.workspaceId)?.ws.domain.verified) },
        { id: 'mail_live', label: 'Mail live', count: reached((s) => !!s.workspaceId && !!db.workspaces.find((w) => w.ws.id === s.workspaceId)?.ws.domain.live) }, { id: 'two_plus_users', label: 'Two or more people', count: reached((s) => !!s.workspaceId && (db.workspaces.find((w) => w.ws.id === s.workspaceId)?.ws.users ?? 0) >= 2) },
      ],
      workspaces: { total: W.length, active: W.filter((w) => w.status === 'active').length, pendingDomain: W.filter((w) => w.claim.pending && !w.claim.expired).length, suspended: W.filter((w) => w.status === 'suspended').length, deleted: W.filter((w) => w.status === 'deleted').length },
      mailboxes: W.reduce((a, w) => a + w.users, 0), storage: { usedBytes: W.reduce((a, w) => a + w.storageBytes, 0), quotaBytes: W.reduce((a, w) => a + w.users, 0) * 5e10 },
      mailVolume: { sent24h: sentPerDay.at(-1)!.sent, sent7d: sentPerDay.slice(-7).reduce((a, d) => a + d.sent, 0), sent30d: sentPerDay.reduce((a, d) => a + d.sent, 0), perDay: sentPerDay, note: 'Messages submitted through the gateway (web app, API). SMTP clients are not counted.' },
      alerts,
    };
  }

  function system(): T.Health {
    const now = Date.now(); const ago = (m: number) => iso(now - m * 60_000); const down = scenario === 'incident';
    const jobs: T.Job[] = [
      { id: 'mail_scheduler', label: 'Snooze and reminders', everySeconds: 30, status: 'ok', lastRunAt: ago(0.3), lastOkAt: ago(0.3), lastError: null, runs: 48211 },
      { id: 'domain_checks', label: 'Domain checks', everySeconds: 60, status: 'ok', lastRunAt: ago(0.6), lastOkAt: ago(0.6), lastError: null, runs: 24102 },
      { id: 'deliverability', label: 'Deliverability checks', everySeconds: 60, status: 'ok', lastRunAt: ago(0.7), lastOkAt: ago(0.7), lastError: null, runs: 24101 },
      { id: 'dmarc', label: 'DMARC reports', everySeconds: 600, status: 'ok', lastRunAt: ago(4), lastOkAt: ago(4), lastError: null, runs: 2410 },
      { id: 'import', label: 'Mail import', everySeconds: 60, status: 'ok', lastRunAt: ago(0.5), lastOkAt: ago(0.5), lastError: null, runs: 24100 },
      { id: 'maintenance', label: 'Retention and claim expiry', everySeconds: 3600, status: 'ok', lastRunAt: ago(22), lastOkAt: ago(22), lastError: null, runs: 402 },
      { id: 'purge', label: 'Purge deleted workspaces', everySeconds: 3600, status: 'failing', lastRunAt: ago(22), lastOkAt: ago(60 * 26), lastError: 'purge ws_8kd: object store timeout (retry scheduled)', runs: 402 },
    ];
    return {
      checkedAt: iso(now),
      engine: { reachable: !down, latencyMs: down ? 0 : 14, pinnedVersion: '0.11.8', pinnedImage: 'stalwartlabs/stalwart:v0.11.8', pinnedDigest: 'sha256:9f1c0d2b7a3e4c5d6e7f8091a2b3c4d5e6f708192a3b4c5d6e7f8091a2b3c4d5', runningDigest: down ? null : 'sha256:9f1c0d2b7a3e4c5d6e7f8091a2b3c4d5e6f708192a3b4c5d6e7f8091a2b3c4d5', matchesPin: down ? null : true, pinFile: 'deploy/ENGINE_VERSION' },
      gateway: { version: '0.4.2', build: 'a91c3e07', startedAt: ago(60 * 412), uptimeSeconds: 412 * 3600, production: false },
      queue: { available: true, messages: 231, reason: '' },
      backup: { configured: true, found: true, readable: true, ok: true, at: ago(180), ageHours: 3, file: 'fllare-2026-12-01T06.tar.zst.age', bytes: 44_200_000_000, encrypted: true, verified: true, lastError: null },
      restoreTest: { available: true, ok: true, at: ago(60 * 72), seconds: 840, reason: '' },
      contractSuite: { available: true, ok: !down, at: ago(60 * 5), image: 'stalwartlabs/stalwart:v0.11.8', reason: '' },
      errors: { groups: db.errors, client: { groups: db.errors.filter((e) => e.source === 'client').length, last24h: 41, lastHour: 2 }, server5xx: { groups: db.errors.filter((e) => e.source === 'server').length, last24h: 37, lastHour: 0 }, retentionDays: 30 },
      jobs,
    };
  }

  function settings(): T.Settings {
    return {
      signupMode: { effective: signupMode.override ?? ENV_MODE, environment: ENV_MODE, override: signupMode.override },
      operators: staff().filter((o) => o.active).map((o) => ({ email: o.email, role: o.role, twoFactor: o.twoFactor })), operatorsSource: 'staff', auditRetentionMonths: retentionMonths,
      operatorApi: { bind: '127.0.0.1:4100', origin: ORIGINS[0] ?? null, idleTimeout: 1800, maxSession: 43200 }, systemFrom: 'noreply@fllare.example', publicUrl: 'https://mail.fllare.example', unverifiedDailySends: 20, claimDays: 7, production: false,
    } as unknown as T.Settings;
  }

  async function handle(req: IncomingMessage, res: ServerResponse) {
    reqId = `req_${uid()}`;
    const url = new URL(req.url ?? '/', 'http://x');
    const path = url.pathname; const q = url.searchParams; const method = req.method ?? 'GET';
    const m = (re: RegExp) => path.match(re);
    if (LATENCY) await new Promise((r) => setTimeout(r, LATENCY));

    if (path.startsWith('/__mock/')) {
      const b = await readBody(req);
      if (path === '/__mock/reset') { reset(); return send(res, 204); }
      if (path === '/__mock/expire') { sessions.clear(); return send(res, 204); }
      if (path === '/__mock/idle') { for (const s of sessions.values()) s.seen = Date.now() - IDLE + (Number(b.leftSeconds ?? 0) * 1000); return send(res, 204); }
      if (path === '/__mock/scenario') { scenario = b.name === 'incident' || b.name === 'no_events' ? b.name : 'normal'; return send(res, 204); }
      if (path === '/__mock/fail') { failRule = { prefix: b.prefix, status: b.status ?? 500, left: b.count ?? 1 }; return send(res, 204); }
      return err(res, 404, 'not_found', 'Unknown mock hook');
    }
    if (path === '/health') return send(res, 200, { status: 'ok' });
    if (!path.startsWith('/op/v1/')) return err(res, 404, 'not_found', `No route for ${method} ${path}`);

    const origin = req.headers.origin;
    if (origin && !ORIGINS.includes(origin)) return err(res, 403, 'origin_not_allowed', 'This origin may not use the Operator API.');
    if (failRule && path.startsWith(failRule.prefix) && failRule.left > 0) { failRule.left--; return err(res, failRule.status, 'injected', 'Injected failure (mock)'); }
    const write = method !== 'GET' && method !== 'HEAD';
    if (write && req.headers['x-fllare-op'] !== '1') return err(res, 403, 'csrf_header_required', 'Missing x-fllare-op header.');

    // ---- sign in
    if (path === '/op/v1/auth/login' && method === 'POST') {
      const b = await readBody(req); const email = String(b.email ?? '').toLowerCase(); const code = String(b.code ?? '');
      const ip = 'local';
      if ((fails.get(ip) ?? 0) >= 5) { audit(email || '-', 'auth.login', email, 'locked_out'); return err(res, 429, 'locked_out', 'Too many failed attempts. Try again later.', { 'Retry-After': '900' }); }
      const op = staff().find((o) => o.email === email);
      if (!op || op.password !== b.password) { fails.set(ip, (fails.get(ip) ?? 0) + 1); audit('-', 'auth.login', email, op ? 'invalid_credentials' : 'not_operator'); return err(res, 401, 'invalid_credentials', 'The email, password or code is not right.'); }
      if (!op.twoFactor) { audit(email, 'auth.login', email, 'two_factor_enrolment_required'); return err(res, 403, 'two_factor_enrolment_required', 'Turn on two-step sign-in in the Fllare app first.'); }
      if (!code) { audit(email, 'auth.login', email, 'two_factor_required'); return err(res, 401, 'two_factor_required', 'Enter the code from your authenticator app.'); }
      if (!/^\d{6}$/.test(code) || !verifyTotp(code) || usedCodes.has(`${email}:${code}`)) { fails.set(ip, (fails.get(ip) ?? 0) + 1); audit(email, 'auth.login', email, 'invalid_code'); return err(res, 401, 'invalid_credentials', 'The email, password or code is not right.'); }
      usedCodes.add(`${email}:${code}`); fails.delete(ip);
      const sid = randomBytes(24).toString('hex'); sessions.set(sid, { email, created: Date.now(), seen: Date.now() });
      audit(email, 'auth.login', email);
      return send(res, 200, { email, role: op.role, roleLabel: ROLE_LABEL[op.role], permissions: ROLE_PERMISSIONS[op.role], idleTimeout: 1800, expiresIn: 43200 }, { 'Set-Cookie': setCookie(sid, 43200) });
    }

    const sid = cookieOf(req); const sess = sid ? sessions.get(sid) : undefined;
    if (!sess) return err(res, 401, 'not_signed_in', 'Sign in to continue.');
    const nowMs = Date.now();
    if (nowMs - sess.seen > IDLE || nowMs - sess.created > MAX) { sessions.delete(sid!); return err(res, 401, 'session_expired', 'Your session has ended. Sign in again.'); }
    sess.seen = nowMs;
    const op = sess.email; const role: Role = staffRole(op) ?? 'read_only';
    requests.push({ id: ++nextAuditId, at: iso(nowMs), operator: op, role: staffRole(op) ?? '', ip: '10.8.0.14', action: 'request', targetType: 'request', target: `${method} ${path}`, result: '200', detail: '', reason: '', before: null, after: null, requestId: reqId });
    if (requests.length > 1500) requests.splice(0, 500);

    const need = requiredPermission(method, path);
    if (need && !ROLE_PERMISSIONS[role].includes(need)) { audit(op, 'access.denied', `${method} ${path}`, 'denied', need); return err(res, 403, 'insufficient_role', `Your role (${ROLE_LABEL[role]}) does not have the permission ${need}.`); }
    if (path === '/op/v1/auth/me') return send(res, 200, { email: op, role, roleLabel: ROLE_LABEL[role], permissions: ROLE_PERMISSIONS[role], idleTimeout: 1800, expiresIn: 43200 });
    if (path === '/op/v1/auth/logout') { sessions.delete(sid!); audit(op, 'auth.logout', op); return send(res, 204, undefined, { 'Set-Cookie': setCookie('', 0) }); }
    if (path === '/op/v1/overview') return send(res, 200, overview());
    if (path === '/op/v1/system') return send(res, 200, system());
    let mm = m(/^\/op\/v1\/system\/errors\/([^/]+)$/);
    if (mm && method === 'DELETE') {
      const fp = decodeURIComponent(mm[1]!); if (!/^[0-9a-f]{1,32}$/.test(fp)) return err(res, 400, 'bad_request', 'Not a valid fingerprint.');
      db.errors = db.errors.filter((e) => e.fingerprint !== fp); audit(op, 'system.dismiss_error', fp); return send(res, 204);
    }

    // ---- signups
    if (path === '/op/v1/signups' && method === 'GET') {
      const list = filterSignups(q); const limit = Math.min(500, Math.max(1, Number(q.get('limit') || 50))); const offset = Math.max(0, Number(q.get('offset') || 0));
      const counts: Record<string, number> = {}; for (const s of db.signups) counts[s.status] = (counts[s.status] ?? 0) + 1;
      return send(res, 200, { total: list.length, limit, offset, counts, signups: list.slice(offset, offset + limit) });
    }
    if (path === '/op/v1/signups.csv') {
      const rows = filterSignups(q).map((s) => ({ id: s.id, status: s.status, step: s.step, contact: s.contact, name: s.name, title: s.title, phone: s.phone, company: s.company?.companyName, size: s.company?.size, industry: s.company?.industry, current_provider: s.company?.currentProvider, planned_mailboxes: s.company?.plannedMailboxes, domain_choice: s.domainChoice, domain: s.domain, mailbox: s.mailbox, created_at: s.createdAt, last_activity_at: s.lastActivityAt, workspace_id: s.workspaceId }));
      audit(op, 'signups.export', '', 'ok', `${rows.length} rows`);
      return send(res, 200, toCsv(['id', 'status', 'step', 'contact', 'name', 'title', 'phone', 'company', 'size', 'industry', 'current_provider', 'planned_mailboxes', 'domain_choice', 'domain', 'mailbox', 'created_at', 'last_activity_at', 'workspace_id'], rows), { 'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': 'attachment; filename="signups.csv"' });
    }
    mm = m(/^\/op\/v1\/signups\/([^/]+)$/);
    if (mm && method === 'GET') { const s = db.signups.find((x) => x.id === mm![1]); return s ? send(res, 200, { ...s, events: db.signupEvents.get(s.id) ?? [] }) : err(res, 404, 'not_found', 'Signup not found.'); }
    mm = m(/^\/op\/v1\/signups\/([^/]+)\/(resend|block|approve)$/);
    if (mm && method === 'POST') {
      const s = db.signups.find((x) => x.id === mm![1]); if (!s) return err(res, 404, 'not_found', 'Signup not found.');
      const b = await readBody(req); const act = mm[2]; const evs = db.signupEvents.get(s.id) ?? []; db.signupEvents.set(s.id, evs);
      if (act === 'resend') {
        if (s.status === 'completed') return err(res, 409, 'signup_complete', 'This signup is already complete.');
        if (s.status === 'waitlist' || s.status === 'approved') return err(res, 409, 'waitlisted', 'This is a waitlist request, not a signup in progress.');
        evs.unshift({ at: iso(Date.now()), action: 'signup.resend', target: s.contact, result: 'ok' }); audit(op, 'signup.resend', s.contact); return send(res, 200, { delivery: 'sent', sentTo: s.contact });
      }
      if (act === 'block') {
        if (b.kind !== 'email' && b.kind !== 'domain') return err(res, 422, 'invalid_kind', 'Kind must be email or domain.');
        const value = b.kind === 'email' ? s.contact : (s.domain ?? s.contact.split('@')[1]!);
        if (b.kind === 'domain' && FREE_MAIL.includes(value)) return err(res, 422, 'free_mail_domain', 'That is a consumer mail provider; block the address instead.');
        if (!db.blocks.some((x) => x.kind === b.kind && x.value === value)) db.blocks.unshift({ kind: b.kind, value, note: String(b.note ?? ''), createdBy: op, createdAt: iso(Date.now()) });
        evs.unshift({ at: iso(Date.now()), action: 'blocklist.add', target: value, result: 'ok' }); audit(op, 'blocklist.add', value, 'ok', b.kind); return send(res, 200, { kind: b.kind, value });
      }
      if (s.status === 'completed') return err(res, 409, 'signup_complete', 'This signup is already complete.');
      const code = `FLR-${randomBytes(6).toString('hex').toUpperCase()}`;
      db.invites.unshift({ id: randomBytes(32).toString('hex'), hint: code.slice(-4), note: `Approved: ${s.contact}`, createdBy: op, createdAt: iso(Date.now()), expiresAt: iso(Date.now() + 30 * DAY), usedAt: null, usedBy: null, sentTo: s.contact, revokedAt: null, status: 'active' });
      if (s.status === 'waitlist') s.status = 'approved'; s.inviteCode = code.slice(-4);
      evs.unshift({ at: iso(Date.now()), action: 'signup.approve', target: s.contact, result: 'ok' }); audit(op, 'signup.approve', s.contact); return send(res, 200, { code, delivery: 'sent', sentTo: s.contact });
    }

    // ---- workspaces
    if (path === '/op/v1/workspaces' && method === 'GET') { const list = filterWorkspaces(q); return send(res, 200, { total: list.length, workspaces: list }); }
    if (path === '/op/v1/workspaces.csv') {
      const rows = filterWorkspaces(q).map((w) => ({ id: w.id, name: w.name, domain: w.primaryDomain, proof: w.domain.proof, domain_status: w.domain.status, owner: w.owner, contact: w.contact, plan: '', users: w.users, storage_bytes: w.storageBytes, created_at: w.createdAt, last_activity_at: w.lastActivityAt, status: w.status }));
      audit(op, 'workspaces.export', '', 'ok', `${rows.length} rows`);
      return send(res, 200, toCsv(['id', 'name', 'domain', 'proof', 'domain_status', 'owner', 'contact', 'plan', 'users', 'storage_bytes', 'created_at', 'last_activity_at', 'status'], rows), { 'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': 'attachment; filename="workspaces.csv"' });
    }
    mm = m(/^\/op\/v1\/workspaces\/([^/]+)$/);
    if (mm && (method === 'GET' || method === 'DELETE')) {
      const w = wsById(mm[1]!); if (!w) return err(res, 404, 'not_found', 'Workspace not found.');
      if (method === 'GET') {
        const signup = w.signupId ? db.signups.find((s) => s.id === w.signupId) ?? null : null;
        return send(res, 200, { ...w.ws, profile: w.profile, domains: w.domains, people: w.people, usage: w.usage, signup, notes: w.notes.length });
      }
      if (w.ws.source === 'bootstrap') return err(res, 400, 'bootstrap_workspace', 'The server’s own workspace cannot be deleted.');
      if (w.ws.status === 'deleted') return err(res, 409, 'workspace_deleted', 'This workspace is already deleted.');
      if (req.headers['x-fllare-confirm'] !== Buffer.from(w.ws.name, 'utf8').toString('latin1')) return err(res, 400, 'confirm_mismatch', 'The confirmation does not match the workspace name.');
      const b = await readBody(req); if (!String(b.reason ?? '').trim()) return err(res, 422, 'reason_required', 'A reason is required.');
      const r = createApproval({ kind: 'workspace.delete', w, by: op, reason: String(b.reason).trim(), params: {}, db: () => db, now: () => Date.now(), audit });
      return 'error' in r ? err(res, r.error.status, r.error.code, r.error.message) : send(res, 202, { approval: r.approval });
    }
    mm = m(/^\/op\/v1\/workspaces\/([^/]+)\/(timeline|notes|suspend|restore|undelete|extend-claim|reset-owner-access|transfer-ownership)$/);
    if (mm) {
      const w = wsById(mm[1]!); if (!w) return err(res, 404, 'not_found', 'Workspace not found.'); const act = mm[2];
      if (act === 'timeline' && method === 'GET') return send(res, 200, { events: w.timeline.slice(0, Math.min(1000, Number(q.get('limit') || 200))) });
      if (act === 'notes' && method === 'GET') return send(res, 200, { notes: w.notes });
      if (method !== 'POST') return err(res, 404, 'not_found', `No route for ${method} ${path}`);
      const b = await readBody(req);
      if (act === 'notes') {
        const text = String(b.text ?? '').trim(); if (!text || text.length > 4000) return err(res, 400, 'bad_request', 'A note needs 1 to 4,000 characters.');
        w.notes.unshift({ id: ++created + 100, author: op, text, createdAt: iso(Date.now()) }); audit(op, 'workspace.note', w.ws.name); return send(res, 201, { notes: w.notes });
      }
      if (act === 'suspend') {
        if (w.ws.source === 'bootstrap') return err(res, 400, 'own_workspace', 'You cannot suspend the workspace you operate from.');
        if (w.ws.status === 'deleted') return err(res, 409, 'workspace_deleted', 'This workspace is deleted.');
        if (!String(b.reason ?? '').trim()) return err(res, 422, 'reason_required', 'A reason is required.');
        w.ws.suspension = { at: iso(Date.now()), by: op, reason: String(b.reason).trim() }; w.ws.status = 'suspended'; wsEvent(w, op, 'workspace.suspend', String(b.reason ?? '')); audit(op, 'workspace.suspend', w.ws.name, 'ok', '', { reason: String(b.reason), after: { status: 'suspended' }, before: { status: 'active' } }); return send(res, 200, { ...result(w), sessionsEnded: w.ws.users });
      }
      if (act === 'restore') {
        if (w.ws.status === 'claim_expired') return err(res, 409, 'claim_expired', 'The domain claim expired. Extend the claim instead.');
        if (w.ws.status === 'deleted') return err(res, 409, 'workspace_deleted', 'This workspace is deleted. Undelete it instead.');
        w.ws.status = 'active'; w.ws.suspension = null; wsEvent(w, op, 'workspace.restore'); audit(op, 'workspace.restore', w.ws.name); return send(res, 200, result(w));
      }
      if (act === 'undelete') {
        if (w.ws.status !== 'deleted') return err(res, 409, 'not_deleted', 'This workspace is not deleted.');
        w.ws.status = 'active'; w.ws.deletedAt = null; w.ws.purgeAfter = null; wsEvent(w, op, 'workspace.undelete'); audit(op, 'workspace.undelete', w.ws.name); return send(res, 200, result(w));
      }
      if (act === 'extend-claim') {
        const days = Number(b.days); if (!(Number.isInteger(days) && days >= 1 && days <= 60)) return err(res, 422, 'invalid_days', 'Days must be a whole number from 1 to 60.');
        if (!w.ws.claim.pending && !w.ws.claim.expired) return err(res, 409, 'no_pending_claim', 'There is no unproven domain claim to extend.');
        const from = Math.max(Date.now(), Date.parse(w.ws.claim.expiresAt ?? iso(Date.now()))); const expiresAt = iso(from + days * DAY);
        w.ws.claim = { pending: true, proof: null, expiresAt, daysLeft: Math.ceil((from + days * DAY - Date.now()) / DAY), expired: false }; if (w.ws.status === 'claim_expired') w.ws.status = 'active';
        wsEvent(w, op, 'workspace.extend_claim', `+${days} days`); audit(op, 'workspace.extend_claim', w.ws.name, 'ok', `+${days} days`); return send(res, 200, { ...result(w), claimExpiresAt: expiresAt });
      }
      if (act === 'reset-owner-access') {
        if (w.ws.status === 'deleted' || w.ws.status === 'claim_expired') return err(res, 409, 'workspace_closed', 'This workspace is closed.');
        const sentTo = w.ws.contact ?? w.ws.owner; const reset2 = b.resetTwoFactor === true;
        wsEvent(w, op, 'workspace.reset_owner_access', reset2 ? 'two-step reset' : ''); audit(op, 'workspace.reset_owner_access', w.ws.name); return send(res, 200, { ...result(w), sentTo, delivery: 'sent', twoFactorReset: reset2 });
      }
      if (act === 'transfer-ownership') {
        if (w.ws.status === 'deleted') return err(res, 409, 'workspace_deleted', 'This workspace is deleted.');
        const next = w.people.find((p) => p.email === b.email); if (!next) return err(res, 422, 'not_a_member', 'That person is not in this workspace.');
        if (next.role === 'owner') return err(res, 409, 'already_owner', 'That person is already the owner.');
        if (!String(b.reason ?? '').trim()) return err(res, 422, 'reason_required', 'A reason is required.');
        const r = createApproval({ kind: 'workspace.transfer_ownership', w, by: op, reason: String(b.reason).trim(), params: { newOwner: next.email, previousOwner: w.ws.owner }, db: () => db, now: () => Date.now(), audit });
        return 'error' in r ? err(res, r.error.status, r.error.code, r.error.message) : send(res, 202, { approval: r.approval });
      }
    }

    // ---- settings
    if (path === '/op/v1/settings') return send(res, 200, settings());
    if (path === '/op/v1/settings/signup-mode' && method === 'PUT') {
      const b = await readBody(req); if (!['open', 'invite', 'closed', null].includes(b.mode)) return err(res, 422, 'invalid_mode', 'Mode must be open, invite, closed or null.');
      const beforeMode = signupMode.override ?? ENV_MODE; signupMode = { override: b.mode }; audit(op, 'settings.signup_mode', '', 'ok', `mode=${b.mode}`, { before: { mode: beforeMode }, after: { mode: b.mode ?? ENV_MODE } }); return send(res, 200, settings());
    }
    if (path === '/op/v1/settings/audit-retention') {
      if (method === 'PUT') {
        const b = await readBody(req); const n = Number(b.months);
        if (!Number.isInteger(n) || n < 6 || n > 120) return err(res, 422, 'invalid_months', 'Months must be 6 to 120.');
        if (!String(b.reason ?? '').trim()) return err(res, 422, 'reason_required', 'A reason is required.');
        audit(op, 'settings.audit_retention', '', 'ok', '', { reason: String(b.reason), before: { months: retentionMonths }, after: { months: n } }); retentionMonths = n;
      }
      return send(res, 200, { months: retentionMonths, default: 18, min: 6, max: 120, oldestEntryAt: db.audit[0]?.at ?? null, purge: 'Entries older than the retention period are removed hourly.' });
    }
    if (path === '/op/v1/invites') {
      if (method === 'GET') { const now = Date.now(); for (const i of db.invites) if (i.status === 'active' && Date.parse(i.expiresAt) < now) i.status = 'expired'; return send(res, 200, { invites: db.invites, signupMode: signupMode.override ?? ENV_MODE }); }
      if (method === 'POST') {
        const b = await readBody(req); if (b.email && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(b.email)) return err(res, 422, 'invalid_email', 'That is not an email address.');
        const days = Math.min(365, Math.max(1, Number(b.days ?? 30))); const code = `FLR-${randomBytes(6).toString('hex').toUpperCase()}`;
        db.invites.unshift({ id: randomBytes(32).toString('hex'), hint: code.slice(-4), note: String(b.note ?? ''), createdBy: op, createdAt: iso(Date.now()), expiresAt: iso(Date.now() + days * DAY), usedAt: null, usedBy: null, sentTo: b.email ?? null, revokedAt: null, status: 'active' });
        audit(op, 'invite.create', String(b.note ?? ''), 'ok', b.email ? `emailed ${b.email}` : ''); return send(res, 201, { code, delivery: b.email ? 'sent' : null, sentTo: b.email ?? null });
      }
    }
    mm = m(/^\/op\/v1\/invites\/([^/]+)$/);
    if (mm && method === 'DELETE') {
      const i = db.invites.find((x) => x.id === mm![1]); if (!i || i.status !== 'active') return err(res, 404, 'not_found', 'No active invite code with that id.');
      i.status = 'revoked'; i.revokedAt = iso(Date.now()); audit(op, 'invite.revoke', i.note); return send(res, 204);
    }
    if (path === '/op/v1/blocklist') {
      if (method === 'GET') return send(res, 200, { entries: db.blocks, freeMailDefaults: FREE_MAIL });
      if (method === 'POST') {
        const b = await readBody(req); const value = String(b.value ?? '').trim().toLowerCase();
        if (!['email', 'domain', 'free_mail', 'free_mail_allow'].includes(b.kind)) return err(res, 422, 'invalid_kind', 'Unknown kind.');
        const okValue = b.kind === 'email' ? /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(value) : /^[a-z0-9.-]+\.[a-z]{2,}$/.test(value);
        if (!okValue) return err(res, 422, 'invalid_value', b.kind === 'email' ? 'Enter a full email address.' : 'Enter a domain such as example.com.');
        db.blocks = db.blocks.filter((x) => !(x.kind === b.kind && x.value === value)); db.blocks.unshift({ kind: b.kind, value, note: String(b.note ?? ''), createdBy: op, createdAt: iso(Date.now()) });
        audit(op, 'blocklist.add', value, 'ok', b.kind); return send(res, 201, { entries: db.blocks });
      }
    }
    mm = m(/^\/op\/v1\/blocklist\/([^/]+)\/([^/]+)$/);
    if (mm && method === 'DELETE') {
      const kind = decodeURIComponent(mm[1]!), value = decodeURIComponent(mm[2]!); const i = db.blocks.findIndex((x) => x.kind === kind && x.value === value);
      if (i < 0) return err(res, 404, 'not_found', 'No such entry.'); db.blocks.splice(i, 1); audit(op, 'blocklist.remove', value, 'ok', kind); return send(res, 204);
    }

    // ---- audit (Support sees only its own entries)
    if (role === 'support' && (path === '/op/v1/audit' || path === '/op/v1/audit.csv')) q.set('operator', op);
    if (path === '/op/v1/audit' && method === 'GET') {
      const all = filterAudit(q); const before = q.get('before'); const limit = Math.min(1000, Math.max(1, Number(q.get('limit') || 100)));
      const pool = before ? all.filter((a) => a.id < Number(before)) : all; const events = pool.slice(0, limit);
      return send(res, 200, { events, nextBefore: pool.length > limit ? events.at(-1)!.id : null, scope: role === 'support' ? 'own' : 'all', retentionMonths });
    }
    if (path === '/op/v1/audit.csv') {
      const rows = filterAudit(q).slice(0, 50_000); audit(op, 'audit.export', '', 'ok', `${rows.length} rows`);
      return send(res, 200, toCsv(['id', 'at', 'operator', 'role', 'ip', 'action', 'target_type', 'target', 'result', 'reason', 'detail', 'before', 'after', 'request_id'], rows.map((r) => ({ ...r, target_type: r.targetType, before: r.before === null ? '' : JSON.stringify(r.before), after: r.after === null ? '' : JSON.stringify(r.after), request_id: r.requestId })) as unknown as Record<string, unknown>[]), { 'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': 'attachment; filename="audit.csv"' });
    }
    // ---- Operator API v2 (mock only; the real gateway answers 404 until it ships these)
    const v2Ctx: V2Ctx = { path, method, q, op, role, db: () => db, send: (s, b) => send(res, s, b), err: (s, c, m) => err(res, s, c, m), body: () => readBody(req), audit, wsById, now: () => Date.now(), scenario: () => scenario,
      require: (p) => { if (ROLE_PERMISSIONS[role].includes(p)) return true; audit(op, 'access.denied', `${method} ${path}`, 'denied', p); err(res, 403, 'insufficient_role', `Your role (${ROLE_LABEL[role]}) does not have the permission ${p}.`); return false; },
      actions: { deleteWorkspace: (w, by) => { w.ws.status = 'deleted'; w.ws.deletedAt = iso(Date.now()); w.ws.purgeAfter = iso(Date.now() + 30 * DAY); wsEvent(w, by, 'workspace.delete', 'Purge in 30 days'); audit(by, 'workspace.delete', w.ws.name); },
        transferOwnership: (w, by, email) => { const next = w.people.find((p) => p.email === email); if (!next) return false; w.people.forEach((p) => { if (p.role === 'owner') p.role = 'admin'; }); next.role = 'owner'; w.ws.owner = next.email; wsEvent(w, by, 'workspace.transfer_ownership', `to ${next.email}`); audit(by, 'workspace.transfer_ownership', w.ws.name, 'ok', next.email); return true; } } };
    if (await handleV2(v2Ctx)) return;
    return err(res, 404, 'not_found', `No route for ${method} ${path}`);
  }

  function reset() { db = seed(); sessions.clear(); usedCodes.clear(); fails.clear(); requests.length = 0; failRule = null; scenario = 'normal'; signupMode = { override: 'invite' }; nextAuditId = 1000; created = 0; retentionMonths = 18; resetV2(); }
  const server = createServer((req, res) => { handle(req, res).catch((e) => { console.error(e); if (!res.headersSent) err(res, 500, 'internal', 'Internal error'); }); });
  return { server, reset, listen: () => new Promise((resolve) => server.listen(opts.port ?? 0, '127.0.0.1', () => resolve((server.address() as { port: number }).port))) };
}
export { totp };
