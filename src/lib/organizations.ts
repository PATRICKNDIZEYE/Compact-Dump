import type { Workspace } from '@/lib/api/types';

export type OrgTab = 'all' | 'active' | 'pending' | 'suspended' | 'claim_expired' | 'deleted';
export const ORG_TABS: { id: OrgTab; label: string }[] = [
  { id: 'all', label: 'All' }, { id: 'active', label: 'Active' }, { id: 'pending', label: 'Awaiting domain proof' },
  { id: 'suspended', label: 'Suspended' }, { id: 'claim_expired', label: 'Claim expired' }, { id: 'deleted', label: 'Deleted' },
];
export const isOrgTab = (v: string): v is OrgTab => ORG_TABS.some((t) => t.id === v);

/** "Awaiting domain proof" is an open claim that has not lapsed; the other tabs are the organization status. */
export function matchTab(w: Workspace, tab: OrgTab): boolean {
  if (tab === 'all') return true;
  if (tab === 'pending') return w.claim.pending && !w.claim.expired && w.status !== 'deleted';
  return w.status === tab;
}
export const tabCounts = (list: Workspace[]): Record<OrgTab, number> =>
  Object.fromEntries(ORG_TABS.map((t) => [t.id, list.filter((w) => matchTab(w, t.id)).length])) as Record<OrgTab, number>;

export type SortKey = 'name' | 'owner' | 'people' | 'storage' | 'created' | 'active';
export const isSortKey = (v: string): v is SortKey => ['name', 'owner', 'people', 'storage', 'created', 'active'].includes(v);

export function sortOrgs(list: Workspace[], key: SortKey, dir: 'asc' | 'desc'): Workspace[] {
  const val = (w: Workspace): string | number => {
    switch (key) {
      case 'name': return w.name.toLowerCase();
      case 'owner': return w.owner.toLowerCase();
      case 'people': return w.users;
      case 'storage': return w.storageBytes;
      case 'created': return Date.parse(w.createdAt);
      case 'active': return w.lastActivityAt ? Date.parse(w.lastActivityAt) : 0;
    }
  };
  const m = dir === 'asc' ? 1 : -1;
  return [...list].sort((a, b) => { const x = val(a), y = val(b); return (x < y ? -1 : x > y ? 1 : 0) * m || a.name.localeCompare(b.name); });
}
