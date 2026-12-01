import { useMemo } from 'react';
import { Link } from 'react-router';
import { Search, X } from 'lucide-react';
import { DefList, PageHeader } from '@/components/PageHeader';
import { Pager } from '@/components/Pager';
import { Unavailable } from '@/components/V2State';
import { EmptyState, ErrorState, TableSkeleton } from '@/components/Feedback';
import { Pill, type Tone } from '@/components/Pill';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '@/components/ui/sheet';
import { Skeleton } from '@/components/ui/skeleton';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { useConversation, useConversations, type ConversationQuery, type HandledBy } from '@/lib/api/v2/support';
import { formatDateTime, formatRelative } from '@/lib/format';
import { useDebouncedParam, useUrlState } from '@/lib/use-url-state';

const PAGE_SIZE = 25;
const HANDLED: HandledBy[] = ['assistant', 'handed_off', 'human'];
const HANDLED_LABEL: Record<HandledBy, string> = { assistant: 'Assistant', handed_off: 'Handed to staff', human: 'Staff' };
const TONE: Record<HandledBy, Tone> = { assistant: 'brand', handed_off: 'warn', human: 'neutral' };
const FROM_LABEL = { customer: 'Customer', assistant: 'Assistant', staff: 'Staff' } as const;

export default function Conversations() {
  const { get, set } = useUrlState(['q', 'handledBy']);
  const [search, setSearch] = useDebouncedParam(get('q'), (v) => set({ q: v }));
  const page = Math.max(1, Number(get('page')) || 1);
  const handledBy = (HANDLED as string[]).includes(get('handledBy')) ? (get('handledBy') as HandledBy) : undefined;
  const query = useMemo<ConversationQuery>(() => ({ q: get('q') || undefined, handledBy, limit: PAGE_SIZE, offset: (page - 1) * PAGE_SIZE }), [get('q'), handledBy, page]); // eslint-disable-line react-hooks/exhaustive-deps
  const q = useConversations(query);
  const res = q.data?.available ? q.data.data : null;
  const active = !!(get('q') || handledBy);
  const clear = () => { setSearch(''); set({ q: null, handledBy: null }); };
  const openId = get('id');

  return (
    <>
      <PageHeader title="Conversations" description="Customer conversations with the support assistant. When the in-house assistant is switched on, its conversations and handoffs to staff appear here." />
      {q.isPending ? <div className="rounded-lg border bg-card"><TableSkeleton cols={6} /></div>
        : q.isError && !q.data ? <ErrorState error={q.error} onRetry={() => void q.refetch()} retrying={q.isFetching} />
        : !q.data?.available ? <Unavailable what="Assistant conversations" />
        : res && (
          <div className="rounded-lg border bg-card">
            <div className="flex flex-wrap items-center gap-2 border-b p-3" role="search" aria-label="Filter conversations">
              <div className="relative w-96"><Search className="pointer-events-none absolute start-2.5 top-2 size-3.5 text-muted-foreground" aria-hidden /><Input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search person, topic or organization" aria-label="Search conversations" className="h-8 ps-8" /></div>
              <Select value={handledBy ?? 'any'} onValueChange={(v) => set({ handledBy: v === 'any' ? null : v })}>
                <SelectTrigger size="sm" className="w-52" aria-label="Handled by"><SelectValue /></SelectTrigger>
                <SelectContent><SelectItem value="any">Anyone</SelectItem>{HANDLED.map((h) => <SelectItem key={h} value={h}>{HANDLED_LABEL[h]}</SelectItem>)}</SelectContent>
              </Select>
              {active && <Button variant="ghost" size="sm" onClick={clear}><X />Clear</Button>}
            </div>
            {res.conversations.length === 0 ? <EmptyState title={active ? 'No conversations match these filters' : 'No conversations yet'} body={active ? undefined : 'They will appear here once customers start talking to the assistant.'} action={active ? <Button variant="outline" size="sm" onClick={clear}>Clear filters</Button> : undefined} /> : (
              <div className={q.isFetching ? 'opacity-70 transition-opacity' : ''} aria-busy={q.isFetching}>
                <Table>
                  <caption className="sr-only">Conversations, {res.total} results</caption>
                  <TableHeader><TableRow><TableHead>Topic</TableHead><TableHead>Person</TableHead><TableHead>Organization</TableHead><TableHead>Handled by</TableHead><TableHead className="text-end">Messages</TableHead><TableHead>Last message</TableHead></TableRow></TableHeader>
                  <TableBody>
                    {res.conversations.map((c) => (
                      <TableRow key={c.id} data-row={c.id} className="cursor-pointer" data-state={openId === c.id ? 'selected' : undefined} onClick={() => set({ id: c.id }, { replace: false })}>
                        <TableCell className="max-w-64"><button type="button" className="block max-w-full truncate text-start font-medium hover:underline" onClick={(e) => { e.stopPropagation(); set({ id: c.id }, { replace: false }); }} aria-label={`Open conversation ${c.topic}`}>{c.topic}</button>{c.resolved && <span className="text-xs text-ok">Resolved</span>}</TableCell>
                        <TableCell className="max-w-56 truncate text-ink-2">{c.person}</TableCell>
                        <TableCell className="max-w-56 truncate">{c.workspaceName ?? '—'}</TableCell>
                        <TableCell><Pill tone={TONE[c.handledBy]}>{HANDLED_LABEL[c.handledBy]}</Pill></TableCell>
                        <TableCell className="tnum text-end">{c.messages}</TableCell>
                        <TableCell className="whitespace-nowrap text-ink-2" title={formatDateTime(c.lastMessageAt)}>{formatRelative(c.lastMessageAt)}</TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
                <Pager page={page} pageSize={PAGE_SIZE} total={res.total} onPage={(n) => set({ page: String(n) })} noun="conversations" />
              </div>
            )}
          </div>
        )}
      <Sheet open={!!openId} onOpenChange={(o) => { if (!o) set({ id: null }, { replace: false }); }}>
        <SheetContent className="w-full overflow-y-auto sm:max-w-lg" aria-describedby={undefined}><Detail id={openId || null} /></SheetContent>
      </Sheet>
    </>
  );
}

function Detail({ id }: { id: string | null }) {
  const q = useConversation(id);
  if (q.isPending) return <div className="grid gap-4 p-4" role="status" aria-label="Loading"><SheetTitle className="sr-only">Loading conversation</SheetTitle><Skeleton className="h-6 w-56" /><Skeleton className="h-32 w-full" /></div>;
  if (q.isError) return <div className="p-4 pt-12"><SheetTitle className="sr-only">Conversation</SheetTitle><ErrorState error={q.error} onRetry={() => void q.refetch()} retrying={q.isFetching} /></div>;
  if (!q.data.available) return <div className="p-4 pt-12"><SheetTitle className="sr-only">Conversation</SheetTitle><Unavailable what="Conversation transcripts" /></div>;
  const c = q.data.data;
  return (
    <>
      <SheetHeader className="border-b pe-12"><SheetTitle className="text-base">{c.topic}</SheetTitle><SheetDescription asChild><div className="flex items-center gap-2"><Pill tone={TONE[c.handledBy]}>{HANDLED_LABEL[c.handledBy]}</Pill>{c.resolved && <Pill tone="ok">Resolved</Pill>}</div></SheetDescription></SheetHeader>
      <div className="grid gap-4 p-4">
        <DefList items={[{ label: 'Person', value: c.person }, { label: 'Organization', value: c.workspaceId ? <Link className="text-brand hover:underline" to={`/organizations/${c.workspaceId}`}>{c.workspaceName}</Link> : '—' }]} />
        <ol aria-label="Transcript" className="grid gap-3">
          {c.transcript.map((m, i) => (
            <li key={i} className="rounded-md border px-3 py-2">
              <p className="flex items-center justify-between text-xs text-ink-4"><span className="font-medium text-ink-2">{FROM_LABEL[m.from]}</span><time dateTime={m.at} title={formatDateTime(m.at)}>{formatRelative(m.at)}</time></p>
              <p className="mt-1 text-sm">{m.text}</p>
            </li>
          ))}
        </ol>
      </div>
    </>
  );
}
