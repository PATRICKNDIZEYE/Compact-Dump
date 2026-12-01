import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiError, buildUrl, onUnauthorized, request, setCsrfToken } from './client';
import { api } from './endpoints';

const json = (status: number, body: unknown, headers: Record<string, string> = {}) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json', ...headers } });
let fetchMock: ReturnType<typeof vi.fn>;
beforeEach(() => { fetchMock = vi.fn(); vi.stubGlobal('fetch', fetchMock); setCsrfToken(null); });
afterEach(() => vi.unstubAllGlobals());

describe('buildUrl', () => {
  it('skips empty values and joins arrays', () => {
    expect(buildUrl('/signups', { q: '', status: ['abandoned', 'blocked'], page: 2, step: undefined }, '/op')).toBe('/op/signups?status=abandoned%2Cblocked&page=2');
  });
  it('has no query string when there is nothing to send', () => { expect(buildUrl('/overview', {}, '/op')).toBe('/op/overview'); });
});

describe('request', () => {
  it('sends cookies, JSON accept and parses the body', async () => {
    fetchMock.mockResolvedValue(json(200, { ok: 1 }));
    expect(await request('/overview')).toEqual({ ok: 1 });
    const [, init] = fetchMock.mock.calls[0]!;
    expect(init.credentials).toBe('include'); expect(init.headers.Accept).toBe('application/json'); expect(init.headers['X-CSRF-Token']).toBeUndefined();
  });
  it('adds the CSRF header to writes only', async () => {
    setCsrfToken('tok');
    fetchMock.mockResolvedValue(new Response(null, { status: 204 }));
    await request('/x'); await request('/x', { method: 'POST', body: { a: 1 } });
    expect(fetchMock.mock.calls[0]![1].headers['X-CSRF-Token']).toBeUndefined();
    expect(fetchMock.mock.calls[1]![1].headers['X-CSRF-Token']).toBe('tok');
    expect(fetchMock.mock.calls[1]![1].body).toBe('{"a":1}');
  });
  it('returns undefined for 204', async () => { fetchMock.mockResolvedValue(new Response(null, { status: 204 })); expect(await request('/x', { method: 'POST' })).toBeUndefined(); });
  it('maps error bodies to ApiError with code, fields and request id', async () => {
    fetchMock.mockResolvedValue(json(422, { error: { code: 'validation', message: 'Bad input', fields: { value: 'Required' } } }, { 'X-Request-Id': 'req_1' }));
    const e = await request('/x').catch((x) => x) as ApiError;
    expect(e).toBeInstanceOf(ApiError);
    expect(e).toMatchObject({ status: 422, code: 'validation', message: 'Bad input', requestId: 'req_1', fields: { value: 'Required' } });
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
  it('announces an expired session on 401, but not for wrong credentials at sign-in', async () => {
    const seen = vi.fn(); const off = onUnauthorized(seen);
    fetchMock.mockResolvedValue(json(401, { error: { code: 'unauthenticated', message: 'expired' } }));
    await request('/overview').catch(() => {});
    expect(seen).toHaveBeenCalledTimes(1);
    await request('/auth/login', { method: 'POST' }).catch(() => {});
    await request('/auth/totp', { method: 'POST' }).catch(() => {});
    expect(seen).toHaveBeenCalledTimes(1);
    off();
  });
});

describe('endpoints', () => {
  it('encodes ids and sends the documented bodies', async () => {
    fetchMock.mockResolvedValue(new Response(null, { status: 204 }));
    await api.workspaces.suspend('ws/1', 'spam');
    expect(fetchMock.mock.calls[0]![0]).toBe('/operator-api/workspaces/ws%2F1/suspend');
    expect(JSON.parse(fetchMock.mock.calls[0]![1].body)).toEqual({ reason: 'spam' });
    await api.workspaces.extendDomainClaim('w', 'a.example', 7);
    expect(fetchMock.mock.calls[1]![0]).toBe('/operator-api/workspaces/w/domains/a.example/extend-claim');
    await api.workspaces.softDelete('w', 'Name');
    expect(JSON.parse(fetchMock.mock.calls[2]![1].body)).toEqual({ confirm_name: 'Name' });
  });
  it('passes list filters as query parameters', async () => {
    fetchMock.mockResolvedValue(json(200, { items: [], total: 0, page: 1, page_size: 25 }));
    await api.signups.list({ q: 'northwind', status: ['abandoned'], page: 3 });
    expect(fetchMock.mock.calls[0]![0]).toBe('/operator-api/signups?q=northwind&status=abandoned&page=3');
  });
});
