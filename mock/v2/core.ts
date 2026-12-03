// Staff, roles and four-eyes approvals, shaped exactly like docs/operator-api.yaml.
import { randomBytes } from 'node:crypto';
import { OPERATORS, iso, type Operator, type WsInternal, type Seed } from '../data';
import { ALL_PERMISSIONS, PERMISSION_LABEL, ROLES, ROLE_LABEL, ROLE_PERMISSIONS, isRole, type Permission, type Role } from '../../src/lib/permissions';
import type { V2Module } from './index';

const HOUR = 3_600_000;
const TTL = 24 * HOUR;
export type StaffRow = Operator & { active: boolean; addedBy: string; addedAt: string; updatedBy: string | null; updatedAt: string | null; removedBy: string | null; removedAt: string | null };
let staffDb: StaffRow[] = [];
const fresh = (): StaffRow[] => OPERATORS.map((o) => ({ ...o, active: true, addedBy: 'bootstrap:FLLARE_OPERATORS', addedAt: iso(Date.now() - 120 * 86_400_000), updatedBy: null, updatedAt: null, removedBy: null, removedAt: null }));
export const staff = () => (staffDb.length ? staffDb : (staffDb = fresh()));
export const staffRole = (email: string): Role | null => staff().find((s) => s.email === email && s.active)?.role ?? null;
const member = (s: StaffRow, logins: Seed['audit']) => ({ email: s.email, role: s.role, roleLabel: ROLE_LABEL[s.role], status: s.active ? 'active' : 'removed', twoFactor: s.twoFactor, addedBy: s.addedBy, addedAt: s.addedAt, updatedBy: s.updatedBy, updatedAt: s.updatedAt, removedBy: s.removedBy, removedAt: s.removedAt, lastSignInAt: logins.filter((a) => a.operator === s.email && a.action === 'auth.login' && a.result === 'ok').sort((a, b) => b.id - a.id)[0]?.at ?? null });
const activeOwners = () => staff().filter((s) => s.active && s.role === 'owner').length;

type Kind = 'workspace.delete' | 'workspace.transfer_ownership';
type Appr = { id: string; kind: Kind; w: WsInternal; params: Record<string, string>; reason: string; requestedBy: string; requestedAt: number; status: 'pending' | 'approved' | 'rejected' | 'expired' | 'cancelled' | 'failed'; decidedBy: string | null; decidedAt: number | null; note: string | null; result: unknown };
let approvals: Appr[] = []; let seeded = false;
const PERM: Record<Kind, Permission> = { 'workspace.delete': 'organizations.delete', 'workspace.transfer_ownership': 'organizations.transfer' };
const LABEL: Record<Kind, (a: Appr) => string> = { 'workspace.delete': (a) => `Delete ${a.w.ws.name}`, 'workspace.transfer_ownership': (a) => `Transfer ${a.w.ws.name} to ${a.params.newOwner}` };
const iso2 = (n: number | null) => (n === null ? null : iso(n));

function render(a: Appr, viewer: string) {
  const perm = PERM[a.kind]; const role = staffRole(viewer);
  const others = staff().filter((s) => s.active && s.twoFactor && s.email !== a.requestedBy && ROLE_PERMISSIONS[s.role].includes(perm)).length;
  return {
    id: a.id, kind: a.kind, label: LABEL[a.kind](a), permission: perm, target: { type: 'organization', id: a.w.ws.id, name: a.w.ws.name }, params: a.params, reason: a.reason,
    requestedBy: a.requestedBy, requestedRole: staffRole(a.requestedBy) ?? 'owner', requestedAt: iso(a.requestedAt), expiresAt: iso(a.requestedAt + TTL), status: a.status,
    decidedBy: a.decidedBy, decidedRole: a.decidedBy ? staffRole(a.decidedBy) : null, decidedAt: iso2(a.decidedAt), decisionNote: a.note, result: a.result as object | null,
    youCanDecide: a.status === 'pending' && a.requestedBy !== viewer && !!role && ROLE_PERMISSIONS[role].includes(perm), youCanCancel: a.status === 'pending' && a.requestedBy === viewer, approversAvailable: others,
  };
}

/** Called by the v1 routes DELETE /workspaces/{id} and POST /workspaces/{id}/transfer-ownership, which now answer 202. */
export function createApproval(o: { kind: Kind; w: WsInternal; by: string; reason: string; params: Record<string, string>; db: () => Seed; now: () => number; audit: (op: string, action: string, target: string, result?: string, detail?: string, extra?: { reason?: string }) => void }):
  { approval: ReturnType<typeof render> } | { error: { status: number; code: string; message: string } } {
  if (approvals.some((a) => a.status === 'pending' && a.w === o.w && a.kind === o.kind && Date.now() - a.requestedAt < TTL)) return { error: { status: 409, code: 'approval_pending', message: 'There is already a pending request for this.' } };
  const a: Appr = { id: `apr_${randomBytes(4).toString('hex')}`, kind: o.kind, w: o.w, params: o.params, reason: o.reason, requestedBy: o.by, requestedAt: o.now(), status: 'pending', decidedBy: null, decidedAt: null, note: null, result: null };
  approvals.unshift(a); o.audit(o.by, 'approval.request', o.w.ws.name, 'ok', `${a.kind}`, { reason: o.reason });
  return { approval: render(a, o.by) };
}

export const core: V2Module = {
  name: 'core',
  reset() { approvals = []; seeded = false; staffDb = fresh(); },
  async handle(ctx) {
    const { path, method, q } = ctx;
    if (!seeded) {
      seeded = true;
      const w = ctx.db().workspaces.find((x) => x.ws.name === 'Brightwater Legal'); const admin = w?.people.find((p) => p.role === 'admin');
      if (w && admin) approvals.push({ id: 'apr_seed01', kind: 'workspace.transfer_ownership', w, params: { newOwner: admin.email, previousOwner: w.ws.owner }, reason: 'The founder left the company; the managing director asked in writing.', requestedBy: 'cofounder@compact.test', requestedAt: ctx.now() - 5 * HOUR, status: 'pending', decidedBy: null, decidedAt: null, note: null, result: null });
    }

    if (path === '/op/v1/staff' && method === 'GET') return ctx.send(200, { staff: staff().map((s) => member(s, ctx.db().audit)), activeOwners: activeOwners() }), true;
    if (path === '/op/v1/staff' && method === 'POST') {
      if (!ctx.require('staff.manage')) return true;
      const b = await ctx.body(); const email = String(b.email ?? '').trim().toLowerCase();
      if (!isRole(b.role)) return ctx.err(422, 'invalid_role', 'role must be owner, operations, support or read_only'), true;
      if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return ctx.err(422, 'invalid_email', 'That is not an email address.'), true;
      if (!email.endsWith('@compact.test')) return ctx.err(422, 'no_mailbox', 'That address is not a Compact mailbox.'), true;
      const cur = staff().find((s) => s.email === email);
      if (cur?.active) return ctx.err(409, 'already_staff', 'Already staff.'), true;
      const row: StaffRow = cur ?? { email, password: 'compact-ops-new', twoFactor: true, role: b.role, active: true, addedBy: ctx.op, addedAt: iso(ctx.now()), updatedBy: null, updatedAt: null, removedBy: null, removedAt: null };
      Object.assign(row, { role: b.role, active: true, addedBy: ctx.op, addedAt: iso(ctx.now()), removedBy: null, removedAt: null }); if (!cur) staff().push(row);
      ctx.audit(ctx.op, 'staff.add', email, 'ok', '', { after: { role: b.role } });
      return ctx.send(201, { member: member(row, ctx.db().audit) }), true;
    }
    if (path === '/op/v1/staff/roles' && method === 'GET') {
      return ctx.send(200, {
        roles: ROLES.map((r) => ({ id: r, label: ROLE_LABEL[r], description: { owner: 'Everything.', operations: 'Platform and mail operations.', support: 'Customer views, notes and resume links.', read_only: 'Every read and export.' }[r], permissions: ROLE_PERMISSIONS[r] })),
        permissions: ALL_PERMISSIONS.map((id) => ({ id, label: PERMISSION_LABEL[id].charAt(0).toUpperCase() + PERMISSION_LABEL[id].slice(1) })),
        fourEyes: [{ kind: 'workspace.delete', label: 'Delete an organization', permission: 'organizations.delete', rule: 'A different Owner approves within 24 hours.' }, { kind: 'workspace.transfer_ownership', label: 'Transfer organization ownership', permission: 'organizations.transfer', rule: 'A different Owner approves within 24 hours.' }],
      }), true;
    }
    let m = path.match(/^\/op\/v1\/staff\/([^/]+)$/);
    if (m && (method === 'PUT' || method === 'DELETE')) {
      if (!ctx.require('staff.manage')) return true;
      const email = decodeURIComponent(m[1]!).toLowerCase(); const s = staff().find((x) => x.email === email && x.active); if (!s) return ctx.err(404, 'not_found', 'No such staff member.'), true;
      const b = await ctx.body();
      if (method === 'PUT') {
        if (!isRole(b.role)) return ctx.err(422, 'invalid_role', 'role must be owner, operations, support or read_only'), true;
        if (email === ctx.op) return ctx.err(403, 'own_role', 'Another Owner changes your role.'), true;
        if (s.role === 'owner' && b.role !== 'owner' && activeOwners() <= 1) return ctx.err(409, 'last_owner', 'There must be at least one Owner.'), true;
        const before = s.role; s.role = b.role; s.updatedBy = ctx.op; s.updatedAt = iso(ctx.now()); ctx.audit(ctx.op, 'staff.role', email, 'ok', '', { reason: String(b.reason ?? ''), before: { role: before }, after: { role: b.role } });
        return ctx.send(200, { member: member(s, ctx.db().audit) }), true;
      }
      if (email === ctx.op) return ctx.err(403, 'own_access', 'You cannot remove yourself.'), true;
      if (s.role === 'owner' && activeOwners() <= 1) return ctx.err(409, 'last_owner', 'There must be at least one Owner.'), true;
      s.active = false; s.removedBy = ctx.op; s.removedAt = iso(ctx.now()); ctx.audit(ctx.op, 'staff.remove', email, 'ok', '', { reason: String(b.reason ?? ''), before: { role: s.role } });
      return ctx.send(204), true;
    }

    if (path === '/op/v1/approvals' && method === 'GET') {
      const st = q.get('status') ?? 'pending'; const now = ctx.now();
      for (const a of approvals) if (a.status === 'pending' && a.requestedAt + TTL < now) a.status = 'expired';
      return ctx.send(200, { approvals: approvals.filter((a) => st === 'all' || a.status === st).map((a) => render(a, ctx.op)), ttlSeconds: 86400 }), true;
    }
    m = path.match(/^\/op\/v1\/approvals\/([^/]+)$/);
    if (m && method === 'GET') { const a = approvals.find((x) => x.id === m![1]); return a ? ctx.send(200, { approval: render(a, ctx.op) }) : ctx.err(404, 'not_found', 'No such request.'), true; }
    m = path.match(/^\/op\/v1\/approvals\/([^/]+)\/(approve|reject|cancel)$/);
    if (m && method === 'POST') {
      const a = approvals.find((x) => x.id === m![1]); if (!a) return ctx.err(404, 'not_found', 'No such request.'), true;
      const kind = m[2]!; const b = await ctx.body();
      if (a.status === 'pending' && a.requestedAt + TTL < ctx.now()) a.status = 'expired';
      if (kind === 'cancel') {
        if (a.requestedBy !== ctx.op) return ctx.err(403, 'not_requester', 'Only the person who asked can cancel.'), true;
        if (a.status !== 'pending') return ctx.err(409, 'not_pending', `This request is already ${a.status}.`), true;
        a.status = 'cancelled'; a.decidedBy = ctx.op; a.decidedAt = ctx.now(); ctx.audit(ctx.op, 'approval.cancel', a.w.ws.name, 'ok', a.kind); return ctx.send(200, { approval: render(a, ctx.op) }), true;
      }
      if (a.requestedBy === ctx.op) { ctx.audit(ctx.op, 'access.denied', a.id, 'denied', 'self_approval'); return ctx.err(403, 'self_approval', 'A different staff member has to decide this.'), true; }
      if (!ctx.require(PERM[a.kind])) return true;
      if (a.status === 'expired') return ctx.err(409, 'approval_expired', 'This request has expired.'), true;
      if (a.status !== 'pending') return ctx.err(409, 'not_pending', `This request is already ${a.status}.`), true;
      a.decidedBy = ctx.op; a.decidedAt = ctx.now(); a.note = b.note ? String(b.note) : null;
      if (kind === 'reject') { a.status = 'rejected'; ctx.audit(ctx.op, 'approval.reject', a.w.ws.name, 'ok', a.kind, { reason: a.note ?? '' }); return ctx.send(200, { approval: render(a, ctx.op) }), true; }
      const w = a.w;
      if (w.ws.status === 'deleted') { a.status = 'failed'; a.result = { error: { code: 'workspace_deleted', message: 'This organization is already deleted.' } }; }
      else if (a.kind === 'workspace.delete') { ctx.actions.deleteWorkspace(w, ctx.op); a.status = 'approved'; a.result = { sessionsEnded: w.ws.users, purgeAfter: w.ws.purgeAfter }; }
      else if (ctx.actions.transferOwnership(w, ctx.op, a.params.newOwner!)) { a.status = 'approved'; a.result = { owner: a.params.newOwner, previousOwner: a.params.previousOwner }; }
      else { a.status = 'failed'; a.result = { error: { code: 'not_a_member', message: 'That person is no longer in this organization.' } }; }
      ctx.audit(ctx.op, 'approval.approve', w.ws.name, a.status === 'approved' ? 'ok' : 'failed', `${a.kind}; requested by ${a.requestedBy}`, { reason: a.reason });
      return ctx.send(200, { approval: render(a, ctx.op) }), true;
    }
    return false;
  },
};
