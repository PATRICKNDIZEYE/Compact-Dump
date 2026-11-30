import { useEffect, useState } from 'react';
import { CalendarDays, Moon, ShieldCheck, Sun, Zap } from 'lucide-react';
import { LoginForm } from '@/components/login-form';
import { Button } from '@/components/ui/button';
import { JmapError, type Credentials, type Session } from './jmap';
import { TwoStepSignIn, type PendingSignIn } from './settings/TwoStep';
import { Wordmark } from './Wordmark';
import { describeSsoError, takeHandoff, takeSsoFragment } from './sso';

interface Props {
  onLogin: (c: Credentials) => Promise<void>;
  theme: string;
  onToggleTheme: () => void;
  notice?: string | null;
  /** Phase 6: a password was accepted and a second step (two-step sign-in) is pending. */
  pending?: PendingSignIn | null;
  onVerified?: (s: Session) => void;
  onCancelPending?: () => void;
  /** A provider sign-in came back needing the second step (two-step code). */
  onSsoPending?: (p: PendingSignIn) => void;
}

/** Turn transport failures into sentences a person can act on. */
function describeError(err: unknown): string {
  if (err instanceof Error && 'code' in err && (err as { code?: string }).code === 'sso_required') return 'Your workspace signs in with single sign-on. Use the button above.';
  if (err instanceof Error && 'code' in err && (err as { code?: string }).code === 'account_suspended') return 'This account is suspended. Contact your workspace admin.';
  if (err instanceof Error && 'code' in err && (err as { code?: string }).code === 'workspace_suspended') return 'This workspace is suspended. Contact Fllare support.';
  if (err instanceof JmapError && (err.status === 401 || err.status === 403)) return "That email and password don't match.";
  if (err instanceof JmapError && err.status === 429) return 'Too many attempts. Wait 10 minutes, then try again.';
  if (err instanceof Error && 'code' in err && (err as { status?: number }).status === 401) return "That email and password don't match.";
  if (err instanceof Error && (err as { status?: number }).status === 429) return 'Too many attempts. Wait 10 minutes, then try again.';
  if (err instanceof TypeError) return "Can't reach Fllare. Check your connection.";
  if (err instanceof JmapError && err.status && err.status >= 500) return 'Fllare is having trouble. Try again in a minute.';
  return err instanceof Error ? err.message : "Couldn't sign you in.";
}

const POINTS = [
  { icon: Zap, title: 'Fast by default', text: 'Keyboard-first, and new mail appears the moment it lands.' },
  { icon: ShieldCheck, title: 'Private by design', text: 'Tracking images are blocked and your password never sits in the browser.' },
  { icon: CalendarDays, title: 'Mail and calendar together', text: 'Your inbox, schedule and team in one workspace.' },
];

/** Split sign-in: identifier-first form on the left, brand panel on the right. */
export function Login({ onLogin, theme, onToggleTheme, notice, pending, onVerified, onCancelPending, onSsoPending }: Props) {
  const dark = theme === 't-dark';
  const [ssoError, setSsoError] = useState<string | null>(null);
  // "Create a workspace" appears only when this server takes signups.
  const [canSignUp, setCanSignUp] = useState(false);
  useEffect(() => {
    fetch('/api/v1/signup/config').then((r) => (r.ok ? r.json() : null)).then((c: { mode?: string } | null) => setCanSignUp(Boolean(c && c.mode !== 'closed'))).catch(() => undefined);
  }, []);
  // The gateway sends the browser back here after a provider sign-in that failed (#sso_error=…)
  // or still needs the second step (#sso=…, collected once with this browser's cookie).
  useEffect(() => {
    const { error, handoff } = takeSsoFragment();
    if (error) setSsoError(describeSsoError(error));
    if (handoff && onSsoPending) {
      takeHandoff(handoff).then(onSsoPending).catch(() => setSsoError(describeSsoError('expired')));
    }
  }, [onSsoPending]);
  return (
    <div className="grid min-h-svh bg-background text-foreground lg:grid-cols-[minmax(0,1fr)_minmax(0,1.15fr)]">
      <div className="flex flex-col p-6 md:p-10">
        <div className="flex items-center justify-between">
          <a href="/" aria-label="Fllare home" className="flex items-center"><Wordmark height={22} /></a>
          <Button variant="ghost" size="icon" onClick={onToggleTheme} aria-label={dark ? 'Switch to light theme' : 'Switch to dark theme'}>
            {dark ? <Sun /> : <Moon />}
          </Button>
        </div>
        <div className="flex flex-1 items-center justify-center py-12">
          {pending && onVerified && onCancelPending ? (
            <div className="w-full max-w-sm"><TwoStepSignIn key={pending.challenge} pending={pending} onDone={onVerified} onCancel={onCancelPending} /></div>
          ) : (
            <LoginForm
              className="w-full max-w-sm"
              notice={notice}
              ssoError={ssoError}
              describeError={describeError}
              onSignIn={(email, password) => onLogin({ email, password })}
              footer={canSignUp ? (
                <p className="text-sm text-muted-foreground" data-create-workspace>
                  New to Fllare? <a href="/signup" className="font-medium text-brand underline-offset-4 hover:underline">Create a workspace</a>
                </p>
              ) : null}
            />
          )}
        </div>
        <p className="text-xs text-muted-foreground">© 2026 Fllare</p>
      </div>
      <div className="relative hidden flex-col justify-center border-s bg-muted/40 p-10 lg:flex xl:p-16">
        <div className="flex max-w-md flex-col gap-10">
          <img src={dark ? '/fllare_mark_dark.svg' : '/fllare_mark_light.svg'} alt="" className="size-14" />
          <div className="flex flex-col gap-3">
            <h2 className="text-4xl font-semibold tracking-tight text-balance">Mail that gets seen.</h2>
            <p className="text-lg text-muted-foreground text-balance">Email, calendar and workspace for teams that move fast.</p>
          </div>
          <ul className="flex flex-col gap-6">
            {POINTS.map(({ icon: Icon, title, text }) => (
              <li key={title} className="flex gap-4">
                <span className="flex size-9 shrink-0 items-center justify-center rounded-lg border bg-background"><Icon className="size-4" aria-hidden="true" /></span>
                <span className="flex flex-col gap-0.5">
                  <span className="text-sm font-medium">{title}</span>
                  <span className="text-sm text-muted-foreground">{text}</span>
                </span>
              </li>
            ))}
          </ul>
        </div>
      </div>
    </div>
  );
}
