// Typed client for the import API (gateway src/import.rs): /api/v1/admin/import/* for admins, /api/v1/import/* for people themselves.
import { authHeaders } from '@/jmap';
import { AdminError } from '@/adminApi';

export interface Preset { id: string; name: string; host: string; port: number; security: string; help: string[]; helpUrl: string }
export interface SourceInput { host: string; port: number; security: string; username: string; password: string; insecure?: boolean; preset?: string }
export interface TestFolder { name: string; messages: number; mapsTo: string | null; skip: string | null }
export interface TestResult { ok: boolean; folders: TestFolder[]; totalMessages: number }
export interface JobFolder { name: string; dest: string; total: number; done: number; failed: number; lastUid: number }
export interface ImportJob {
  id: string; target: string; owner: string;
  source: { host: string; port: number; security: string; username: string; preset: string | null };
  state: 'queued' | 'running' | 'complete' | 'failed'; phase: string; currentFolder: string | null; error: string | null;
  createdAt: string; startedAt: string | null; finishedAt: string | null; lastSyncAt: string | null; passes: number;
  progress: { total: number; done: number; failed: number; skipped: number; imported: number; bytes: number };
  passwordStored: boolean; folders: JobFolder[];
}
export interface FileResult { imported: number; skipped: number; failed: number; reason?: string | null }

async function call<T>(method: string, path: string, body?: unknown, raw?: Blob): Promise<T> {
  const res = await fetch(path, {
    method,
    headers: { ...authHeaders(), ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}) },
    body: raw ?? (body !== undefined ? JSON.stringify(body) : undefined),
  });
  if (res.status === 204) return undefined as T;
  const json = (await res.json().catch(() => ({}))) as { error?: { code?: string; message?: string } };
  if (!res.ok) {
    const m = json.error?.message;
    throw new AdminError(m ? m.charAt(0).toUpperCase() + m.slice(1) + (/[.!?]$/.test(m) ? '' : '.') : `Request failed (${res.status}).`, res.status, json.error?.code);
  }
  return json as T;
}

export interface ImportApi {
  test: (s: SourceInput) => Promise<TestResult>;
  create: (s: SourceInput, target?: string) => Promise<ImportJob>;
  list: () => Promise<ImportJob[]>;
  sync: (id: string) => Promise<ImportJob>;
  remove: (id: string) => Promise<void>;
}

export const adminImport: ImportApi = {
  test: (s) => call('POST', '/api/v1/admin/import/test', s),
  create: (s, target) => call('POST', '/api/v1/admin/import/jobs', { ...s, target }),
  list: () => call('GET', '/api/v1/admin/import/jobs'),
  sync: (id) => call('POST', `/api/v1/admin/import/jobs/${encodeURIComponent(id)}/sync`, {}),
  remove: (id) => call('DELETE', `/api/v1/admin/import/jobs/${encodeURIComponent(id)}`),
};

export const selfImport: ImportApi = {
  test: (s) => call('POST', '/api/v1/import/test', s),
  create: (s) => call('POST', '/api/v1/import/jobs', s),
  list: () => call('GET', '/api/v1/import/jobs'),
  sync: (id) => call('POST', `/api/v1/import/jobs/${encodeURIComponent(id)}/sync`, {}),
  remove: (id) => call('DELETE', `/api/v1/import/jobs/${encodeURIComponent(id)}`),
};

export const presets = () => call<Preset[]>('GET', '/api/v1/admin/import/presets');
export const importContacts = (f: File) => call<FileResult>('POST', '/api/v1/import/contacts', undefined, f);
export const importCalendar = (f: File) => call<FileResult>('POST', '/api/v1/import/calendar', undefined, f);
