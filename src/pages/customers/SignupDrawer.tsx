import { useState } from 'react';
import { Link } from 'react-router';
import { Ban, CheckCheck, ExternalLink, MailCheck } from 'lucide-react';
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '@/components/ui/sheet';
import { Label } from '@/components/ui/label';
import { RadioGroup, RadioGroupItem } from '@/components/ui/radio-group';
import { Button } from '@/components/ui/button';
import { DefList, Section } from '@/components/PageHeader';
import { Timeline } from '@/components/Timeline';
import { ConfirmDialog, type ConfirmSpec } from '@/components/ConfirmDialog';
import { CodeReveal, type RevealedCode } from '@/components/CodeReveal';
import { GatedButton } from '@/components/Gate';
import { ErrorState, Spinner } from '@/components/Feedback';
import { SignupStatusPill, Pill } from '@/components/Pill';
import { Skeleton } from '@/components/ui/skeleton';
import { api } from '@/lib/api/endpoints';
import { ApiError } from '@/lib/api/client';
import { qk, useAction, useSignup } from '@/lib/api/hooks';
import type { SignupDetail } from '@/lib/api/types';
import { CHOICE_LABEL, PROOF_LABEL, PROVIDER_LABEL, actionLabel } from '@/lib/labels';
import { SIGNUP_ERROR, idleFor, isStuck, stageLabel } from '@/lib/onboarding';
import { formatDateTime } from '@/lib/format';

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

const dash = (v: string | number | null | undefined) => (v === null || v === undefined || v === '' ? '—' : String(v));
/** The API's refusal codes become plain sentences before they reach a toast or dialog. */
async function humane<T>(p: Promise<T>): Promise<T> {
  try { return await p; } catch (e) { if (e instanceof ApiError && SIGNUP_ERROR[e.code]) throw new ApiError(e.status, e.code, SIGNUP_ERROR[e.code]!, e.requestId); throw e; }
}

function DrawerBody({ s }: { s: SignupDetail }) {
  const [confirm, setConfirm] = useState<'block' | 'approve' | null>(null);
  const [blockKind, setBlockKind] = useState<'email' | 'domain'>('email');
  const [code, setCode] = useState<RevealedCode | null>(null);
  const inv = [qk.signup(s.id), ['signups'], ['nav-badge'], qk.overview, qk.invites, ['audit']];
  const resend = useAction(() => humane(api.signups.resend(s.id)), { success: (r) => r.delivery === 'sent' ? `Resume link emailed to ${r.sentTo}.` : `Resume link created for ${r.sentTo}, but only logged: this environment does not send mail.`, invalidate: inv });
  const approve = useAction(() => humane(api.signups.approve(s.id)), { success: 'Approved. An invite code was created.', invalidate: inv, toastError: false });
  const block = useAction((v: { kind: 'email' | 'domain'; note: string }) => humane(api.signups.block(s.id, v.kind, v.note)), { success: (r) => `Blocked ${r.value}.`, invalidate: [...inv, qk.blocklist], toastError: false });

  const done = s.status === 'completed';
  const canResend = !done && s.status !== 'waitlist' && s.status !== 'approved';
  const canApprove = s.status === 'waitlist';
  const stuck = isStuck(s);
  const spec: ConfirmSpec = confirm === 'block'
    ? { title: `Block ${blockKind === 'email' ? s.contact : (s.domain ?? s.contact.split('@')[1] ?? 'this domain')}?`, description: 'Signups from it are refused from now on, as a contact address or as an organization domain. You can remove the block later under Blocks & suspensions. This is recorded in the audit log.', confirmLabel: 'Block', destructive: true, reason: { label: 'Note', placeholder: 'e.g. Abuse report, fraud review' }, onConfirm: ({ reason }) => block.mutateAsync({ kind: blockKind, note: reason }),
        children: (
          <RadioGroup value={blockKind} onValueChange={(v) => setBlockKind(v as 'email' | 'domain')} aria-label="What to block" className="gap-2">
            <div className="flex items-center gap-2"><RadioGroupItem id="bk-email" value="email" /><Label htmlFor="bk-email">This contact address ({s.contact})</Label></div>
            <div className="flex items-center gap-2"><RadioGroupItem id="bk-domain" value="domain" /><Label htmlFor="bk-domain">The domain ({s.domain ?? s.contact.split('@')[1]})</Label></div>
          </RadioGroup>) }
    : { title: `Approve ${s.contact}?`, description: 'Creates a one-time invite code (valid 30 days) and emails it to the contact address. The code is also shown to you once.', confirmLabel: 'Approve and send code', onConfirm: async () => { const r = await approve.mutateAsync(); setCode({ code: r.code, delivery: r.delivery, sentTo: r.sentTo }); } };

  return (
    <>
      <SheetHeader className="border-b pe-12">
        <SheetTitle className="break-all text-base">{s.contact}</SheetTitle>
        <SheetDescription asChild><div className="flex flex-wrap items-center gap-2"><SignupStatusPill status={s.status} /><span className="text-xs">{stageLabel(s.step)}</span>{stuck && <Pill tone="warn" dot={false}>Stuck for {idleFor(s.lastActivityAt)}</Pill>}</div></SheetDescription>
        <div className="mt-3 flex flex-wrap gap-2" role="group" aria-label="Signup actions">
          {canResend && <GatedButton perm="signups.resend" variant="outline" size="sm" onClick={() => resend.mutate()} disabled={resend.isPending}>{resend.isPending ? <Spinner /> : <MailCheck />}Resend resume link</GatedButton>}
          {canApprove && <GatedButton perm="signups.approve" size="sm" onClick={() => setConfirm('approve')}><CheckCheck />Approve</GatedButton>}
          {!done && <GatedButton perm="blocks.manage" variant="destructive" size="sm" onClick={() => { setBlockKind('email'); setConfirm('block'); }}><Ban />Block</GatedButton>}
          {s.workspaceId && <Button variant="outline" size="sm" asChild><Link to={`/organizations/${s.workspaceId}`}><ExternalLink />Open organization</Link></Button>}
        </div>
      </SheetHeader>
      <div className="grid gap-4 p-4">
        {s.contested && <div className="flex flex-wrap items-center gap-2" aria-label="Flags"><span className="text-xs font-medium text-muted-foreground">Flags</span><Pill tone="warn">Domain contested</Pill></div>}
        <Section title="Contact" id="contact"><div className="p-4"><DefList items={[
          { label: 'Name', value: dash(s.name) }, { label: 'Role', value: dash(s.title) }, { label: 'Phone', value: dash(s.phone) }, { label: 'Email', value: s.contact },
        ]} /></div></Section>
        <Section title="Company" description="What they entered" id="company"><div className="p-4">{s.company ? <DefList items={[
          { label: 'Company', value: s.company.companyName }, { label: 'Website', value: dash(s.company.website) }, { label: 'Team size', value: dash(s.company.size) }, { label: 'Industry', value: dash(s.company.industry) },
          { label: 'Current email', value: PROVIDER_LABEL[s.company.currentProvider] ?? dash(s.company.currentProvider) }, { label: 'Planned mailboxes', value: dash(s.company.plannedMailboxes) },
        ]} /> : <p className="text-sm text-muted-foreground">They have not reached the company step.</p>}</div></Section>
        <Section title="Domain" id="domain"><div className="p-4"><DefList items={[
          { label: 'Choice', value: s.domainChoice ? CHOICE_LABEL[s.domainChoice] : '—' }, { label: 'Domain', value: <span className="font-mono text-xs">{dash(s.domain)}</span> }, { label: 'Mailbox', value: <span className="font-mono text-xs">{dash(s.mailbox)}</span> },
          { label: 'Proof', value: s.proof ? PROOF_LABEL[s.proof] : 'Not proven' }, { label: 'Contested', value: s.contested ? 'Yes' : 'No' }, { label: 'Invite code', value: s.inviteCode ? <span className="font-mono text-xs">…{s.inviteCode}</span> : '—' },
        ]} /></div></Section>
        <Section title="Dates" id="dates"><div className="p-4"><DefList items={[
          { label: 'Started', value: formatDateTime(s.createdAt) }, { label: 'Email verified', value: s.verified ? formatDateTime(s.verifiedTs ? new Date(s.verifiedTs > 1e12 ? s.verifiedTs : s.verifiedTs * 1000).toISOString() : null) : 'Not yet' },
          { label: 'Last activity', value: formatDateTime(s.lastActivityAt) }, { label: 'Completed', value: formatDateTime(s.completedAt) },
        ]} /></div></Section>
        <Section title="Timeline" description="Events for this signup" id="timeline"><Timeline events={(s.events ?? []).map((e, i) => ({ id: `${i}`, at: e.at, title: actionLabel(e.action), detail: [e.target, e.result && e.result !== 'ok' ? e.result : ''].filter(Boolean).join(' · ') || null, actor: null, kind: 'system' as const }))} empty="No events recorded." /></Section>
      </div>
      <ConfirmDialog open={confirm !== null} onOpenChange={(o) => !o && setConfirm(null)} spec={spec} />
      <CodeReveal reveal={code} onClose={() => setCode(null)} title="Approved" />
    </>
  );
}
