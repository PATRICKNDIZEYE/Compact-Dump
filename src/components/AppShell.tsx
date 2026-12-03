import { useEffect, useState } from 'react';
import { Outlet, useLocation } from 'react-router';
import { ErrorBoundary } from '@/components/ErrorBoundary';
import { ChevronsUpDown, LogOut, Menu, Monitor, Moon, Search, Sun } from 'lucide-react';
import { SideNav } from '@/components/Sidebar';
import { LogoMark } from '@/components/Logo';
import { CommandPalette } from '@/components/CommandPalette';
import { Button } from '@/components/ui/button';
import { DropdownMenu, DropdownMenuContent, DropdownMenuLabel, DropdownMenuRadioGroup, DropdownMenuRadioItem, DropdownMenuSeparator, DropdownMenuTrigger, DropdownMenuItem } from '@/components/ui/dropdown-menu';
import { Sheet, SheetContent, SheetHeader, SheetTitle, SheetDescription } from '@/components/ui/sheet';
import { Kbd } from '@/components/ui/kbd';
import { useAuth, useOperator } from '@/lib/auth';
import { config } from '@/lib/config';
import { useTheme, type ThemeChoice } from '@/lib/theme';
import { useToast } from '@/lib/toast';
import { formatCountdown, initials } from '@/lib/format';
import { ROLE_LABEL } from '@/lib/permissions';
import { cn } from '@/lib/utils';

const ENV_BAND = {
  production: { bg: 'bg-[#8F1D14]', label: 'Production' },
  staging: { bg: 'bg-[#7A4A00]', label: 'Staging' },
  development: { bg: 'bg-[#0007CB]', label: 'Development' },
} as const;

export function EnvBand() {
  const e = ENV_BAND[config.environment];
  return (
    <div data-env={config.environment} className={cn('flex h-7 shrink-0 items-center gap-3 px-4 text-xs text-white', e.bg)}>
      <span className="font-mono font-semibold uppercase tracking-wider">{e.label}</span>
      <span className="hidden opacity-90 sm:inline">Internal tool. Every action is recorded in the audit log.</span>
    </div>
  );
}

function Identity() {
  return (
    <div className="flex items-center gap-2.5 px-4 py-4">
      <LogoMark className="h-6 w-auto" onDark />
      <div className="leading-tight"><p className="text-sm font-semibold text-chrome-fg">Compact</p><p className="font-mono text-[10px] uppercase tracking-[0.14em] text-chrome-muted">Admin</p></div>
    </div>
  );
}

function OperatorMenu() {
  const op = useOperator(); const { signOut } = useAuth(); const { theme, setTheme } = useTheme();
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button type="button" className="flex w-full items-center gap-2.5 rounded-md p-2 text-start hover:bg-chrome-active">
          <span className="flex size-7 shrink-0 items-center justify-center rounded-full bg-chrome-active text-[11px] font-semibold text-chrome-fg ring-1 ring-chrome-line" aria-hidden>{initials(op.email.split('@')[0]!.replace(/[._-]+/g, ' '))}</span>
          <span className="min-w-0 flex-1 leading-tight"><span className="block truncate text-[13px] font-medium text-chrome-fg">{op.email}</span><span className="block truncate text-xs text-chrome-muted" data-role={op.role}>{ROLE_LABEL[op.role]}</span></span>
          <ChevronsUpDown className="size-3.5 text-chrome-muted" aria-hidden />
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent side="top" align="start" className="w-56">
        <DropdownMenuLabel>Theme</DropdownMenuLabel>
        <DropdownMenuRadioGroup value={theme} onValueChange={(v) => setTheme(v as ThemeChoice)}>
          <DropdownMenuRadioItem value="light"><Sun />Light</DropdownMenuRadioItem>
          <DropdownMenuRadioItem value="dark"><Moon />Dark</DropdownMenuRadioItem>
          <DropdownMenuRadioItem value="system"><Monitor />System</DropdownMenuRadioItem>
        </DropdownMenuRadioGroup>
        <DropdownMenuSeparator />
        <DropdownMenuItem onSelect={() => void signOut()}><LogOut />Sign out</DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

export function AppShell() {
  const loc = useLocation();
  const [palette, setPalette] = useState(false); const [menu, setMenu] = useState(false);
  const { msLeft, stayActive } = useAuth(); const toast = useToast(); const [staying, setStaying] = useState(false);
  useEffect(() => {
    const fn = (e: KeyboardEvent) => { if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); setPalette((o) => !o); } };
    window.addEventListener('keydown', fn); return () => window.removeEventListener('keydown', fn);
  }, []);
  const expiring = msLeft !== null && msLeft < 5 * 60_000;
  const isMac = typeof navigator !== 'undefined' && /Mac/i.test(navigator.platform);

  return (
    <div className="flex h-dvh flex-col">
      <a href="#main" className="sr-only focus:not-sr-only focus:absolute focus:z-[70] focus:m-2 focus:rounded focus:bg-card focus:px-3 focus:py-2">Skip to content</a>
      <EnvBand />
      {expiring && <div role="status" data-session-warning className="flex h-9 shrink-0 items-center justify-center bg-warn-tint px-4 text-sm text-warn">Signed out in {formatCountdown(msLeft!)} for inactivity.<Button size="xs" variant="outline" className="ms-3 border-warn bg-transparent text-warn hover:bg-transparent" disabled={staying} onClick={async () => { setStaying(true); try { await stayActive(); } catch { toast.error('Could not extend the session.'); } finally { setStaying(false); } }}>Stay signed in</Button></div>}
      <div className="flex min-h-0 flex-1">
        <aside className="hidden w-60 shrink-0 flex-col border-e border-chrome-line bg-chrome lg:flex">
          <Identity />
          <SideNav />
          <div className="mt-auto border-t border-chrome-line p-2"><OperatorMenu /></div>
        </aside>
        <Sheet open={menu} onOpenChange={setMenu}>
          <SheetContent side="left" className="w-64 border-chrome-line bg-chrome p-0 text-chrome-fg sm:max-w-64" showCloseButton={false}>
            <SheetHeader className="p-0"><SheetTitle className="sr-only">Navigation</SheetTitle><SheetDescription className="sr-only">Compact Admin sections</SheetDescription><Identity /></SheetHeader>
            <SideNav onNavigate={() => setMenu(false)} />
            <div className="mt-auto border-t border-chrome-line p-2"><OperatorMenu /></div>
          </SheetContent>
        </Sheet>
        <div className="flex min-w-0 flex-1 flex-col">
          <header className="flex h-12 shrink-0 items-center gap-3 border-b bg-background px-4">
            <Button variant="ghost" size="icon" className="lg:hidden" onClick={() => setMenu(true)} aria-label="Open navigation"><Menu /></Button>
            <button type="button" onClick={() => setPalette(true)} aria-keyshortcuts="Control+K Meta+K"
              className="flex h-8 w-full max-w-md items-center gap-2 rounded-md border bg-card px-2.5 text-sm text-muted-foreground hover:border-line-strong">
              <Search className="size-3.5" aria-hidden /><span className="flex-1 truncate text-start">Search organizations, signups or pages</span><Kbd>{isMac ? '⌘' : 'Ctrl'} K</Kbd>
            </button>
          </header>
          <main id="main" tabIndex={0} className="min-h-0 flex-1 overflow-y-auto outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset"><div className="mx-auto max-w-[1280px] px-6 py-6"><ErrorBoundary resetKey={loc.pathname}><Outlet /></ErrorBoundary></div></main>
        </div>
      </div>
      <CommandPalette open={palette} onOpenChange={setPalette} />
    </div>
  );
}
