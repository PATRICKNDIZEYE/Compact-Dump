import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router';
import { Building2, LogOut, Moon, Sun, UserPlus } from 'lucide-react';
import { allNavItems } from '@/lib/nav';
import { CommandDialog, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList, CommandSeparator } from '@/components/ui/command';
import { Command as CommandRoot } from '@/components/ui/command';
import { usePaletteSearch } from '@/lib/api/hooks';
import { useAuth } from '@/lib/auth';
import { useTheme } from '@/lib/theme';
import { Spinner } from '@/components/Feedback';
import { humanize } from '@/lib/format';


export function CommandPalette({ open, onOpenChange }: { open: boolean; onOpenChange: (o: boolean) => void }) {
  const nav = useNavigate(); const { signOut } = useAuth(); const { theme, setTheme } = useTheme();
  const [input, setInput] = useState(''); const [term, setTerm] = useState('');
  useEffect(() => { const t = setTimeout(() => setTerm(input.trim()), 180); return () => clearTimeout(t); }, [input]);
  useEffect(() => { if (!open) { setInput(''); setTerm(''); } }, [open]);
  const search = usePaletteSearch(term);
  const q = input.trim().toLowerCase();
  const go = (to: string) => { onOpenChange(false); nav(to); };
  const pages = allNavItems().filter((p) => !q || `${p.label} ${p.words ?? ''}`.toLowerCase().includes(q));
  const ws = search.workspaces, su = search.signups; const hits = [...ws, ...su];
  const searching = term.length >= 2 && (search.loading || term !== input.trim());

  return (
    <CommandDialog open={open} onOpenChange={onOpenChange} title="Command palette" description="Jump to a page, organization or signup" className="sm:max-w-xl">
      <CommandRoot shouldFilter={false} loop>
        <CommandInput value={input} onValueChange={setInput} placeholder="Search organizations, signups or pages…" />
        <CommandList>
          {!searching && !pages.length && !hits.length && <CommandEmpty>No match for “{input}”.</CommandEmpty>}
          {searching && !hits.length && <div className="flex items-center gap-2 px-3 py-4 text-sm text-muted-foreground" role="status"><Spinner />Searching…</div>}
          {ws.length > 0 && <CommandGroup heading="Organizations">{ws.map((h) => (
            <CommandItem key={h.id} value={`ws-${h.id}`} onSelect={() => go(`/organizations/${h.id}`)}><Building2 /><span className="truncate">{h.name}</span><span className="ms-auto truncate text-xs text-muted-foreground">{h.primaryDomain} · {humanize(h.status)}</span></CommandItem>))}</CommandGroup>}
          {su.length > 0 && <CommandGroup heading="Signups">{su.map((h) => (
            <CommandItem key={h.id} value={`su-${h.id}`} onSelect={() => go(`/onboarding?id=${h.id}`)}><UserPlus /><span className="truncate">{h.contact}</span><span className="ms-auto truncate text-xs text-muted-foreground">{h.company?.companyName ?? 'No company yet'} · {humanize(h.status)}</span></CommandItem>))}</CommandGroup>}
          {pages.length > 0 && <CommandGroup heading="Pages">{pages.map((p) => (
            <CommandItem key={p.to} value={`page-${p.label}`} onSelect={() => go(p.to)}><p.icon />{p.label}</CommandItem>))}</CommandGroup>}
          {!q && <>
            <CommandSeparator />
            <CommandGroup heading="Actions">
              <CommandItem value="theme" onSelect={() => { setTheme(theme === 'dark' ? 'light' : 'dark'); onOpenChange(false); }}>{theme === 'dark' ? <Sun /> : <Moon />}Switch to {theme === 'dark' ? 'light' : 'dark'} theme</CommandItem>
              <CommandItem value="signout" onSelect={() => { onOpenChange(false); void signOut(); }}><LogOut />Sign out</CommandItem>
            </CommandGroup>
          </>}
        </CommandList>
      </CommandRoot>
    </CommandDialog>
  );
}
