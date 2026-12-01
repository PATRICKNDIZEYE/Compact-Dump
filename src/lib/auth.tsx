import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { api } from '@/lib/api/endpoints';
import { onUnauthorized, setCsrfToken } from '@/lib/api/client';
import type { Operator, Session } from '@/lib/api/types';

type State =
  | { status: 'loading' }
  | { status: 'anon'; reason: 'signed_out' | 'expired' | null }
  | { status: 'authed'; operator: Operator; expiresAt: number };

type AuthApi = {
  state: State;
  /** Called after a successful TOTP step. */
  establish: (s: Session) => void;
  signOut: () => Promise<void>;
  /** ms left on the session; used for the expiry warning. */
  msLeft: number | null;
};
const Ctx = createContext<AuthApi | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const qc = useQueryClient();
  const [state, setState] = useState<State>({ status: 'loading' });
  const [now, setNow] = useState(Date.now());

  const establish = useCallback((s: Session) => {
    setCsrfToken(s.csrf_token);
    setState({ status: 'authed', operator: s.operator, expiresAt: Date.parse(s.expires_at) });
  }, []);
  const drop = useCallback((reason: 'signed_out' | 'expired') => {
    setCsrfToken(null); qc.clear(); setState({ status: 'anon', reason });
  }, [qc]);

  useEffect(() => {
    let live = true;
    api.auth.session().then((s) => { if (live) establish(s); }).catch(() => { if (live) setState({ status: 'anon', reason: null }); });
    return () => { live = false; };
  }, [establish]);

  useEffect(() => onUnauthorized(() => setState((s) => { if (s.status === 'authed') { setCsrfToken(null); qc.clear(); return { status: 'anon', reason: 'expired' }; } return s; })), [qc]);

  const expiresAt = state.status === 'authed' ? state.expiresAt : null;
  useEffect(() => {
    if (expiresAt === null) return;
    const t = setInterval(() => { const n = Date.now(); setNow(n); if (n >= expiresAt) drop('expired'); }, 1000);
    return () => clearInterval(t);
  }, [expiresAt, drop]);

  const signOut = useCallback(async () => {
    try { await api.auth.logout(); } catch { /* the cookie is cleared server-side on success; locally we are out either way */ }
    drop('signed_out');
  }, [drop]);

  const value = useMemo<AuthApi>(() => ({ state, establish, signOut, msLeft: expiresAt === null ? null : Math.max(0, expiresAt - now) }), [state, establish, signOut, expiresAt, now]);
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}
export function useAuth() { const c = useContext(Ctx); if (!c) throw new Error('useAuth outside AuthProvider'); return c; }
export function useOperator(): Operator {
  const { state } = useAuth(); if (state.status !== 'authed') throw new Error('useOperator outside an authenticated route');
  return state.operator;
}
