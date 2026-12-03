import { useEffect, useState } from 'react';
import { LoginForm } from '@/components/login-form';
import { Button } from '@/components/ui/button';
import { JmapError, type Credentials, type Session } from './jmap';
import { TwoStepSignIn, type PendingSignIn } from './settings/TwoStep';
import { describeSsoError, takeHandoff, takeSsoFragment } from './sso';
import { AuthHeading, AuthLayout } from './signup/AuthLayout';
import { BrandPanel, BrandStrip } from './auth/BrandPanel';
import { ClosedIllustration } from './assets/auth/illustrations';
import { StuckHelper } from './help/StuckHelper';
import { useStuckDetector } from './help/useStuckDetector';
import { supportAction, twoStepHelp } from './help/content';
import { SUPPORT_EMAIL } from './legal/versions';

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

const codeOf = (err: unknown) => (err instanceof Error && 'code' in err ? String((err as { code?: string }).code ?? '') : '');
const statusOf = (err: unknown) => (err instanceof Error && 'status' in err ? Number((err as { status?: number }).status) : 0);

/** Sign-ins refused for the account or workspace as a whole: shown as their own screen, not a field error. */
type Blocked = 'account_suspended' | 'workspace_suspended' | 'claim_expired';
const BLOCKED: Blocked[] = ['account_suspended', 'workspace_suspended', 'claim_expired'];

/** Turn transport failures into sentences a person can act on. */
function describeError(err: unknown): string {
  const code = codeOf(err);
  if (code === 'sso_required') return 'Your workspace signs in with single sign-on. Use the button above.';
  if (code === 'account_suspended') return 'This account is suspended. Contact your workspace admin.';
  if (code === 'workspace_suspended') return 'This workspace is suspended. Contact Compact support.';
  if (code === 'claim_expired') return 'This workspace is closed until its domain is proven.';
  if (err instanceof JmapError && (err.status === 401 || err.status === 403)) return "That email and password don't match.";
  if (statusOf(err) === 429 || code === 'too_many_attempts') return 'Too many attempts. Wait 10 minutes, then try again.';
  if (code && statusOf(err) === 401) return "That email and password don't match.";
  if (err instanceof TypeError) return "Can't reach Compact. Check your connection.";
  if (statusOf(err) >= 500) return 'Compact is having trouble. Try again in a minute.';
  return err instanceof Error ? err.message : "Couldn't sign you in.";
}
const isWrongPassword = (err: unknown) => statusOf(err) === 401 || (err instanceof JmapError && err.status === 403);

const BLOCKED_COPY: Record<Blocked, { title: string; text: string; who: string }> = {
  account_suspended: {
    title: 'This account is paused',
    text: 'Your workspace admin has suspended this account, so it can’t sign in right now. Nothing has been deleted: mail sent to you is still delivered and kept.',
    who: 'Ask your workspace admin to reactivate it from Admin › People.',
  },
  workspace_suspended: {
    title: 'This workspace is suspended',
    text: 'Sign-in is paused for everyone in this workspace. Your data is kept while it’s suspended.',
    who: `If you’re the owner, write to ${SUPPORT_EMAIL} from your contact address and we’ll explain what’s needed.`,
  },
  claim_expired: {
    title: 'This workspace is closed for now',
    text: 'Its domain wasn’t proven in time, so the workspace closed. Nothing has been deleted. Publish the domain’s ownership record (_fllare-verify) where its DNS is managed, and the workspace reopens on its own within minutes.',
    who: 'Need the record again, or more time? Write to us from the owner’s contact address.',
  },
};

function BlockedState({ code, email, onBack }: { code: Blocked; email: string; onBack: () => void }) {
  const c = BLOCKED_COPY[code];
  return (
    <div className="flex flex-col gap-8" data-signin-blocked={code}>
      <AuthHeading art={<ClosedIllustration />} title={c.title} text={c.text} />
      <p className="border-s-2 border-line-strong ps-3 text-sm text-muted-foreground">{c.who}</p>
      <div className="flex flex-wrap gap-3">
        <Button className="h-10" asChild><a href={supportAction(`Sign-in: ${c.title}`, `My address: ${email}`).href}>Email support</a></Button>
        <Button variant="outline" className="h-10" onClick={onBack}>Use a different account</Button>
      </div>
    </div>
  );
}

function TwoStepWithHelp({ pending, onVerified, onCancel }: { pending: PendingSignIn; onVerified: (s: Session) => void; onCancel: () => void }) {
  const [recovery, setRecovery] = useState(false);
  const stuck = useStuckDetector(`signin-two-step-${pending.kind}`);
  return (
    <>
      <TwoStepSignIn key={pending.challenge} pending={pending} onDone={onVerified} onCancel={onCancel}
        recovery={recovery} onRecoveryChange={setRecovery} onCodeError={() => stuck.reportError('code')} />
      <StuckHelper detector={stuck} hints={twoStepHelp({ recovery, onToggleRecovery: () => setRecovery((r) => !r) })} />
    </>
  );
}

/** Split sign-in: identifier-first form on paper, the product on the panel beside it. */
export function Login({ onLogin, theme, onToggleTheme, notice, pending, onVerified, onCancelPending, onSsoPending }: Props) {
  const [ssoError, setSsoError] = useState<string | null>(null);
  const [blocked, setBlocked] = useState<{ code: Blocked; email: string } | null>(null);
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

  const signIn = async (email: string, password: string) => {
    try { await onLogin({ email, password }); }
    catch (err) {
      const code = codeOf(err) as Blocked;
      if (BLOCKED.includes(code)) setBlocked({ code, email });
      throw err;
    }
  };

  return (
    <AuthLayout theme={theme} onToggleTheme={onToggleTheme} side={<BrandPanel theme={theme} shot="mail" />} strip={<BrandStrip />}>
      {blocked ? (
        <BlockedState code={blocked.code} email={blocked.email} onBack={() => setBlocked(null)} />
      ) : pending && onVerified && onCancelPending ? (
        <TwoStepWithHelp pending={pending} onVerified={onVerified} onCancel={onCancelPending} />
      ) : (
        <LoginForm
          notice={notice}
          ssoError={ssoError}
          describeError={describeError}
          isWrongPassword={isWrongPassword}
          onSignIn={signIn}
          footer={canSignUp ? (
            <p className="text-sm text-muted-foreground" data-create-workspace>
              New to Compact? <a href="/signup" className="font-medium text-brand underline-offset-4 hover:underline">Create a workspace</a>
            </p>
          ) : null}
        />
      )}
    </AuthLayout>
  );
}
