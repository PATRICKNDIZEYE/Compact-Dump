// A tiny OpenID Connect provider for tests and screenshots (never for real sign-ins).
// Serves discovery + JWKS for three issuers, an authorization page with a "Sign in" button,
// and a token endpoint that checks the client secret and PKCE (S256), then returns an ID token
// signed RS256 with a key generated at start-up (node:crypto).
//
//   company   issuer = <base>                       (a generic "Mock company" connector)
//   Google    issuer = <base>/google                (adds email_verified, hd = the email's domain)
//   Microsoft authority = <base>/ms/organizations/v2.0, issuer = <base>/ms/{tenantid}/v2.0
//             (adds tid = MOCK_TENANT, oid)
//
// Run standalone: `node apps/web/qa/mock_idp.mjs [port]` prints the base URL.
import { createHash, createSign, generateKeyPairSync, randomBytes } from 'node:crypto';
import { createServer } from 'node:http';

export const MOCK_TENANT = '7a1c5e2b-3f4d-4b6a-9c8e-1d2f3a4b5c6d';
const b64u = (b) => Buffer.from(b).toString('base64url');

export async function startMockIdp({ port = 0, clientSecrets = {} } = {}) {
  const { privateKey, publicKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
  const jwk = { ...publicKey.export({ format: 'jwk' }), kid: 'mock-1', use: 'sig', alg: 'RS256' };
  const codes = new Map();
  const seen = { authorize: 0, token: 0, lastAuthorize: null };
  let base = '';

  const sign = (claims) => {
    const head = b64u(JSON.stringify({ alg: 'RS256', kid: 'mock-1', typ: 'JWT' }));
    const body = b64u(JSON.stringify(claims));
    const s = createSign('RSA-SHA256'); s.update(`${head}.${body}`);
    return `${head}.${body}.${b64u(s.sign(privateKey))}`;
  };
  const stable = (s) => createHash('sha256').update(s).digest('hex').slice(0, 24);
  const kindOf = (path) => (path.startsWith('/google') ? 'google' : path.startsWith('/ms') ? 'microsoft' : 'company');
  const issuerOf = (kind, tid) => (kind === 'google' ? `${base}/google` : kind === 'microsoft' ? `${base}/ms/${tid}/v2.0` : base);
  const prefixOf = (kind) => (kind === 'google' ? '/google' : kind === 'microsoft' ? '/ms/organizations/v2.0' : '');
  const discovery = (kind) => ({
    issuer: kind === 'microsoft' ? `${base}/ms/{tenantid}/v2.0` : issuerOf(kind),
    authorization_endpoint: `${base}${prefixOf(kind)}/authorize`,
    token_endpoint: `${base}${prefixOf(kind)}/token`,
    jwks_uri: `${base}/jwks`,
    response_types_supported: ['code'], subject_types_supported: ['public'], id_token_signing_alg_values_supported: ['RS256'],
    scopes_supported: ['openid', 'email', 'profile'], token_endpoint_auth_methods_supported: ['client_secret_basic', 'client_secret_post'],
    code_challenge_methods_supported: ['S256'],
  });
  const json = (res, status, v) => { res.writeHead(status, { 'content-type': 'application/json', 'cache-control': 'no-store' }); res.end(JSON.stringify(v)); };
  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const readBody = (req) => new Promise((ok) => { let d = ''; req.on('data', (c) => { d += c; }); req.on('end', () => ok(d)); });

  const server = createServer(async (req, res) => {
    const url = new URL(req.url, base);
    const path = url.pathname;
    const kind = kindOf(path);
    if (path.endsWith('/.well-known/openid-configuration')) return json(res, 200, discovery(kind));
    if (path === '/jwks') return json(res, 200, { keys: [jwk] });
    if (path.endsWith('/authorize') && req.method === 'GET') {
      seen.authorize++; seen.lastAuthorize = Object.fromEntries(url.searchParams);
      const p = url.searchParams;
      const title = kind === 'google' ? 'Mock Google' : kind === 'microsoft' ? 'Mock Microsoft' : 'Mock company';
      res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
      return res.end(`<!doctype html><html lang="en"><head><meta charset="utf-8"><title>${title} sign-in</title>
<style>body{font:15px system-ui,sans-serif;background:#f6f5f2;color:#1c1b19;display:grid;place-items:center;min-height:100vh;margin:0}
form{background:#fff;border:1px solid #dedbd6;border-radius:8px;padding:28px;width:340px;display:grid;gap:12px}
input,button{font:inherit;padding:9px 10px;border-radius:6px;border:1px solid #c9c5bf}button{background:#1c1b19;color:#fff;border-color:#1c1b19;cursor:pointer}
small{color:#65605a}</style></head><body>
<form method="post" action="${prefixOf(kind)}/approve">
<h1 style="margin:0;font-size:18px">${title}</h1><small>Test identity provider. Never used for real accounts.</small>
<label>Email <input name="email" value="${esc(p.get('login_hint') || '')}" style="width:100%;box-sizing:border-box"></label>
${['redirect_uri', 'state', 'nonce', 'code_challenge', 'client_id'].map((k) => `<input type="hidden" name="${k}" value="${esc(p.get(k) || '')}">`).join('')}
<button type="submit" id="mock-approve">Sign in</button><button type="submit" name="deny" value="1" formnovalidate style="background:#fff;color:#1c1b19">Cancel</button>
</form></body></html>`);
    }
    if (path.endsWith('/approve') && req.method === 'POST') {
      const f = new URLSearchParams(await readBody(req));
      const target = new URL(f.get('redirect_uri'));
      target.searchParams.set('state', f.get('state'));
      if (f.get('deny')) target.searchParams.set('error', 'access_denied');
      else {
        const email = (f.get('email') || '').trim().toLowerCase();
        const code = randomBytes(24).toString('base64url');
        codes.set(code, { kind, email, nonce: f.get('nonce'), challenge: f.get('code_challenge'), clientId: f.get('client_id'), redirect: f.get('redirect_uri') });
        target.searchParams.set('code', code);
      }
      res.writeHead(303, { location: target.toString() });
      return res.end();
    }
    if (path.endsWith('/token') && req.method === 'POST') {
      seen.token++;
      const f = new URLSearchParams(await readBody(req));
      let clientId = f.get('client_id'), secret = f.get('client_secret');
      const auth = req.headers.authorization || '';
      if (auth.startsWith('Basic ')) {
        const [u, p] = Buffer.from(auth.slice(6), 'base64').toString().split(':');
        clientId = decodeURIComponent(u); secret = decodeURIComponent(p);
      }
      const c = codes.get(f.get('code') || '');
      codes.delete(f.get('code') || '');
      const pkce = c && createHash('sha256').update(f.get('code_verifier') || '').digest('base64url') === c.challenge;
      const want = clientSecrets[clientId] ?? `${clientId}-secret`;
      if (!c || !pkce || c.clientId !== clientId || secret !== want || f.get('redirect_uri') !== c.redirect) return json(res, 400, { error: 'invalid_grant' });
      const now = Math.floor(Date.now() / 1000);
      const domain = c.email.split('@')[1] || '';
      const claims = { iss: issuerOf(c.kind, MOCK_TENANT), aud: clientId, iat: now, exp: now + 300, nonce: c.nonce, sub: `${c.kind}-${stable(c.email)}`, email: c.email, name: c.email.split('@')[0].replace(/^./, (x) => x.toUpperCase()) };
      if (c.kind === 'company') Object.assign(claims, { email_verified: true, amr: ['pwd', 'mfa'] });
      if (c.kind === 'google') Object.assign(claims, { email_verified: true, hd: domain });
      if (c.kind === 'microsoft') Object.assign(claims, { tid: MOCK_TENANT, oid: `oid-${stable(c.email)}`, preferred_username: c.email });
      return json(res, 200, { access_token: randomBytes(16).toString('hex'), token_type: 'Bearer', expires_in: 3600, id_token: sign(claims) });
    }
    json(res, 404, { error: 'not_found' });
  });
  await new Promise((ok) => server.listen(port, '127.0.0.1', ok));
  base = `http://127.0.0.1:${server.address().port}`;
  return { base, seen, stop: () => new Promise((ok) => server.close(ok)) };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const idp = await startMockIdp({ port: Number(process.argv[2] || 0) });
  console.log(idp.base);
}
