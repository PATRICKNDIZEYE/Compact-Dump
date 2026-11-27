import { useState, type FormEvent } from 'react';
import type { Credentials } from './jmap';
import { Wordmark } from './Wordmark';

interface Props {
  onLogin: (c: Credentials) => Promise<void>;
  theme: string;
  onToggleTheme: () => void;
}

export function Login({ onLogin, theme, onToggleTheme }: Props) {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await onLogin({ email: email.trim(), password });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not sign in.');
      setBusy(false);
    }
  };

  return (
    <div className="login-stage">
      <button className="ib theme-fab" onClick={onToggleTheme} title="Toggle theme" aria-label="Toggle theme">
        {theme === 't-dark' ? '☀' : '☾'}
      </button>
      <form className="login-card" onSubmit={submit}>
        <Wordmark height={30} />
        <h1>Sign in</h1>
        <p className="muted">Your mail, stored close to home.</p>
        <label>
          Email
          <input type="email" autoFocus required value={email} onChange={(e) => setEmail(e.target.value)} placeholder="you@fllare.test" autoComplete="username" />
        </label>
        <label>
          Password
          <input type="password" required value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="current-password" />
        </label>
        {error && <div className="err" role="alert">{error}</div>}
        <button className="btn btn-primary big" disabled={busy}>{busy ? 'Signing in…' : 'Sign in'}</button>
      </form>
    </div>
  );
}
