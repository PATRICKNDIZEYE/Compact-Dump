// Typed client for Admin › Security › Single sign-on (`/api/v1/admin/sso*`, see CONTRACT.md).
import { req } from '@/adminApi';

export type ProviderId = 'google' | 'microsoft' | 'oidc';

export interface SsoSettings {
  domain: string;
  domains: string[];
  redirectUri: string | null;
  available: { google: boolean; microsoft: boolean; secretKey: boolean; redirect: boolean };
  config: {
    google: { enabled: boolean; hostedDomain: string };
    microsoft: { enabled: boolean; tenantId: string };
    oidc: { enabled: boolean; name: string; issuer: string; clientId: string; emailClaim: string; nameClaim: string; hasSecret: boolean };
    ssoOnly: boolean;
    breakGlass: string[];
    jit: boolean;
    trustIdpMfa: boolean;
  };
  /** Providers people can use right now. */
  active: ProviderId[];
  admins: { email: string; twoFactor: boolean }[];
  scim: { enabled: boolean; baseUrl: string; hint: string | null; createdAt: string | null; createdBy: string | null; lastUsed: string | null };
  identities: number;
  /** Present after an SSO-only (or break-glass) change. */
  credentialSync?: { updated: number; failed: number };
}

export interface SsoPatch {
  google?: { enabled: boolean; hostedDomain: string };
  microsoft?: { enabled: boolean; tenantId: string };
  oidc?: { enabled?: boolean; name?: string; issuer?: string; clientId?: string; clientSecret?: string; emailClaim?: string; nameClaim?: string };
  ssoOnly?: boolean;
  breakGlass?: string[];
  jit?: boolean;
  trustIdpMfa?: boolean;
}

export type TestResult =
  | { ok: true; issuer: string; authorizationEndpoint: string; tokenEndpoint: string; signingKeys: number }
  | { ok: false; code: string; message: string };

export interface LinkedIdentity {
  id: number; email: string; provider: ProviderId; issuer: string; tenant: string; subject: string;
  claimedEmail: string; createdAt: string; lastUsed: string | null;
}

export const sso = {
  get: () => req<SsoSettings>('GET', '/sso'),
  save: (patch: SsoPatch) => req<SsoSettings>('PUT', '/sso', patch),
  test: (issuer: string) => req<TestResult>('POST', '/sso/test', { issuer }),
  identities: (email = '') => req<LinkedIdentity[]>('GET', `/sso/identities${email ? `?email=${encodeURIComponent(email)}` : ''}`),
  unlink: (id: number) => req<void>('DELETE', `/sso/identities/${id}`),
  createScimToken: () => req<{ token: string; baseUrl: string; hint: string }>('POST', '/sso/scim-token', {}),
  revokeScimToken: () => req<void>('DELETE', '/sso/scim-token'),
};

export const PROVIDER_NAME: Record<ProviderId, string> = { google: 'Google', microsoft: 'Microsoft', oidc: 'Company sign-in' };
