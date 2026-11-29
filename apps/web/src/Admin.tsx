import { ArrowLeft, Check, Copy, KeyRound, Menu, MoreHorizontal, Plus, RotateCw, Trash2 } from 'lucide-react';
import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { toast } from 'sonner';
import { cn } from '@/lib/utils';
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter,
  AlertDialogHeader, AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { Avatar, AvatarFallback } from '@/components/ui/avatar';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { Field, FieldError, FieldLabel } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { InputGroup, InputGroupAddon, InputGroupInput, InputGroupText } from '@/components/ui/input-group';
import { Separator } from '@/components/ui/separator';
import { Skeleton } from '@/components/ui/skeleton';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { admin, LOCAL_PART, type AdminUser, type DnsRecord } from './adminApi';
import { initials } from './util';

type Tab = 'users' | 'domain';
const mb = (n?: number) => (n === undefined ? '—' : n < 1024 * 1024 ? `${Math.max(0, Math.round(n / 1024))} KB` : n < 1024 ** 3 ? `${(n / 1024 / 1024).toFixed(1)} MB` : `${(n / 1024 ** 3).toFixed(1)} GB`);
const err = (e: unknown) => (e instanceof Error ? e.message : 'Something went wrong.');

function CopyButton({ text, label = 'Copy', withText = false }: { text: string; label?: string; withText?: boolean }) {
  const [done, setDone] = useState(false);
  return (
    <Button type="button" variant="ghost" size={withText ? 'sm' : 'icon-sm'} aria-label={`${label}: ${text.slice(0, 40)}`}
      onClick={() => { void navigator.clipboard.writeText(text).then(() => { setDone(true); setTimeout(() => setDone(false), 1500); }); }}>
      {done ? <Check /> : <Copy />}{withText && (done ? 'Copied' : label)}
    </Button>
  );
}

/** Shown once after create or reset: the only time the temporary password is visible. */
function Secret({ title, email, password, onDone }: { title: string; email: string; password: string; onDone: () => void }) {
  return (
    <Dialog open onOpenChange={(o) => !o && onDone()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>Share this temporary password with <b className="text-foreground">{email}</b> through a channel you trust. It won’t be shown again.</DialogDescription>
        </DialogHeader>
        <div className="secret flex items-center justify-between gap-2 rounded-lg border bg-muted px-3 py-2">
          <code className="font-mono text-sm break-all">{password}</code>
          <CopyButton text={password} withText />
        </div>
        <DialogFooter><Button onClick={onDone}>Done</Button></DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function AddUser({ domain, onCreated, onClose }: { domain: string; onCreated: (u: AdminUser, pw: string) => void; onClose: () => void }) {
  const [name, setName] = useState('');
  const [local, setLocal] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const valid = LOCAL_PART.test(local);
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!valid) { setError('Use letters, numbers, dots, dashes or underscores.'); return; }
    setBusy(true); setError(null);
    try { const r = await admin.create(local, name.trim()); onCreated(r.user, r.tempPassword); }
    catch (x) { setError(err(x)); setBusy(false); }
  };
  return (
    <Dialog open onOpenChange={(o) => !o && !busy && onClose()}>
      <DialogContent>
        <form onSubmit={submit} className="grid gap-4">
          <DialogHeader>
            <DialogTitle>Add a person</DialogTitle>
            <DialogDescription>They get a mailbox on {domain} and a temporary password to sign in.</DialogDescription>
          </DialogHeader>
          <Field>
            <FieldLabel htmlFor="a-name">Full name</FieldLabel>
            <Input id="a-name" autoFocus value={name} onChange={(e) => setName(e.target.value)} placeholder="Grace Uwase" required />
          </Field>
          <Field>
            <FieldLabel htmlFor="a-local">Email address</FieldLabel>
            <InputGroup>
              <InputGroupInput id="a-local" value={local} onChange={(e) => setLocal(e.target.value.toLowerCase().replace(/\s/g, ''))} placeholder="grace" spellCheck={false} autoComplete="off" aria-invalid={local && !valid ? true : undefined} />
              <InputGroupAddon align="inline-end"><InputGroupText>@{domain}</InputGroupText></InputGroupAddon>
            </InputGroup>
          </Field>
          {error && <FieldError role="alert">{error}</FieldError>}
          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose} disabled={busy}>Cancel</Button>
            <Button type="submit" disabled={busy || !name.trim() || !local}>{busy ? 'Adding…' : 'Add person'}</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function RemoveUser({ user, onRemoved, onClose }: { user: AdminUser; onRemoved: () => void; onClose: () => void }) {
  const [typed, setTyped] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const ready = typed.trim().toLowerCase() === user.email.toLowerCase();
  const submit = async () => {
    setBusy(true); setError(null);
    try { await admin.remove(user.id, typed.trim()); onRemoved(); }
    catch (x) { setError(err(x)); setBusy(false); }
  };
  return (
    <AlertDialog open onOpenChange={(o) => !o && !busy && onClose()}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>Remove {user.name || user.email}?</AlertDialogTitle>
          <AlertDialogDescription>Their mailbox and all of its mail will be permanently deleted. This can’t be undone.</AlertDialogDescription>
        </AlertDialogHeader>
        <Field>
          <FieldLabel htmlFor="r-confirm">Type <b>{user.email}</b> to confirm</FieldLabel>
          <Input id="r-confirm" autoFocus value={typed} onChange={(e) => setTyped(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter' && ready && !busy) { e.preventDefault(); void submit(); } }} spellCheck={false} autoComplete="off" />
        </Field>
        {error && <FieldError role="alert">{error}</FieldError>}
        <AlertDialogFooter>
          <AlertDialogCancel disabled={busy}>Cancel</AlertDialogCancel>
          <AlertDialogAction variant="destructive" className="remove-confirm" disabled={busy || !ready} onClick={(e) => { e.preventDefault(); void submit(); }}>{busy ? 'Removing…' : 'Remove permanently'}</AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}

function Rows({ n, cols }: { n: number; cols: number }) {
  return (
    <div className="grid gap-2" aria-busy="true" aria-label="Loading">
      {Array.from({ length: n }, (_, i) => (
        <div key={i} className="grid gap-4" style={{ gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))` }}>
          {Array.from({ length: cols }, (_, j) => <Skeleton key={j} className="h-9" />)}
        </div>
      ))}
    </div>
  );
}

const STATUS: Record<DnsRecord['status'], { label: string; variant: 'secondary' | 'outline' | 'destructive' }> = {
  ok: { label: 'Verified', variant: 'secondary' },
  missing: { label: 'Not found', variant: 'destructive' },
  unknown: { label: 'Not checked', variant: 'outline' },
};

interface Props { me: string; domain: string; onBack: () => void; onOpenNav: () => void }

export function Admin({ me, domain, onBack, onOpenNav }: Props) {
  const [tab, setTab] = useState<Tab>('users');
  const [users, setUsers] = useState<AdminUser[] | null>(null);
  const [dns, setDns] = useState<DnsRecord[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const [removing, setRemoving] = useState<AdminUser | null>(null);
  const [secret, setSecret] = useState<{ title: string; email: string; password: string } | null>(null);

  const loadUsers = useCallback(() => { setError(null); admin.users().then(setUsers).catch((e) => setError(err(e))); }, []);
  const loadDns = useCallback(() => {
    setDns(null); setError(null);
    // Order records the way people set them up: receive (MX), authorise (SPF), sign (DKIM), enforce (DMARC).
    const rank = (r: DnsRecord) => (r.type === 'MX' ? 0 : /spf1/i.test(r.value) ? 1 : /DKIM1/i.test(r.value) ? 2 : /DMARC1/i.test(r.value) ? 3 : 4);
    admin.dns().then((d) => setDns([...d.records].sort((a, b) => rank(a) - rank(b)))).catch((e) => setError(err(e)));
  }, []);
  useEffect(() => { loadUsers(); }, [loadUsers]);
  useEffect(() => { if (tab === 'domain' && dns === null) loadDns(); }, [tab, dns, loadDns]);

  const reset = async (u: AdminUser) => {
    try { const r = await admin.reset(u.id); setSecret({ title: 'Password reset', email: u.email, password: r.tempPassword }); }
    catch (e) { toast.error(err(e)); }
  };
  const okCount = dns?.filter((r) => r.status === 'ok').length ?? 0;
  const isMe = (u: AdminUser) => u.email.toLowerCase() === me.toLowerCase();

  return (
    <section className="admin flex h-full flex-col bg-background" aria-label="Workspace admin">
      <header className="flex h-[52px] shrink-0 items-center gap-2 px-4">
        <Button variant="ghost" size="icon" className="md:hidden" onClick={onOpenNav} aria-label="Open folders"><Menu /></Button>
        <Button variant="ghost" size="icon" className="max-md:hidden" onClick={onBack} aria-label="Back to mail" title="Back to mail"><ArrowLeft /></Button>
        <h1 className="text-xl font-medium tracking-[-0.02em]">Workspace admin</h1>
        <span className="font-mono text-xs text-muted-foreground">{domain}</span>
      </header>
      <Separator />

      <Tabs value={tab} onValueChange={(v) => setTab(v as Tab)} className="min-h-0 flex-1 gap-0">
        <div className="px-4 pt-3">
          <TabsList variant="line" className="admin-tabs">
            <TabsTrigger value="users">People{users ? <Badge variant="secondary" className="tab-n">{users.length}</Badge> : null}</TabsTrigger>
            <TabsTrigger value="domain">Domain &amp; DNS</TabsTrigger>
          </TabsList>
        </div>
        <Separator className="mt-1" />

        <div className="admin-body min-h-0 flex-1 overflow-y-auto p-4">
          <TabsContent value="users" className="grid gap-4">
          {error ? <div className="state flex flex-col items-start gap-2 rounded-lg border bg-card p-4" role="alert">
              <b className="font-medium">Couldn’t load this page</b>
              <span className="text-sm text-muted-foreground">{error}</span>
              <Button variant="outline" size="sm" onClick={() => (tab === 'users' ? loadUsers() : loadDns())}>Try again</Button>
            </div> : (
            <>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-sm text-muted-foreground">Everyone with a mailbox on {domain}.</p>
                <Button onClick={() => setAdding(true)}><Plus /> Add person</Button>
              </div>
              {users === null ? <Rows n={3} cols={3} /> : (
                <div className="rounded-lg border bg-card">
                  <Table className="people">
                    <TableHeader>
                      <TableRow>
                        <TableHead>Name</TableHead>
                        <TableHead className="max-md:hidden">Email</TableHead>
                        <TableHead className="text-right max-md:hidden">Storage</TableHead>
                        <TableHead className="w-10"><span className="sr-only">Actions</span></TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {users.map((u) => (
                        <TableRow key={u.id}>
                          <TableCell>
                            <span className="flex items-center gap-2">
                              <Avatar size="sm"><AvatarFallback>{initials(u.name || u.email)}</AvatarFallback></Avatar>
                              <span className="min-w-0">
                                <span className="font-medium">{u.name || '—'}</span>
                                <span className="block truncate text-xs text-muted-foreground md:hidden">{u.email}</span>
                              </span>
                              {isMe(u) && <Badge variant="outline" className="you">You</Badge>}
                            </span>
                          </TableCell>
                          <TableCell className="text-muted-foreground max-md:hidden">{u.email}</TableCell>
                          <TableCell className="text-right text-muted-foreground max-md:hidden">{mb(u.usedBytes)}{u.quotaBytes ? ` / ${mb(u.quotaBytes)}` : ''}</TableCell>
                          <TableCell className="row-actions">
                            <DropdownMenu>
                              <DropdownMenuTrigger asChild>
                                <Button variant="ghost" size="icon-sm" aria-label={`Actions for ${u.email}`}><MoreHorizontal /></Button>
                              </DropdownMenuTrigger>
                              <DropdownMenuContent align="end" className="row-menu">
                                <DropdownMenuItem onSelect={() => void reset(u)}><KeyRound /> Reset password</DropdownMenuItem>
                                {!isMe(u) && <DropdownMenuItem variant="destructive" onSelect={() => setRemoving(u)}><Trash2 /> Remove</DropdownMenuItem>}
                              </DropdownMenuContent>
                            </DropdownMenu>
                          </TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </div>
              )}
            </>
          )}
          </TabsContent>

          <TabsContent value="domain" className="grid gap-4">
          {error ? <div className="state flex flex-col items-start gap-2 rounded-lg border bg-card p-4" role="alert">
              <b className="font-medium">Couldn’t load this page</b>
              <span className="text-sm text-muted-foreground">{error}</span>
              <Button variant="outline" size="sm" onClick={() => (tab === 'users' ? loadUsers() : loadDns())}>Try again</Button>
            </div> : (
            <>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="max-w-prose text-sm text-muted-foreground">Add these records at your domain registrar so mail to and from {domain} is delivered and trusted.{dns ? ` ${okCount} of ${dns.length} verified.` : ''}</p>
                <Button variant="outline" onClick={loadDns}><RotateCw /> Check again</Button>
              </div>
              {dns === null ? <Rows n={4} cols={3} /> : (
                <div className="dns-list rounded-lg border bg-card">
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead>Type</TableHead>
                        <TableHead>Host</TableHead>
                        <TableHead>Value</TableHead>
                        <TableHead>Status</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {dns.map((r, i) => (
                        <TableRow key={`${r.type}-${r.name}-${i}`} className="align-top">
                          <TableCell>
                            <span className="dns-type font-mono text-xs font-medium">{r.type}</span>
                            <span className="block text-xs text-muted-foreground">{r.purpose}</span>
                          </TableCell>
                          <TableCell>
                            <span className="flex items-start gap-1">
                              <code className="font-mono text-xs break-all whitespace-normal">{r.name}</code>
                              <CopyButton text={r.name} label="Copy host" />
                            </span>
                          </TableCell>
                          <TableCell className="max-w-xs md:max-w-md">
                            <span className="flex items-start gap-1">
                              <code className="font-mono text-xs break-all whitespace-normal">{r.value}</code>
                              <CopyButton text={r.value} label="Copy value" />
                            </span>
                          </TableCell>
                          <TableCell><Badge variant={STATUS[r.status].variant} className={cn('dns-status', r.status)}>{STATUS[r.status].label}</Badge></TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </div>
              )}
            </>
          )}
          </TabsContent>
        </div>
      </Tabs>

      {adding && <AddUser domain={domain} onClose={() => setAdding(false)} onCreated={(u, pw) => { setAdding(false); setSecret({ title: `${u.name || u.email} added`, email: u.email, password: pw }); loadUsers(); }} />}
      {removing && <RemoveUser user={removing} onClose={() => setRemoving(null)} onRemoved={() => { toast(`${removing.email} removed`); setRemoving(null); loadUsers(); }} />}
      {secret && <Secret {...secret} onDone={() => setSecret(null)} />}
    </section>
  );
}
