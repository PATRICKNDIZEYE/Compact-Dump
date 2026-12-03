import { RefreshCw } from 'lucide-react';
import { DefList, PageHeader, Section } from '@/components/PageHeader';
import { CardSkeleton, ErrorState, Spinner } from '@/components/Feedback';
import { HealthPill } from '@/components/Pill';
import { TechDetails } from '@/components/TechDetails';
import { Button } from '@/components/ui/button';
import { useState } from 'react';
import { GatedButton } from '@/components/Gate';
import { Pill } from '@/components/Pill';
import { ConfirmDialog } from '@/components/ConfirmDialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { V2State } from '@/components/V2State';
import { engineApi, useEngine, type EngineInfo } from '@/lib/api/v2/platform';
import { useAction, useHealth, useSettings } from '@/lib/api/hooks';
import { deriveChecks, formatUptime } from '@/lib/health';
import { formatDateTime, formatDuration, formatRelative } from '@/lib/format';

function DeliveryEvents({ d }: { d: EngineInfo }) {
  const de = d.deliveryEvents; const [dlg, setDlg] = useState<'connect' | 'disconnect' | null>(null); const [url, setUrl] = useState(de.url ?? 'http://gateway:4000/internal/engine/events');
  const inv = [['v2', 'engine'], ['v2', 'deliverability'], ['audit']];
  const connect = useAction(() => engineApi.connect(url.trim()), { success: 'Delivery events connected.', invalidate: inv, toastError: false });
  const off = useAction(() => engineApi.disconnect(), { success: 'Delivery events disconnected.', invalidate: inv, toastError: false });
  return (
    <Section title="Delivery events" description="Delivered and bounced recipients reported by the engine. They drive the bounce rates on Deliverability." id="delivery-events" actions={<Pill tone={de.connected ? 'ok' : 'warn'}>{de.connected ? 'Connected' : 'Not connected'}</Pill>}>
      <div className="grid gap-3 p-4">
        <DefList className="grid-cols-[11rem_1fr]" items={[{ label: 'Last event', value: de.lastEventAt ? <span title={formatDateTime(de.lastEventAt)}>{formatRelative(de.lastEventAt)}</span> : 'None yet' }, { label: 'Events, last 24 h', value: de.events24h }, { label: 'Signing secret', value: de.secretConfigured ? 'Set' : 'Missing: set it before connecting' }]} />
        <div className="flex flex-wrap gap-2">
          <GatedButton perm="engine.manage" size="sm" variant={de.connected ? 'outline' : 'default'} extraReason={de.secretConfigured ? null : 'The signing secret is not set on the gateway.'} onClick={() => setDlg('connect')}>{de.connected ? 'Change address' : 'Connect delivery events'}</GatedButton>
          {de.connected && <GatedButton perm="engine.manage" size="sm" variant="outline" onClick={() => setDlg('disconnect')}>Disconnect</GatedButton>}
        </div>
        {de.url && <TechDetails items={[{ label: 'Webhook address', value: de.url }, { label: 'Webhook id', value: de.webhookId ?? '—' }, { label: 'Present in the engine', value: String(de.presentInEngine) }]} />}
        <ul className="grid gap-1 border-t pt-3 text-sm" aria-label="What the engine can report">{d.capabilities.map((c) => <li key={c.id} className="flex flex-wrap items-center gap-2"><Pill tone={c.available ? 'ok' : 'neutral'} dot={false}>{c.available ? 'Available' : 'Not available'}</Pill>{c.label}<span className="text-xs text-ink-4">{c.how}</span></li>)}</ul>
        <TechDetails summary="Upgrade procedure"><p className="text-xs">{d.upgradeProcedure}</p></TechDetails>
      </div>
      {dlg === 'connect' && <ConfirmDialog open onOpenChange={(o) => !o && setDlg(null)} spec={{ title: 'Connect delivery events', description: 'The gateway creates a signed webhook in the engine and reloads it. Use the address the engine can reach the gateway at.', confirmLabel: 'Connect', canSubmit: /^https?:\/\/.+\/internal\/engine\/events$/.test(url.trim()), onConfirm: () => connect.mutateAsync(), children: <div className="grid gap-1.5"><Label htmlFor="ev-url">Address</Label><Input id="ev-url" value={url} onChange={(e) => setUrl(e.target.value)} className="font-mono text-xs" /></div> }} />}
      {dlg === 'disconnect' && <ConfirmDialog open onOpenChange={(o) => !o && setDlg(null)} spec={{ title: 'Disconnect delivery events?', description: 'Bounce and complaint rates stop updating until it is connected again.', confirmLabel: 'Disconnect', destructive: true, onConfirm: () => off.mutateAsync() }} />}
    </Section>
  );
}

const mono = (v: string | null | undefined) => <span className="font-mono text-xs">{v || '—'}</span>;

export default function Engine() {
  const q = useHealth(); const settings = useSettings(); const h = q.data; const eng = useEngine();
  const checks = h ? deriveChecks(h) : [];
  const engine = checks.find((c) => c.id === 'engine'); const suite = checks.find((c) => c.id === 'contract');
  const e = h?.engine; const g = h?.gateway; const c = h?.contractSuite; const s = settings.data;
  return (
    <>
      <PageHeader title="Engine & versions" description="What is running: the mail engine, the gateway, and how they were last verified."
        actions={<Button variant="outline" size="sm" onClick={() => { void q.refetch(); void settings.refetch(); }} disabled={q.isFetching}>{q.isFetching ? <Spinner /> : <RefreshCw />}Refresh</Button>} />
      {q.isPending ? <div className="grid gap-4 md:grid-cols-2"><CardSkeleton /><CardSkeleton /></div>
        : q.isError && !h ? <ErrorState error={q.error} onRetry={() => void q.refetch()} retrying={q.isFetching} />
        : h && e && g && engine && suite && (
          <div className="grid gap-5 lg:grid-cols-2">
            <Section title="Mail engine" id="engine" actions={<HealthPill status={engine.status} />}>
              <div className="grid gap-3 p-4">
                <p className="text-sm">{engine.summary}</p>
                {engine.note && <p className="rounded bg-secondary px-2 py-1 text-xs text-ink-2">{engine.note}</p>}
                <DefList className="grid-cols-[11rem_1fr]" items={[
                  { label: 'Version', value: e.pinnedVersion ?? '—' },
                  { label: 'Response time', value: e.reachable ? `${e.latencyMs ?? 0} ms` : '—' },
                  { label: 'Matches approved build', value: e.matchesPin === true ? 'Yes' : e.matchesPin === false ? 'No' : 'Not reported' },
                ]} />
                <TechDetails items={[{ label: 'Image', value: e.pinnedImage ?? '—' }, { label: 'Approved digest', value: e.pinnedDigest ?? '—' }, { label: 'Running digest', value: e.runningDigest ?? '—' }, { label: 'Version file', value: e.pinFile ?? '—' }]} />
              </div>
            </Section>
            <Section title="Engine contract suite" description="Checks that the engine still behaves the way Compact expects" id="contract" actions={<HealthPill status={suite.status} />}>
              <div className="grid gap-3 p-4">
                <p className="text-sm">{suite.summary}</p>
                <DefList className="grid-cols-[11rem_1fr]" items={[{ label: 'Last run', value: c && c.available !== false ? <span title={formatDateTime(c.at)}>{formatRelative(c.at)}</span> : '—' }]} />
                {c?.image && <TechDetails items={[{ label: 'Engine tested', value: c.image }]} />}
              </div>
            </Section>
            <div className="lg:col-span-2"><V2State q={eng} what="Delivery events" skeleton="cards">{(d) => <DeliveryEvents d={d} />}</V2State></div>
            <Section title="Gateway" description="The service this console talks to" id="gateway">
              <div className="p-4"><DefList className="grid-cols-[11rem_1fr]" items={[
                { label: 'Version', value: g.version ?? '—' }, { label: 'Build', value: mono(g.build) },
                { label: 'Started', value: <span title={formatDateTime(g.startedAt)}>{formatRelative(g.startedAt)}</span> }, { label: 'Up for', value: formatUptime(g.uptimeSeconds ?? 0) },
                { label: 'Mode', value: g.production ? 'Production' : 'Development' },
              ]} /></div>
            </Section>
            <Section title="Gateway configuration" description="Read-only. Changing it needs a deployment." id="config">
              <div className="p-4">
                {settings.isPending ? <p role="status" className="text-sm text-muted-foreground">Loading…</p> : settings.isError || !s ? <p role="alert" className="text-sm text-bad">Configuration could not be loaded. <button type="button" className="underline" onClick={() => void settings.refetch()}>Try again</button></p> : (
                  <TechDetails summary="Show configuration" items={[
                    { label: 'Mode', value: s.production ? 'Production' : 'Development' }, { label: 'Public URL', value: s.publicUrl ?? '—' }, { label: 'Allowed origin', value: s.operatorApi.origin ?? 'None set' },
                    { label: 'Idle timeout', value: formatDuration(s.operatorApi.idleTimeout * 1000) }, { label: 'Longest session', value: formatDuration(s.operatorApi.maxSession * 1000) },
                    { label: 'Domain claim period', value: `${s.claimDays} days` }, { label: 'Daily sends, unproven domain', value: String(s.unverifiedDailySends) }, { label: 'System email from', value: s.systemFrom ?? '—' },
                  ]} />
                )}
              </div>
            </Section>
          </div>
        )}
    </>
  );
}
