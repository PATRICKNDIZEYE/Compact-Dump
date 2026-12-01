import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiError, buildUrl, onApiActivity, onUnauthorized, request } from './client';
import { api, encodeHeader } from './endpoints';

const json = (status: number, body: unknown, headers: Record<string, string> = {}) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json', ...headers } });
let fetchMock: ReturnType<typeof vi.fn>;
beforeEach(() => { fetchMock = vi.fn(); vi.stubGlobal('fetch', fetchMock); });
afterEach(() => vi.unstubAllGlobals());

describe('buildUrl', () => {
  it('skips empty values and false flags', () => {
    expect(buildUrl('/signups', { q: '', status: 'abandoned', limit: 25, offset: 0, from: undefined, includeRequests: false }, '/op')).toBe('/op/signups?status=abandoned&limit=25&offset=0');
  });
  it('has no query string when there is nothing to send', () => { expect(buildUrl('/overview', {}, '/op')).toBe('/op/overview'); });
});

describe('request', () => {
  it('sends the session cookie, asks for JSON and parses the body', async () => {
    fetchMock.mockResolvedValue(json(200, { ok: 1 }));
    expect(await request('/op/v1/overview')).toEqual({ ok: 1 });
    const [, init] = fetchMock.mock.calls[0]!;
    expect(init.credentials).toBe('include'); expect(init.headers.Accept).toBe('application/json'); expect(init.headers['x-fllare-op']).toBeUndefined();
  });
  it('adds x-fllare-op: 1 to every write and to no read', async () => {
    fetchMock.mockResolvedValue(new Response(null, { status: 204 }));
    await request('/x'); await request('/x', { method: 'POST', body: { a: 1 } }); await request('/x', { method: 'PUT', body: {} }); await request('/x', { method: 'DELETE' });
    const h = (i: number) => fetchMock.mock.calls[i]![1].headers['x-fllare-op'];
    expect([h(0), h(1), h(2), h(3)]).toEqual([undefined, '1', '1', '1']);
    expect(fetchMock.mock.calls[1]![1].body).toBe('{"a":1}');
  });
  it('returns undefined for 204', async () => { fetchMock.mockResolvedValue(new Response(null, { status: 204 })); expect(await request('/x', { method: 'POST' })).toBeUndefined(); });
  it('maps the gateway error envelope to ApiError, with Retry-After for lockouts', async () => {
    fetchMock.mockResolvedValue(json(429, { error: { code: 'locked_out', message: 'Too many attempts' } }, { 'Retry-After': '900', 'X-Request-Id': 'req_1' }));
    const e = await request('/x').catch((x) => x) as ApiError;
    expect(e).toBeInstanceOf(ApiError);
    expect(e).toMatchObject({ status: 429, code: 'locked_out', message: 'Too many attempts', requestId: 'req_1', retryAfter: 900 });
  });
  it('copes with non-JSON error bodies', async () => {
    fetchMock.mockResolvedValue(new Response('<html>bad gateway</html>', { status: 502 }));
    const e = await request('/x').catch((x) => x) as ApiError;
    expect(e.status).toBe(502); expect(e.message).toContain('502');
  });
  it('reports network failures in plain words', async () => {
    fetchMock.mockRejectedValue(new TypeError('Failed to fetch'));
    const e = await request('/x').catch((x) => x) as ApiError;
    expect(e.isNetwork).toBe(true); expect(e.message).toMatch(/VPN/);
  });
  it('announces an ended session on 401, but not for a wrong password at sign-in', async () => {
    const seen = vi.fn(); const off = onUnauthorized(seen);
    fetchMock.mockResolvedValue(json(401, { error: { code: 'session_expired', message: 'ended' } }));
    await request('/op/v1/overview').catch(() => {});
    expect(seen).toHaveBeenCalledTimes(1);
    await request('/op/v1/auth/login', { method: 'POST' }).catch(() => {});
    expect(seen).toHaveBeenCalledTimes(1);
    off();
  });
  it('reports activity after authenticated successes only (each one restarts the gateway idle clock)', async () => {
    const seen = vi.fn(); const off = onApiActivity(seen);
    fetchMock.mockImplementation(async () => json(200, {}));
    await request('/op/v1/overview'); expect(seen).toHaveBeenCalledTimes(1);
    await request('/op/v1/auth/login', { method: 'POST' }); expect(seen).toHaveBeenCalledTimes(1);
    off();
  });
});

describe('endpoints', () => {
  it('encodes ids and sends the documented bodies', async () => {
    fetchMock.mockResolvedValue(new Response(null, { status: 204 }));
    await api.workspaces.suspend('ws/1', 'spam');
    expect(fetchMock.mock.calls[0]![0]).toBe('/operator-api/op/v1/workspaces/ws%2F1/suspend');
    expect(JSON.parse(fetchMock.mock.calls[0]![1].body)).toEqual({ reason: 'spam' });
    await api.workspaces.extendClaim('w', 7);
    expect(fetchMock.mock.calls[1]![0]).toBe('/operator-api/op/v1/workspaces/w/extend-claim');
    expect(JSON.parse(fetchMock.mock.calls[1]![1].body)).toEqual({ days: 7 });
    await api.workspaces.resetOwnerAccess('w', true);
    expect(JSON.parse(fetchMock.mock.calls[2]![1].body)).toEqual({ resetTwoFactor: true });
    await api.signups.block('s', 'domain', 'abuse');
    expect(JSON.parse(fetchMock.mock.calls[3]![1].body)).toEqual({ kind: 'domain', note: 'abuse' });
  });
  it('soft-delete is a DELETE carrying the exact name in x-fllare-confirm', async () => {
    fetchMock.mockResolvedValue(json(202, { approval: {} }));
    await api.workspaces.softDelete('w1', 'Northwind Logistics', 'Customer asked');
    const [url, init] = fetchMock.mock.calls[0]!;
    expect(url).toBe('/operator-api/op/v1/workspaces/w1'); expect(init.method).toBe('DELETE');
    expect(JSON.parse(init.body)).toEqual({ reason: 'Customer asked' }); expect(init.headers['x-fllare-confirm']).toBe('Northwind Logistics'); expect(init.headers['x-fllare-op']).toBe('1');
  });
  it('sends non-ASCII workspace names as UTF-8 bytes in a Latin-1 safe header', () => {
    expect(encodeHeader('Halden & Co')).toBe('Halden & Co');
    expect(encodeHeader('Café Ünal')).toBe(unescape(encodeURIComponent('Café Ünal')));
  });
  it('blocklist removal puts kind and value in the path', async () => {
    fetchMock.mockResolvedValue(new Response(null, { status: 204 }));
    await api.settings.removeBlock('email', 'a+b@x.example');
    expect(fetchMock.mock.calls[0]![0]).toBe('/operator-api/op/v1/blocklist/email/a%2Bb%40x.example');
  });
  it('passes list filters as query parameters and signs in with all three fields', async () => {
    fetchMock.mockResolvedValue(json(200, { total: 0, limit: 25, offset: 0, counts: {}, signups: [] }));
    await api.signups.list({ q: 'northwind', status: 'abandoned', limit: 25, offset: 50 });
    expect(fetchMock.mock.calls[0]![0]).toBe('/operator-api/op/v1/signups?q=northwind&status=abandoned&limit=25&offset=50');
    fetchMock.mockResolvedValue(json(200, { email: 'a@b', idleTimeout: 1800, expiresIn: 43200 }));
    await api.auth.login('a@b', 'pw', '123456');
    expect(JSON.parse(fetchMock.mock.calls[1]![1].body)).toEqual({ email: 'a@b', password: 'pw', code: '123456' });
  });
});
