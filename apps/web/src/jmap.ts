// Small hand-written typed JMAP client (RFC 8620 / 8621).

export const CORE = 'urn:ietf:params:jmap:core';
export const MAIL = 'urn:ietf:params:jmap:mail';
export const SUBMISSION = 'urn:ietf:params:jmap:submission';
export const DEFAULT_USING = [CORE, MAIL, SUBMISSION];

export type Json = string | number | boolean | null | Json[] | { [k: string]: Json };

export interface Session {
  username: string;
  apiUrl: string;
  downloadUrl: string;
  uploadUrl: string;
  eventSourceUrl?: string;
  primaryAccounts: Record<string, string>;
  accounts: Record<string, unknown>;
  [k: string]: unknown;
}

export interface Credentials {
  email: string;
  password: string;
}

export type EmailAddress = {
  name?: string | null;
  email: string;
};

export interface Mailbox {
  id: string;
  name: string;
  role: string | null;
  sortOrder: number;
  totalEmails: number;
  unreadEmails: number;
  parentId: string | null;
}

export interface BodyPart {
  partId?: string | null;
  type?: string;
}

export interface Email {
  id: string;
  from?: EmailAddress[] | null;
  to?: EmailAddress[] | null;
  subject?: string | null;
  preview?: string;
  receivedAt: string;
  keywords?: Record<string, boolean>;
  textBody?: BodyPart[];
  htmlBody?: BodyPart[];
  bodyValues?: Record<string, { value: string; isTruncated?: boolean }>;
  cc?: EmailAddress[] | null;
  replyTo?: EmailAddress[] | null;
  messageId?: string[] | null;
  references?: string[] | null;
  mailboxIds?: Record<string, boolean>;
  hasAttachment?: boolean;
  attachments?: Attachment[];
  threadId?: string;
  /** Messages in this conversation (list view only). */
  threadSize?: number;
}

export interface Attachment {
  blobId: string;
  name?: string | null;
  type?: string;
  size?: number;
  partId?: string | null;
  disposition?: string | null;
  cid?: string | null;
}

/** A parsed Server-Sent Event. */
export interface SseEvent { event: string; data: string }

/**
 * Incremental SSE parser. Feed it the buffer so far; it returns complete events
 * and the unconsumed remainder (an event ends at a blank line).
 */
export function parseSse(buffer: string): { events: SseEvent[]; rest: string } {
  const events: SseEvent[] = [];
  const norm = buffer.replace(/\r\n/g, '\n');
  const blocks = norm.split('\n\n');
  const rest = blocks.pop() ?? '';
  for (const block of blocks) {
    let event = 'message';
    const data: string[] = [];
    for (const line of block.split('\n')) {
      if (!line || line.startsWith(':')) continue;
      const i = line.indexOf(':');
      const field = i < 0 ? line : line.slice(0, i);
      const value = i < 0 ? '' : line.slice(i + 1).replace(/^ /, '');
      if (field === 'event') event = value;
      else if (field === 'data') data.push(value);
    }
    if (data.length || event !== 'message') events.push({ event, data: data.join('\n') });
  }
  return { events, rest };
}

/** Fill a JMAP URL template such as downloadUrl. */
export function fillTemplate(tpl: string, vars: Record<string, string>): string {
  return tpl.replace(/\{(\w+)\}/g, (_, k: string) => encodeURIComponent(vars[k] ?? ''));
}

export interface Identity {
  id: string;
  name: string;
  email: string;
  textSignature?: string;
}

export interface Vacation {
  isEnabled: boolean;
  fromDate: string | null;
  toDate: string | null;
  subject: string | null;
  textBody: string | null;
}

export const VACATION = 'urn:ietf:params:jmap:vacationresponse';
export const CALENDARS = 'urn:ietf:params:jmap:calendars';

export interface CalendarInfo { id: string; name: string; color?: string | null; isDefault?: boolean }
export interface CalEvent {
  id: string;
  calendarIds: Record<string, boolean>;
  title?: string;
  start: string;            // local wall-clock, e.g. 2026-11-30T09:00:00
  timeZone?: string | null; // IANA zone; null = floating
  duration?: string;        // ISO 8601
  showWithoutTime?: boolean;
  location?: string | null;
  description?: string | null;
}
export type CalEventInput = Omit<CalEvent, 'id'> & { id?: string };
export const QUOTA = 'urn:ietf:params:jmap:quota';

export type Invocation = [method: string, args: Record<string, Json>, callId: string];

export interface JmapRequest {
  using: string[];
  methodCalls: Invocation[];
}

export interface JmapResponse {
  methodResponses: Invocation[];
  sessionState?: string;
}

export class JmapError extends Error {
  constructor(message: string, public readonly status?: number) {
    super(message);
    this.name = 'JmapError';
  }
}

/** Replace the scheme+host of an absolute http(s) URL with `origin`. Other strings pass through. */
export function rewriteOrigin(url: string, origin: string): string {
  return url.replace(/^https?:\/\/[^/?#]+/i, origin.replace(/\/$/, ''));
}

/** Rewrite the origin of every absolute URL string anywhere in the session. */
export function rewriteSession<T>(value: T, origin: string): T {
  const walk = (v: unknown): unknown => {
    if (typeof v === 'string') return rewriteOrigin(v, origin);
    if (Array.isArray(v)) return v.map(walk);
    if (v && typeof v === 'object') {
      return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, walk(x)]));
    }
    return v;
  };
  return walk(value) as T;
}

export function basicAuth({ email, password }: Credentials): string {
  const bytes = new TextEncoder().encode(`${email}:${password}`);
  let bin = '';
  bytes.forEach((b) => (bin += String.fromCharCode(b)));
  return `Basic ${btoa(bin)}`;
}

export function buildRequest(methodCalls: Invocation[], using: string[] = DEFAULT_USING): JmapRequest {
  return { using, methodCalls };
}

/**
 * Auth for gateway requests: cookie session by default (the browser never holds the password),
 * Basic auth only when explicit credentials are given (scripts, tests).
 */
export function authHeaders(creds?: Credentials): Record<string, string> {
  return creds ? { Authorization: basicAuth(creds) } : { 'x-fllare-request': '1' };
}

async function sessionFrom(res: Response, origin: string): Promise<Session> {
  if (res.status === 401 || res.status === 403) throw new JmapError('Wrong email or password.', res.status);
  if (res.status === 429) throw new JmapError('Too many attempts.', 429);
  if (!res.ok) throw new JmapError(`Server returned ${res.status}.`, res.status);
  return rewriteSession((await res.json()) as Session, origin);
}

/** Sign in through the gateway; it sets an HttpOnly session cookie and returns the JMAP session. */
export async function loginSession(creds: Credentials, origin = window.location.origin): Promise<Session> {
  const res = await fetch('/api/v1/auth/login', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: creds.email, password: creds.password }),
  });
  return sessionFrom(res, origin);
}

/** Restore an existing cookie session on page load; null if there is none. */
export async function restoreSession(origin = window.location.origin): Promise<Session | null> {
  const res = await fetch('/api/v1/auth/session', { headers: authHeaders() });
  if (res.status === 401) return null;
  return sessionFrom(res, origin);
}

export async function logoutSession(): Promise<void> {
  await fetch('/api/v1/auth/logout', { method: 'POST', headers: authHeaders() }).catch(() => undefined);
}

export async function fetchSession(creds: Credentials, origin = window.location.origin): Promise<Session> {
  const res = await fetch('/.well-known/jmap', { headers: { Authorization: basicAuth(creds) } });
  if (res.status === 401 || res.status === 403) throw new JmapError('Wrong email or password.', res.status);
  if (!res.ok) throw new JmapError(`Server returned ${res.status}.`, res.status);
  return rewriteSession((await res.json()) as Session, origin);
}

/** Pull the args of the response with the given callId; throws on a JMAP `error` response. */
export function getResponse<T = Record<string, unknown>>(resp: JmapResponse, callId: string): T {
  const inv = resp.methodResponses.find((r) => r[2] === callId);
  if (!inv) throw new JmapError(`Missing response for ${callId}`);
  if (inv[0] === 'error') {
    const a = inv[1] as { type?: string; description?: string };
    throw new JmapError(`${a.type ?? 'error'}${a.description ? `: ${a.description}` : ''}`);
  }
  return inv[1] as unknown as T;
}

export interface SendParams {
  accountId: string;
  identityId: string;
  from: EmailAddress;
  to: EmailAddress[];
  subject: string;
  body: string;
  draftsId: string;
  sentId: string;
  cc?: EmailAddress[];
  /** Message-IDs for threading (RFC 5322 In-Reply-To / References). */
  inReplyTo?: string[];
  references?: string[];
  attachments?: { blobId: string; name: string; type: string; size?: number }[];
}

/** Draft create + submission + move-to-Sent in a single request. */
export function buildSendCalls(p: SendParams): Invocation[] {
  return [
    [
      'Email/set',
      {
        accountId: p.accountId,
        create: {
          draft: {
            mailboxIds: { [p.draftsId]: true },
            keywords: { $draft: true, $seen: true },
            from: [p.from],
            to: p.to,
            ...(p.cc && p.cc.length ? { cc: p.cc } : {}),
            ...(p.inReplyTo && p.inReplyTo.length ? { inReplyTo: p.inReplyTo } : {}),
            ...(p.references && p.references.length ? { references: p.references } : {}),
            subject: p.subject,
            textBody: [{ partId: 'body', type: 'text/plain' }],
            ...(p.attachments && p.attachments.length
              ? { attachments: p.attachments.map((a) => ({ blobId: a.blobId, type: a.type, name: a.name, disposition: 'attachment' })) }
              : {}),
            bodyValues: { body: { value: p.body } },
          },
        },
      },
      'd',
    ],
    [
      'EmailSubmission/set',
      {
        accountId: p.accountId,
        create: { sub: { identityId: p.identityId, emailId: '#draft' } },
        onSuccessUpdateEmail: {
          '#sub': {
            [`mailboxIds/${p.draftsId}`]: null,
            [`mailboxIds/${p.sentId}`]: true,
            'keywords/$draft': null,
          },
        },
      },
      's',
    ],
  ];
}

export function parseAddresses(input: string): EmailAddress[] {
  return input
    .split(/[,;]/)
    .map((s) => s.trim())
    .filter(Boolean)
    .map((email) => ({ email }));
}

export const LIST_PROPS = ['from', 'to', 'subject', 'preview', 'receivedAt', 'keywords', 'hasAttachment', 'threadId', 'mailboxIds'];
export const FULL_PROPS = ['from', 'to', 'cc', 'replyTo', 'subject', 'receivedAt', 'keywords', 'mailboxIds', 'threadId', 'messageId', 'references', 'bodyValues', 'textBody', 'htmlBody', 'attachments', 'preview'];

/**
 * Stalwart allows about four concurrent requests per account, so every JMAP call, upload and blob
 * download goes through one small FIFO queue. A burst (opening a folder, thumbnails, a poll) waits its
 * turn instead of being refused. The long-lived event stream is not queued.
 */
export function createQueue(max: number) {
  let active = 0;
  const waiting: (() => void)[] = [];
  const stats = { peak: 0, queued: 0 };
  // A finishing job hands its slot straight to the next waiter (active stays put), so a request that
  // arrives in between can't jump in and push the count past max.
  const next = () => { const w = waiting.shift(); if (w) w(); else active--; };
  const run = async <T>(job: () => Promise<T>): Promise<T> => {
    if (active >= max) { stats.queued++; await new Promise<void>((res) => waiting.push(res)); } else active++;
    stats.peak = Math.max(stats.peak, active);
    try { return await job(); } finally { next(); }
  };
  return Object.assign(run, { stats });
}
export const MAX_CONCURRENT = 4;
export const requestQueue = createQueue(MAX_CONCURRENT);

export class JmapClient {
  readonly accountId: string;

  /** Called when the server says the session is no longer valid. */
  onExpired?: () => void;

  constructor(
    public readonly session: Session,
    private readonly creds?: Credentials,
  ) {
    const id = session.primaryAccounts[MAIL];
    if (!id) throw new JmapError('No mail account in session.');
    this.accountId = id;
  }

  async call(methodCalls: Invocation[], using: string[] = DEFAULT_USING): Promise<JmapResponse> {
    return requestQueue(async () => {
      const res = await fetch(this.session.apiUrl, {
        method: 'POST',
        headers: { ...authHeaders(this.creds), 'Content-Type': 'application/json' },
        body: JSON.stringify(buildRequest(methodCalls, using)),
      });
      if (res.status === 401) { this.onExpired?.(); throw new JmapError('Your session has expired. Sign in again.', 401); }
      if (!res.ok) throw new JmapError(`Server returned ${res.status}.`, res.status);
      const json = (await res.json()) as JmapResponse;
      if (!json.methodResponses) throw new JmapError('Malformed JMAP response.');
      return json;
    });
  }

  async mailboxes(): Promise<Mailbox[]> {
    const r = await this.call([['Mailbox/get', { accountId: this.accountId }, 'm']]);
    return getResponse<{ list: Mailbox[] }>(r, 'm').list;
  }

  async updateIdentity(id: string, patch: { name?: string; textSignature?: string }): Promise<void> {
    const r = await this.call([['Identity/set', { accountId: this.accountId, update: { [id]: patch } }, 'u']]);
    const res = getResponse<{ notUpdated?: Record<string, { type: string; description?: string }> }>(r, 'u');
    const nu = res.notUpdated && Object.values(res.notUpdated)[0];
    if (nu) throw new JmapError(nu.description || nu.type);
  }

  async vacation(): Promise<Vacation> {
    const r = await this.call([['VacationResponse/get', { accountId: this.accountId, ids: ['singleton'] }, 'v']], [...DEFAULT_USING, VACATION]);
    const v = getResponse<{ list: Vacation[] }>(r, 'v').list[0];
    return v ?? { isEnabled: false, fromDate: null, toDate: null, subject: null, textBody: null };
  }

  async setVacation(v: Vacation): Promise<void> {
    const r = await this.call(
      [['VacationResponse/set', { accountId: this.accountId, update: { singleton: { isEnabled: v.isEnabled, fromDate: v.fromDate, toDate: v.toDate, subject: v.subject, textBody: v.textBody } } }, 'v']],
      [...DEFAULT_USING, VACATION],
    );
    const res = getResponse<{ notUpdated?: Record<string, { type: string; description?: string }> }>(r, 'v');
    const nu = res.notUpdated && Object.values(res.notUpdated)[0];
    if (nu) throw new JmapError(nu.description || nu.type);
  }

  /** Storage used and limit in bytes, if the server reports a mail quota. */
  async storage(): Promise<{ used: number; limit: number } | null> {
    try {
      const r = await this.call([['Quota/get', { accountId: this.accountId, ids: null }, 'q']], [...DEFAULT_USING, QUOTA]);
      const list = getResponse<{ list: { used: number; hardLimit: number; resourceType: string }[] }>(r, 'q').list;
      const q = list.find((x) => x.resourceType === 'octets') ?? list[0];
      return q ? { used: q.used, limit: q.hardLimit } : null;
    } catch { return null; }
  }

  async identities(): Promise<Identity[]> {
    const r = await this.call([['Identity/get', { accountId: this.accountId }, 'i']]);
    return getResponse<{ list: Identity[] }>(r, 'i').list;
  }

  /** Query + get batched in one request via a result reference. */
  /** List a mailbox, newest first. With `text`, searches all mail instead. */
  async list(mailboxId: string, limit = 50, text?: string, position = 0): Promise<Email[]> {
    return (await this.page(mailboxId, limit, text, position)).emails;
  }

  /** One page of conversations plus the total, for infinite scroll. */
  async page(mailboxId: string, limit = 50, text?: string, position = 0): Promise<{ emails: Email[]; total: number }> {
    const filter: Record<string, Json> = text && text.trim() ? { text: text.trim() } : { inMailbox: mailboxId };
    const r = await this.call([
      [
        'Email/query',
        {
          accountId: this.accountId,
          filter,
          sort: [{ property: 'receivedAt', isAscending: false }],
          collapseThreads: true,
          calculateTotal: true,
          position,
          limit,
        },
        'q',
      ],
      [
        'Email/get',
        {
          accountId: this.accountId,
          '#ids': { resultOf: 'q', name: 'Email/query', path: '/ids' },
          properties: LIST_PROPS,
        },
        'g',
      ],
      [
        'Thread/get',
        { accountId: this.accountId, '#ids': { resultOf: 'g', name: 'Email/get', path: '/list/*/threadId' } },
        't',
      ],
    ]);
    const list = getResponse<{ list: Email[] }>(r, 'g').list;
    const threads = getResponse<{ list: { id: string; emailIds: string[] }[] }>(r, 't').list;
    const size = new Map(threads.map((t) => [t.id, t.emailIds.length]));
    const total = getResponse<{ total?: number }>(r, 'q').total ?? list.length;
    return { emails: list.map((e) => ({ ...e, threadSize: e.threadId ? size.get(e.threadId) ?? 1 : 1 })), total };
  }

  /** Every message in a conversation, oldest first, with bodies. */
  async thread(threadId: string): Promise<Email[]> {
    const r = await this.call([
      ['Thread/get', { accountId: this.accountId, ids: [threadId] }, 't'],
      [
        'Email/get',
        {
          accountId: this.accountId,
          '#ids': { resultOf: 't', name: 'Thread/get', path: '/list/*/emailIds' },
          properties: FULL_PROPS,
          fetchTextBodyValues: true,
          fetchHTMLBodyValues: true,
        },
        'g',
      ],
    ]);
    const list = getResponse<{ list: Email[] }>(r, 'g').list;
    return list.sort((a, b) => a.receivedAt.localeCompare(b.receivedAt));
  }

  /** People you correspond with, ranked by how often they appear in recent mail. */
  async contacts(limit = 300): Promise<{ name: string; email: string }[]> {
    const r = await this.call([
      ['Email/query', { accountId: this.accountId, sort: [{ property: 'receivedAt', isAscending: false }], limit }, 'q'],
      ['Email/get', { accountId: this.accountId, '#ids': { resultOf: 'q', name: 'Email/query', path: '/ids' }, properties: ['from', 'to', 'cc'] }, 'g'],
    ]);
    const me = this.session.username.toLowerCase();
    const score = new Map<string, { name: string; email: string; n: number }>();
    for (const e of getResponse<{ list: Email[] }>(r, 'g').list) {
      for (const a of [...(e.from ?? []), ...(e.to ?? []), ...(e.cc ?? [])]) {
        const key = a.email.toLowerCase();
        if (!key || key === me) continue;
        const cur = score.get(key);
        if (cur) { cur.n++; if (!cur.name && a.name) cur.name = a.name; }
        else score.set(key, { name: a.name ?? '', email: a.email, n: 1 });
      }
    }
    return [...score.values()].sort((x, y) => y.n - x.n).map(({ name, email }) => ({ name, email }));
  }

  async calendars(): Promise<CalendarInfo[]> {
    const r = await this.call([['Calendar/get', { accountId: this.accountId }, 'c']], [CORE, CALENDARS]);
    return getResponse<{ list: CalendarInfo[] }>(r, 'c').list;
  }

  /** Events overlapping [after, before) (UTC ISO strings). */
  async events(after: string, before: string): Promise<CalEvent[]> {
    const r = await this.call([
      ['CalendarEvent/query', { accountId: this.accountId, filter: { after, before } }, 'q'],
      ['CalendarEvent/get', { accountId: this.accountId, '#ids': { resultOf: 'q', name: 'CalendarEvent/query', path: '/ids' },
        properties: ['title', 'start', 'timeZone', 'duration', 'showWithoutTime', 'location', 'description', 'calendarIds'] }, 'g'],
    ], [CORE, CALENDARS]);
    return getResponse<{ list: CalEvent[] }>(r, 'g').list;
  }

  async saveEvent(ev: CalEventInput): Promise<string> {
    const { id, ...body } = ev;
    const args = id ? { update: { [id]: body } } : { create: { n: { '@type': 'Event', ...body } } };
    const r = await this.call([['CalendarEvent/set', JSON.parse(JSON.stringify({ accountId: this.accountId, ...args })) as Record<string, Json>, 's']], [CORE, CALENDARS]);
    const res = getResponse<{ created?: Record<string, { id: string }>; notCreated?: Record<string, { type: string; description?: string }>; notUpdated?: Record<string, { type: string; description?: string }> }>(r, 's');
    const bad = (res.notCreated && Object.values(res.notCreated)[0]) || (res.notUpdated && Object.values(res.notUpdated)[0]);
    if (bad) throw new JmapError(bad.description || bad.type);
    return id ?? res.created?.n?.id ?? '';
  }

  async deleteEvent(id: string): Promise<void> {
    const r = await this.call([['CalendarEvent/set', { accountId: this.accountId, destroy: [id] }, 'd']], [CORE, CALENDARS]);
    const res = getResponse<{ notDestroyed?: Record<string, { type: string; description?: string }> }>(r, 'd');
    const bad = res.notDestroyed && Object.values(res.notDestroyed)[0];
    if (bad) throw new JmapError(bad.description || bad.type);
  }

  /** Mark several messages seen at once. */
  async markSeenMany(ids: string[]): Promise<void> {
    if (!ids.length) return;
    const update = Object.fromEntries(ids.map((id) => [id, { 'keywords/$seen': true }]));
    const r = await this.call([['Email/set', { accountId: this.accountId, update }, 's']]);
    getResponse(r, 's');
  }

  /** Move several messages between mailboxes. */
  async moveMany(ids: string[], fromId: string, toId: string): Promise<void> {
    if (!ids.length) return;
    const update = Object.fromEntries(ids.map((id) => [id, { [`mailboxIds/${fromId}`]: null, [`mailboxIds/${toId}`]: true }]));
    const r = await this.call([['Email/set', { accountId: this.accountId, update }, 'm']]);
    const res = getResponse<{ notUpdated?: Record<string, { type: string; description?: string }> }>(r, 'm');
    const nu = res.notUpdated && Object.values(res.notUpdated)[0];
    if (nu) throw new JmapError(`${nu.type}${nu.description ? `: ${nu.description}` : ''}`);
  }

  async read(id: string): Promise<Email> {
    const r = await this.call([
      [
        'Email/get',
        {
          accountId: this.accountId,
          ids: [id],
          properties: FULL_PROPS,
          fetchTextBodyValues: true,
          fetchHTMLBodyValues: true,
        },
        'g',
      ],
    ]);
    const e = getResponse<{ list: Email[] }>(r, 'g').list[0];
    if (!e) throw new JmapError('Message not found.');
    return e;
  }

  async markSeen(id: string): Promise<void> {
    const r = await this.call([
      ['Email/set', { accountId: this.accountId, update: { [id]: { 'keywords/$seen': true } } }, 's'],
    ]);
    getResponse(r, 's');
  }

  /**
   * Subscribe to JMAP push (RFC 8620 §7.3). Calls `onChange` whenever server state changes.
   * Uses fetch streaming because EventSource cannot send an Authorization header.
   * Reconnects with backoff until `signal` aborts. Returns false if push is unavailable.
   */
  async subscribe(onChange: () => void, signal: AbortSignal): Promise<boolean> {
    const tpl = this.session.eventSourceUrl;
    if (!tpl) return false;
    const url = fillTemplate(tpl, { types: '*', closeafter: 'no', ping: '60' });
    let delay = 1000;
    while (!signal.aborted) {
      try {
        const res = await fetch(url, { headers: { ...authHeaders(this.creds), Accept: 'text/event-stream' }, signal });
        if (!res.ok || !res.body) throw new JmapError(`Push returned ${res.status}.`, res.status);
        delay = 1000;
        const reader = res.body.getReader();
        const dec = new TextDecoder();
        let buf = '';
        for (;;) {
          const { done, value } = await reader.read();
          if (done) break;
          buf += dec.decode(value, { stream: true });
          const { events, rest } = parseSse(buf);
          buf = rest;
          if (events.some((e) => e.event === 'state')) onChange();
        }
      } catch (e) {
        if (signal.aborted) break;
        if (e instanceof JmapError && (e.status === 401 || e.status === 403 || e.status === 404)) return false;
      }
      await new Promise((r) => setTimeout(r, delay));
      delay = Math.min(delay * 2, 30000);
    }
    return true;
  }

  /** Upload a file as a JMAP blob (RFC 8620 §6.1). */
  async upload(file: File): Promise<{ blobId: string; name: string; type: string; size: number }> {
    const url = fillTemplate(this.session.uploadUrl, { accountId: this.accountId });
    const type = file.type || 'application/octet-stream';
    const res = await requestQueue(() => fetch(url, { method: 'POST', headers: { ...authHeaders(this.creds), 'Content-Type': type }, body: file }));
    if (res.status === 413) throw new JmapError(`${file.name} is too large to attach.`, 413);
    if (!res.ok) throw new JmapError(`Upload of ${file.name} failed (${res.status}).`, res.status);
    const j = (await res.json()) as { blobId: string; type?: string; size?: number };
    return { blobId: j.blobId, name: file.name, type: j.type || type, size: j.size ?? file.size };
  }

  /** Set or clear a keyword such as $seen or $flagged. */
  async setKeyword(id: string, keyword: string, on: boolean): Promise<void> {
    const r = await this.call([
      ['Email/set', { accountId: this.accountId, update: { [id]: { [`keywords/${keyword}`]: on ? true : null } } }, 'k'],
    ]);
    getResponse(r, 'k');
  }

  /** Download a blob with credentials and return an object URL (caller revokes it). */
  async blobUrl(a: Attachment): Promise<string> {
    const url = fillTemplate(this.session.downloadUrl, {
      accountId: this.accountId, blobId: a.blobId, name: a.name ?? 'attachment', type: a.type ?? 'application/octet-stream',
    });
    const blob = await requestQueue(async () => {
      const res = await fetch(url, { headers: authHeaders(this.creds) });
      if (!res.ok) throw new JmapError(`Download failed (${res.status}).`, res.status);
      return res.blob();
    });
    return URL.createObjectURL(blob);
  }

  /** Move a message from one mailbox to another (archive, delete, restore). */
  async move(id: string, fromId: string, toId: string): Promise<void> {
    const r = await this.call([
      ['Email/set', { accountId: this.accountId, update: { [id]: { [`mailboxIds/${fromId}`]: null, [`mailboxIds/${toId}`]: true } } }, 'm'],
    ]);
    const res = getResponse<{ notUpdated?: Record<string, { type: string; description?: string }> }>(r, 'm');
    const nu = res.notUpdated && Object.values(res.notUpdated)[0];
    if (nu) throw new JmapError(`${nu.type}${nu.description ? `: ${nu.description}` : ''}`);
  }

  async send(p: Omit<SendParams, 'accountId'>): Promise<void> {
    const r = await this.call(buildSendCalls({ ...p, accountId: this.accountId }));
    for (const id of ['d', 's']) {
      const res = getResponse<{ notCreated?: Record<string, { type: string; description?: string }> }>(r, id);
      const nc = res.notCreated && Object.values(res.notCreated)[0];
      if (nc) throw new JmapError(`${nc.type}${nc.description ? `: ${nc.description}` : ''}`);
    }
  }

  // ---- v2 mail helpers (added for the workspace frame; the methods above are unchanged) ----

  /** Seconds a submission may be held (FUTURERELEASE), or 0 when the server can't schedule sends. */
  get maxDelayedSend(): number {
    const acc = this.session.accounts[this.accountId] as { accountCapabilities?: Record<string, { maxDelayedSend?: number; submissionExtensions?: Record<string, unknown> }> } | undefined;
    const sub = acc?.accountCapabilities?.[SUBMISSION];
    return sub?.submissionExtensions && 'FUTURERELEASE' in sub.submissionExtensions ? sub.maxDelayedSend ?? 0 : 0;
  }

  /** Any Email/query filter, newest first by default, threads collapsed, with thread sizes. */
  async query(filter: Json, opts: { limit?: number; position?: number; ascending?: boolean; collapse?: boolean; props?: string[] } = {}): Promise<{ emails: Email[]; total: number }> {
    const r = await this.call([
      ['Email/query', { accountId: this.accountId, filter, sort: [{ property: 'receivedAt', isAscending: Boolean(opts.ascending) }], collapseThreads: opts.collapse ?? true, calculateTotal: true, position: opts.position ?? 0, limit: opts.limit ?? 50 }, 'q'],
      ['Email/get', { accountId: this.accountId, '#ids': { resultOf: 'q', name: 'Email/query', path: '/ids' }, properties: opts.props ?? LIST_PROPS }, 'g'],
      ['Thread/get', { accountId: this.accountId, '#ids': { resultOf: 'g', name: 'Email/get', path: '/list/*/threadId' } }, 't'],
    ]);
    const list = getResponse<{ list: Email[] }>(r, 'g').list;
    const threads = getResponse<{ list: { id: string; emailIds: string[] }[] }>(r, 't').list;
    const size = new Map(threads.map((t) => [t.id, t.emailIds.length]));
    const total = getResponse<{ total?: number }>(r, 'q').total ?? list.length;
    return { emails: list.map((e) => ({ ...e, threadSize: e.threadId ? size.get(e.threadId) ?? 1 : 1 })), total };
  }

  /** Conversation counts for several filters at once (batched, 15 per request). */
  async counts(filters: Record<string, Json>): Promise<Record<string, number>> {
    const keys = Object.keys(filters);
    const out: Record<string, number> = {};
    for (let i = 0; i < keys.length; i += 15) {
      const chunk = keys.slice(i, i + 15);
      const r = await this.call(chunk.map((k, j) => ['Email/query', { accountId: this.accountId, filter: filters[k] ?? null, collapseThreads: true, calculateTotal: true, limit: 0 }, `c${j}`] as Invocation));
      chunk.forEach((k, j) => { try { out[k] = getResponse<{ total?: number }>(r, `c${j}`).total ?? 0; } catch { out[k] = 0; } });
    }
    return out;
  }

  /** Every email id in the given conversations. */
  async threadEmails(threadIds: string[]): Promise<Email[]> {
    if (!threadIds.length) return [];
    const r = await this.call([
      ['Thread/get', { accountId: this.accountId, ids: threadIds }, 't'],
      ['Email/get', { accountId: this.accountId, '#ids': { resultOf: 't', name: 'Thread/get', path: '/list/*/emailIds' }, properties: ['mailboxIds', 'keywords', 'threadId'] }, 'g'],
    ]);
    return getResponse<{ list: Email[] }>(r, 'g').list;
  }

  /** Ids of every conversation matching a filter (for "select all"). */
  async queryIds(filter: Json, limit = 5000): Promise<string[]> {
    const r = await this.call([['Email/query', { accountId: this.accountId, filter, collapseThreads: true, sort: [{ property: 'receivedAt', isAscending: false }], limit }, 'q']]);
    return getResponse<{ ids: string[] }>(r, 'q').ids;
  }

  /** Apply one Email/set patch per id (keywords/x, mailboxIds/y …). */
  async patchMany(patches: Record<string, Record<string, Json>>): Promise<void> {
    if (!Object.keys(patches).length) return;
    const r = await this.call([['Email/set', { accountId: this.accountId, update: patches }, 'p']]);
    const res = getResponse<{ notUpdated?: Record<string, { type: string; description?: string }> }>(r, 'p');
    const nu = res.notUpdated && Object.values(res.notUpdated)[0];
    if (nu) throw new JmapError(`${nu.type}${nu.description ? `: ${nu.description}` : ''}`);
  }

  /** Find the mailbox with a role, creating it when the account lacks one (some accounts have no Archive). */
  async ensureMailbox(role: string, name: string): Promise<string> {
    const found = roleId(await this.mailboxes(), role);
    if (found) return found;
    const r = await this.call([['Mailbox/set', { accountId: this.accountId, create: { n: { name, role, parentId: null } } }, 'm']]);
    const id = getResponse<{ created?: Record<string, { id: string }> }>(r, 'm').created?.n?.id;
    if (!id) throw new JmapError(`Couldn't create the ${name} folder.`);
    return id;
  }

  async createMailbox(name: string): Promise<string> {
    const r = await this.call([['Mailbox/set', { accountId: this.accountId, create: { n: { name, parentId: null } } }, 'm']]);
    const res = getResponse<{ created?: Record<string, { id: string }>; notCreated?: Record<string, { type: string; description?: string }> }>(r, 'm');
    const bad = res.notCreated && Object.values(res.notCreated)[0];
    if (bad) throw new JmapError(bad.description || bad.type);
    return res.created?.n?.id ?? '';
  }

  /**
   * Send with the v2 options: Bcc, a FUTURERELEASE hold (seconds), and keywords set on the sent copy
   * (e.g. $remind for "Remind me if no reply", $scheduled for held messages).
   */
  async sendEx(p: Omit<SendParams, 'accountId'> & { bcc?: EmailAddress[]; holdFor?: number; keywords?: Record<string, boolean> }): Promise<void> {
    const calls = buildSendCalls({ ...p, accountId: this.accountId });
    const draft = (calls[0]![1].create as Record<string, Record<string, Json>>).draft!;
    if (p.bcc?.length) draft.bcc = p.bcc as unknown as Json;
    const sub = calls[1]![1] as Record<string, Json>;
    if (p.holdFor && p.holdFor > 0) {
      const rcpt = [...p.to, ...(p.cc ?? []), ...(p.bcc ?? [])].map((a) => ({ email: a.email }));
      (sub.create as Record<string, Record<string, Json>>).sub!.envelope = { mailFrom: { email: p.from.email, parameters: { HOLDFOR: String(Math.round(p.holdFor)) } }, rcptTo: rcpt };
    }
    const upd = (sub.onSuccessUpdateEmail as Record<string, Record<string, Json>>)['#sub']!;
    for (const [k, v] of Object.entries(p.keywords ?? {})) upd[`keywords/${k}`] = v;
    const r = await this.call(calls);
    for (const id of ['d', 's']) {
      const res = getResponse<{ notCreated?: Record<string, { type: string; description?: string }> }>(r, id);
      const nc = res.notCreated && Object.values(res.notCreated)[0];
      if (nc) throw new JmapError(`${nc.type}${nc.description ? `: ${nc.description}` : ''}`);
    }
  }

  /** Held (scheduled) submissions that haven't gone out yet. */
  async scheduled(): Promise<{ id: string; emailId: string; sendAt: string }[]> {
    const r = await this.call([
      ['EmailSubmission/query', { accountId: this.accountId, filter: { undoStatus: 'pending' } }, 'q'],
      ['EmailSubmission/get', { accountId: this.accountId, '#ids': { resultOf: 'q', name: 'EmailSubmission/query', path: '/ids' }, properties: ['emailId', 'sendAt', 'undoStatus'] }, 'g'],
    ]);
    return getResponse<{ list: { id: string; emailId: string; sendAt: string; undoStatus: string }[] }>(r, 'g').list.filter((s) => s.undoStatus === 'pending' && new Date(s.sendAt).getTime() > Date.now());
  }

  async cancelScheduled(submissionId: string): Promise<void> {
    const r = await this.call([['EmailSubmission/set', { accountId: this.accountId, update: { [submissionId]: { undoStatus: 'canceled' } } }, 'c']]);
    const res = getResponse<{ notUpdated?: Record<string, { type: string; description?: string }> }>(r, 'c');
    const nu = res.notUpdated && Object.values(res.notUpdated)[0];
    if (nu) throw new JmapError(nu.description || nu.type);
  }

  /** Emails by id with any property set (used for scheduled mail and the person panel). */
  async getEmails(ids: string[], props: string[] = LIST_PROPS): Promise<Email[]> {
    if (!ids.length) return [];
    const r = await this.call([['Email/get', { accountId: this.accountId, ids, properties: props }, 'g']]);
    return getResponse<{ list: Email[] }>(r, 'g').list;
  }

  /**
   * Everything the person panel needs about one correspondent, in a single request:
   * latest 4 conversations (from/to/cc them, newest first) with the total, the first message
   * ever exchanged, the latest message they sent (for their Date-header offset), and recent attachments.
   */
  async personMail(email: string): Promise<{ recent: Email[]; total: number; first?: string; last?: string; lastFrom?: Email; files: Email[] }> {
    const who: Json = { operator: 'OR', conditions: [{ from: email }, { to: email }, { cc: email }] };
    const a = this.accountId;
    const desc = [{ property: 'receivedAt', isAscending: false }];
    const r = await this.call([
      ['Email/query', { accountId: a, filter: who, sort: desc, collapseThreads: true, calculateTotal: true, limit: 4 }, 'rq'],
      ['Email/get', { accountId: a, '#ids': { resultOf: 'rq', name: 'Email/query', path: '/ids' }, properties: LIST_PROPS }, 'rg'],
      ['Email/query', { accountId: a, filter: who, sort: [{ property: 'receivedAt', isAscending: true }], limit: 1 }, 'fq'],
      ['Email/get', { accountId: a, '#ids': { resultOf: 'fq', name: 'Email/query', path: '/ids' }, properties: ['receivedAt'] }, 'fg'],
      ['Email/query', { accountId: a, filter: { from: email }, sort: desc, limit: 1 }, 'sq'],
      ['Email/get', { accountId: a, '#ids': { resultOf: 'sq', name: 'Email/query', path: '/ids' }, properties: ['sentAt', 'receivedAt'] }, 'sg'],
      ['Email/query', { accountId: a, filter: { operator: 'AND', conditions: [who, { hasAttachment: true }] }, sort: desc, limit: 6 }, 'aq'],
      ['Email/get', { accountId: a, '#ids': { resultOf: 'aq', name: 'Email/query', path: '/ids' }, properties: ['from', 'receivedAt', 'attachments', 'subject', 'threadId'] }, 'ag'],
    ]);
    const recent = getResponse<{ list: Email[] }>(r, 'rg').list.sort((x, y) => y.receivedAt.localeCompare(x.receivedAt));
    return {
      recent,
      total: getResponse<{ total?: number }>(r, 'rq').total ?? recent.length,
      first: getResponse<{ list: Email[] }>(r, 'fg').list[0]?.receivedAt,
      last: recent[0]?.receivedAt,
      lastFrom: getResponse<{ list: Email[] }>(r, 'sg').list[0],
      files: getResponse<{ list: Email[] }>(r, 'ag').list,
    };
  }

  /** Events in a window with participants, for "upcoming meetings with this person". */
  async eventsWithPeople(after: string, before: string): Promise<(CalEvent & { participants?: Record<string, { email?: string; name?: string; sendTo?: Record<string, string> }> })[]> {
    const r = await this.call([
      ['CalendarEvent/query', { accountId: this.accountId, filter: { after, before } }, 'q'],
      ['CalendarEvent/get', { accountId: this.accountId, '#ids': { resultOf: 'q', name: 'CalendarEvent/query', path: '/ids' },
        properties: ['title', 'start', 'timeZone', 'duration', 'showWithoutTime', 'location', 'description', 'calendarIds', 'participants'] }, 'g'],
    ], [CORE, CALENDARS]);
    return getResponse<{ list: (CalEvent & { participants?: Record<string, { email?: string; name?: string; sendTo?: Record<string, string> }> })[] }>(r, 'g').list;
  }
}

export function roleId(boxes: Mailbox[], role: string): string | undefined {
  return boxes.find((b) => b.role === role)?.id;
}
