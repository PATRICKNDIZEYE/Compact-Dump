// Staff roles and permissions of Operator API v2. The server is the authority: `GET /auth/me` returns the signed-in role and the
// permission list, and the gateway enforces them on every route (403 insufficient_role). The UI uses the list only to hide or
// disable what the role cannot do, and to explain why. `ROLE_PERMISSIONS` mirrors the gateway's table for those explanations
// (and for the mock server); the real table is always `GET /staff/roles`.
export type Role = 'owner' | 'operations' | 'support' | 'read_only';
export const ROLES: Role[] = ['owner', 'operations', 'support', 'read_only'];
export const ROLE_LABEL: Record<Role, string> = { owner: 'Owner', operations: 'Operations', support: 'Support', read_only: 'Read-only' };
export const ROLE_SUMMARY: Record<Role, string> = {
  owner: 'Everything, including staff, signup policy, deletes and ownership transfers.',
  operations: 'Platform and mail operations: suspensions, blocks, limits, suppressions, queue, incidents.',
  support: 'Customer views, notes, resume links and notes on abuse cases. Reads only its own audit entries.',
  read_only: 'Every page and export. Cannot change anything.',
};

export type Permission =
  | 'view' | 'audit.read' | 'notes.write' | 'signups.resend' | 'abuse.comment' | 'signups.approve' | 'invites.manage'
  | 'organizations.suspend' | 'organizations.claims' | 'organizations.reset_access' | 'blocks.manage' | 'limits.manage'
  | 'suppressions.manage' | 'queue.manage' | 'jobs.run' | 'incidents.manage' | 'abuse.manage' | 'errors.dismiss'
  | 'organizations.delete' | 'organizations.transfer' | 'staff.manage' | 'settings.manage' | 'engine.manage';

export const ALL_PERMISSIONS: Permission[] = ['view', 'audit.read', 'notes.write', 'signups.resend', 'abuse.comment', 'signups.approve', 'invites.manage', 'organizations.suspend', 'organizations.claims', 'organizations.reset_access', 'blocks.manage', 'limits.manage', 'suppressions.manage', 'queue.manage', 'jobs.run', 'incidents.manage', 'abuse.manage', 'errors.dismiss', 'organizations.delete', 'organizations.transfer', 'staff.manage', 'settings.manage', 'engine.manage'];
const SUPPORT: Permission[] = ['view', 'notes.write', 'signups.resend', 'abuse.comment'];
const OPERATIONS: Permission[] = ['view', 'audit.read', 'notes.write', 'signups.resend', 'abuse.comment', 'signups.approve', 'invites.manage', 'organizations.suspend', 'organizations.claims', 'organizations.reset_access', 'blocks.manage', 'limits.manage', 'suppressions.manage', 'queue.manage', 'jobs.run', 'incidents.manage', 'abuse.manage', 'errors.dismiss'];
export const ROLE_PERMISSIONS: Record<Role, Permission[]> = { owner: ALL_PERMISSIONS, operations: OPERATIONS, support: SUPPORT, read_only: ['view', 'audit.read'] };

export const PERMISSION_LABEL: Record<Permission, string> = {
  view: 'see every page and export lists', 'audit.read': 'read the whole audit log', 'notes.write': 'add internal notes', 'signups.resend': 'resend a resume link', 'abuse.comment': 'add notes to abuse cases',
  'signups.approve': 'approve waitlist requests and block signup addresses', 'invites.manage': 'create and revoke invite codes', 'organizations.suspend': 'suspend and restore organizations', 'organizations.claims': 'extend domain claims',
  'organizations.reset_access': 'reset an owner’s access', 'blocks.manage': 'add and remove blocks', 'limits.manage': 'change sending limits', 'suppressions.manage': 'add and remove suppressions', 'queue.manage': 'retry and cancel queued messages',
  'jobs.run': 'run background jobs', 'incidents.manage': 'create and update incidents', 'abuse.manage': 'open, assign and close abuse cases', 'errors.dismiss': 'dismiss error groups',
  'organizations.delete': 'request or approve deleting an organization', 'organizations.transfer': 'request or approve an ownership transfer', 'staff.manage': 'manage staff and roles', 'settings.manage': 'change the signup policy and audit retention', 'engine.manage': 'connect the mail engine’s delivery events',
};

export const can = (role: Role, p: Permission) => ROLE_PERMISSIONS[role].includes(p);
export const rolesWith = (p: Permission) => ROLES.filter((r) => can(r, p));

/** Plain-language reason shown on a disabled control. */
export function whyNot(role: Role, p: Permission): string {
  const who = rolesWith(p).map((r) => ROLE_LABEL[r]);
  return `Your role (${ROLE_LABEL[role]}) can't ${PERMISSION_LABEL[p]}. Ask ${/^[AEIOU]/.test(who[0]!) ? 'an' : 'a'} ${who.join(' or ')}.`;
}
export const isRole = (v: unknown): v is Role => typeof v === 'string' && (ROLES as string[]).includes(v);
