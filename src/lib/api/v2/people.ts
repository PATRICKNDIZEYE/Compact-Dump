// Operator API: people and domains across all organizations (`GET /people`, `GET /domains`), typed from docs/operator-api.yaml.
import { useV2 } from '../v2';
import type { Get, Schemas, Strict } from '../types';

export type PersonRow = Strict<Schemas['Person']>;
export type PeopleList = Get<'/op/v1/people'>;
export type PeopleStatus = PersonRow['status'];
export type PeopleQuery = { q?: string; status?: PeopleStatus; twoFactor?: boolean; role?: PersonRow['role']; workspace?: string; limit: number; offset: number };

export type DomainRow = Strict<Schemas['Domain']>;
export type DomainList = Get<'/op/v1/domains'>;
export type DomainQuery = { q?: string; status?: 'pending' | 'verified' | 'records_ready' | 'live'; proof?: 'email' | 'dns' | 'operator' | 'pending' | 'legacy'; problems?: boolean; workspace?: string; limit: number; offset: number };

// The API client drops `false` query values, and `twoFactor=false` is a real filter, so booleans go as strings.
export const usePeople = (q: PeopleQuery) => useV2<PeopleList>(['people', q], '/people', { ...q, twoFactor: q.twoFactor === undefined ? undefined : String(q.twoFactor) }, { keepPrevious: true });
export const useDomains = (q: DomainQuery) => useV2<DomainList>(['domains', q], '/domains', q, { keepPrevious: true });
