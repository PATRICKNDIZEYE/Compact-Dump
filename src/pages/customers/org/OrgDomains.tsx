import { Section } from '@/components/PageHeader';
import { Pill, type Tone } from '@/components/Pill';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import type { WorkspaceDetail } from '@/lib/api/types';
import { DOMAIN_STATUS_LABEL, RECORD_STATUS_LABEL } from '@/lib/labels';
import { formatDate, formatRelative } from '@/lib/format';

const TONE: Record<string, Tone> = { ok: 'ok', missing: 'warn', conflict: 'bad', unknown: 'neutral' };

export function OrgDomains({ ws }: { ws: WorkspaceDetail }) {
  return (
    <div className="grid gap-5">
      {ws.domains.map((d) => {
        const list = d.records?.list ?? [];
        return (
          <Section key={d.domain} id={`dom-${d.domain.replace(/\W/g, '-')}`} title={d.domain} description={[DOMAIN_STATUS_LABEL[d.status] ?? d.status, d.primary ? 'Primary' : null, d.checkedAt ? `checked ${formatRelative(d.checkedAt)}` : 'not checked yet', d.mxLiveAt ? `mail live since ${formatDate(d.mxLiveAt)}` : null].filter(Boolean).join(' · ')}>
            <div data-domain={d.domain}>
              {list.length === 0 ? <p className="px-4 py-5 text-sm text-muted-foreground">{d.provisioned ? 'Set up by staff: DNS is not tracked for this domain.' : 'No DNS records tracked for this domain yet.'}</p> : (
                <Table>
                  <caption className="sr-only">DNS records for {d.domain}</caption>
                  <TableHeader><TableRow><TableHead>Record</TableHead><TableHead>Name</TableHead><TableHead>Needed</TableHead><TableHead>Status</TableHead></TableRow></TableHeader>
                  <TableBody>{list.map((r) => (
                    <TableRow key={r.id}><TableCell className="font-mono text-xs uppercase">{r.type}</TableCell><TableCell className="font-mono text-xs">{r.name || '@'}</TableCell><TableCell>{r.required ? 'Required' : 'Optional'}</TableCell><TableCell><Pill tone={TONE[r.status] ?? 'neutral'}>{RECORD_STATUS_LABEL[r.status] ?? r.status}</Pill></TableCell></TableRow>))}</TableBody>
                </Table>
              )}
              {(d.deliverability?.regressions.length ?? 0) > 0 && (
                <ul className="m-4 grid gap-1 rounded-md bg-bad-tint px-3 py-2 text-sm text-bad" aria-label={`Deliverability regressions for ${d.domain}`}>
                  {d.deliverability!.regressions.map((r) => <li key={r.id}><b className="font-medium">{r.label}</b> {r.status}: {r.detail} <span>(since {formatDate(r.since)})</span></li>)}
                </ul>
              )}
            </div>
          </Section>
        );
      })}
    </div>
  );
}
