import { describe, expect, it } from 'vitest';
import { deriveChecks, overallStatus } from './health';
import type { Health } from './api/types';

const base = (): Health => ({
  checkedAt: '2026-12-01T10:00:00Z',
  engine: { reachable: true, latencyMs: 12, pinnedVersion: '0.11.8', pinnedImage: 'img', pinnedDigest: 'sha256:aa', runningDigest: 'sha256:aa', matchesPin: true, pinFile: 'x' },
  gateway: { version: '1', build: 'b', startedAt: '2026-11-01T00:00:00Z', uptimeSeconds: 3600, production: false },
  queue: { available: true, messages: 3, reason: '' },
  backup: { configured: true, found: true, readable: true, ok: true, at: '2026-12-01T07:00:00Z', ageHours: 3, file: 'f', bytes: 1, encrypted: true, verified: true, lastError: null },
  restoreTest: { available: true, ok: true, at: '2026-11-28T00:00:00Z', seconds: 60, reason: '' },
  contractSuite: { available: true, ok: true, at: '2026-12-01T05:00:00Z', image: 'img', reason: '' },
  errors: { groups: [], client: { groups: 0, last24h: 0, lastHour: 0 }, server5xx: { groups: 0, last24h: 0, lastHour: 0 }, retentionDays: 30 },
  jobs: [],
});
const status = (h: Health, id: string) => deriveChecks(h).find((c) => c.id === id)!.status;

describe('health rules', () => {
  it('everything fine is green', () => { expect(overallStatus(base())).toBe('ok'); });
  it('engine: unreachable is red, a different image than the pin is amber', () => {
    const h = base(); h.engine.reachable = false; expect(status(h, 'engine')).toBe('down'); expect(overallStatus(h)).toBe('down');
    const g = base(); g.engine.matchesPin = false; expect(status(g, 'engine')).toBe('degraded');
  });
  it('engine: an unreported digest is not a guess, and is called out', () => {
    const h = base(); (h.engine as { matchesPin: boolean | null }).matchesPin = null;
    const c = deriveChecks(h).find((x) => x.id === 'engine')!; expect(c.status).toBe('ok'); expect(c.note).toMatch(/cannot be verified/);
  });
  it('queue: amber above 100 messages; unavailable is grey, not green', () => {
    const h = base(); h.queue.messages = 101; expect(status(h, 'queue')).toBe('degraded');
    const g = base(); g.queue = { available: false, reason: 'not wired' } as Health['queue']; expect(status(g, 'queue')).toBe('unknown'); expect(overallStatus(g)).toBe('ok');
  });
  it('backups: red when failed or missing, amber after 26 hours, grey when not configured', () => {
    const a = base(); a.backup.ok = false; expect(status(a, 'backup')).toBe('down');
    const b = base(); b.backup.ageHours = 27; expect(status(b, 'backup')).toBe('degraded');
    const c = base(); c.backup.configured = false; expect(status(c, 'backup')).toBe('unknown');
    const d = base(); d.backup.found = false; expect(status(d, 'backup')).toBe('down');
  });
  it('restore test and contract suite: red when the last run failed', () => {
    const h = base(); h.restoreTest.ok = false; h.contractSuite.ok = false;
    expect(status(h, 'restore')).toBe('down'); expect(status(h, 'contract')).toBe('down');
  });
  it('errors: any 5xx in the last hour is red; five client groups in the last hour is amber', () => {
    const a = base(); a.errors.server5xx.lastHour = 1; expect(status(a, 'errors')).toBe('down');
    const b = base(); b.errors.client.lastHour = 5; expect(status(b, 'errors')).toBe('degraded');
  });
  it('a failing or stale job makes the whole board amber', () => {
    const h = base(); h.jobs = [{ id: 'purge', label: 'Purge', everySeconds: 3600, status: 'failing', lastRunAt: null, lastOkAt: null, lastError: 'x', runs: 1 }];
    expect(overallStatus(h)).toBe('degraded');
  });
});

describe("operator copy", () => {
  it("the errors headline agrees with its status and the engine card names no image or digest", () => {
    const ok = base(); ok.errors.server5xx.last24h = 37; const c = deriveChecks(ok).find((x) => x.id === "errors")!;
    expect(c.status).toBe("ok"); expect(c.summary).toBe("No server errors in the last hour");
    const bad = base(); bad.errors.server5xx.lastHour = 2; expect(deriveChecks(bad).find((x) => x.id === "errors")!.summary).toMatch(/2 server errors/);
    const e = deriveChecks(base()).find((x) => x.id === "engine")!;
    expect(JSON.stringify(e)).not.toMatch(/sha256|image/i);
  });
});

import { formatUptime } from "./health";
describe("formatUptime", () => { it("reads in days, hours and minutes", () => { expect(formatUptime(412 * 3600)).toBe("17 d 4 h"); expect(formatUptime(5 * 3600 + 720)).toBe("5 h 12 min"); expect(formatUptime(90)).toBe("1 min"); }); });
