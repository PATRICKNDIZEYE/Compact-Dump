import { Link } from 'react-router';
import { RefreshCw } from 'lucide-react';
import { PageHeader, Section } from '@/components/PageHeader';
import { Kpi } from '@/components/Kpi';
import { EmptyState, Spinner } from '@/components/Feedback';
import { Pill } from '@/components/Pill';
import { V2State } from '@/components/V2State';
import { Button } from '@/components/ui/button';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { deferReason, formatAge, sharePct, useMailQueue, type MailQueue } from '@/lib/api/v2/mail';
import { formatDateTime, formatNumber, formatRelative } from '@/lib/format';

function QueueBody({ d }: { d: MailQueue }) {
  const over = d.messages > d.alertAbove;
  const top = d.byDestination[0];
  const topShare = top ? sharePct(top.messages, d.messages) : 0;
  return (
    <div className="grid gap-5">
      {d.messages === 0 ? (
        <div className="rounded-lg border bg-card"><EmptyState title="The queue is empty" body="Every outbound message has been handed to its destination." /></div>
      ) : (
        <>
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
            <Kpi id="queued" label="Messages queued" value={formatNumber(d.messages)} sub={over ? `Above the alert level of ${d.alertAbove}` : `Alert level is ${d.alertAbove}`} />
            <Kpi id="oldest" label="Oldest message waiting" value={formatAge(d.oldestAgeSeconds)} sub={top ? `Waiting for ${top.domain}` : undefined} />
            <Kpi id="sent24" label="Sent, last 24 hours" value={formatNumber(d.sent.last24h)} sub="Messages handed to their destination" />
            <Kpi id="sent7" label="Sent, last 7 days" value={formatNumber(d.sent.last7d)} />
          </div>
          {over && top && topShare >= 50 && (
            <p role="status" data-queue-summary className="rounded-md bg-warn-tint px-3 py-2 text-sm text-warn">
              {topShare}% of the queue ({formatNumber(top.messages)} messages) is waiting for <b className="font-mono font-medium">{top.domain}</b>. {deferReason(top.topReason)}.
            </p>
          )}
          <Section title="Waiting by destination" description="Where queued messages are going and why they have not been delivered yet" id="by-destination">
            <Table>
              <caption className="sr-only">Queued messages by destination</caption>
              <TableHeader><TableRow><TableHead>Destination</TableHead><TableHead>Why it is waiting</TableHead><TableHead className="text-end">Messages</TableHead><TableHead className="w-40">Share of queue</TableHead><TableHead className="text-end">Oldest</TableHead></TableRow></TableHeader>
              <TableBody>
                {d.byDestination.map((x, i) => (
                  <TableRow key={x.domain} data-destination={x.domain}>
                    <TableCell className="font-mono text-xs font-medium">{x.domain}{i === 0 && sharePct(x.messages, d.messages) >= 50 && <Pill tone="warn" dot={false} className="ms-2 font-sans">Most of the queue</Pill>}</TableCell>
                    <TableCell className="whitespace-normal text-ink-2">{deferReason(x.topReason)}</TableCell>
                    <TableCell className="tnum text-end">{formatNumber(x.messages)}</TableCell>
                    <TableCell><div className="flex items-center gap-2"><span className="h-1.5 flex-1 rounded-full bg-muted" aria-hidden><span className="block h-full rounded-full bg-brand" style={{ width: `${sharePct(x.messages, d.messages)}%` }} /></span><span className="tnum w-9 text-end text-xs text-ink-2">{sharePct(x.messages, d.messages)}%</span></div></TableCell>
                    <TableCell className="tnum text-end text-ink-2">{formatAge(x.oldestAgeSeconds)}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </Section>
          <Section title="Waiting by organization" description="Which customers the queued messages were sent by" id="by-org">
            <Table>
              <caption className="sr-only">Queued messages by organization</caption>
              <TableHeader><TableRow><TableHead>Organization</TableHead><TableHead className="text-end">Messages</TableHead><TableHead className="text-end">Share of queue</TableHead></TableRow></TableHeader>
              <TableBody>
                {d.byOrganization.map((o) => (
                  <TableRow key={o.workspaceId}>
                    <TableCell><Link to={`/organizations/${o.workspaceId}`} className="font-medium hover:underline">{o.name}</Link></TableCell>
                    <TableCell className="tnum text-end">{formatNumber(o.messages)}</TableCell>
                    <TableCell className="tnum text-end text-ink-2">{sharePct(o.messages, d.messages)}%</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </Section>
        </>
      )}
      <p className="text-xs text-muted-foreground">This page is read-only for now. Retrying and flushing queued messages will be added here. Checked <span title={formatDateTime(d.checkedAt)}>{formatRelative(d.checkedAt)}</span>.</p>
    </div>
  );
}

export default function Queue() {
  const q = useMailQueue();
  return (
    <>
      <PageHeader title="Delivery & queue" description="Outbound mail in flight: how much is waiting, where it is going and why. Refreshes every 30 seconds."
        actions={<Button variant="outline" size="sm" onClick={() => void q.refetch()} disabled={q.isFetching}>{q.isFetching ? <Spinner /> : <RefreshCw />}Refresh</Button>} />
      <V2State q={q} what="The delivery queue" skeleton="cards">{(d) => <QueueBody d={d} />}</V2State>
    </>
  );
}
