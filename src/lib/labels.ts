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

// ---- Human labels. Raw enums, codes and env-var names never reach the screen; these do.
export const PROVIDER_LABEL: Record<string, string> = { google: 'Google Workspace', microsoft: 'Microsoft 365', zoho: 'Zoho Mail', other: 'Another provider', none: 'No email yet' };
export const DOMAIN_STATUS_LABEL: Record<string, string> = { pending: 'Awaiting proof', verified: 'Proven', records_ready: 'Records in place', live: 'Mail live' };
export const JOB_STATUS_LABEL: Record<string, string> = { ok: 'Healthy', failing: 'Failing', stale: 'Overdue', not_run: 'Not run yet', not_configured: 'Not configured', unknown: 'Not run yet' };
export const RECORD_STATUS_LABEL: Record<string, string> = { ok: 'In place', missing: 'Missing', conflict: 'Conflicts', unknown: 'Unknown' };
export const roleLabel = (r: string) => ({ owner: 'Owner', admin: 'Admin', member: 'Member' } as Record<string, string>)[r] ?? r.charAt(0).toUpperCase() + r.slice(1);

/** Audit and timeline action codes in plain language. The code stays visible in a secondary line. */
export const ACTION_LABEL: Record<string, string> = {
  'auth.login': 'Signed in', 'auth.logout': 'Signed out', 'access.denied': 'Access denied',
  'workspace.suspend': 'Suspended organization', 'workspace.restore': 'Restored organization', 'workspace.delete': 'Deleted organization', 'workspace.undelete': 'Restored from deletion',
  'workspace.note': 'Added a note', 'workspace.extend_claim': 'Extended domain claim', 'workspace.reset_owner_access': 'Reset owner access', 'workspace.transfer_ownership': 'Transferred ownership',
  'workspace.created': 'Organization created', 'message.first_sent': 'First message sent', 'domain.proven': 'Domain proven', 'domain.claimed': 'Domain claimed',
  'signup.started': 'Signup started', 'signup.email_verified': 'Email verified', 'signup.completed': 'Signup completed', 'signup.approve': 'Approved a signup', 'signup.resend': 'Resent a resume link',
  'blocklist.add': 'Added a block', 'blocklist.remove': 'Removed a block', 'invite.create': 'Created an invite code', 'invite.revoke': 'Revoked an invite code',
  'settings.signup_mode': 'Changed the signup policy', 'system.dismiss_error': 'Dismissed an error group',
  'workspaces.export': 'Exported organizations', 'signups.export': 'Exported signups', 'audit.export': 'Exported the audit log',
  'approval.request': 'Requested approval', 'approval.approve': 'Approved a request', 'approval.reject': 'Rejected a request', 'approval.cancel': 'Cancelled a request',
  request: 'API request',
};
export const actionLabel = (code: string) => ACTION_LABEL[code] ?? (code.replace(/[._]+/g, ' ').replace(/^./, (c) => c.toUpperCase()));
/** Audit result codes in plain language. */
export const resultLabel = (r: string) => (r === 'ok' || /^2\d\d$/.test(r) ? 'OK' : r === 'denied' ? 'Denied' : r.replace(/_/g, ' ').replace(/^./, (c) => c.toUpperCase()));
