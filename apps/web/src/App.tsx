import { useCallback, useEffect, useRef, useState } from 'react';
import { Toaster } from '@/components/ui/sonner';
import { TooltipProvider } from '@/components/ui/tooltip';
import { ErrorBoundary } from './ErrorBoundary';
import { Login } from './Login';
import { Shell } from './Shell';
import { JmapClient, loginSession, logoutSession, restoreSession, type Credentials } from './jmap';

type Theme = 't-dark' | 't-light';
const THEME_KEY = 'fllare.theme';
const LEGACY_CRED_KEY = 'fllare.creds';

export function App() {
  const [theme, setTheme] = useState<Theme>(() => (localStorage.getItem(THEME_KEY) === 't-light' ? 't-light' : 't-dark'));
  const [client, setClient] = useState<JmapClient | null>(null);
  const [booting, setBooting] = useState(true);
  const [notice, setNotice] = useState<string | null>(null);
  const booted = useRef(false);

  useEffect(() => {
    localStorage.setItem(THEME_KEY, theme);
    document.body.className = theme;
    document.documentElement.classList.toggle('dark', theme === 't-dark'); // shadcn/ui dark mode
  }, [theme]);

  const adopt = useCallback((c: JmapClient) => {
    c.onExpired = () => { setClient(null); setNotice('Your session expired. Sign in again to continue.'); };
    setNotice(null);
    setClient(c);
  }, []);

  const login = useCallback(async (creds: Credentials) => {
    adopt(new JmapClient(await loginSession(creds)));
  }, [adopt]);

  useEffect(() => {
    if (booted.current) return;
    booted.current = true;
    sessionStorage.removeItem(LEGACY_CRED_KEY); // v0 stored credentials here; never again
    restoreSession()
      .then((s) => { if (s) adopt(new JmapClient(s)); })
      .catch(() => undefined)
      .finally(() => setBooting(false));
  }, [adopt]);

  const logout = () => {
    void logoutSession();
    setClient(null);
  };
  const toggle = () => setTheme((t) => (t === 't-dark' ? 't-light' : 't-dark'));

  return (
    <TooltipProvider delayDuration={300}>
    <div className={`${theme} root`}>
      {booting ? (
        <div className="boot" aria-label="Loading" />
      ) : client ? (
        <ErrorBoundary><Shell client={client} theme={theme} onToggleTheme={toggle} onLogout={logout} /></ErrorBoundary>
      ) : (
        <Login onLogin={login} theme={theme} onToggleTheme={toggle} notice={notice} />
      )}
      <Toaster theme={theme === 't-dark' ? 'dark' : 'light'} position="bottom-center" />
    </div>
    </TooltipProvider>
  );
}
