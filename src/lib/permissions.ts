// Staff roles and what each may do. This mirrors the study (section 5.3). The server is the authority and enforces it on every route;
// the UI uses this table only to hide or disable what a role cannot do, and to explain why.
export type Role = 'owner' | 'operations' | 'support' | 'readonly';
export const ROLES: Role[] = ['owner', 'operations', 'support', 'readonly'];
export const ROLE_LABEL: Record<Role, string> = { owner: 'Owner', operations: 'Operations', support: 'Support', readonly: 'Read-only' };
export const ROLE_SUMMARY: Record<Role, string> = {
  owner: 'Platform accountability. Everything, including staff, signup policy, and requesting deletes and ownership transfers.',
  operations: 'Platform and mail operations. Suspensions, blocks, limits, incidents and service work. Cannot change staff or signup policy.',
  support: 'Helps customers. Notes, resume links, invites, access resets and domain claim extensions. Sees only its own audit entries.',
  readonly: 'Visibility only. Views everything including the audit log and can export; cannot change anything.',
};

export type Permission =
  | 'note.add' | 'signup.resend' | 'signup.approve' | 'invite.manage' | 'org.extend_claim' | 'org.reset_access'
  | 'system.dismiss_error' | 'block.manage' | 'org.suspend' | 'org.restore'
  | 'org.delete_request' | 'org.transfer_request' | 'approval.decide' | 'settings.signup_policy'
  | 'limits.edit' | 'suppression.manage' | 'abuse.manage' | 'incident.manage' | 'staff.manage' | 'audit.all';

const O: Role[] = ['owner'], OO: Role[] = ['owner', 'operations'], OOS: Role[] = ['owner', 'operations', 'support'];
export const PERMISSIONS: Record<Permission, { roles: Role[]; label: string; group: string }> = {
  'note.add': { roles: OOS, label: 'Add internal notes', group: 'Organizations' },
  'org.extend_claim': { roles: OOS, label: 'Extend a domain claim', group: 'Organizations' },
  'org.reset_access': { roles: OOS, label: 'Reset owner access', group: 'Organizations' },
  'org.suspend': { roles: OO, label: 'Suspend an organization', group: 'Organizations' },
  'org.restore': { roles: OO, label: 'Restore an organization', group: 'Organizations' },
  'org.delete_request': { roles: O, label: 'Request deletion of an organization', group: 'Organizations' },
  'org.transfer_request': { roles: O, label: 'Request an ownership transfer', group: 'Organizations' },
  'approval.decide': { roles: O, label: 'Approve or reject a request from another staff member', group: 'Organizations' },
  'signup.resend': { roles: OOS, label: 'Resend a resume link', group: 'Onboarding' },
  'signup.approve': { roles: OOS, label: 'Approve a waitlist request', group: 'Onboarding' },
  'invite.manage': { roles: OOS, label: 'Create and revoke invite codes', group: 'Onboarding' },
  'block.manage': { roles: OO, label: 'Add and remove blocks', group: 'Trust and safety' },
  'abuse.manage': { roles: OO, label: 'Work abuse reports', group: 'Trust and safety' },
  'limits.edit': { roles: OO, label: 'Change sending limits', group: 'Trust and safety' },
  'suppression.manage': { roles: OO, label: 'Add and remove suppressions', group: 'Mail operations' },
  'incident.manage': { roles: OO, label: 'Create and update incidents', group: 'Platform' },
  'system.dismiss_error': { roles: OO, label: 'Dismiss error groups', group: 'Platform' },
  'settings.signup_policy': { roles: O, label: 'Change the signup policy', group: 'Settings' },
  'staff.manage': { roles: O, label: 'Manage staff and roles', group: 'Staff and access' },
  'audit.all': { roles: ['owner', 'operations', 'readonly'], label: 'See every audit entry (Support sees its own)', group: 'Staff and access' },
};

export const can = (role: Role, p: Permission) => PERMISSIONS[p].roles.includes(role);

/** Plain-language reason shown on a disabled control. */
export function whyNot(role: Role, p: Permission): string {
  const who = PERMISSIONS[p].roles.map((r) => ROLE_LABEL[r]).join(' or ');
  return `Your role (${ROLE_LABEL[role]}) can't ${PERMISSIONS[p].label.charAt(0).toLowerCase()}${PERMISSIONS[p].label.slice(1)}. Ask someone with the ${who} role.`;
}
export const isRole = (v: unknown): v is Role => typeof v === 'string' && (ROLES as string[]).includes(v);
