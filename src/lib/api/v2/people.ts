// Operator API v2: people and domains across all organizations.
import { useV2 } from '../v2';

export type Paged = { total: number; limit: number; offset: number };

export type PersonRow = {
  email: string; name: string | null; role: 'owner' | 'admin' | 'member';
  workspaceId: string; workspaceName: string; suspended: boolean; twoFactor: boolean;
  usedBytes: number | null; quotaBytes: number; lastSignInAt: string | null; createdAt: string;
};
export type PeopleQuery = { q?: string; status?: 'active' | 'suspended'; twoFactor?: 'on' | 'off'; workspaceId?: string; limit: number; offset: number };
export type PeopleList = Paged & { people: PersonRow[] };

export type DomainStatus = 'pending' | 'verified' | 'records_ready' | 'live';
export type DomainRow = {
  domain: string; workspaceId: string; workspaceName: string; primary: boolean; status: DomainStatus; verified: boolean; live: boolean;
  recordsOk: number; recordsTotal: number; regressions: number; claimExpiresAt: string | null; claimDaysLeft: number | null; checkedAt: string | null; mxLiveAt: string | null;
};
export type DomainProblem = 'records' | 'claim' | 'not_live';
export type DomainQuery = { q?: string; status?: DomainStatus; problem?: DomainProblem; limit: number; offset: number };
export type DomainList = Paged & { counts: { all: number; records: number; claim: number; not_live: number }; domains: DomainRow[] };

export const usePeople = (q: PeopleQuery) => useV2<PeopleList>(['people', q], '/people', q, { keepPrevious: true });
export const useDomains = (q: DomainQuery) => useV2<DomainList>(['domains', q], '/domains', q, { keepPrevious: true });
