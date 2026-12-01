import type { SignupStep, SignupStatus } from '@/lib/api/types';

export const SIGNUP_STATUSES: SignupStatus[] = ['in_progress', 'abandoned', 'expired', 'waitlist', 'approved', 'completed'];
export const STATUS_LABEL: Record<SignupStatus, string> = { in_progress: 'In progress', abandoned: 'Abandoned', expired: 'Expired', waitlist: 'Waitlist', approved: 'Approved', completed: 'Completed' };
export const STATUS_HELP: Record<SignupStatus, string> = {
  in_progress: 'Active in the last 48 hours', abandoned: 'No activity for 48 hours', expired: 'Older than 30 days', waitlist: 'Asked for access in invite mode', approved: 'Waitlist request approved, code sent', completed: 'Workspace created',
};
export const STEP_LABEL: Record<SignupStep, string> = { company: 'Company details', no_domain: 'No domain yet', verify: 'Verify domain', prove: 'Prove domain', secure: 'Secure account', created: 'Workspace created', waitlist: 'Waitlist' };
export const CHOICE_LABEL = { email: 'Has a domain with email', no_email: 'Has a domain, no email', none: 'No domain' } as const;
export const WS_STATUS_LABEL = { active: 'Active', suspended: 'Suspended', claim_expired: 'Claim expired', deleted: 'Deleted', pending: 'Awaiting domain proof' } as const;
export const PROOF_LABEL: Record<string, string> = { email: 'Email code', dns: 'DNS record', operator: 'Operator', pending: 'Not proven', legacy: 'Legacy' };
