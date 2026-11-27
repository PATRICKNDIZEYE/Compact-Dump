import { useCallback, useEffect, useRef, useState } from 'react';
import { Login } from './Login';
import { Shell } from './Shell';
import { fetchSession, JmapClient, type Credentials } from './jmap';

type Theme = 't-dark' | 't-light';
const CRED_KEY = 'fllare.creds';
const THEME_KEY = 'fllare.theme';

function loadCreds(): Credentials | null {
  try {
    const raw = sessionStorage.getItem(CRED_KEY);
    return raw ? (JSON.parse(raw) as Credentials) : null;
  } catch {
    return null;
  }
}

export function App() {
  const [theme, setTheme] = useState<Theme>(() => (localStorage.getItem(THEME_KEY) === 't-light' ? 't-light' : 't-dark'));
  const [client, setClient] = useState<JmapClient | null>(null);
  const [booting, setBooting] = useState(() => loadCreds() !== null);
  const booted = useRef(false);

  useEffect(() => {
    localStorage.setItem(THEME_KEY, theme);
    document.body.className = theme;
  }, [theme]);

  const login = useCallback(async (creds: Credentials) => {
    const session = await fetchSession(creds);
    const c = new JmapClient(session, creds);
    sessionStorage.setItem(CRED_KEY, JSON.stringify(creds));
    setClient(c);
  }, []);

  useEffect(() => {
    if (booted.current) return;
    booted.current = true;
    const creds = loadCreds();
    if (!creds) return;
    login(creds)
      .catch(() => sessionStorage.removeItem(CRED_KEY))
      .finally(() => setBooting(false));
  }, [login]);

  const logout = () => {
    sessionStorage.removeItem(CRED_KEY);
    setClient(null);
  };
  const toggle = () => setTheme((t) => (t === 't-dark' ? 't-light' : 't-dark'));

  return (
    <div className={`${theme} root`}>
      {booting ? (
        <div className="center muted">Loading…</div>
      ) : client ? (
        <Shell client={client} theme={theme} onToggleTheme={toggle} onLogout={logout} />
      ) : (
        <Login onLogin={login} theme={theme} onToggleTheme={toggle} />
      )}
    </div>
  );
}
