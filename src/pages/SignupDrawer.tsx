import { useState } from 'react';
import { Link } from 'react-router';
import { Ban, CheckCheck, ExternalLink, KeyRound, MailCheck } from 'lucide-react';
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '@/components/ui/sheet';
import { Button } from '@/components/ui/button';
import { DefList, Section } from '@/components/PageHeader';
import { Timeline } from '@/components/Timeline';
import { ConfirmDialog, type ConfirmSpec } from '@/components/ConfirmDialog';
import { CodeReveal } from '@/components/CodeReveal';
import { ErrorState, Spinner } from '@/components/Feedback';
import { SignupStatusPill, Pill } from '@/components/Pill';
import { Skeleton } from '@/components/ui/skeleton';
import { api } from '@/lib/api/endpoints';
import { qk, useAction, useSignup } from '@/lib/api/hooks';
import type { CreatedInviteCode, SignupDetail } from '@/lib/api/types';
import { formatDateTime, humanize } from '@/lib/format';

export function SignupDrawer({ id, onClose }: { id: string | null; onClose: () => void }) {
  const q = useSignup(id);
  return (
    <Sheet open={!!id} onOpenChange={(o) => { if (!o) onClose(); }}>
      <SheetContent className="w-full overflow-y-auto sm:max-w-xl" aria-describedby={undefined}>
        {q.isPending ? (
          <div className="grid gap-4 p-4" role="status" aria-label="Loading"><SheetTitle className="sr-only">Loading signup</SheetTitle><Skeleton className="h-6 w-64" /><Skeleton className="h-4 w-40" /><Skeleton className="mt-6 h-40 w-full" /></div>
        ) : q.isError ? (
          <div className="p-4 pt-12"><SheetTitle className="sr-only">Signup</SheetTitle><ErrorState error={q.error} onRetry={() => void q.refetch()} retrying={q.isFetching} /></div>
        ) : <DrawerBody s={q.data} />}
      </SheetContent>
    </Sheet>
  );
}

function DrawerBody({ s }: { s: SignupDetail }) {
  const [confirm, setConfirm] = useState<'block' | 'approve' | null>(null);
  const [code, setCode] = useState<CreatedInviteCode | null>(null);
  const inv = [qk.signup(s.id), ['signups'], qk.overview];
  const resend = useAction(() => api.signups.resend(s.id), { success: `Verification email sent to ${s.email}.`, invalidate: inv });
  const approve = useAction(() => api.signups.approve(s.id), { success: `Approved ${s.email}.`, invalidate: inv, toastError: false });
  const block = useAction((reason: string) => api.signups.block(s.id, reason), { success: `Blocked ${s.email}.`, invalidate: inv, toastError: false });
  const invite = useAction(() => api.signups.inviteCode(s.id), { success: 'Invite code created.', invalidate: [['settings']] });

  const canResend = !s.email_verified && s.status !== 'blocked' && s.status !== 'completed';
  const canApprove = s.status === 'pending_review';
  const canInvite = s.status !== 'blocked' && s.status !== 'completed';
  const canBlock = s.status !== 'blocked' && s.status !== 'completed';
  const spec: ConfirmSpec = confirm === 'block'
    ? { title: `Block ${s.email}?`, description: 'The signup cannot continue and the address is rejected if it tries again. This is recorded in the audit log.', confirmLabel: 'Block signup', destructive: true, reason: { label: 'Reason', required: true, placeholder: 'e.g. Disposable address, fraud review' }, onConfirm: ({ reason }) => block.mutateAsync(reason) }
    : { title: `Approve ${s.email}?`, description: 'They will be able to finish creating their workspace.', confirmLabel: 'Approve signup', onConfirm: () => approve.mutateAsync() };

  return (
    <>
      <SheetHeader className="border-b pe-12">
        <SheetTitle className="break-all text-base">{s.email}</SheetTitle>
        <SheetDescription asChild><div className="flex flex-wrap items-center gap-2"><SignupStatusPill status={s.status} /><span className="font-mono text-xs">{s.id}</span></div></SheetDescription>
        <div className="mt-3 flex flex-wrap gap-2" role="group" aria-label="Signup actions">
          {canResend && <Button variant="outline" size="sm" onClick={() => resend.mutate()} disabled={resend.isPending}>{resend.isPending ? <Spinner /> : <MailCheck />}Resend verification</Button>}
          {canApprove && <Button size="sm" onClick={() => setConfirm('approve')}><CheckCheck />Approve</Button>}
          {canInvite && <Button variant="outline" size="sm" onClick={() => invite.mutate(undefined, { onSuccess: setCode })} disabled={invite.isPending}>{invite.isPending ? <Spinner /> : <KeyRound />}Issue invite code</Button>}
          {canBlock && <Button variant="destructive" size="sm" onClick={() => setConfirm('block')}><Ban />Block</Button>}
          {s.workspace_id && <Button variant="outline" size="sm" asChild><Link to={`/workspaces/${s.workspace_id}`}><ExternalLink />Open workspace</Link></Button>}
          {!canResend && !canApprove && !canInvite && !canBlock && !s.workspace_id && <p className="text-sm text-muted-foreground">No actions available for this signup.</p>}
        </div>
      </SheetHeader>
      <div className="grid gap-4 p-4">
        {s.flags.length > 0 && <div className="flex flex-wrap items-center gap-2" aria-label="Risk flags"><span className="text-xs font-medium text-muted-foreground">Flags</span>{s.flags.map((f) => <Pill key={f} tone="warn">{f}</Pill>)}</div>}
        <Section title="Answers" description="Everything they entered, in order" id="answers"><div className="p-4"><DefList items={s.answers.map((a) => ({ label: a.label, value: a.value }))} /></div></Section>
        <Section title="Details" id="details"><div className="p-4"><DefList items={[
          { label: 'Email verified', value: s.email_verified ? 'Yes' : 'No' }, { label: 'Furthest step', value: humanize(s.last_step) }, { label: 'Source', value: s.source ?? '—' },
          { label: 'Country', value: s.country ?? '—' }, { label: 'Started', value: formatDateTime(s.started_at) }, { label: 'Last activity', value: formatDateTime(s.last_activity_at) },
          { label: 'IP address', value: <span className="font-mono text-xs">{s.ip ?? '—'}</span> }, { label: 'Browser', value: s.user_agent ?? '—' }, { label: 'Verification emails resent', value: String(s.resend_count) },
        ]} /></div></Section>
        <Section title="Timeline" id="timeline"><Timeline events={s.timeline} /></Section>
      </div>
      <ConfirmDialog open={confirm !== null} onOpenChange={(o) => !o && setConfirm(null)} spec={spec} />
      <CodeReveal code={code} onClose={() => setCode(null)} />
    </>
  );
}
