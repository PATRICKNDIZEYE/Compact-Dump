import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { api } from '@/lib/api/endpoints';
import { onApiActivity, onUnauthorized } from '@/lib/api/client';
import type { Session } from '@/lib/api/types';
import { ALL_PERMISSIONS, ROLE_PERMISSIONS, isRole, type Permission, type Role } from '@/lib/permissions';

type State =
  | { status: 'loading' }
  | { status: 'anon'; reason: 'signed_out' | 'expired' | null }
  | { status: 'authed'; email: string; role: Role; roleReported: boolean; permissions: Permission[]; idleMs: number; hardExpiresAt: number | null };

type AuthApi = {
  state: State;
  /** Called after a successful sign-in. */
  establish: (s: Session) => void;
  signOut: () => Promise<void>;
  /** ms until the idle timeout ends the session, or the 12 h cap if sooner. Null when signed out. */
  msLeft: number | null;
  /** Any authenticated request restarts the idle clock; this is the cheapest one. */
  stayActive: () => Promise<void>;
};
const Ctx = createContext<AuthApi | null>(null);
/** The v1 Operator API does not report a role (v2 does). Until then every signed-in staff member is treated as Owner in the UI; the server remains the authority. */
const DEFAULT_ROLE: Role = 'owner';

export function AuthProvider({ children }: { children: ReactNode }) {
  const qc = useQueryClient();
  const [state, setState] = useState<State>({ status: 'loading' });
  const [lastActivity, setLastActivity] = useState(Date.now());
  const [now, setNow] = useState(Date.now());

  const establish = useCallback((s: Session) => {
    const t = Date.now();
    setLastActivity(t);
    setState({ status: 'authed', email: s.email, role: isRole(s.role) ? s.role : DEFAULT_ROLE, roleReported: isRole(s.role), permissions: s.permissions ?? (isRole(s.role) ? ROLE_PERMISSIONS[s.role] : ALL_PERMISSIONS), idleMs: s.idleTimeout * 1000, hardExpiresAt: s.expiresIn ? t + s.expiresIn * 1000 : null });
  }, []);
  const drop = useCallback((reason: 'signed_out' | 'expired') => { qc.clear(); setState({ status: 'anon', reason }); }, [qc]);

  useEffect(() => {
    let live = true;
    api.auth.me().then((s) => { if (live) establish(s); }).catch(() => { if (live) setState({ status: 'anon', reason: null }); });
    return () => { live = false; };
  }, [establish]);

  useEffect(() => onUnauthorized(() => setState((s) => { if (s.status === 'authed') { qc.clear(); return { status: 'anon', reason: 'expired' }; } return s; })), [qc]);
  useEffect(() => onApiActivity((at) => setLastActivity(at)), []);

  const authed = state.status === 'authed';
  const expiresAt = state.status === 'authed' ? Math.min(lastActivity + state.idleMs, state.hardExpiresAt ?? Infinity) : null;
  useEffect(() => {
    if (!authed) return;
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, [authed]);
  // The server is the authority (it answers 401); this only moves the operator to sign-in without waiting for their next click.
  useEffect(() => { if (expiresAt !== null && now >= expiresAt + 2000) drop('expired'); }, [now, expiresAt, drop]);

  const signOut = useCallback(async () => {
    try { await api.auth.logout(); } catch { /* the cookie is cleared server-side on success; locally we are out either way */ }
    drop('signed_out');
  }, [drop]);
  const stayActive = useCallback(async () => { await api.auth.me(); }, []);

  const value = useMemo<AuthApi>(() => ({ state, establish, signOut, stayActive, msLeft: expiresAt === null ? null : Math.max(0, expiresAt - now) }), [state, establish, signOut, stayActive, expiresAt, now]);
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}
export function useAuth() { const c = useContext(Ctx); if (!c) throw new Error('useAuth outside AuthProvider'); return c; }
/** The signed-in operator. The API identifies operators by mailbox address only. */
export function useOperator(): { email: string; role: Role; roleReported: boolean; permissions: Permission[] } {
  const { state } = useAuth(); if (state.status !== 'authed') throw new Error('useOperator outside an authenticated route');
  return { email: state.email, role: state.role, roleReported: state.roleReported, permissions: state.permissions };
}
