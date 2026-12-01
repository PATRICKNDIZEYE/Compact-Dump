import { describe, expect, it } from 'vitest';
import { groupPermissions } from './Roles';

describe('groupPermissions', () => {
  it('groups by area, keeping first-seen order', () => {
    const g = groupPermissions([{ id: 'a', label: 'A', group: 'X', roles: [] }, { id: 'b', label: 'B', group: 'Y', roles: [] }, { id: 'c', label: 'C', group: 'X', roles: [] }]);
    expect(g.map(([k, v]) => [k, v.map((p) => p.id)])).toEqual([['X', ['a', 'c']], ['Y', ['b']]]);
  });
});
