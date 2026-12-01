// Types for the Operator API, derived from docs/operator-api.yaml (generated into schema.d.ts by `pnpm gen:api`).
// The generated types mark every property optional (the OpenAPI file has no `required` lists), so `Strict` makes them
// required while keeping `null` where the API allows it.
import type { components, paths } from './schema';

export type Strict<T> =
  T extends readonly (infer U)[] ? Strict<U>[]
  : T extends object ? { [K in keyof T]-?: Strict<Exclude<T[K], undefined>> }
  : T;

export type Schemas = components['schemas'];
type JsonOf<R> = R extends { content: { 'application/json': infer J } } ? J : never;
export type Get<P extends keyof paths> = paths[P] extends { get: { responses: { 200: infer R } } } ? Strict<JsonOf<R>> : never;

export type SignupStatus = Schemas['SignupStatus'];
export type Signup = Strict<Schemas['Signup']>;
export type SignupStep = Signup['step'];
export type SignupEvent = { at: string; action: string; target: string; result: string };
export type SignupDetail = Strict<Get<'/op/v1/signups/{id}'>>;
export type SignupList = Get<'/op/v1/signups'>;
export type SignupChoice = 'email' | 'no_email' | 'none';
export type Delivery = { delivery: 'sent' | 'logged'; sentTo: string };
export type ApproveResult = Delivery & { code: string };
export type SignupQuery = { q?: string; status?: SignupStatus; choice?: SignupChoice; from?: string; to?: string; limit?: number; offset?: number };

export type Workspace = Strict<Schemas['Workspace']>;
export type WorkspaceStatus = Workspace['status'];
export type WorkspaceDetail = Strict<Get<'/op/v1/workspaces/{id}'>>;
// An operator-provisioned or legacy primary domain comes without DNS tracking: no records, check times or deliverability section.
type FullDomain = WorkspaceDetail['domains'][number];
export type WorkspaceDomain = Omit<FullDomain, 'records' | 'verifiedAt' | 'addedAt' | 'checkedAt' | 'mxLiveAt' | 'registrar' | 'provisioned' | 'deliverability'> & Partial<Pick<FullDomain, 'records' | 'verifiedAt' | 'addedAt' | 'checkedAt' | 'mxLiveAt' | 'registrar' | 'provisioned' | 'deliverability'>>;
export type Person = WorkspaceDetail['people'][number];
export type WorkspaceList = Get<'/op/v1/workspaces'>;
export type WorkspaceQuery = { q?: string; status?: WorkspaceStatus | 'pending' };
export type TimelineEvent = Get<'/op/v1/workspaces/{id}/timeline'>['events'][number];
export type Note = Get<'/op/v1/workspaces/{id}/notes'>['notes'][number];
export type ActionResult = Strict<Schemas['ActionResult']>;

export type Overview = Strict<Schemas['Overview']>;
export type Alert = Strict<Schemas['Alert']>;
export type FunnelStep = Overview['funnel'][number];

// System health has several "available or not" shapes, so these stay close to the documented fields but allow absence.
// Some sections answer `{available: false, reason}` instead of their usual fields; the code reading them checks `available` first.
export type Health = Strict<Schemas["SystemHealth"]>;
export type ErrorGroup = Strict<Schemas['ErrorGroup']>;
export type Job = Strict<Schemas['Job']>;

export type Settings = Get<'/op/v1/settings'>;
export type SignupMode = 'open' | 'invite' | 'closed';
export type Invite = Strict<Schemas['Invite']>;
export type CreatedInvite = { code: string; delivery: string | null; sentTo: string | null };
export type BlockKind = Schemas['BlockKind'];
export type BlockEntry = Strict<Schemas['BlockEntry']>;
export type BlocklistResponse = Get<'/op/v1/blocklist'>;
export type AuditEvent = Strict<Schemas['AuditEvent']>;
export type AuditQuery = { operator?: string; action?: string; q?: string; from?: string; to?: string; includeRequests?: boolean };
export type AuditPage = { events: AuditEvent[]; nextBefore: number | null };

export type Session = { email: string; idleTimeout: number; expiresIn?: number; /** Operator API v2: owner | operations | support | read_only. */ role?: string; roleLabel?: string; permissions?: import('@/lib/permissions').Permission[] };

export type StrictOf<T> = Strict<T>;
export type Approval = Strict<Schemas['Approval']>;
