import { Moon, Sun } from 'lucide-react';
import { LoginForm } from '@/components/login-form';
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

/** shadcn/ui login-02 layout. */
export function Login({ onLogin, theme, onToggleTheme, notice }: Props) {
  const dark = theme === 't-dark';
  return (
    <div className="grid min-h-svh bg-background text-foreground lg:grid-cols-2">
      <div className="flex flex-col gap-4 p-6 md:p-10">
        <div className="flex items-center justify-between">
          <a href="/" aria-label="Fllare home" className="flex items-center">
            <Wordmark height={22} />
          </a>
          <Button variant="ghost" size="icon" onClick={onToggleTheme} aria-label={dark ? 'Switch to light theme' : 'Switch to dark theme'}>
            {dark ? <Sun /> : <Moon />}
          </Button>
        </div>
        <div className="flex flex-1 items-center justify-center">
          <div className="w-full max-w-xs">
            <LoginForm
              notice={notice}
              describeError={describeError}
              onSignIn={(email, password) => onLogin({ email, password })}
            />
          </div>
        </div>
      </div>
      <div className="relative hidden bg-muted lg:flex lg:items-center lg:justify-center">
        <img src={dark ? '/fllare_mark_dark.svg' : '/fllare_mark_light.svg'} alt="" className="size-24 opacity-90" />
      </div>
    </div>
  );
}
