import { useState, type FormEvent } from 'react';
import { JmapError, type Credentials } from './jmap';
import { Wordmark } from './Wordmark';

interface Props {
  onLogin: (c: Credentials) => Promise<void>;
  theme: string;
  onToggleTheme: () => void;
  notice?: string | null;
}

/** Turn transport failures into sentences a person can act on. */
function friendly(err: unknown): string {
  if (err instanceof JmapError && (err.status === 401 || err.status === 403)) {
    return "That email and password don't match. Check both and try again.";
  }
  if (err instanceof JmapError && err.status === 429) return 'Too many sign-in attempts. Wait 10 minutes, then try again.';
  if (err instanceof TypeError) return "Can't reach Fllare. Check your connection and try again.";
  if (err instanceof JmapError && err.status && err.status >= 500) {
    return 'Fllare is having trouble right now. Try again in a minute.';
  }
  return err instanceof Error ? err.message : "Couldn't sign you in. Try again.";
}

const PROOF: [string, string][] = [
  ['Hosted in Kigali', 'Your organisation’s mail is stored in Rwanda and never leaves it.'],
  ['Pay with mobile money', 'MTN MoMo, Airtel Money and M-Pesa. No card needed.'],
  ['Built for any phone', 'Lite mode keeps mail fast on slow and costly networks.'],
];

export function Login({ onLogin, theme, onToggleTheme, notice }: Props) {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [show, setShow] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [hint, setHint] = useState(false);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      await onLogin({ email: email.trim(), password });
    } catch (err) {
      setError(friendly(err));
      setBusy(false);
    }
  };

  const dark = theme === 't-dark';

  return (
    <div className="auth">
      <main className="auth-form-col">
        <header className="auth-top">
          <Wordmark height={26} />
        </header>

        <form className="auth-form" onSubmit={submit} noValidate={false} aria-describedby={error ? 'auth-error' : undefined}>
          <h1>Sign in</h1>
          <p className="auth-lead">Welcome back. Use your work email to continue.</p>
          {notice && !error && <div className="auth-notice" role="status">{notice}</div>}

          <div className="field">
            <label htmlFor="email">Work email</label>
            <input
              id="email"
              type="email"
              autoFocus
              required
              inputMode="email"
              autoComplete="username"
              spellCheck={false}
              placeholder="name@company.com"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              aria-invalid={error ? true : undefined}
            />
          </div>

          <div className="field">
            <div className="field-row">
              <label htmlFor="password">Password</label>
              <button type="button" className="link-btn" onClick={() => setHint((h) => !h)} aria-expanded={hint}>
                Forgot password?
              </button>
            </div>
            <div className="pw">
              <input
                id="password"
                type={show ? 'text' : 'password'}
                required
                autoComplete="current-password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                aria-invalid={error ? true : undefined}
              />
              <button type="button" className="pw-toggle" onClick={() => setShow((s) => !s)} aria-pressed={show} aria-label={show ? 'Hide password' : 'Show password'}>
                {show ? 'Hide' : 'Show'}
              </button>
            </div>
            {hint && (
              <p className="field-hint">Your workspace admin can reset it from the Fllare admin console.</p>
            )}
          </div>

          {error && (
            <div className="auth-error" id="auth-error" role="alert">
              <span className="auth-error-dot" aria-hidden="true" />
              {error}
            </div>
          )}

          <button className="auth-submit" type="submit" disabled={busy || !email || !password}>
            {busy ? <span className="auth-spinner" aria-label="Signing in" /> : 'Continue'}
          </button>
        </form>

        <footer className="auth-foot">
          <span className="auth-res"><i aria-hidden="true" />Data stays in Rwanda</span>
          <div className="seg-mini" role="group" aria-label="Theme">
            <button type="button" className={dark ? '' : 'on'} aria-pressed={!dark} onClick={() => dark && onToggleTheme()}>Light</button>
            <button type="button" className={dark ? 'on' : ''} aria-pressed={dark} onClick={() => !dark && onToggleTheme()}>Dark</button>
          </div>
        </footer>
      </main>

      <aside className="auth-brand" aria-hidden="true">
        <img className="auth-mark" src="/fllare_mark_dark.svg" alt="" />
        <div className="auth-brand-body">
          <h2>Mail that gets seen.</h2>
          <ul>
            {PROOF.map(([k, v]) => (
              <li key={k}><b>{k}</b><span>{v}</span></li>
            ))}
          </ul>
        </div>
      </aside>
    </div>
  );
}
