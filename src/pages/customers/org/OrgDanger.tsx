import { PauseCircle, PlayCircle, Trash2, Undo2, UserCog } from 'lucide-react';
import { ApprovalRow } from '@/components/Approvals';
import { ErrorState } from '@/components/Feedback';
import { GatedButton } from '@/components/Gate';
import { Section } from '@/components/PageHeader';
import { useV2, type Approval } from '@/lib/api/v2';
import type { WorkspaceDetail } from '@/lib/api/types';
import { formatDate } from '@/lib/format';
import type { OrgActions } from './actions';

const NEEDS_SERVER = 'Needs a second staff member’s approval. Not available on this server yet.';

function Row({ title, body, action }: { title: string; body: string; action: React.ReactNode }) {
  return <div className="flex flex-wrap items-center justify-between gap-4 px-4 py-4"><div className="min-w-0 max-w-xl"><p className="text-sm font-medium">{title}</p><p className="mt-0.5 text-sm text-muted-foreground">{body}</p></div>{action}</div>;
}

export function OrgDanger({ ws, actions }: { ws: WorkspaceDetail; actions: OrgActions }) {
  const q = useV2<{ approvals: Approval[] }>(['approvals', 'all'], '/approvals', undefined, { refetchMs: 30_000 });
  const supported = !!q.data?.available;
  const mine = q.data?.available ? q.data.data.approvals.filter((a) => a.workspaceId === ws.id) : [];
  const pending = mine.filter((a) => a.status === 'pending'); const decided = mine.filter((a) => a.status !== 'pending').slice(0, 5);
  const extra = q.isPending ? 'Checking whether approvals are available…' : supported ? null : NEEDS_SERVER;
  const deleted = ws.status === 'deleted'; const bootstrap = ws.source === 'bootstrap';
  return (
    <div className="grid gap-5">
      <Section title="Danger zone" description="Changes with real consequences for the customer. Every action is recorded in the audit log." id="danger">
        <div className="divide-y">
          {ws.status === 'active' && <Row title="Suspend organization" body="Ends every session and refuses sign-in until restored. Mail keeps arriving. Reversible." action={<GatedButton perm="org.suspend" size="sm" variant="outline" onClick={() => actions.open('suspend')}><PauseCircle />Suspend</GatedButton>} />}
          {ws.status === 'suspended' && <Row title="Restore organization" body="People can sign in again straight away." action={<GatedButton perm="org.restore" size="sm" onClick={() => actions.open('restore')}><PlayCircle />Restore</GatedButton>} />}
          {deleted && <Row title="Restore from deletion" body={`Purged for good after ${formatDate(ws.purgeAfter)}. Restoring returns the organization as active with all data.`} action={<GatedButton perm="org.restore" size="sm" onClick={() => actions.open('undelete')}><Undo2 />Restore from deletion</GatedButton>} />}
          {!deleted && <Row title="Transfer ownership" body="Makes someone else the owner. Needs a second Owner to approve the request before anything changes." action={<GatedButton perm="org.transfer_request" extraReason={extra} size="sm" variant="outline" onClick={() => actions.open('transfer')}><UserCog />Request transfer</GatedButton>} />}
          {!deleted && !bootstrap && <Row title="Delete organization" body="Hides it and stops sign-in. Mail is kept for 30 days, then purged. Needs a second Owner to approve the request." action={<GatedButton perm="org.delete_request" extraReason={extra} size="sm" variant="destructive" onClick={() => actions.open('delete')}><Trash2 />Request deletion</GatedButton>} />}
          {bootstrap && <p className="px-4 py-4 text-sm text-muted-foreground">This is the server&apos;s own organization. It cannot be deleted from here.</p>}
        </div>
      </Section>
      <Section title="Requests needing approval" description="A second Owner decides. The person who asked cannot approve their own request." id="approvals">
        {q.isPending ? <p className="px-4 py-5 text-sm text-muted-foreground" role="status">Loading requests…</p>
          : q.isError ? <ErrorState error={q.error} onRetry={() => void q.refetch()} retrying={q.isFetching} className="m-4" />
          : !supported ? <p className="px-4 py-5 text-sm text-muted-foreground">Approval requests are not available on this server yet.</p>
          : pending.length === 0 ? <p className="px-4 py-5 text-sm text-muted-foreground">No requests waiting for approval on this organization.</p>
          : <ul className="divide-y" aria-label="Pending requests">{pending.map((a) => <ApprovalRow key={a.id} a={a} showOrg={false} />)}</ul>}
        {decided.length > 0 && <><div className="border-t bg-muted/40 px-4 py-2 text-xs font-medium text-muted-foreground">Recent decisions</div><ul className="divide-y" aria-label="Recent decisions">{decided.map((a) => <ApprovalRow key={a.id} a={a} showOrg={false} />)}</ul></>}
      </Section>
    </div>
  );
}
