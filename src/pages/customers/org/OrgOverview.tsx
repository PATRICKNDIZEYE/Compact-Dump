import { Link } from 'react-router';
import { CheckCircle2, ExternalLink, Flag } from 'lucide-react';
import { DefList, Section } from '@/components/PageHeader';
import { Pill } from '@/components/Pill';
import { GatedButton } from '@/components/Gate';
import type { WorkspaceDetail } from '@/lib/api/types';
import { CHOICE_LABEL, DOMAIN_STATUS_LABEL, PROOF_LABEL, PROVIDER_LABEL } from '@/lib/labels';
import { formatDate, formatRelative, formatNumber } from '@/lib/format';
import type { OrgActions } from './actions';

const txt = (v: unknown) => (typeof v === 'string' || typeof v === 'number') && v !== '' ? String(v) : '—';

export type Flag = { id: string; tone: 'warn' | 'bad' | 'brand'; text: string };
export function orgFlags(ws: WorkspaceDetail): Flag[] {
  const out: Flag[] = [];
  if (ws.claim.pending && !ws.claim.expired && ws.status !== 'deleted') out.push({ id: 'claim', tone: (ws.claim.daysLeft ?? 99) <= 3 ? 'warn' : 'brand', text: `Domain claim lapses in ${ws.claim.daysLeft ?? 0} day${ws.claim.daysLeft === 1 ? '' : 's'} (${formatDate(ws.claim.expiresAt)}). ${ws.primaryDomain} is not proven yet.` });
  if (ws.claim.expired) out.push({ id: 'claim-expired', tone: 'bad', text: 'The domain claim expired before the domain was proven.' });
  if (ws.signup?.contested) out.push({ id: 'contested', tone: 'warn', text: 'Another signup also claimed this domain.' });
  for (const d of ws.domains) for (const r of d.deliverability?.regressions ?? []) out.push({ id: `${d.domain}-${r.id}`, tone: 'bad', text: `${d.domain}: ${r.label} ${r.status === 'fail' ? 'used to pass and now fails' : r.status}. ${r.detail}` });
  return out;
}

export function OrgOverview({ ws, actions }: { ws: WorkspaceDetail; actions: OrgActions }) {
  const p = ws.profile as Record<string, unknown>;
  const flags = orgFlags(ws);
  const canExtend = ws.status !== 'deleted' && (ws.claim.pending || ws.claim.expired);
  return (
    <div className="grid gap-5 xl:grid-cols-[minmax(0,1fr)_25rem]">
      <div className="grid content-start gap-5">
        <Section title="Open flags" description="Things worth a look on this organization" id="flags"
          actions={canExtend ? <GatedButton perm="organizations.claims" size="sm" variant="outline" onClick={() => actions.open('extend')}>Extend claim</GatedButton> : undefined}>
          {flags.length === 0 ? <p className="flex items-center gap-2 px-4 py-4 text-sm text-muted-foreground"><CheckCircle2 className="size-4 text-ok" aria-hidden />Nothing flagged. All DNS records match.</p> : (
            <ul className="divide-y" aria-label="Open flags">{flags.map((f) => <li key={f.id} className="flex items-start gap-3 px-4 py-3 text-sm"><Flag className={f.tone === 'bad' ? 'mt-0.5 size-4 text-bad' : f.tone === 'warn' ? 'mt-0.5 size-4 text-warn' : 'mt-0.5 size-4 text-brand'} aria-hidden /><span>{f.text}</span></li>)}</ul>
          )}
        </Section>
        <Section title="Domains" description="Status as last checked. Full DNS records are on the Domains tab." id="domains">
          <ul className="divide-y">
            {ws.domains.map((d) => {
              const live = d.primary ? ws.domain.live : !!d.mxLiveAt;
              return (
                <li key={d.domain} data-domain={d.domain} className="grid gap-1.5 px-4 py-3">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-mono text-sm font-medium">{d.domain}</span>
                    {d.primary && <Pill tone="neutral" dot={false}>Primary</Pill>}
                    <Pill tone={live ? 'ok' : d.verified ? 'brand' : 'warn'}>{DOMAIN_STATUS_LABEL[d.status] ?? d.status}</Pill>
                    <span className="ms-auto text-xs text-ink-4">{d.checkedAt ? <>Checked <span title={d.checkedAt}>{formatRelative(d.checkedAt)}</span></> : 'Not checked yet'}</span>
                  </div>
                  <p className="text-sm text-muted-foreground">
                    {d.records?.total ? <><b className="tnum font-medium text-foreground">{d.records.ok}</b> of {d.records.total} DNS records in place</> : d.provisioned ? 'Set up by staff. DNS is not tracked for this domain.' : 'No DNS records tracked yet.'}
                    {d.mxLiveAt ? <> · Mail live since {formatDate(d.mxLiveAt)}</> : null}{d.registrar ? <> · Registrar {d.registrar}</> : null}
                  </p>
                </li>
              );
            })}
          </ul>
        </Section>
      </div>
      <div className="grid content-start gap-5">
        <Section title="Account" id="account"><div className="p-4"><DefList className="grid-cols-[6rem_1fr]" items={[
          { label: 'Owner', value: ws.owner }, { label: 'Contact', value: ws.contact ?? '—' }, { label: 'Created', value: formatDate(ws.createdAt) }, { label: 'Last active', value: ws.lastActivityAt ? formatRelative(ws.lastActivityAt) : '—' },
          { label: 'Domain proof', value: PROOF_LABEL[ws.domain.proof] ?? '—' },
          ...(ws.signup ? [{ label: 'Signup', value: <Link className="inline-flex items-center gap-1 text-brand hover:underline" to={`/onboarding?id=${ws.signup.id}`}>Open in Onboarding<ExternalLink className="size-3" aria-hidden /></Link> }] : []),
        ]} /></div></Section>
        <Section title="Company" description="What they told us when signing up" id="company"><div className="p-4">
          {Object.keys(p).length === 0 ? <p className="text-sm text-muted-foreground">No company details. This organization was not created through signup.</p> : <DefList className="grid-cols-[6rem_1fr]" items={[
            { label: 'Company', value: txt(p.companyName) }, { label: 'Website', value: txt(p.website) }, { label: 'Team size', value: txt(p.size) }, { label: 'Industry', value: txt(p.industry) },
            { label: 'Previous email', value: PROVIDER_LABEL[String(p.currentProvider)] ?? '—' }, { label: 'Planned mailboxes', value: typeof p.plannedMailboxes === 'number' ? formatNumber(p.plannedMailboxes) : '—' },
            { label: 'Owner role', value: txt(p.ownerTitle) }, { label: 'Domain choice', value: CHOICE_LABEL[p.domainChoice as keyof typeof CHOICE_LABEL] ?? '—' },
          ]} />}
        </div></Section>
      </div>
    </div>
  );
}
