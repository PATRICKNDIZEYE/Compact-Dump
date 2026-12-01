import { cn } from '@/lib/utils';
import { humanize } from '@/lib/format';
import { STATUS_LABEL } from '@/lib/labels';
import type { Alert, SignupStatus, WorkspaceStatus } from '@/lib/api/types';
import type { Status as HealthStatus } from '@/lib/health';
import { ROLE_LABEL, type Role } from '@/lib/permissions';

type AlertSeverity = Alert['level'];

export type Tone = 'ok' | 'warn' | 'bad' | 'neutral' | 'brand';
const TONES: Record<Tone, string> = {
  ok: 'bg-ok-tint text-ok',
  warn: 'bg-warn-tint text-warn',
  bad: 'bg-bad-tint text-bad',
  neutral: 'bg-secondary text-ink-2',
  brand: 'bg-brand-tint text-brand',
};
const DOTS: Record<Tone, string> = { ok: 'bg-ok', warn: 'bg-warn', bad: 'bg-bad', neutral: 'bg-ink-4', brand: 'bg-brand' };

/** Flat status pill. Colour is never the only signal: the label always carries the meaning. */
export function Pill({ tone, children, dot = true, className }: { tone: Tone; children: React.ReactNode; dot?: boolean; className?: string }) {
  return (
    <span className={cn('inline-flex h-5 items-center gap-1.5 whitespace-nowrap rounded-full px-2 text-xs font-medium', TONES[tone], className)}>
      {dot && <span aria-hidden className={cn('size-1.5 rounded-full', DOTS[tone])} />}
      {children}
    </span>
  );
}

export const signupTone: Record<SignupStatus, Tone> = { in_progress: 'brand', abandoned: 'neutral', expired: 'neutral', waitlist: 'warn', approved: 'ok', completed: 'ok' };
export const workspaceTone: Record<WorkspaceStatus, Tone> = { active: 'ok', suspended: 'warn', claim_expired: 'warn', deleted: 'bad' };
export const healthTone: Record<HealthStatus, Tone> = { ok: 'ok', degraded: 'warn', down: 'bad', unknown: 'neutral' };
export const healthLabel: Record<HealthStatus, string> = { ok: 'Operational', degraded: 'Degraded', down: 'Down', unknown: 'Unknown' };
export const severityTone: Record<AlertSeverity, Tone> = { critical: 'bad', warning: 'warn', info: 'brand' };

export const SignupStatusPill = ({ status }: { status: SignupStatus }) => <Pill tone={signupTone[status]}>{STATUS_LABEL[status]}</Pill>;
export const WorkspaceStatusPill = ({ status }: { status: WorkspaceStatus }) => <Pill tone={workspaceTone[status]}>{humanize(status)}</Pill>;
export const HealthPill = ({ status }: { status: HealthStatus }) => <Pill tone={healthTone[status]}>{healthLabel[status]}</Pill>;

export const RolePill = ({ role }: { role: Role }) => <Pill tone={role === 'owner' ? 'brand' : 'neutral'} dot={false} className={role === 'read_only' ? 'text-ink-2' : undefined}>{ROLE_LABEL[role]}</Pill>;
