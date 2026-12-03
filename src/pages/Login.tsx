import { useEffect, useRef, useState } from 'react';
import { Navigate, useLocation, useNavigate } from 'react-router';
import { ArrowLeft, ShieldCheck } from 'lucide-react';
import { LogoMark } from '@/components/Logo';
import { EnvBand } from '@/components/AppShell';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Spinner } from '@/components/Feedback';
import { api } from '@/lib/api/endpoints';
import { ApiError } from '@/lib/api/client';
import { errorMessage } from '@/lib/api/hooks';
import { useAuth } from '@/lib/auth';

export default function Login() {
  const { state, establish } = useAuth(); const nav = useNavigate(); const loc = useLocation();
  const next = (loc.state as { from?: string } | null)?.from ?? '/';
  const [email, setEmail] = useState(''); const [password, setPassword] = useState('');
  const [step2, setStep2] = useState(false); const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false); const [error, setError] = useState<string | null>(null);
  const [enrol, setEnrol] = useState(false);
  const codeRef = useRef<HTMLInputElement>(null);
  useEffect(() => { if (step2) codeRef.current?.focus(); }, [step2]);

  if (state.status === 'authed') return <Navigate to={next} replace />;
  const notice = state.status === 'anon' && state.reason === 'expired' ? 'Your session expired. Sign in again to continue.' : state.status === 'anon' && state.reason === 'signed_out' ? 'You have been signed out.' : null;

  const back = () => { setStep2(false); setCode(''); setPassword(''); setError(null); setEnrol(false); };

  // The API signs in with email, password and code in one call. Step one sends the password with an empty code: a correct
  // password answers 401 two_factor_required (no session, nothing used up), which is the cue to ask for the code.
  async function submitCredentials(e: React.FormEvent) {
    e.preventDefault(); if (busy) return; setBusy(true); setError(null);
    try {
      const s = await api.auth.login(email.trim(), password, '');
      establish(s); nav(next, { replace: true }); // not expected: two-step is mandatory server-side
    } catch (err) {
      if (err instanceof ApiError && err.code === 'two_factor_required') setStep2(true);
      else if (err instanceof ApiError && err.code === 'two_factor_enrolment_required') setEnrol(true);
      else setError(errorMessage(err));
    } finally { setBusy(false); }
  }
  async function submitCode(e: React.FormEvent) {
    e.preventDefault(); if (busy) return; setBusy(true); setError(null);
    try { const s = await api.auth.login(email.trim(), password, code); setPassword(''); establish(s); nav(next, { replace: true }); }
    catch (err) {
      setError(err instanceof ApiError && err.status === 401 ? 'That code is not valid, or it was already used. Wait for the next code and try again.' : errorMessage(err));
      setCode('');
      if (err instanceof ApiError && err.status === 429) back(); else codeRef.current?.focus();
    } finally { setBusy(false); }
  }

  return (
    <div className="flex min-h-dvh flex-col">
      <EnvBand />
      <div className="grid flex-1 lg:grid-cols-[minmax(0,26rem)_1fr]">
        <aside className="hidden flex-col justify-between bg-chrome p-10 text-chrome-fg lg:flex">
          <div className="flex items-center gap-3"><LogoMark className="h-8 w-auto" onDark /><div className="leading-tight"><p className="font-semibold">Compact</p><p className="font-mono text-[10px] uppercase tracking-[0.14em] text-chrome-muted">Admin</p></div></div>
          <div className="grid gap-4 text-sm text-chrome-muted">
            <p className="flex items-center gap-2 text-chrome-fg"><ShieldCheck className="size-4" aria-hidden />Restricted to the Compact team</p>
            <p>This console manages customer workspaces, signups and platform health. Access needs your password and a code from your authenticator app.</p>
            <p>Everything you do here is recorded in the platform audit log.</p>
          </div>
          <p className="font-mono text-xs text-chrome-muted">Internal network only</p>
        </aside>
        <main id="main" className="flex items-center justify-center px-6 py-12">
          <div className="w-full max-w-sm">
            <h1 className="text-xl font-semibold tracking-tight">{enrol ? 'Turn on two-step sign-in first' : step2 ? 'Two-step verification' : 'Sign in to Compact Admin'}</h1>
            <p className="mt-1 text-sm text-muted-foreground">{enrol ? 'Operators must use two-step sign-in.' : step2 ? 'Enter the 6-digit code from your authenticator app.' : 'Use your operator mailbox and its password.'}</p>
            {notice && !error && !step2 && !enrol && <p role="status" data-notice className="mt-4 rounded-md bg-warn-tint px-3 py-2 text-sm text-warn">{notice}</p>}
            {error && <p role="alert" className="mt-4 rounded-md bg-bad-tint px-3 py-2 text-sm text-bad">{error}</p>}
            {enrol ? (
              <div className="mt-5 grid gap-4 text-sm">
                <p>Your password is right, but two-step sign-in is off for this mailbox. In the Compact customer app open Settings, then Security, then Two-step sign-in, and turn it on. Then come back here.</p>
                <Button type="button" variant="outline" onClick={back}><ArrowLeft />Back</Button>
              </div>
            ) : !step2 ? (
              <form onSubmit={submitCredentials} className="mt-5 grid gap-4" noValidate>
                <div className="grid gap-1.5"><Label htmlFor="email">Email</Label><Input id="email" type="email" autoComplete="username" required autoFocus value={email} onChange={(e) => setEmail(e.target.value)} /></div>
                <div className="grid gap-1.5"><Label htmlFor="password">Password</Label><Input id="password" type="password" autoComplete="current-password" required value={password} onChange={(e) => setPassword(e.target.value)} /></div>
                <Button type="submit" disabled={busy || !email || !password} aria-busy={busy}>{busy && <Spinner />}Continue</Button>
              </form>
            ) : (
              <form onSubmit={submitCode} className="mt-5 grid gap-4">
                <div className="grid gap-1.5">
                  <Label htmlFor="code">Authentication code</Label>
                  <Input id="code" ref={codeRef} inputMode="numeric" pattern="[0-9]*" maxLength={6} autoComplete="one-time-code" value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))} className="font-mono text-base tracking-[0.4em]" />
                </div>
                <Button type="submit" disabled={busy || code.length !== 6} aria-busy={busy}>{busy && <Spinner />}Verify and sign in</Button>
                <Button type="button" variant="ghost" onClick={back} disabled={busy}><ArrowLeft />Use a different account</Button>
              </form>
            )}
          </div>
        </main>
      </div>
    </div>
  );
}
