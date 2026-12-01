import { describe, expect, it } from 'vitest';
import { PERMISSIONS, ROLES, can, whyNot, type Permission } from './permissions';

describe('permission matrix (study 5.3)', () => {
  const allowed = (p: Permission) => ROLES.filter((r) => can(r, p));
  it('only Owner changes signup policy, requests deletes and transfers, and decides approvals', () => {
    for (const p of ['settings.signup_policy', 'org.delete_request', 'org.transfer_request', 'approval.decide', 'staff.manage'] as Permission[]) expect(allowed(p)).toEqual(['owner']);
  });
  it('Support can help customers but cannot suspend, block or dismiss errors', () => {
    for (const p of ['note.add', 'signup.resend', 'signup.approve', 'invite.manage', 'org.extend_claim', 'org.reset_access'] as Permission[]) expect(can('support', p)).toBe(true);
    for (const p of ['org.suspend', 'org.restore', 'block.manage', 'system.dismiss_error', 'limits.edit'] as Permission[]) expect(can('support', p)).toBe(false);
  });
  it('Read-only can do nothing that writes', () => { for (const p of Object.keys(PERMISSIONS) as Permission[]) if (p !== 'audit.all') expect(can('readonly', p)).toBe(false); });
  it('Operations suspends and blocks but cannot change staff, policy or delete', () => {
    expect(can('operations', 'org.suspend')).toBe(true); expect(can('operations', 'block.manage')).toBe(true);
    expect(can('operations', 'settings.signup_policy')).toBe(false); expect(can('operations', 'org.delete_request')).toBe(false);
  });
  it('explains a refusal in plain words naming the roles that can', () => {
    const msg = whyNot('support', 'org.suspend');
    expect(msg).toContain('Support'); expect(msg).toMatch(/Owner or Operations/); expect(msg).not.toMatch(/org\./);
  });
});
