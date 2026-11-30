import { lazy, Suspense, useCallback, useEffect, useRef, useState } from 'react';
import { Toaster } from '@/components/ui/sonner';
import { TooltipProvider } from '@/components/ui/tooltip';
import { ErrorBoundary } from './ErrorBoundary';
import { Login } from './Login';
import { JmapClient, logoutSession, restoreSession, type Credentials, type Session } from './jmap';
// Phase 6: sign-in may need a second step (two-step sign-in); see src/settings/api.ts.
import { signIn } from './settings/api';
import type { PendingSignIn } from './settings/TwoStep';

// The workspace (mail, shell, virtual list) loads only after sign-in, so the sign-in screen stays small.
// If this browser was signed in before, start fetching it right away, in parallel with the session check.
const loadShell = () => import('./Shell');
const SignupPage = lazy(() => import('./signup/SignupPage').then((m) => ({ default: m.SignupPage })));
const JoinPage = lazy(() => import('./signup/JoinPage').then((m) => ({ default: m.JoinPage })));
const LegalPage = lazy(() => import('./signup/LegalPage').then((m) => ({ default: m.LegalPage })));
const OperatorPage = lazy(() => import('./operator/OperatorPage').then((m) => ({ default: m.OperatorPage })));

/** Pages outside the workspace: /signup, /join, /legal/terms|privacy and /operator. */
type Page = 'app' | 'signup' | 'join' | 'terms' | 'privacy' | 'operator';
function pageOf(path: string): Page {
  const p = path.replace(/\/+$/, '');
  if (p === '/signup') return 'signup';
  if (p === '/join') return 'join';
  if (p === '/legal/terms') return 'terms';
  if (p === '/legal/privacy') return 'privacy';
  if (p === '/operator') return 'operator';
  return 'app';
}
const Shell = lazy(() => loadShell().then((m) => ({ default: m.Shell })));
const SIGNED_IN_KEY = 'fllare.signedin';
if (localStorage.getItem(SIGNED_IN_KEY)) void loadShell();

type Theme = 't-dark' | 't-light';
const THEME_KEY = 'fllare.theme';
const LEGACY_CRED_KEY = 'fllare.creds';

export function App() {
  const [theme, setTheme] = useState<Theme>(() => (localStorage.getItem(THEME_KEY) === 't-light' ? 't-light' : 't-dark'));
  const [client, setClient] = useState<JmapClient | null>(null);
  const [booting, setBooting] = useState(true);
  const [notice, setNotice] = useState<string | null>(null);
  const [pending, setPending] = useState<PendingSignIn | null>(null);
  const booted = useRef(false);
  const [page, setPage] = useState<Page>(() => pageOf(window.location.pathname));
  const toApp = useCallback(() => { history.replaceState(null, '', '/'); setPage('app'); }, []);

  useEffect(() => {
    localStorage.setItem(THEME_KEY, theme);
    document.body.className = theme;
    document.documentElement.classList.toggle('dark', theme === 't-dark'); // shadcn/ui dark mode
  }, [theme]);

  const adopt = useCallback((c: JmapClient) => {
    c.onExpired = () => { localStorage.removeItem(SIGNED_IN_KEY); setClient(null); setNotice('Your session expired. Sign in again to continue.'); };
    setNotice(null);
    localStorage.setItem(SIGNED_IN_KEY, '1');
    void loadShell();
    setClient(c);
  }, []);

  const login = useCallback(async (creds: Credentials) => {
    const r = await signIn(creds.email, creds.password);
    if (r.kind === 'session') adopt(new JmapClient(r.session));
    else setPending({ ...r, email: creds.email.trim() });
  }, [adopt]);
  const verified = useCallback((s: Session) => { setPending(null); adopt(new JmapClient(s)); }, [adopt]);

  useEffect(() => {
    if (booted.current) return;
    booted.current = true;
    sessionStorage.removeItem(LEGACY_CRED_KEY); // v0 stored credentials here; never again
    restoreSession()
      .then((s) => { if (s) adopt(new JmapClient(s)); else localStorage.removeItem(SIGNED_IN_KEY); })
      .catch(() => undefined)
      .finally(() => setBooting(false));
  }, [adopt]);

  const logout = () => {
    void logoutSession();
    localStorage.removeItem(SIGNED_IN_KEY);
    setClient(null);
  };
  const toggle = () => setTheme((t) => (t === 't-dark' ? 't-light' : 't-dark'));

  return (
    <TooltipProvider delayDuration={300}>
    <div className={`${theme} root`}>
      {page === 'terms' || page === 'privacy' ? (
        <Suspense fallback={<div className="boot" aria-label="Loading" />}><LegalPage kind={page} theme={theme} onToggleTheme={toggle} /></Suspense>
      ) : booting ? (
        <div className="boot" aria-label="Loading" />
      ) : page === 'signup' && !client ? (
        <Suspense fallback={<div className="boot" aria-label="Loading" />}><SignupPage theme={theme} onToggleTheme={toggle} onCreated={(s) => { toApp(); adopt(new JmapClient(s)); }} /></Suspense>
      ) : page === 'join' && !client ? (
        <Suspense fallback={<div className="boot" aria-label="Loading" />}><JoinPage theme={theme} onToggleTheme={toggle} onJoined={(s) => { toApp(); adopt(new JmapClient(s)); }} /></Suspense>
      ) : page === 'operator' && client ? (
        <Suspense fallback={<div className="boot" aria-label="Loading" />}><OperatorPage /></Suspense>
      ) : client ? (
        <ErrorBoundary><Suspense fallback={<div className="boot" aria-label="Loading" />}><Shell client={client} theme={theme} onToggleTheme={toggle} onLogout={logout} /></Suspense></ErrorBoundary>
      ) : (
        <Login onLogin={login} theme={theme} onToggleTheme={toggle} notice={notice} pending={pending} onVerified={verified} onCancelPending={() => setPending(null)} onSsoPending={setPending} />
      )}
      <Toaster theme={theme === 't-dark' ? 'dark' : 'light'} position="bottom-center" />
    </div>
    </TooltipProvider>
  );
}
