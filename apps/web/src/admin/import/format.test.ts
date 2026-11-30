import { describe, expect, it } from 'vitest';
import { active, megabytes, orderPresets, percent, stateLabel } from './format';
import type { ImportJob, Preset } from './api';

const job = (state: ImportJob['state'], total: number, done: number) => ({ state, progress: { total, done, failed: 0, skipped: 0, imported: 0, bytes: 0 } });

describe('import helpers', () => {
  it('progress is clamped and finished jobs read 100', () => {
    expect(percent(job('running', 200, 50))).toBe(25);
    expect(percent(job('running', 200, 200))).toBe(99);
    expect(percent(job('running', 0, 0))).toBe(1);
    expect(percent(job('queued', 0, 0))).toBe(0);
    expect(percent(job('complete', 0, 0))).toBe(100);
  });
  it('formats sizes', () => {
    expect(megabytes(512 * 1024)).toBe('512 KB');
    expect(megabytes(1.5 * 1024 * 1024)).toBe('1.5 MB');
    expect(megabytes(300 * 1024 * 1024)).toBe('300 MB');
  });
  it('knows when to keep polling', () => {
    expect(active([{ state: 'complete' } as ImportJob])).toBe(false);
    expect(active([{ state: 'complete' } as ImportJob, { state: 'running' } as ImportJob])).toBe(true);
  });
  it('puts "other" last', () => {
    const p = ['other', 'gmail', 'yahoo'].map((id) => ({ id }) as Preset);
    expect(orderPresets(p).map((x) => x.id)).toEqual(['gmail', 'yahoo', 'other']);
  });
  it('labels states', () => expect(stateLabel('failed')).toBe('Stopped'));
});
