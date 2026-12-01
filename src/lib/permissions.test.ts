import { describe, expect, it } from 'vitest';
import { ALL_PERMISSIONS, ROLES, ROLE_PERMISSIONS, can, whyNot, type Permission } from './permissions';

describe('permission table (mirrors the gateway)', () => {
  const allowed = (p: Permission) => ROLES.filter((r) => can(r, p));
  it('only Owner changes staff and signup policy, and requests deletes and transfers', () => {
    for (const p of ['settings.manage', 'organizations.delete', 'organizations.transfer', 'staff.manage', 'engine.manage'] as Permission[]) expect(allowed(p)).toEqual(['owner']);
  });
  it('Support helps customers (notes, resume links, abuse notes) and does not suspend or block', () => {
    expect(ROLE_PERMISSIONS.support).toEqual(['view', 'notes.write', 'signups.resend', 'abuse.comment']);
    for (const p of ['organizations.suspend', 'blocks.manage', 'errors.dismiss', 'limits.manage'] as Permission[]) expect(can('support', p)).toBe(false);
  });
  it('Read-only can view and read the audit log, nothing else', () => { expect(ROLE_PERMISSIONS.read_only).toEqual(['view', 'audit.read']); });
  it('Operations has everything except the Owner-only permissions', () => {
    const ownerOnly = ['organizations.delete', 'organizations.transfer', 'staff.manage', 'settings.manage', 'engine.manage'];
    expect(ALL_PERMISSIONS.filter((p) => !can('operations', p))).toEqual(ownerOnly);
  });
  it('explains a refusal in plain words naming the roles that can', () => {
    const msg = whyNot('support', 'organizations.suspend');
    expect(msg).toContain('Support'); expect(msg).toMatch(/an Owner or Operations/); expect(msg).not.toMatch(/organizations\.suspend/);
  });
});
