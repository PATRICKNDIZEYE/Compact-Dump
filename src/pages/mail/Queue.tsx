import { useState } from 'react';
import { Link } from 'react-router';
import { RefreshCw, RotateCw, X } from 'lucide-react';
import { PageHeader, Section, DefList } from '@/components/PageHeader';
import { TrendChart } from '@/components/charts/Charts';
import { ConfirmDialog } from '@/components/ConfirmDialog';
import { Kpi } from '@/components/Kpi';
import { EmptyState, Spinner } from '@/components/Feedback';
import { GatedButton } from '@/components/Gate';
import { Pill, type Tone } from '@/components/Pill';
import { V2State } from '@/components/V2State';
import { Button } from '@/components/ui/button';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '@/components/ui/sheet';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { useAction } from '@/lib/api/hooks';
import { STATUS_LABEL, errorType, formatAge, queueApi, sharePct, useQueue, useQueueMessage, useQueueMessages, type QueuedMessage, type QueueSummary, type RecipientStatus } from '@/lib/api/v2/mail';
import { formatBytes, formatDateTime, formatNumber, formatRelative } from '@/lib/format';
import { useUrlState } from '@/lib/use-url-state';

const TONE: Record<RecipientStatus, Tone> = { scheduled: 'neutral', completed: 'ok', temporary_failure: 'warn', permanent_failure: 'bad' };
const STATUSES: RecipientStatus[] = ['temporary_failure', 'scheduled', 'permanent_failure'];
const hhmm = (iso: string) => { const d = new Date(iso); return `${String(d.getUTCHours()).padStart(2, '0')}:${String(d.getUTCMinutes()).padStart(2, '0')} UTC`; };

function Messages() {
  const { get, set } = useUrlState(['domain', 'status']);
  const status = (STATUSES as string[]).includes(get('status')) ? (get('status') as RecipientStatus) : undefined; const domain = get('domain') || undefined;
  const q = useQueueMessages({ domain, status, limit: 50 }); const open = get('message');
  return (
    <Section title="Queued messages" description="Envelope and delivery state only. Message content is never shown here." id="messages">
      <div className="flex flex-wrap items-center gap-2 border-b p-3" role="search" aria-label="Filter queued messages">
        <Select value={status ?? 'any'} onValueChange={(v) => set({ status: v === 'any' ? null : v })}><SelectTrigger size="sm" className="w-56" aria-label="Delivery state"><SelectValue /></SelectTrigger>
          <SelectContent><SelectItem value="any">Any state</SelectItem>{STATUSES.map((s) => <SelectItem key={s} value={s}>{STATUS_LABEL[s]}</SelectItem>)}</SelectContent></Select>
        {domain && <Button variant="outline" size="sm" onClick={() => set({ domain: null })}>Destination: <span className="font-mono">{domain}</span><X /></Button>}
      </div>
      <V2State q={q} what="Queued messages">{(d) => d.messages.length === 0 ? <EmptyState title="No queued messages match" body="Clear a filter to see more." /> : (
        <>
          <Table><caption className="sr-only">Queued messages, {d.matched} match</caption>
            <TableHeader><TableRow><TableHead>Sender</TableHead><TableHead>Organization</TableHead><TableHead>Recipients</TableHead><TableHead>State</TableHead><TableHead className="text-end">Waiting</TableHead><TableHead>Next attempt</TableHead></TableRow></TableHeader>
            <TableBody>{d.messages.map((m) => { const r = m.recipients[0]; return (
              <TableRow key={m.id} data-message={m.id} className="cursor-pointer" onClick={() => set({ message: m.id }, { replace: false })}>
                <TableCell className="max-w-64"><button type="button" className="block max-w-full truncate text-start font-medium hover:underline" onClick={(e) => { e.stopPropagation(); set({ message: m.id }, { replace: false }); }} aria-label={`Open queued message from ${m.sender}`}>{m.sender}</button></TableCell>
                <TableCell>{m.senderOrganization?.name ?? <span className="text-ink-4">Unknown</span>}</TableCell>
                <TableCell className="max-w-56"><span className="block truncate font-mono text-xs">{r?.address}{m.recipients.length > 1 && ` +${m.recipients.length - 1}`}</span></TableCell>
                <TableCell>{r && <Pill tone={TONE[r.status]}>{STATUS_LABEL[r.status]}</Pill>}</TableCell>
                <TableCell className="tnum text-end text-ink-2" title={m.createdAt ? formatDateTime(m.createdAt) : undefined}>{formatAge(m.ageSeconds)}</TableCell>
                <TableCell className="whitespace-nowrap text-ink-2" title={m.nextRetry ? formatDateTime(m.nextRetry) : undefined}>{m.nextRetry ? formatRelative(m.nextRetry) : '—'}</TableCell>
              </TableRow>); })}</TableBody></Table>
          <p className="border-t px-3 py-2 text-xs text-muted-foreground">Showing {d.messages.length} of {formatNumber(d.matched)} matching, oldest first. The queue holds {formatNumber(d.total)} messages.</p>
        </>)}</V2State>
      <MessageDrawer id={open || null} onClose={() => set({ message: null }, { replace: false })} />
    </Section>
  );
}

function MessageDrawer({ id, onClose }: { id: string | null; onClose: () => void }) {
  const q = useQueueMessage(id); const [cancel, setCancel] = useState(false);
  const inv = [['v2', 'queue']];
  const retry = useAction(() => queueApi.retry(id!), { success: (r) => (r.message ? 'Retry scheduled for now.' : 'Delivered at once.'), invalidate: inv });
  const cancelIt = useAction((reason: string) => queueApi.cancel(id!, reason), { success: 'Message cancelled. The sender is not told.', invalidate: [...inv, ['audit']], toastError: false });
  const m: QueuedMessage | null = q.data?.available ? q.data.data.message : null;
  return (
    <Sheet open={!!id} onOpenChange={(o) => { if (!o) onClose(); }}>
      <SheetContent className="w-full overflow-y-auto sm:max-w-xl" aria-describedby={undefined}>
        {q.isPending ? <div className="p-4 pt-12" role="status"><SheetTitle className="sr-only">Loading</SheetTitle><Spinner /></div>
          : !m ? <div className="p-4 pt-12"><SheetTitle>Message not found</SheetTitle><p className="mt-2 text-sm text-muted-foreground">It is no longer queued: it was delivered, failed for good or cancelled.</p></div> : (
          <>
            <SheetHeader className="border-b pe-12"><SheetTitle className="break-all text-base">From {m.sender}</SheetTitle><SheetDescription>Envelope and delivery state only. The subject, body and attachments are never shown.</SheetDescription>
              <div className="mt-3 flex gap-2"><GatedButton perm="queue.manage" size="sm" variant="outline" onClick={() => retry.mutate()} disabled={retry.isPending}><RotateCw />Retry now</GatedButton><GatedButton perm="queue.manage" size="sm" variant="destructive" onClick={() => setCancel(true)}>Cancel message</GatedButton></div></SheetHeader>
            <div className="grid gap-4 p-4">
              <Section title="Message" id="msg"><div className="p-4"><DefList items={[{ label: 'Organization', value: m.senderOrganization ? <Link className="text-brand hover:underline" to={`/organizations/${m.senderOrganization.id}`}>{m.senderOrganization.name}</Link> : 'Unknown' }, { label: 'Queued', value: m.createdAt ? `${formatDateTime(m.createdAt)} (${formatAge(m.ageSeconds)} ago)` : '—' }, { label: 'Next attempt', value: m.nextRetry ? formatDateTime(m.nextRetry) : '—' }, { label: 'Size', value: formatBytes(m.size) }, { label: 'Queue id', value: <span className="font-mono text-xs">{m.id}</span> }]} /></div></Section>
              <Section title={`Recipients (${m.recipients.length})`} id="rcpts"><ul className="divide-y">{m.recipients.map((r) => (
                <li key={r.address} className="grid gap-1 px-4 py-3"><p className="flex flex-wrap items-center gap-2 text-sm"><span className="font-mono text-xs">{r.address}</span><Pill tone={TONE[r.status]}>{STATUS_LABEL[r.status]}</Pill></p>
                  <p className="text-sm text-muted-foreground">{errorType(r.lastError?.type)}{r.lastError?.response ? `: ${r.lastError.response}` : ''}</p>
                  <p className="text-xs text-ink-4">Attempt {r.retryCount}{r.retryDue ? ` · next ${formatRelative(r.retryDue)}` : ''}{r.expiresAt ? ` · gives up ${formatRelative(r.expiresAt)}` : ''}{r.lastError?.remoteHost ? ` · ${r.lastError.remoteHost}` : ''}{r.lastError?.enhanced ? ` · ${r.lastError.enhanced}` : ''}</p></li>))}</ul></Section>
            </div>
            <ConfirmDialog open={cancel} onOpenChange={setCancel} spec={{ title: 'Cancel this message?', description: 'No further attempts are made and the sender is not told. This is recorded in the audit log.', confirmLabel: 'Cancel message', destructive: true, reason: { label: 'Reason', required: true }, onConfirm: ({ reason }) => cancelIt.mutateAsync(reason).then(onClose) }} />
          </>)}
      </SheetContent>
    </Sheet>
  );
}

function Body({ d }: { d: QueueSummary }) {
  const { set } = useUrlState(['domain']); const l = d.live;
  if (!l.available) return <div className="grid gap-5"><p role="status" data-queue-unavailable className="rounded-md bg-warn-tint px-3 py-2 text-sm text-warn">The queue cannot be read right now. {l.reason}</p></div>;
  const top = l.byDestination[0]; const topShare = top ? sharePct(top.recipients, l.recipients) : 0;
  const series = d.history.map((h) => ({ date: h.at, value: h.messages }));
  return (
    <div className="grid gap-5">
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <Kpi id="queued" label="Messages queued" value={formatNumber(l.messages)} sub={`${formatNumber(l.recipients)} recipients${l.complete ? '' : ' (first ' + formatNumber(l.read) + ' read)'}`} />
        <Kpi id="deferred" label="Waiting to retry" value={formatNumber(l.deferred)} sub="Recipients the receiving server deferred" />
        <Kpi id="failed" label="Failed for good" value={formatNumber(l.failed)} sub="Recipients that will bounce" />
        <Kpi id="oldest" label="Oldest message waiting" value={formatAge(l.oldestAgeSeconds)} sub={top ? `Most are waiting for ${top.domain}` : undefined} />
      </div>
      {l.messages === 0 ? <div className="rounded-lg border bg-card"><EmptyState title="The queue is empty" body="Every outbound message has been handed to its destination." /></div> : <>
        {top && topShare >= 50 && l.recipients > 20 && <p role="status" data-queue-summary className="rounded-md bg-warn-tint px-3 py-2 text-sm text-warn">{topShare}% of the queue ({formatNumber(top.recipients)} recipients) is waiting for <b className="font-mono font-medium">{top.domain}</b>.{l.reasons[0] ? ` Most common reason: ${l.reasons[0].example}.` : ''}</p>}
        <Section title="Queue length" description={`Sampled every minute, kept 30 days. Showing ${series.length} samples.`} id="history"><div className="p-4"><TrendChart label="Messages queued" points={series} unit="samples" formatPoint={hhmm} /></div></Section>
        <div className="grid gap-5 xl:grid-cols-2">
          <Section title="Waiting by destination" description="Click a destination to list its messages" id="by-destination">
            <Table><caption className="sr-only">Queue by destination</caption><TableHeader><TableRow><TableHead>Destination</TableHead><TableHead className="text-end">Recipients</TableHead><TableHead className="text-end">Retrying</TableHead><TableHead className="w-36">Share</TableHead></TableRow></TableHeader>
              <TableBody>{l.byDestination.slice(0, 8).map((x) => (
                <TableRow key={x.domain} data-destination={x.domain}><TableCell><button type="button" className="font-mono text-xs font-medium hover:underline" onClick={() => set({ domain: x.domain })}>{x.domain}</button></TableCell><TableCell className="tnum text-end">{formatNumber(x.recipients)}</TableCell><TableCell className="tnum text-end text-ink-2">{formatNumber(x.deferred)}</TableCell>
                  <TableCell><div className="flex items-center gap-2"><span className="h-1.5 flex-1 rounded-full bg-muted" aria-hidden><span className="block h-full rounded-full bg-brand" style={{ width: `${sharePct(x.recipients, l.recipients)}%` }} /></span><span className="tnum w-9 text-end text-xs text-ink-2">{sharePct(x.recipients, l.recipients)}%</span></div></TableCell></TableRow>))}</TableBody></Table>
          </Section>
          <div className="grid content-start gap-5">
            <Section title="Why messages are waiting" id="reasons">
              <Table><caption className="sr-only">Deferral reasons</caption><TableHeader><TableRow><TableHead>What the receiving server said</TableHead><TableHead className="text-end">Recipients</TableHead></TableRow></TableHeader>
                <TableBody>{l.reasons.map((r) => <TableRow key={r.reason}><TableCell className="whitespace-normal">{r.example}<span className="block font-mono text-[11px] text-ink-4">{r.reason}</span></TableCell><TableCell className="tnum text-end">{formatNumber(r.recipients)}</TableCell></TableRow>)}</TableBody></Table>
            </Section>
            <Section title="Waiting by organization" id="by-org">
              <Table><caption className="sr-only">Queue by sending organization</caption><TableHeader><TableRow><TableHead>Organization</TableHead><TableHead className="text-end">Messages</TableHead><TableHead className="text-end">Share</TableHead></TableRow></TableHeader>
                <TableBody>{l.bySender.slice(0, 6).map((o, i) => <TableRow key={o.organization?.id ?? i}><TableCell>{o.organization ? <Link to={`/organizations/${o.organization.id}`} className="font-medium hover:underline">{o.organization.name}</Link> : <span className="text-ink-4">Unknown sender</span>}</TableCell><TableCell className="tnum text-end">{formatNumber(o.messages)}</TableCell><TableCell className="tnum text-end text-ink-2">{sharePct(o.messages, l.messages)}%</TableCell></TableRow>)}</TableBody></Table>
            </Section>
          </div>
        </div>
        <Messages />
      </>}
      <p className="text-xs text-muted-foreground">Checked <span title={formatDateTime(d.checkedAt)}>{formatRelative(d.checkedAt)}</span>. Refreshes every 30 seconds.</p>
    </div>
  );
}

export default function Queue() {
  const q = useQueue(24);
  return (
    <>
      <PageHeader title="Delivery & queue" description="Outbound mail in flight: how much is waiting, where it is going and why."
        actions={<Button variant="outline" size="sm" onClick={() => void q.refetch()} disabled={q.isFetching}>{q.isFetching ? <Spinner /> : <RefreshCw />}Refresh</Button>} />
      <V2State q={q} what="The delivery queue" skeleton="cards">{(d) => <Body d={d} />}</V2State>
    </>
  );
}
