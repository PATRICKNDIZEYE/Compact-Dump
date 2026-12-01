import { useState } from 'react';
import { Link } from 'react-router';
import { PageHeader, Section } from '@/components/PageHeader';
import { ConfirmDialog, type ConfirmSpec } from '@/components/ConfirmDialog';
import { useCan } from '@/components/Gate';
import { ErrorState, TableSkeleton } from '@/components/Feedback';
import { Button } from '@/components/ui/button';
import { RadioGroup, RadioGroupItem } from '@/components/ui/radio-group';
import { api } from '@/lib/api/endpoints';
import { qk, useAction, useSettings } from '@/lib/api/hooks';
import type { SignupMode } from '@/lib/api/types';

export const POLICIES: { value: SignupMode; label: string; body: string }[] = [
  { value: 'open', label: 'Open', body: 'Anyone can start an organization after verifying their email.' },
  { value: 'invite', label: 'Invite only', body: 'Starting a signup needs a one-time invite code. People without one can join the waitlist, and you approve them under Onboarding.' },
  { value: 'closed', label: 'Closed', body: 'No new signups. Existing organizations are not affected.' },
];
type Pick = SignupMode | 'default';
export const policyName = (m: SignupMode) => POLICIES.find((x) => x.value === m)!.label;

export default function SignupPolicy() {
  const q = useSettings(); const can = useCan('settings.signup_policy');
  const [pick, setPick] = useState<Pick | null>(null); const [open, setOpen] = useState(false);
  const save = useAction((m: SignupMode | null) => api.settings.setSignupMode(m), { success: (r) => `Signups are now ${policyName(r.signupMode.effective as SignupMode).toLowerCase()}.`, invalidate: [qk.settings, qk.invites, ['audit']], toastError: false });
  return (
    <>
      <PageHeader title="Signup policy" description="Who can start a new organization. A change takes effect immediately for everyone and is recorded in the audit log." />
      {q.isPending ? <TableSkeleton rows={4} cols={2} /> : q.isError ? <ErrorState error={q.error} onRetry={() => void q.refetch()} retrying={q.isFetching} /> : (() => {
        const sm = q.data.signupMode; const platform = sm.environment as SignupMode; const effective = sm.effective as SignupMode;
        const cur: Pick = sm.override ?? 'default'; const sel = pick ?? cur; const changed = sel !== cur;
        const newName = sel === 'default' ? `${policyName(platform)} (platform default)` : policyName(sel);
        const curName = cur === 'default' ? `${policyName(effective)} (platform default)` : policyName(cur);
        const spec: ConfirmSpec = {
          title: 'Change the signup policy?',
          description: <><p className="rounded-md bg-muted px-3 py-2 text-sm" data-testid="policy-change">Current: <b>{curName}</b> → New: <b>{newName}</b></p><p className="mt-3">{sel === 'default' ? 'The override is removed and the platform default applies again.' : POLICIES.find((m) => m.value === sel)!.body} This takes effect immediately for everyone.</p></>,
          confirmLabel: 'Change signup policy', destructive: sel === 'closed', onConfirm: async () => { await save.mutateAsync(sel === 'default' ? null : sel); setPick(null); },
        };
        const options = [...POLICIES.map((m) => ({ value: m.value as Pick, label: m.label, body: m.body, current: cur === m.value })), { value: 'default' as Pick, label: `Follow the platform default (${policyName(platform)})`, body: 'Remove the override. Whatever the platform is set up with decides.', current: cur === 'default' }];
        return (
          <Section title="Who can sign up" description={`Currently ${policyName(effective).toLowerCase()}${sm.override ? '. Set here.' : '. This is the platform default.'}`} id="mode">
            <div className="p-4">
              <RadioGroup value={sel} onValueChange={(v) => can.allowed && setPick(v as Pick)} disabled={!can.allowed} aria-label="Signup policy" className="gap-3">
                {options.map((m) => (
                  <label key={m.value} htmlFor={`mode-${m.value}`} className={`flex items-start gap-3 rounded-md border p-3 has-[[data-state=checked]]:border-brand has-[[data-state=checked]]:bg-brand-tint ${can.allowed ? 'cursor-pointer' : 'cursor-default'}`}>
                    <RadioGroupItem id={`mode-${m.value}`} value={m.value} className="mt-0.5" />
                    <span><span className="block text-sm font-medium">{m.label}{m.current && <span className="ms-2 text-xs font-normal text-muted-foreground">Current</span>}</span><span className="block text-sm text-muted-foreground">{m.body}</span></span>
                  </label>
                ))}
              </RadioGroup>
              {!can.allowed && <p className="mt-4 rounded-md bg-secondary px-3 py-2 text-sm text-ink-2" data-testid="policy-readonly">{can.reason}</p>}
              {can.allowed && (
                <div className="mt-4 flex items-center gap-3">
                  {changed
                    ? <><Button onClick={() => setOpen(true)}>Review change</Button><Button variant="ghost" onClick={() => setPick(null)}>Discard</Button></>
                    : <p className="text-sm text-muted-foreground">Choose a different option to change the policy.</p>}
                </div>
              )}
              <p className="mt-4 text-xs text-muted-foreground">Invite codes are managed under <Link className="text-brand underline underline-offset-2" to="/settings/invites">Invite codes</Link>.</p>
            </div>
            <ConfirmDialog open={open} onOpenChange={setOpen} spec={spec} />
          </Section>
        );
      })()}
    </>
  );
}
