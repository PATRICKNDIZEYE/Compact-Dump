// The Operator API from the e2e suites. amara@ (an operator in dev) has no two-step sign-in by default, and
// operators need it: `operatorSession()` turns it on through the customer API, signs in to the Operator API with a
// TOTP code, and `done()` turns it off again so the other suites find amara as they expect.
// Where the Operator API listens: FLLARE_OPERATOR_URL, else the address the gateway logged at start-up.
import { readFileSync } from 'node:fs';
import { BASE, PW } from './ops_lib.mjs';
import { totp } from './totp.mjs';

const LOG = process.env.GATEWAY_LOG || '/tmp/fllare_qa/gateway.log';

export function operatorUrl(log = LOG) {
  if (process.env.FLLARE_OPERATOR_URL) return process.env.FLLARE_OPERATOR_URL.replace(/\/$/, '');
  const line = readFileSync(log, 'utf8').split('\n').filter((l) => l.includes('operator API listening')).at(-1);
  const m = line?.match(/bind=([0-9.:a-z\[\]]+)/);
  if (!m) throw new Error(`the gateway did not log "operator API listening" in ${log}; is the Operator API up (FLLARE_OPERATOR_BIND)?`);
  return `http://${m[1]}`;
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
/** A code for the next 30-second step (a code from the step just used is refused as a replay). */
async function freshCode(secret) {
  const left = 30000 - (Date.now() % 30000);
  await sleep(left + 300);
  return totp(secret);
}

async function apiLogin(base, email) {
  const r = await fetch(`${base}/api/v1/auth/login`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email, password: PW }) });
  const c = r.headers.get('set-cookie');
  if (!r.ok || !c) throw new Error(`customer sign-in for ${email} at ${base}: ${r.status} (two-step sign-in already on?)`);
  return c.split(';')[0];
}

export async function operatorSession({ email = 'amara@fllare.test', base = BASE, opBase } = {}) {
  opBase ??= operatorUrl();
  const api = async (cookie, method, path, body) => {
    const r = await fetch(`${base}${path}`, { method, headers: { cookie, 'x-fllare-request': '1', ...(body !== undefined ? { 'content-type': 'application/json' } : {}) }, body: body !== undefined ? JSON.stringify(body) : undefined });
    const text = await r.text();
    let json = null; try { json = text ? JSON.parse(text) : null; } catch { /* not JSON */ }
    return { status: r.status, json };
  };
  const customer = await apiLogin(base, email);
  const setup = await api(customer, 'POST', '/api/v1/account/2fa/setup');
  if (setup.status !== 200) throw new Error(`2FA setup for ${email}: ${setup.status} ${JSON.stringify(setup.json)}`);
  const secret = setup.json.secret;
  const en = await api(customer, 'POST', '/api/v1/account/2fa/enable', { code: totp(secret) });
  if (en.status !== 200) throw new Error(`2FA enable for ${email}: ${en.status} ${JSON.stringify(en.json)}`);
  let cookie = null;
  const call = async (method, path, body, headers = {}) => {
    const r = await fetch(`${opBase}${path}`, {
      method,
      headers: { ...(cookie ? { cookie } : {}), 'x-fllare-op': '1', ...(body !== undefined ? { 'content-type': 'application/json' } : {}), ...headers },
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
    const set = r.headers.get('set-cookie');
    if (set && set.startsWith('__Host-fllare_op=')) cookie = set.split(';')[0];
    const text = await r.text();
    let json = null; try { json = text ? JSON.parse(text) : null; } catch { json = text; }
    return { status: r.status, json, headers: r.headers };
  };
  const login = await call('POST', '/op/v1/auth/login', { email, password: PW, code: await freshCode(secret) });
  if (login.status !== 200) throw new Error(`operator sign-in: ${login.status} ${JSON.stringify(login.json)}`);
  const done = async () => {
    try { await call('POST', '/op/v1/auth/logout'); } catch { /* the gateway may be gone */ }
    const off = await api(customer, 'POST', '/api/v1/account/2fa/disable', { password: PW, code: await freshCode(secret) });
    if (off.status !== 204 && off.status !== 200) throw new Error(`could not turn two-step sign-in off for ${email}: ${off.status} ${JSON.stringify(off.json)}`);
  };
  return { call, done, opBase, base };
}
