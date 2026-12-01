import { describe, expect, it } from 'vitest';
import { allNavItems, isItemActive, sectionOf, visibleSections } from './nav';

describe('navigation follows the approved IA', () => {
  const s = visibleSections(false);
  it('has the approved sections and items in order, with Revenue hidden until billing exists', () => {
    expect(s.map((x) => x.label)).toEqual([null, 'Customers', 'Support', 'Mail operations', 'Trust & safety', 'Platform', 'Staff & access', 'Settings']);
    expect(s.map((x) => x.items.map((i) => i.label))).toEqual([
      ['Home'], ['Organizations', 'People', 'Domains', 'Onboarding'], ['Requests', 'Conversations'], ['Delivery & queue', 'Deliverability', 'Suppressions'],
      ['Abuse reports', 'Blocks & suspensions', 'Sending limits'], ['Service health', 'Incidents & maintenance', 'Background jobs', 'Engine & versions', 'Backups'],
      ['Staff', 'Roles & permissions', 'Audit log'], ['Signup policy', 'Invite codes'],
    ]);
  });
  it('shows Revenue when the billing flag is on', () => {
    const r = visibleSections(true).find((x) => x.id === 'revenue');
    expect(r?.items.map((i) => i.label)).toEqual(['Plans', 'Subscriptions', 'Invoices']);
  });
  it('uses no more than five items per section and unique routes', () => {
    for (const x of s) expect(x.items.length).toBeLessThanOrEqual(5);
    const to = allNavItems().map((i) => i.to); expect(new Set(to).size).toBe(to.length);
  });
  it('marks the right item active, including detail pages', () => {
    const org = allNavItems().find((i) => i.to === '/organizations')!;
    expect(isItemActive(org, '/organizations/ws_1/people')).toBe(true);
    expect(isItemActive(org, '/people')).toBe(false);
    const staff = allNavItems().find((i) => i.to === '/staff')!;
    expect(isItemActive(staff, '/staff/audit')).toBe(false);
    expect(sectionOf('/staff/audit')).toBe('staff'); expect(sectionOf('/')).toBe('home');
  });
});
