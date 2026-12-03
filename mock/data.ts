// Deterministic seed data for the mock Operator API, shaped exactly like docs/operator-api.yaml.
// Times are relative to "now" so the console always looks live. Everything is fictional and on reserved .example domains.
import type * as T from '../src/lib/api/types';
import type { Role } from '../src/lib/permissions';

export function rng(seed: number) {
  let s = seed >>> 0;
  return () => { s = (s + 0x6d2b79f5) >>> 0; let t = s; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

const DAY = 86_400_000, HOUR = 3_600_000, MIN = 60_000;
export const iso = (ms: number) => new Date(ms).toISOString();
const hex = (r: () => number, n: number) => Array.from({ length: n }, () => Math.floor(r() * 16).toString(16)).join('');

const COMPANIES: [string, string][] = [
  ['Northwind Logistics', 'northwind-logistics.example'], ['Halden & Co', 'halden.example.com'], ['Aster Health Collective', 'asterhealth.example.org'],
  ['Brightwater Legal', 'brightwaterlegal.example'], ['Atlas Solar Systems', 'atlas-solar.example.net'], ['Meridian Surveyors', 'meridiansurveyors.example'],
  ['Fernhill Studio', 'fernhill.example.com'], ['Orbit Tech Hub', 'orbit-tech.example.org'], ['Linden Education Trust', 'linden-edu.example'],
  ['Bluewater Fisheries', 'bluewater.example.net'], ['Cobalt Capital Partners', 'cobaltcapital.example.com'], ['Maple Street Dental', 'maplestreetdental.example'],
  ['Harbour Media', 'harbourmedia.example.org'], ['Rivermill Coffee Exports', 'rivermillcoffee.example.com'], ['Saffron Trading', 'saffrontrading.example.net'],
  ['Juniper Architects', 'juniper-arch.example'], ['Sable Logistics', 'sablelogistics.example.com'], ['Obsidian Analytics', 'obsidian-analytics.example'],
  ['Pearl Hospitality Group', 'pearlhospitality.example.org'], ['Clearwater Utilities', 'clearwater.example.net'], ['Lumen Fintech', 'lumenfin.example.com'],
  ['Coastline Customs Brokers', 'coastlinecustoms.example'], ['Quartz Agritech', 'quartzagri.example.org'], ['Willow Cooperative', 'willowcoop.example.net'],
  ['Meridian Consulting', 'meridian-consulting.example.com'], ['Skyline Telecom', 'skyline-telecom.example'], ['Kora Design Lab', 'koralab.example.org'],
  ['Highfield Mining Services', 'highfieldmining.example.net'], ['Ledger & Lime Accounting', 'ledgerlime.example'], ['Tidewater Radio Network', 'tidewater.example.org'],
  ['Foxglove Foods', 'foxglovefoods.example.com'], ['Granite Peak Cocoa', 'granitepeak.example.net'], ['Gondwana Geoscience', 'gondwana.example'],
  ['Ember Creative Agency', 'embercreative.example.com'], ['Wildlife Fund Trust', 'wildlifefund.example.org'], ['Mariner Marine Services', 'marinermarine.example.net'],
];
const FIRST = ['Maya', 'Daniel', 'Elena', 'Chen', 'Imani', 'Lukas', 'Nia', 'Omar', 'Sofia', 'Arjun', 'Hannah', 'Mateo', 'Yuki', 'Priya', 'Tomas', 'Aisha', 'Leo', 'Clara', 'Ravi', 'Ingrid', 'Eric', 'Noor', 'Diego', 'Freya'];
const LAST = ['Okafor', 'Mensah', 'Larsen', 'Moreau', 'Tanaka', 'Silva', 'Novak', 'Haddad', 'Banerjee', 'Kowalski', 'Reyes', 'Fischer', 'Adeyemi', 'Rossi', 'Lindqvist', 'Singh'];
const TITLES = ['Founder', 'Managing director', 'IT lead', 'Office manager', 'Operations director'];
const SIZES = ['1-9', '10-49', '50-249', '250-999', '1000+'] as const;
const INDUSTRIES = ['Logistics', 'Healthcare', 'Legal', 'Energy', 'Education', 'Finance', 'Media', 'Retail', 'Consulting'];
const PROVIDERS = ['google', 'microsoft', 'zoho', 'other', 'none'] as const;

export type Operator = { email: string; password: string; twoFactor: boolean; role: Role };
export const OPERATORS: Operator[] = [
  { email: 'ops@compact.test', password: 'compact-ops-1', twoFactor: true, role: 'owner' },
  { email: 'support@compact.test', password: 'compact-ops-2', twoFactor: true, role: 'support' },
  { email: 'newhire@compact.test', password: 'compact-ops-3', twoFactor: false, role: 'support' }, // right password, two-step still off: cannot sign in
  { email: 'operations@compact.test', password: 'compact-ops-4', twoFactor: true, role: 'operations' },
  { email: 'auditor@compact.test', password: 'compact-ops-5', twoFactor: true, role: 'read_only' },
  { email: 'cofounder@compact.test', password: 'compact-ops-6', twoFactor: true, role: 'owner' }, // the second Owner who approves requests from ops@
];

export type Seed = ReturnType<typeof seed>;
export type WsInternal = {
  ws: T.Workspace; profile: Record<string, unknown>; domains: T.WorkspaceDetail['domains']; people: T.WorkspaceDetail['people'];
  usage: T.WorkspaceDetail['usage']; notes: T.Note[]; timeline: T.TimelineEvent[]; signupId: string | null;
};

export function seed(now = Date.now()) {
  const r = rng(20261201);
  const pick = <X,>(a: readonly X[]): X => a[Math.floor(r() * a.length)]!;
  const OP = OPERATORS[0]!.email;

  // ---- workspaces
  const workspaces: WsInternal[] = [];
  const wsCount = 28;
  for (let i = 0; i < wsCount + 1; i++) {
    const boot = i === wsCount;
    const [name, domain] = boot ? ['Compact Platform', 'compact.example'] as [string, string] : COMPANIES[i]!;
    const wid = `ws_${hex(r, 24)}`;
    const created = now - Math.floor((6 + r() * 150) * DAY);
    const ownerName = `${pick(FIRST)} ${pick(LAST)}`;
    const ownerEmail = boot ? OP : `${ownerName.split(' ')[0]!.toLowerCase()}@${domain}`;
    const pendingClaim = i === 13 || i === 17;               // unproven claims (two)
    const claimExpired = i === 22;
    const status: T.WorkspaceStatus = i === 5 || i === 11 ? 'suspended' : i === 19 ? 'deleted' : claimExpired ? 'claim_expired' : 'active';
    const users = boot ? 3 : 2 + Math.floor(r() * (i % 7 === 0 ? 40 : 14));
    const people: T.WorkspaceDetail['people'] = [{ email: ownerEmail, name: ownerName, role: 'owner', usedBytes: Math.floor(r() * 4e9), quotaBytes: 5e10, suspended: false, twoFactor: true, createdAt: iso(created) }];
    for (let p = 1; p < users; p++) {
      const n = `${pick(FIRST)} ${pick(LAST)}`;
      people.push({ email: `${n.toLowerCase().replace(' ', '.')}${p}@${domain}`, name: p === 3 ? null : n, role: p < 2 ? 'admin' : 'member', usedBytes: Math.floor(r() * 3e9), quotaBytes: 5e10, suspended: p === 4, twoFactor: r() > 0.35, createdAt: iso(created + p * HOUR * 7) });
    }
    const dnsFail = i % 6 === 2 && !pendingClaim && !claimExpired;
    const proven = !pendingClaim && !claimExpired;
    const live = proven && !dnsFail;
    const rec = (id: string, type: string, name2: string, st: 'ok' | 'missing' | 'conflict', required = true) => ({ id, type, name: name2, status: st, required });
    const recList = !proven ? [rec('mx', 'MX', '@', 'missing'), rec('spf', 'TXT', '@', 'missing'), rec('dkim', 'TXT', 'compact._domainkey', 'missing'), rec('dmarc', 'TXT', '_dmarc', 'missing', false)]
      : dnsFail ? [rec('mx', 'MX', '@', 'ok'), rec('spf', 'TXT', '@', 'conflict'), rec('dkim', 'TXT', 'compact._domainkey', 'missing'), rec('dmarc', 'TXT', '_dmarc', 'missing', false)]
      : [rec('mx', 'MX', '@', 'ok'), rec('spf', 'TXT', '@', 'ok'), rec('dkim', 'TXT', 'compact._domainkey', 'ok'), rec('dmarc', 'TXT', '_dmarc', i % 4 === 0 ? 'missing' : 'ok', false)];
    const okCount = recList.filter((x) => x.status === 'ok').length;
    const proof = boot ? 'legacy' : !proven ? 'pending' : i % 3 === 0 ? 'dns' : i % 3 === 1 ? 'email' : 'operator';
    const domains: T.WorkspaceDetail['domains'] = [{
      domain, primary: true, provisioned: proof === 'operator', verified: proven, verifiedAt: proven ? iso(created + 20 * MIN) : null, addedAt: iso(created), checkedAt: iso(now - Math.floor(r() * 6 * HOUR)),
      status: !proven ? 'pending' : live ? 'live' : 'records_ready', registrar: proven && i % 2 ? pick(['Namecheap', 'Cloudflare', 'GoDaddy']) : null,
      records: { ok: okCount, total: recList.length, list: recList }, mxLiveAt: live ? iso(created + 2 * HOUR) : null,
      deliverability: { regressions: dnsFail ? [{ id: 'spf', label: 'SPF', status: 'fail', detail: 'Another SPF record conflicts with Compact’s', since: iso(now - 2 * DAY) }] : [] },
    }];
    if (proof === 'operator' || boot) { const d0 = domains[0]!; delete (d0 as Partial<typeof d0>).records; delete (d0 as Partial<typeof d0>).verifiedAt; delete (d0 as Partial<typeof d0>).addedAt; delete (d0 as Partial<typeof d0>).checkedAt; delete (d0 as Partial<typeof d0>).mxLiveAt; delete (d0 as Partial<typeof d0>).registrar; d0.provisioned = true; }
    if (i % 5 === 1) domains.push({ domain: domain.replace(/\.example(\.[a-z]+)?$/, '') + '-mail.example', primary: false, provisioned: false, verified: true, verifiedAt: iso(created + 3 * DAY), addedAt: iso(created + 3 * DAY), checkedAt: iso(now - 2 * HOUR), status: 'live', registrar: null, records: { ok: 3, total: 3, list: [rec('mx', 'MX', '@', 'ok'), rec('spf', 'TXT', '@', 'ok'), rec('dkim', 'TXT', 'compact._domainkey', 'ok')] }, mxLiveAt: iso(created + 3 * DAY), deliverability: { regressions: [] } });
    const claim = { pending: pendingClaim || claimExpired, proof: pendingClaim || claimExpired ? null : null, expiresAt: pendingClaim ? iso(now + 3 * DAY) : claimExpired ? iso(now - 2 * DAY) : null, daysLeft: pendingClaim ? 3 : claimExpired ? 0 : null, expired: claimExpired } as T.Workspace['claim'];
    const ws: T.Workspace = {
      id: wid, name, primaryDomain: domain, createdAt: iso(created), owner: ownerEmail, plan: null, status, source: boot ? 'bootstrap' : 'signup',
      domain: { domain, status: domains[0]!.status as T.Workspace['domain']['status'], verified: proven, recordsReady: proven && okCount >= 3, live, registrar: domains[0]!.registrar, proof: proof as T.Workspace['domain']['proof'] },
      claim, contact: boot ? null : ownerEmail, users, storageBytes: people.reduce((a, p) => a + (p.usedBytes ?? 0), 0), lastActivityAt: status === 'deleted' ? null : iso(now - Math.floor(r() * 2 * DAY)),
      deletedAt: status === 'deleted' ? iso(now - 5 * DAY) : null, purgeAfter: status === 'deleted' ? iso(now + 25 * DAY) : null, companySize: boot ? null : pick(SIZES),
      suspension: status === 'suspended' ? { at: iso(now - 3 * DAY), by: OP, reason: i === 5 ? 'Outbound spam complaints above threshold' : 'Payment dispute under review' } : null,
    };
    const timeline: T.TimelineEvent[] = [
      { at: iso(created + 2 * DAY), kind: 'workspace', actor: ownerEmail, action: 'message.first_sent', target: domain, result: 'ok', detail: '' },
      { at: iso(created + 20 * MIN), kind: 'domain', actor: 'system', action: proven ? 'domain.proven' : 'domain.claimed', target: domain, result: 'ok', detail: proven ? `proof: ${proof}` : '' },
      { at: iso(created + 10 * MIN), kind: 'workspace', actor: ownerEmail, action: 'workspace.created', target: name, result: 'ok', detail: '' },
      { at: iso(created), kind: 'signup', actor: ownerEmail, action: 'signup.started', target: ownerEmail, result: 'ok', detail: '' },
    ];
    if (status === 'suspended') timeline.unshift({ at: iso(now - 3 * DAY), kind: 'operator', actor: OP, action: 'workspace.suspend', target: name, result: 'ok', detail: i === 5 ? 'Outbound spam complaints above threshold' : 'Payment dispute under review' });
    if (status === 'deleted') timeline.unshift({ at: iso(now - 5 * DAY), kind: 'operator', actor: OP, action: 'workspace.delete', target: name, result: 'ok', detail: 'Purge in 30 days' });
    workspaces.push({
      ws, signupId: null, timeline, domains, people,
      profile: boot ? {} : { companyName: name, website: `https://www.${domain}`, size: ws.companySize, industry: pick(INDUSTRIES), currentProvider: pick(PROVIDERS), plannedMailboxes: users + 2, ownerTitle: pick(TITLES), domainChoice: 'email' },
      usage: { users, storageBytes: ws.storageBytes, quotaBytes: 5e10, sent24h: Math.floor(r() * 400), sent30d: Math.floor(r() * 12000) },
      notes: i % 4 === 0 && !boot ? [{ id: 1, author: OP, text: 'Onboarding call done. They are migrating in two waves; second wave after month end.', createdAt: iso(now - 9 * DAY) }] : [],
    });
  }

  // ---- signups
  const signups: T.Signup[] = [];
  const signupEvents = new Map<string, T.SignupDetail['events']>();
  const STEPS_RUNNING: T.SignupStep[] = ['company', 'no_domain', 'verify', 'prove', 'secure'];
  for (let i = 0; i < 84; i++) {
    const id = hex(r, 16);
    const person = `${pick(FIRST)} ${pick(LAST)}`;
    const co: [string, string] = i < COMPANIES.length ? COMPANIES[i]! : [`${pick(LAST)} ${pick(['Holdings', 'Trading', 'Labs', 'Partners', 'Group', 'Clinic'])}`, `${pick(LAST).toLowerCase()}${pick(['hq', 'group', 'labs', 'co'])}.${pick(['example', 'example.com', 'example.org', 'example.net'])}`];
    let status: T.SignupStatus; let step: T.SignupStep; let started: number; let last: number;
    if (i < wsCount) { status = 'completed'; step = 'created'; started = Date.parse(workspaces[i]!.ws.createdAt) - 10 * MIN; last = started + 10 * MIN; }
    else {
      const roll = r();
      if (roll < 0.26) { status = 'in_progress'; step = pick(STEPS_RUNNING); started = now - Math.floor((0.1 + r() * 1.5) * DAY); last = now - Math.floor(r() * 40 * HOUR); }
      else if (roll < 0.55) { status = 'abandoned'; step = pick(STEPS_RUNNING); started = now - Math.floor((2.2 + r() * 20) * DAY); last = started + Math.floor(r() * 4 * HOUR); }
      else if (roll < 0.68) { status = 'expired'; step = pick(STEPS_RUNNING); started = now - Math.floor((31 + r() * 25) * DAY); last = started + Math.floor(r() * 4 * HOUR); }
      else if (roll < 0.86) { status = 'waitlist'; step = 'waitlist'; started = now - Math.floor((0.1 + r() * 8) * DAY); last = started; }
      else { status = 'approved'; step = 'waitlist'; started = now - Math.floor((2 + r() * 10) * DAY); last = started + HOUR * 5; }
    }
    const past = (s: T.SignupStep) => ['company', 'no_domain', 'verify', 'prove', 'secure', 'created'].indexOf(step) >= ['company', 'no_domain', 'verify', 'prove', 'secure', 'created'].indexOf(s);
    const onWaitlist = step === 'waitlist';
    const choice = onWaitlist ? null : step === 'company' ? null : step === 'no_domain' ? 'none' : (i % 5 === 3 ? 'no_email' : 'email');
    const verified = !onWaitlist && (past('prove') || (past('verify') && r() > 0.4));
    const hasCompany = !onWaitlist;
    const domain = onWaitlist || step === 'company' || step === 'no_domain' ? null : co[1];
    const contact = `${person.toLowerCase().replace(' ', '.')}@${co[1]}`;
    signups.push({
      id, status, step, contact, name: person, title: pick(TITLES), phone: r() > 0.5 ? `+1 555 01${Math.floor(r() * 90 + 10)}` : null,
      company: hasCompany ? { companyName: co[0], website: `https://www.${co[1]}`, size: pick(SIZES), industry: pick(INDUSTRIES), currentProvider: pick(PROVIDERS), plannedMailboxes: 2 + Math.floor(r() * 40), country: '' } : null,
      domainChoice: choice as T.Signup['domainChoice'], domain, mailbox: past('secure') || status === 'completed' ? `${person.split(' ')[0]!.toLowerCase()}@${co[1]}` : null, contested: i === 40 || i === 61,
      proof: past('secure') ? (i % 2 ? 'dns' : 'email') : null, verified, verifiedTs: verified ? Math.floor((started + 20 * MIN) / 1000) : null,
      inviteCode: status === 'approved' || (status === 'completed' && i % 4 === 1) ? hex(r, 4).toUpperCase() : null,
      createdAt: iso(started), createdTs: Math.floor(started / 1000), lastActivityAt: iso(Math.min(last, now)), completedAt: status === 'completed' ? iso(last) : null, workspaceId: status === 'completed' ? workspaces[i]!.ws.id : null,
    });
    if (status === 'completed') workspaces[i]!.signupId = id;
    const ev: T.SignupDetail['events'] = [{ at: iso(started), action: 'signup.started', target: contact, result: 'ok' }];
    if (verified) ev.unshift({ at: iso(started + 20 * MIN), action: 'signup.email_verified', target: contact, result: 'ok' });
    if (status === 'completed') ev.unshift({ at: iso(last), action: 'signup.completed', target: co[1], result: 'ok' });
    signupEvents.set(id, ev);
  }
  signups.sort((a, b) => b.createdAt.localeCompare(a.createdAt));

  // ---- invites / blocklist / errors
  const invites: T.Invite[] = [
    { id: hex(r, 64), hint: '9K2Q', note: 'Founders Summit partner batch', createdBy: OP, createdAt: iso(now - 12 * DAY), expiresAt: iso(now + 18 * DAY), usedAt: null, usedBy: null, sentTo: null, revokedAt: null, status: 'active' },
    { id: hex(r, 64), hint: '4MZ7', note: 'Press: early access', createdBy: 'support@compact.test', createdAt: iso(now - 40 * DAY), expiresAt: iso(now - 10 * DAY), usedAt: null, usedBy: null, sentTo: 'editor@press.example', revokedAt: null, status: 'expired' },
    { id: hex(r, 64), hint: 'Q8TD', note: 'Willow Cooperative', createdBy: OP, createdAt: iso(now - 30 * DAY), expiresAt: iso(now + 5 * DAY), usedAt: iso(now - 28 * DAY), usedBy: 'claire.moreau@willowcoop.example.net', sentTo: 'claire.moreau@willowcoop.example.net', revokedAt: null, status: 'used' },
    { id: hex(r, 64), hint: 'B3WX', note: 'Withdrawn: wrong recipient', createdBy: 'support@compact.test', createdAt: iso(now - 6 * DAY), expiresAt: iso(now + 24 * DAY), usedAt: null, usedBy: null, sentTo: null, revokedAt: iso(now - 5 * DAY), status: 'revoked' },
  ];
  const blocks: T.BlockEntry[] = [
    { kind: 'domain', value: 'disposable-mail.example', note: 'Disposable mailbox provider', createdBy: OP, createdAt: iso(now - 60 * DAY) },
    { kind: 'domain', value: 'tempbox.example', note: 'Disposable mailbox provider', createdBy: OP, createdAt: iso(now - 60 * DAY) },
    { kind: 'email', value: 'fraud.ring@mail.example', note: 'Chargeback ring (case 2291)', createdBy: 'support@compact.test', createdAt: iso(now - 14 * DAY) },
    { kind: 'free_mail', value: 'smallmail.example', note: 'Consumer provider missing from the defaults', createdBy: OP, createdAt: iso(now - 20 * DAY) },
  ];
  const errors: T.ErrorGroup[] = [
    { fingerprint: 'a1b2c3d4e5f60718', source: 'client', message: 'TypeError: Cannot read properties of undefined (reading "threadId")', stack: 'at onSelect (ThreadList.tsx:212)\n    at HTMLUnknownElement.callCallback (react-dom.js:4164)', route: '/mail', version: '0.4.2+a91c3e07', agent: 'Chrome 131 on Windows 11', user: 'u_8f2a…', count: 24, firstSeen: iso(now - 30 * HOUR), lastSeen: iso(now - 14 * MIN) },
    { fingerprint: 'b2c3d4e5f6071829', source: 'client', message: 'JMAP request timed out after 15000 ms', stack: '', route: '/mail', version: '0.4.2+a91c3e07', agent: 'Safari 18 on iOS 18', user: 'u_31bc…', count: 13, firstSeen: iso(now - 20 * HOUR), lastSeen: iso(now - 52 * MIN) },
    { fingerprint: 'c3d4e5f607182930', source: 'client', message: 'ResizeObserver loop completed with undelivered notifications', stack: '', route: '/calendar', version: '0.4.2+a91c3e07', agent: 'Firefox 133 on Ubuntu', user: 'u_c90d…', count: 4, firstSeen: iso(now - 70 * HOUR), lastSeen: iso(now - 5 * HOUR) },
    { fingerprint: 'd4e5f60718293041', source: 'server', message: '502 on POST /api/v1/domains/check', stack: 'upstream DNS resolver timeout (3 s)', route: 'POST /api/v1/domains/check', version: '0.4.2+a91c3e07', agent: '', user: '', count: 31, firstSeen: iso(now - 22 * HOUR), lastSeen: iso(now - 25 * MIN) },
    { fingerprint: 'e5f6071829304152', source: 'server', message: '500 on GET /api/v1/files/{id}/preview', stack: 'xlsx preview: unexpected sheet XML', route: 'GET /api/v1/files/{id}/preview', version: '0.4.2+a91c3e07', agent: '', user: '', count: 6, firstSeen: iso(now - 9 * HOUR), lastSeen: iso(now - 2 * HOUR) },
  ];

  // ---- audit (rows only; the server adds new ones)
  const audit: T.AuditEvent[] = [];
  const actions: [string, string][] = [['workspace.suspend', 'Reason: spam complaints above threshold'], ['signup.approve', ''], ['blocklist.add', 'domain'], ['invite.create', ''], ['workspace.note', ''], ['settings.signup_mode', 'mode=invite'], ['auth.login', ''], ['workspace.restore', ''], ['signup.resend', ''], ['workspaces.export', '28 rows']];
  const ops = ['ops@compact.test', 'support@compact.test'];
  for (let i = 0; i < 90; i++) {
    const [action, detail] = pick(actions); const w = pick(workspaces);
    const operator = action.startsWith('settings') || action.startsWith('workspace.suspend') ? OP : pick(ops);
    const targetType = action.startsWith('workspace') ? 'organization' : action.startsWith('signup') ? 'signup' : action.startsWith('blocklist') ? 'block' : action.startsWith('invite') ? 'invite' : action.startsWith('settings') ? 'settings' : action.startsWith('auth') ? 'staff' : 'organization';
    audit.push({ id: i + 1, at: iso(now - Math.floor((89 - i) * 0.45 * DAY + r() * 0.2 * DAY)), operator, role: OPERATORS.find((o) => o.email === operator)?.role ?? '', ip: `10.8.${Math.floor(r() * 4)}.${10 + Math.floor(r() * 80)}`, action, targetType, target: action.startsWith('workspace.') ? w.ws.name : action.startsWith('signup.') ? pick(signups).contact : '', result: 'ok', detail, reason: detail.startsWith('Reason: ') ? detail.slice(8) : '', before: action === 'settings.signup_mode' ? { mode: 'open' } : null, after: action === 'settings.signup_mode' ? { mode: 'invite' } : null, requestId: `req_${hex(r, 8)}` });
  }
  audit.sort((a, b) => a.id - b.id);

  return { workspaces, signups, signupEvents, invites, blocks, errors, audit };
}

export const MIN_MS = MIN;
