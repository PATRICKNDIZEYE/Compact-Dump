// Platform pages (Operator API): background jobs, the mail engine, backups. Types come from docs/operator-api.yaml.
import { useV2, v2Send } from '../v2';
import type { Schemas, Strict } from '../types';

export type JobDetail = Strict<Schemas['JobDetail']> & { status: 'ok' | 'failing' | 'stale' | 'not_run' | 'not_configured' };
export const useJobs = () => useV2<{ jobs: JobDetail[]; historyKept: string }>(['jobs'], '/jobs', undefined, { refetchMs: 30_000 });
export const runJob = (id: string) => v2Send<{ job: JobDetail; outcome: string }>('POST', `/jobs/${encodeURIComponent(id)}/run`);

export type EngineInfo = {
  checkedAt: string;
  engine: { reachable: boolean; latencyMs: number; pinnedVersion: string | null; pinnedImage: string | null; pinnedDigest: string | null; runningDigest: string | null; matchesPin: boolean | null; pinFile: string };
  contractSuite: { available: boolean; ok?: boolean; at?: string; image?: string; reason?: string };
  deliveryEvents: { connected: boolean; secretConfigured: boolean; lastEventAt: string | null; webhookId: string | null; url: string | null; presentInEngine: boolean | null; enabledInEngine: boolean | null; events24h: number; events: string[] };
  capabilities: { id: string; label: string; available: boolean; how: string }[];
  upgradeProcedure: string;
};
export const useEngine = () => useV2<EngineInfo>(['engine'], '/engine', undefined, { refetchMs: 30_000 });
export const engineApi = { connect: (url: string) => v2Send<EngineInfo>('PUT', '/engine/delivery-events', { url }), disconnect: () => v2Send('DELETE', '/engine/delivery-events') };

export type Backups = {
  last: { configured: boolean; found: boolean; ok: boolean; at: string | null; ageHours: number | null; file: string | null; bytes: number | null; lastError: unknown };
  history: { at: string; ok: boolean; file: string; bytes: number; encrypted: boolean; verified: boolean; error: string }[];
  historyCounts: { ok: number; failed: number };
  archives: { file: string; bytes: number | null; modifiedAt: string | null; encrypted: boolean }[];
  directory: string | null;
  restoreTest: { available?: boolean; ok?: boolean; at?: string; seconds?: number; reason?: string };
  note: string | null;
};
export const useBackups = () => useV2<Backups>(['backups'], '/backups');
