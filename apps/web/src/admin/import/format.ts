import type { ImportJob, Preset } from './api';

/** 0-100 progress of the current pass; a finished job reads 100. */
export function percent(j: Pick<ImportJob, 'state' | 'progress'>): number {
  if (j.state === 'complete') return 100;
  const { total, done } = j.progress;
  if (!total) return j.state === 'queued' ? 0 : 1;
  return Math.max(1, Math.min(99, Math.floor((done / total) * 100)));
}

export const megabytes = (n: number): string => (n < 1024 * 1024 ? `${Math.max(0, Math.round(n / 1024))} KB` : `${(n / 1024 / 1024).toFixed(n < 100 * 1024 * 1024 ? 1 : 0)} MB`);
export const active = (jobs: ImportJob[]): boolean => jobs.some((j) => j.state === 'queued' || j.state === 'running');

/** Presets in the order people expect, "other" last. */
export function orderPresets(p: Preset[]): Preset[] {
  return [...p].sort((a, b) => Number(a.id === 'other') - Number(b.id === 'other'));
}

export const stateLabel = (s: ImportJob['state']): string => ({ queued: 'Waiting to start', running: 'Copying', complete: 'Up to date', failed: 'Stopped' })[s];
