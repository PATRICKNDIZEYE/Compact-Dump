import { describe, expect, it } from 'vitest';
import { matchTab, sortOrgs, tabCounts } from './organizations';
import type { Workspace } from '@/lib/api/types';

const w = (o: Partial<Workspace> & { name: string }): Workspace => ({ id: o.name, owner: 'a@x.example', status: 'active', users: 1, storageBytes: 0, createdAt: '2026-01-01T00:00:00Z', lastActivityAt: null, claim: { pending: false, expired: false }, ...o } as unknown as Workspace);
const list = [
  w({ name: 'B', users: 5, status: 'suspended' }),
  w({ name: 'A', users: 9, claim: { pending: true, expired: false } as Workspace['claim'] }),
  w({ name: 'C', users: 2, status: 'claim_expired', claim: { pending: true, expired: true } as Workspace['claim'] }),
  w({ name: 'D', status: 'deleted', claim: { pending: true, expired: false } as Workspace['claim'] }),
];

describe('organization tabs', () => {
  it('counts each tab; a lapsed or deleted claim is not "awaiting proof"', () => {
    expect(tabCounts(list)).toEqual({ all: 4, active: 1, pending: 1, suspended: 1, claim_expired: 1, deleted: 1 });
    expect(matchTab(list[2]!, 'pending')).toBe(false);
    expect(matchTab(list[3]!, 'pending')).toBe(false);
  });
});
describe('sorting', () => {
  it('sorts by a number descending and by name descending, ties by name', () => {
    expect(sortOrgs(list, 'people', 'desc').map((x) => x.name)).toEqual(['A', 'B', 'C', 'D']);
    expect(sortOrgs(list, 'name', 'desc').map((x) => x.name)).toEqual(['D', 'C', 'B', 'A']);
  });
});
