import { Moon, Sun } from 'lucide-react';
import { LoginForm } from '@/components/login-form';
import { ResidencyMap } from '@/components/residency-map';
import { Button } from '@/components/ui/button';
import { JmapError, type Credentials } from './jmap';
import { Wordmark } from './Wordmark';

interface Props {
  onLogin: (c: Credentials) => Promise<void>;
  theme: string;
  onToggleTheme: () => void;
  notice?: string | null;
}

/** Turn transport failures into sentences a person can act on. */
function describeError(err: unknown): string {
  if (err instanceof JmapError && (err.status === 401 || err.status === 403)) return "That email and password don't match.";
  if (err instanceof JmapError && err.status === 429) return 'Too many attempts. Wait 10 minutes, then try again.';
  if (err instanceof TypeError) return "Can't reach Fllare. Check your connection.";
  if (err instanceof JmapError && err.status && err.status >= 500) return 'Fllare is having trouble. Try again in a minute.';
  return err instanceof Error ? err.message : "Couldn't sign you in.";
}

/** Split sign-in: identifier-first form on the left, data-residency story on the right. */
export function Login({ onLogin, theme, onToggleTheme, notice }: Props) {
  const dark = theme === 't-dark';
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
          <LoginForm
            className="w-full max-w-sm"
            notice={notice}
            describeError={describeError}
            onSignIn={(email, password) => onLogin({ email, password })}
          />
        </div>
        <p className="text-xs text-muted-foreground">© 2026 Fllare · Email and workplace, made in Kigali</p>
      </div>
      <div className="relative hidden flex-col justify-between border-s bg-muted/40 p-10 lg:flex">
        <span className="text-xs font-medium uppercase tracking-widest text-muted-foreground">Data residency</span>
        <ResidencyMap className="mx-auto max-w-md" />
        <div className="flex max-w-md flex-col gap-2">
          <h2 className="text-2xl font-semibold tracking-tight">Your mail stays in Rwanda.</h2>
          <p className="text-muted-foreground">
            Every message, attachment and calendar is stored and processed in Fllare&apos;s Kigali region, under Rwandan law.
          </p>
        </div>
      </div>
    </div>
  );
}
