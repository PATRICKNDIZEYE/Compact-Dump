// Wire types for the Operator API. They mirror what the gateway's operator listener returns.
// Everything here is provisional until `docs/operator-api.yaml` lands in the product repo; see README "Aligning with the real contract".

export type Page<T> = { items: T[]; total: number; page: number; page_size: number };

export type OperatorRole = 'admin' | 'support' | 'read_only';
export type Operator = { id: string; email: string; name: string; role: OperatorRole; last_login_at: string | null; totp_enrolled: boolean };

export type LoginChallenge = { challenge_id: string; mfa_required: true };
export type Session = { operator: Operator; csrf_token: string; expires_at: string };

// ---- Overview
export type Kpi = { id: string; label: string; value: number; unit?: 'count' | 'percent' | 'bytes' | 'seconds'; delta_pct: number | null; period: string; series: number[] };
export type FunnelStep = { step: string; label: string; count: number };
export type TrendPoint = { date: string; value: number };
export type Trend = { id: string; label: string; points: TrendPoint[] };
export type AlertSeverity = 'critical' | 'warning' | 'info';
export type Alert = { id: string; severity: AlertSeverity; title: string; body: string; href: string | null; raised_at: string };
export type Overview = { generated_at: string; kpis: Kpi[]; funnel: FunnelStep[]; trends: Trend[]; alerts: Alert[] };

// ---- Signups
export const SIGNUP_STATUSES = ['in_progress', 'abandoned', 'pending_review', 'approved', 'completed', 'blocked'] as const;
export type SignupStatus = (typeof SIGNUP_STATUSES)[number];
export const SIGNUP_STEPS = ['email', 'verify', 'company', 'domain', 'plan', 'done'] as const;
export type SignupStep = (typeof SIGNUP_STEPS)[number];

export type Signup = {
  id: string; email: string; company_name: string | null; domain: string | null; country: string | null;
  started_at: string; last_activity_at: string; last_step: SignupStep; status: SignupStatus;
  source: string | null; email_verified: boolean; workspace_id: string | null;
};
export type SignupAnswer = { key: string; label: string; value: string };
export type TimelineEvent = { id: string; at: string; title: string; detail: string | null; actor: string | null; kind?: 'step' | 'system' | 'operator' | 'email' };
export type SignupDetail = Signup & { answers: SignupAnswer[]; timeline: TimelineEvent[]; flags: string[]; ip: string | null; user_agent: string | null; resend_count: number };
export type SignupQuery = { q?: string; status?: SignupStatus[]; step?: SignupStep; from?: string; to?: string; page?: number; page_size?: number; sort?: string };

// ---- Workspaces
export type WorkspaceStatus = 'active' | 'suspended' | 'deleted';
export type Workspace = {
  id: string; name: string; slug: string; primary_domain: string; status: WorkspaceStatus; plan: string;
  people_count: number; created_at: string; last_active_at: string | null; owner: { id: string; name: string; email: string };
};
export type DnsCheck = 'pass' | 'fail' | 'missing';
export type Domain = {
  name: string; primary: boolean; status: 'verified' | 'pending' | 'failed'; claim_expires_at: string | null; last_checked_at: string | null;
  dns: { mx: DnsCheck; spf: DnsCheck; dkim: DnsCheck; dmarc: DnsCheck }; deliverability: { bounce_rate_pct: number; spam_rate_pct: number; sent_7d: number } | null;
};
export type Person = { id: string; name: string; email: string; role: 'owner' | 'admin' | 'member'; status: 'active' | 'invited' | 'disabled'; mfa: boolean; last_seen_at: string | null };
export type Usage = { messages_sent_30d: number; messages_received_30d: number; storage_used_bytes: number; storage_quota_bytes: number; seats_used: number; seats_total: number; files_count: number; calendar_events_30d: number };
export type Note = { id: string; at: string; author: string; body: string };
export type WorkspaceDetail = Workspace & { domains: Domain[]; people: Person[]; usage: Usage; timeline: TimelineEvent[]; notes: Note[]; suspended_reason: string | null; deleted_at: string | null; purge_at: string | null };
export type WorkspaceQuery = { q?: string; status?: WorkspaceStatus; page?: number; page_size?: number };

// ---- System health
export type HealthStatus = 'ok' | 'degraded' | 'down' | 'unknown';
export type HealthCheck = { id: string; name: string; status: HealthStatus; summary: string; last_checked_at: string; latency_ms: number | null; detail: Record<string, string | number | boolean | null> };
export type ErrorGroup = { id: string; kind: 'client' | 'server_5xx'; title: string; count_24h: number; first_seen_at: string; last_seen_at: string; sample: string };
export type JobRun = { name: string; schedule: string; last_run_at: string | null; last_status: 'ok' | 'failed' | 'running' | 'never'; duration_ms: number | null; next_run_at: string | null; last_error: string | null };
export type ContractSuite = { status: 'pass' | 'fail' | 'unknown'; passed: number; failed: number; total: number; run_at: string | null; engine_version: string | null; failures: string[] };
export type Health = { generated_at: string; overall: HealthStatus; checks: HealthCheck[]; error_groups: ErrorGroup[]; jobs: JobRun[]; contract_suite: ContractSuite };

// ---- Settings
export type SignupMode = 'open' | 'invite_only' | 'approval' | 'closed';
export type SignupSettings = { mode: SignupMode; updated_at: string; updated_by: string };
export type InviteCode = { id: string; hint: string; note: string | null; created_at: string; created_by: string; expires_at: string | null; used_at: string | null; used_by: string | null; revoked_at: string | null; status: 'active' | 'used' | 'expired' | 'revoked' };
export type CreatedInviteCode = InviteCode & { code: string };
export type BlockKind = 'email' | 'domain';
export type BlockEntry = { id: string; kind: BlockKind; value: string; reason: string; created_at: string; created_by: string };
export type AuditEntry = { id: string; at: string; actor: string; action: string; target_type: string; target_id: string | null; target_label: string | null; ip: string; detail: string | null };
export type AuditQuery = { q?: string; actor?: string; action?: string; from?: string; to?: string; page?: number; page_size?: number };

// ---- Global search (command palette)
export type SearchHit = { type: 'workspace' | 'signup'; id: string; title: string; subtitle: string };
