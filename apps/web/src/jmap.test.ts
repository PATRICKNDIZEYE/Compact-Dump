import { describe, expect, it } from 'vitest';
import { authHeaders, basicAuth, buildRequest, buildSendCalls, fillTemplate, getResponse, parseAddresses, parseSse, rewriteOrigin, rewriteSession } from './jmap';

describe('rewriteOrigin', () => {
  it('replaces host and keeps path, query and URI templates', () => {
    expect(rewriteOrigin('http://stalwart.local:8080/jmap/download/{accountId}/{blobId}/{name}?accept={type}', 'http://localhost:5173'))
      .toBe('http://localhost:5173/jmap/download/{accountId}/{blobId}/{name}?accept={type}');
  });
  it('leaves non-URLs alone', () => {
    expect(rewriteOrigin('amara@fllare.test', 'http://x')).toBe('amara@fllare.test');
  });
});

describe('rewriteSession', () => {
  it('rewrites nested absolute URLs only', () => {
    const s = rewriteSession(
      { apiUrl: 'https://mail.example.com/jmap/', nested: { u: ['http://a:1/x'] }, n: 3, name: 'x' },
      'http://localhost:5173',
    );
    expect(s).toEqual({ apiUrl: 'http://localhost:5173/jmap/', nested: { u: ['http://localhost:5173/x'] }, n: 3, name: 'x' });
  });
});

describe('request building', () => {
  it('wraps calls with using', () => {
    const r = buildRequest([['Mailbox/get', { accountId: 'a' }, 'm']]);
    expect(r.using).toContain('urn:ietf:params:jmap:mail');
    expect(r.methodCalls[0]?.[2]).toBe('m');
  });
  it('builds draft + submission in one batch moving to Sent', () => {
    const calls = buildSendCalls({
      accountId: 'a', identityId: 'i', from: { email: 'amara@fllare.test' },
      to: parseAddresses('kwame@fllare.test, x@y.z'), subject: 'Hi', body: 'Yo', draftsId: 'D', sentId: 'S',
    });
    expect(calls.map((c) => c[0])).toEqual(['Email/set', 'EmailSubmission/set']);
    const sub = calls[1]?.[1] as unknown as { create: { sub: { emailId: string } }; onSuccessUpdateEmail: Record<string, unknown> };
    expect(sub.create.sub.emailId).toBe('#draft');
    expect(sub.onSuccessUpdateEmail['#sub']).toEqual({ 'mailboxIds/D': null, 'mailboxIds/S': true, 'keywords/$draft': null });
    const draft = (calls[0]?.[1] as unknown as { create: { draft: { mailboxIds: unknown; to: unknown[] } } }).create.draft;
    expect(draft.mailboxIds).toEqual({ D: true });
    expect(draft.to).toHaveLength(2);
  });
});

describe('helpers', () => {
  it('encodes basic auth as utf-8', () => {
    expect(basicAuth({ email: 'a@b', password: 'pä' })).toBe('Basic ' + btoa('a@b:p\xc3\xa4'));
  });
  it('throws on error responses', () => {
    expect(() => getResponse({ methodResponses: [['error', { type: 'serverFail' }, 'x']] }, 'x')).toThrow(/serverFail/);
  });
});

describe('parseSse', () => {
  it('parses complete events and keeps the remainder', () => {
    const r = parseSse('event: state\ndata: {"a":1}\n\n: ping\n\nevent: state\nda');
    expect(r.events).toEqual([{ event: 'state', data: '{"a":1}' }]);
    expect(r.rest).toBe('event: state\nda');
  });
  it('handles CRLF and multi-line data', () => {
    const r = parseSse('data: a\r\ndata: b\r\n\r\n');
    expect(r.events).toEqual([{ event: 'message', data: 'a\nb' }]);
  });
});
describe('fillTemplate', () => {
  it('fills and encodes variables', () => {
    expect(fillTemplate('/d/{accountId}/{blobId}/{name}?type={type}', { accountId: 'a', blobId: 'b', name: 'my file.pdf', type: 'application/pdf' }))
      .toBe('/d/a/b/my%20file.pdf?type=application%2Fpdf');
  });
});

describe('authHeaders', () => {
  it('uses the cookie session with a CSRF marker by default', () => {
    expect(authHeaders()).toEqual({ 'x-fllare-request': '1' });
  });
  it('uses Basic auth only when credentials are passed explicitly', () => {
    expect(authHeaders({ email: 'a@b.c', password: 'p' }).Authorization).toMatch(/^Basic /);
  });
});

import { matchContacts } from './RecipientInput';
describe('matchContacts', () => {
  const cs = [{ name: 'Grace Uwase', email: 'grace@rdb.example' }, { name: 'Jean Bosco', email: 'bosco@kcb.example' }, { name: '', email: 'thabo@jhb.example' }];
  it('matches by first name, last name or email word', () => {
    expect(matchContacts(cs, 'gr', []).map((c) => c.email)).toEqual(['grace@rdb.example']);
    expect(matchContacts(cs, 'uwa', []).map((c) => c.email)).toEqual(['grace@rdb.example']);
    expect(matchContacts(cs, 'jhb', []).map((c) => c.email)).toEqual(['thabo@jhb.example']);
  });
  it('excludes already chosen recipients and empty queries', () => {
    expect(matchContacts(cs, 'grace', ['GRACE@rdb.example'])).toEqual([]);
    expect(matchContacts(cs, '  ', [])).toEqual([]);
  });
});

import { createQueue } from './jmap';
describe('request queue', () => {
  it('never runs more than the limit at once and keeps first-in-first-out order', async () => {
    const q = createQueue(4);
    let now = 0, peak = 0; const order: number[] = [];
    const job = (i: number) => q(async () => { now++; peak = Math.max(peak, now); order.push(i); await new Promise((r) => setTimeout(r, 5)); now--; return i; });
    const out = await Promise.all(Array.from({ length: 40 }, (_, i) => job(i)));
    expect(peak).toBe(4);
    expect(out).toEqual(Array.from({ length: 40 }, (_, i) => i));
    expect(order).toEqual(Array.from({ length: 40 }, (_, i) => i));
    expect(q.stats.queued).toBe(36);
  });
  it('frees the slot when a job throws', async () => {
    const q = createQueue(1);
    await expect(q(async () => { throw new Error('boom'); })).rejects.toThrow('boom');
    await expect(q(async () => 7)).resolves.toBe(7);
  });
});
