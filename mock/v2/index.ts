// Mock Operator API v2. Everything here is served only by the local mock server. The real gateway answers 404 for these routes until v2 ships,
// and the admin then shows "Not available on this server yet". Each area has its own module so areas can be built independently.
import type { Role, Permission } from '../../src/lib/permissions';
import type { Seed, WsInternal } from '../data';
import { core } from './core';
import { people } from './people';
import { mail } from './mail';
import { safety } from './safety';
import { incidents } from './incidents';
import { platform } from './platform';

export type V2Ctx = {
  path: string; method: string; q: URLSearchParams; op: string; role: Role;
  db: () => Seed; now: () => number; scenario: () => 'normal' | 'incident' | 'no_events';
  send: (status: number, body?: unknown) => void;
  err: (status: number, code: string, message: string) => void;
  body: () => Promise<any>;
  audit: (operator: string, action: string, target: string, result?: string, detail?: string, extra?: { reason?: string; before?: unknown; after?: unknown; targetType?: string }) => void;
  wsById: (id: string) => WsInternal | undefined;
  /** Sends 403 and returns false when the signed-in role lacks the permission. Use as `if (!ctx.require('x')) return true;`. */
  require: (p: Permission) => boolean;
  actions: { deleteWorkspace: (w: WsInternal, by: string) => void; transferOwnership: (w: WsInternal, by: string, email: string) => boolean };
};
export type V2Module = { name: string; handle: (ctx: V2Ctx) => Promise<boolean> | boolean; reset?: () => void };

const modules: V2Module[] = [core, people, mail, safety, incidents, platform];
export async function handleV2(ctx: V2Ctx): Promise<boolean> {
  if (!ctx.path.startsWith('/op/v1/')) return false;
  for (const m of modules) if (await m.handle(ctx)) return true;
  return false;
}
export const resetV2 = () => modules.forEach((m) => m.reset?.());

/** Shared helper: `{ total, limit, offset, <key>: page }` list responses. */
export function paged<T>(ctx: V2Ctx, key: string, rows: T[]) {
  const limit = Math.min(500, Math.max(1, Number(ctx.q.get('limit') || 50))); const offset = Math.max(0, Number(ctx.q.get('offset') || 0));
  return { total: rows.length, limit, offset, [key]: rows.slice(offset, offset + limit) };
}
