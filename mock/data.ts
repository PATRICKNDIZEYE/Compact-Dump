// Deterministic seed data for the mock Operator API. Times are relative to "now" so the console always looks live.
import type * as T from '../src/lib/api/types';

export function rng(seed: number) {
  let s = seed >>> 0;
  return () => { s = (s + 0x6d2b79f5) >>> 0; let t = s; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

const DAY = 86_400_000, HOUR = 3_600_000, MIN = 60_000;
export const iso = (ms: number) => new Date(ms).toISOString();

const COMPANIES: [string, string, string][] = [
  ['Kigali Ridge Logistics', 'kigaliridge.rw', 'RW'], ['Mwangaza Health Collective', 'mwangaza.health', 'KE'], ['Savannah Grain Co-op', 'savannahgrain.org', 'GH'],
  ['Lagos Harbour Legal', 'harbourlegal.ng', 'NG'], ['Atlas Solar Systems', 'atlas-solar.ma', 'MA'], ['Nile Basin Surveyors', 'nilebasin.ug', 'UG'],
  ['Cape Fynbos Studio', 'fynbos.studio', 'ZA'], ['Dakar Tech Hub', 'dakartech.sn', 'SN'], ['Akili Education Trust', 'akili.ac.tz', 'TZ'],
  ['Bluewater Fisheries', 'bluewater.mu', 'MU'], ['Ubuntu Capital Partners', 'ubuntucapital.co.za', 'ZA'], ['Kilimani Dental Clinic', 'kilimanidental.co.ke', 'KE'],
  ['Harmattan Media', 'harmattan.media', 'NG'], ['Rift Valley Coffee Exports', 'riftvalleycoffee.com', 'KE'], ['Zanzibar Spice Trading', 'zanzibarspice.co.tz', 'TZ'],
  ['Tamarind Architects', 'tamarind.arch', 'GB'], ['Sahel Logistics SARL', 'sahellog.ml', 'ML'], ['Obsidian Analytics', 'obsidian-analytics.io', 'US'],
  ['Pearl Hospitality Group', 'pearlhospitality.ug', 'UG'], ['Maji Safi Water', 'majisafi.org', 'KE'], ['Lumen Fintech', 'lumenfin.ng', 'NG'],
  ['Coastline Customs Brokers', 'coastlinecustoms.co.ke', 'KE'], ['Baobab Agritech', 'baobabagri.sn', 'SN'], ['Amani Women Cooperative', 'amanicoop.rw', 'RW'],
  ['Meridian Consulting', 'meridian-consulting.ae', 'AE'], ['Sunbird Telecom', 'sunbird.mw', 'MW'], ['Kora Design Lab', 'koralab.in', 'IN'],
  ['Highveld Mining Services', 'highveldmining.co.za', 'ZA'], ['Ndaba Accounting', 'ndaba-accounting.zw', 'ZW'], ['Habari Radio Network', 'habari.fm', 'TZ'],
  ['Teranga Foods', 'terangafoods.sn', 'SN'], ['Ivory Coast Cocoa Board', 'cocoaboard.ci', 'CI'], ['Gondwana Geoscience', 'gondwana.na', 'NA'],
  ['Eko Creative Agency', 'ekocreative.ng', 'NG'], ['Serengeti Wildlife Fund', 'serengetifund.org', 'TZ'], ['Mombasa Marine Services', 'mombasamarine.co.ke', 'KE'],
];
const FIRST = ['Amara', 'Kwame', 'Zawadi', 'Chidi', 'Imani', 'Thabo', 'Nia', 'Kofi', 'Aisha', 'Tendai', 'Folake', 'Jabari', 'Sanaa', 'Mpho', 'Yaw', 'Lindiwe', 'Omari', 'Esi', 'Sekou', 'Wanjiru', 'Eric', 'Claire', 'Diane', 'Patrick'];
const LAST = ['Okafor', 'Mensah', 'Mwangi', 'Diallo', 'Nkosi', 'Habimana', 'Osei', 'Abdi', 'Banda', 'Camara', 'Kamau', 'Tshabalala', 'Uwase', 'Adeyemi', 'Mutesi', 'Sow'];
const SOURCES = ['Direct', 'Referral', 'Search', 'Partner: AfriTech Hub', 'Event: Kigali Tech Week', 'Invite code'];
const ROLES = ['Owner', 'Founder', 'IT lead', 'Office manager', 'Operations director'];
const SIZES = ['1-5', '6-20', '21-50', '51-200', '200+'];
const MIGRATING = ['Google Workspace', 'Microsoft 365', 'Zoho Mail', 'cPanel email', 'Nothing yet', 'Gmail (free)'];

const STEP_LABEL: Record<T.SignupStep, string> = { email: 'Email entered', verify: 'Email verified', company: 'Company details', domain: 'Domain claimed', plan: 'Plan chosen', done: 'Workspace created' };

export type Seed = ReturnType<typeof seed>;

export function seed(now = Date.now()) {
  const r = rng(20261201);
  const pick = <X,>(a: X[]): X => a[Math.floor(r() * a.length)]!;

  // ---- workspaces
  const wsList: T.Workspace[] = [];
  const wsDomains = new Map<string, T.Domain[]>();
  const wsPeople = new Map<string, T.Person[]>();
  const wsNotes = new Map<string, T.Note[]>();
  const wsTimeline = new Map<string, T.TimelineEvent[]>();
  const wsMeta = new Map<string, { suspended_reason: string | null; deleted_at: string | null; purge_at: string | null }>();
  const wsUsage = new Map<string, T.Usage>();

  const wsCount = 28;
  for (let i = 0; i < wsCount; i++) {
    const [name, domain] = COMPANIES[i]!;
    const wid = `ws_${(1000 + i * 37).toString(36)}`;
    const created = now - Math.floor((6 + r() * 150) * DAY);
    const ownerName = `${pick(FIRST)} ${pick(LAST)}`;
    const ownerId = `usr_${wid.slice(3)}_0`;
    const status: T.WorkspaceStatus = i === 5 ? 'suspended' : i === 11 ? 'suspended' : i === 19 ? 'deleted' : 'active';
    const peopleN = 2 + Math.floor(r() * (i % 7 === 0 ? 60 : 18));
    const people: T.Person[] = [{ id: ownerId, name: ownerName, email: `${ownerName.split(' ')[0]!.toLowerCase()}@${domain}`, role: 'owner', status: 'active', mfa: true, last_seen_at: iso(now - Math.floor(r() * 3 * DAY)) }];
    for (let p = 1; p < Math.min(peopleN, 12); p++) {
      const n = `${pick(FIRST)} ${pick(LAST)}`;
      people.push({ id: `usr_${wid.slice(3)}_${p}`, name: n, email: `${n.toLowerCase().replace(' ', '.')}@${domain}`, role: p < 2 ? 'admin' : 'member', status: p === peopleN - 1 && p > 3 ? 'invited' : p === 4 ? 'disabled' : 'active', mfa: r() > 0.35, last_seen_at: p === peopleN - 1 && p > 3 ? null : iso(now - Math.floor(r() * 20 * DAY)) });
    }
    const dnsFail = i % 6 === 2;
    const domains: T.Domain[] = [{
      name: domain, primary: true, status: dnsFail ? 'failed' : i % 9 === 4 ? 'pending' : 'verified', claim_expires_at: i % 9 === 4 ? iso(now + 3 * DAY) : null, last_checked_at: iso(now - Math.floor(r() * 6 * HOUR)),
      dns: dnsFail ? { mx: 'pass', spf: 'fail', dkim: 'missing', dmarc: 'missing' } : i % 9 === 4 ? { mx: 'missing', spf: 'missing', dkim: 'missing', dmarc: 'missing' } : { mx: 'pass', spf: 'pass', dkim: 'pass', dmarc: i % 4 === 0 ? 'missing' : 'pass' },
      deliverability: i % 9 === 4 ? null : { bounce_rate_pct: +(r() * (dnsFail ? 9 : 1.6)).toFixed(1), spam_rate_pct: +(r() * 0.4).toFixed(2), sent_7d: Math.floor(r() * 4000) },
    }];
    if (i % 5 === 1) domains.push({ name: domain.replace(/\.[a-z.]+$/, '') + '.net', primary: false, status: 'verified', claim_expires_at: null, last_checked_at: iso(now - 2 * HOUR), dns: { mx: 'pass', spf: 'pass', dkim: 'pass', dmarc: 'pass' }, deliverability: { bounce_rate_pct: 0.4, spam_rate_pct: 0.02, sent_7d: 212 } });
    const quota = 50 * 1024 ** 3;
    wsList.push({ id: wid, name, slug: domain.split('.')[0]!, primary_domain: domain, status, plan: i % 8 === 0 ? 'Business' : i % 3 === 0 ? 'Team' : 'Starter', people_count: peopleN, created_at: iso(created), last_active_at: status === 'deleted' ? null : iso(now - Math.floor(r() * 2 * DAY)), owner: { id: ownerId, name: ownerName, email: people[0]!.email } });
    wsDomains.set(wid, domains); wsPeople.set(wid, people);
    wsUsage.set(wid, { messages_sent_30d: Math.floor(r() * 12000), messages_received_30d: Math.floor(r() * 40000), storage_used_bytes: Math.floor(r() * 0.7 * quota), storage_quota_bytes: quota, seats_used: peopleN, seats_total: Math.max(peopleN + 2, 5), files_count: Math.floor(r() * 3000), calendar_events_30d: Math.floor(r() * 400) });
    wsNotes.set(wid, i % 4 === 0 ? [{ id: `note_${wid}_1`, at: iso(now - 9 * DAY), author: 'Rita Mukamana', body: 'Onboarding call done. They are migrating from Google Workspace in two waves; second wave after month end.' }] : []);
    wsTimeline.set(wid, [
      { id: `tl_${wid}_3`, at: iso(created + 2 * DAY), title: 'First message sent', detail: null, actor: null, kind: 'system' },
      { id: `tl_${wid}_2`, at: iso(created + 20 * MIN), title: 'Domain verified', detail: domain, actor: null, kind: 'system' },
      { id: `tl_${wid}_1`, at: iso(created), title: 'Workspace created', detail: `Owner ${ownerName}`, actor: null, kind: 'step' },
    ]);
    if (status === 'suspended') {
      const at = iso(now - 3 * DAY);
      wsMeta.set(wid, { suspended_reason: i === 5 ? 'Outbound spam complaints above threshold' : 'Payment dispute under review', deleted_at: null, purge_at: null });
      wsTimeline.get(wid)!.unshift({ id: `tl_${wid}_s`, at, title: 'Workspace suspended', detail: wsMeta.get(wid)!.suspended_reason, actor: 'Rita Mukamana', kind: 'operator' });
    } else if (status === 'deleted') {
      wsMeta.set(wid, { suspended_reason: null, deleted_at: iso(now - 5 * DAY), purge_at: iso(now + 25 * DAY) });
      wsTimeline.get(wid)!.unshift({ id: `tl_${wid}_d`, at: iso(now - 5 * DAY), title: 'Workspace soft-deleted', detail: 'Purge scheduled in 30 days', actor: 'Rita Mukamana', kind: 'operator' });
    } else wsMeta.set(wid, { suspended_reason: null, deleted_at: null, purge_at: null });
  }

  // ---- signups
  const signups: T.Signup[] = [];
  const details = new Map<string, { answers: T.SignupAnswer[]; ip: string; ua: string; resend: number; flags: string[]; invite: string | null }>();
  const steps = T_STEPS;
  for (let i = 0; i < 84; i++) {
    const idn = `sgn_${(5000 + i * 53).toString(36)}`;
    const started = now - Math.floor((i < 12 ? r() * 1.5 : r() * 40) * DAY);
    const person = `${pick(FIRST)} ${pick(LAST)}`;
    const co = i < wsCount ? COMPANIES[i]! : [`${pick(LAST)} ${pick(['Holdings', 'Trading', 'Labs', 'Partners', 'Group', 'Clinic'])}`, `${pick(LAST).toLowerCase()}${pick(['hq', 'group', 'labs', 'co'])}.${pick(['com', 'co.ke', 'ng', 'rw', 'org', 'co.za'])}`, pick(['KE', 'NG', 'RW', 'GH', 'ZA', 'TZ', 'UG', 'FR', 'GB'])] as [string, string, string];
    let status: T.SignupStatus; let step: T.SignupStep;
    if (i < wsCount) { status = 'completed'; step = 'done'; }
    else {
      const roll = r();
      if (roll < 0.42) { status = 'abandoned'; step = pick(['email', 'verify', 'company', 'domain', 'plan'] as T.SignupStep[]); }
      else if (roll < 0.62) { status = 'in_progress'; step = pick(['verify', 'company', 'domain'] as T.SignupStep[]); }
      else if (roll < 0.78) { status = 'pending_review'; step = 'plan'; }
      else if (roll < 0.9) { status = 'approved'; step = 'plan'; }
      else { status = 'blocked'; step = pick(['email', 'company'] as T.SignupStep[]); }
    }
    if (status === 'in_progress' || (status === 'abandoned' && i < 30)) { /* keep recent activity plausible */ }
    const idx = steps.indexOf(step);
    const verified = idx >= 1 && status !== 'blocked' || status === 'blocked' && r() > 0.5;
    const last = status === 'abandoned' ? started + Math.floor(r() * 4 * HOUR) : status === 'in_progress' ? now - Math.floor(r() * 50 * MIN) : started + Math.floor(r() * 2 * DAY);
    const email = `${person.toLowerCase().replace(' ', '.')}@${status === 'blocked' && r() > 0.5 ? 'mailinator.com' : co[1]}`;
    const showCo = idx >= 2 || status === 'completed';
    signups.push({
      id: idn, email, company_name: showCo ? co[0] : null, domain: idx >= 3 || status === 'completed' ? co[1] : null, country: co[2], started_at: iso(started), last_activity_at: iso(Math.min(last, now)),
      last_step: step, status, source: pick(SOURCES), email_verified: verified, workspace_id: i < wsCount ? wsList[i]!.id : null,
    });
    details.set(idn, {
      answers: [
        { key: 'name', label: 'Full name', value: person }, { key: 'email', label: 'Work email', value: email },
        ...(idx >= 2 || status === 'completed' ? [{ key: 'company', label: 'Company name', value: co[0] }, { key: 'size', label: 'Team size', value: pick(SIZES) }, { key: 'role', label: 'Your role', value: pick(ROLES) }, { key: 'migrating', label: 'Migrating from', value: pick(MIGRATING) }] : []),
        ...(idx >= 3 || status === 'completed' ? [{ key: 'domain', label: 'Domain', value: co[1] }] : []),
        ...(idx >= 4 || status === 'completed' ? [{ key: 'plan', label: 'Plan', value: pick(['Starter', 'Team', 'Business']) }] : []),
      ],
      ip: `${41 + Math.floor(r() * 150)}.${Math.floor(r() * 255)}.${Math.floor(r() * 255)}.${1 + Math.floor(r() * 253)}`,
      ua: pick(['Chrome 131 on Windows 11', 'Safari 18 on iOS 18', 'Chrome 131 on Android 15', 'Firefox 133 on Ubuntu', 'Edge 131 on Windows 10']),
      resend: status === 'abandoned' && !verified ? Math.floor(r() * 3) : 0,
      flags: status === 'blocked' ? ['Disposable email domain'] : status === 'pending_review' ? [pick(['Free-mail domain with company name', 'Domain registered under 30 days ago', 'Several signups from the same IP'])] : [],
      invite: status === 'approved' && r() > 0.5 ? 'inv_demo' : null,
    });
  }
  signups.sort((a, b) => b.started_at.localeCompare(a.started_at));

  // ---- invite codes / blocklist / audit
  const invites: T.InviteCode[] = [
    { id: 'inv_a1', hint: 'FLR-…9K2Q', note: 'Kigali Tech Week partner batch', created_at: iso(now - 12 * DAY), created_by: 'Rita Mukamana', expires_at: iso(now + 18 * DAY), used_at: null, used_by: null, revoked_at: null, status: 'active' },
    { id: 'inv_a2', hint: 'FLR-…4MZ7', note: 'Press: early access', created_at: iso(now - 20 * DAY), created_by: 'Daniel Okello', expires_at: iso(now - 2 * DAY), used_at: null, used_by: null, revoked_at: null, status: 'expired' },
    { id: 'inv_a3', hint: 'FLR-…Q8TD', note: 'Amani Women Cooperative', created_at: iso(now - 30 * DAY), created_by: 'Rita Mukamana', expires_at: null, used_at: iso(now - 28 * DAY), used_by: 'claire.uwase@amanicoop.rw', revoked_at: null, status: 'used' },
    { id: 'inv_a4', hint: 'FLR-…B3WX', note: 'Withdrawn: wrong recipient', created_at: iso(now - 6 * DAY), created_by: 'Daniel Okello', expires_at: iso(now + 24 * DAY), used_at: null, used_by: null, revoked_at: iso(now - 5 * DAY), status: 'revoked' },
  ];
  const blocks: T.BlockEntry[] = [
    { id: 'blk_1', kind: 'domain', value: 'mailinator.com', reason: 'Disposable mailbox provider', created_at: iso(now - 60 * DAY), created_by: 'Rita Mukamana' },
    { id: 'blk_2', kind: 'domain', value: 'tempmail.dev', reason: 'Disposable mailbox provider', created_at: iso(now - 60 * DAY), created_by: 'Rita Mukamana' },
    { id: 'blk_3', kind: 'email', value: 'fraud.ring@proton.me', reason: 'Chargeback ring (case 2291)', created_at: iso(now - 14 * DAY), created_by: 'Daniel Okello' },
  ];
  const operators: T.Operator[] = [
    { id: 'op_1', email: 'ops@fllare.test', name: 'Rita Mukamana', role: 'admin', last_login_at: iso(now - 2 * HOUR), totp_enrolled: true },
    { id: 'op_2', email: 'daniel@fllare.test', name: 'Daniel Okello', role: 'support', last_login_at: iso(now - 1 * DAY), totp_enrolled: true },
    { id: 'op_3', email: 'finance@fllare.test', name: 'Grace Achieng', role: 'read_only', last_login_at: iso(now - 6 * DAY), totp_enrolled: true },
  ];
  const audit: T.AuditEntry[] = [];
  const actions: [string, string, boolean][] = [['workspace.suspend', 'workspace', true], ['signup.approve', 'signup', true], ['signup.block', 'signup', true], ['invite.create', 'invite', false], ['blocklist.add', 'blocklist', false], ['workspace.note', 'workspace', true], ['settings.signup_mode', 'settings', false], ['auth.login', 'operator', false], ['workspace.restore', 'workspace', true], ['signup.resend', 'signup', true]];
  for (let i = 0; i < 90; i++) {
    const [action, tt, hasT] = pick(actions);
    const actor = pick(operators);
    const w = pick(wsList); const s = pick(signups);
    const tgt = tt === 'workspace' ? { id: w.id, label: w.name } : tt === 'signup' ? { id: s.id, label: s.email } : tt === 'operator' ? { id: actor.id, label: actor.email } : { id: null, label: null };
    audit.push({ id: `aud_${i}`, at: iso(now - Math.floor((i * 0.45 + r() * 0.4) * DAY)), actor: actor.name, action, target_type: tt, target_id: hasT || tt === 'operator' ? tgt.id : null, target_label: tgt.label, ip: `10.8.${Math.floor(r() * 4)}.${10 + Math.floor(r() * 80)}`, detail: action === 'workspace.suspend' ? 'Reason: spam complaints above threshold' : null });
  }
  audit.sort((a, b) => b.at.localeCompare(a.at));

  return { wsList, wsDomains, wsPeople, wsNotes, wsTimeline, wsMeta, wsUsage, signups, details, invites, blocks, operators, audit, STEP_LABEL };
}

export const T_STEPS: T.SignupStep[] = ['email', 'verify', 'company', 'domain', 'plan', 'done'];
