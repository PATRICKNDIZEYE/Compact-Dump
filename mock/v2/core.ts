// Staff, roles and four-eyes approvals (request, a second Owner approves, then it runs).
import { randomBytes } from 'node:crypto';
import { OPERATORS, iso } from '../data';
import { PERMISSIONS, ROLES, ROLE_LABEL, ROLE_SUMMARY } from '../../src/lib/permissions';
import type { Approval, ApprovalAction } from '../../src/lib/api/v2';
import type { V2Module } from './index';

const HOUR = 3_600_000;
let approvals: Approval[] = [];
let seeded = false;

export const core: V2Module = {
  name: 'core',
  reset() { approvals = []; seeded = false; },
  async handle(ctx) {
    const { path, method, q } = ctx;
    if (!seeded) {
      seeded = true;
      const w = ctx.db().workspaces.find((x) => x.ws.name === 'Brightwater Legal');
      const admin = w?.people.find((p) => p.role === 'admin');
      if (w && admin) approvals.push({ id: 'apr_seed01', action: 'workspace.transfer_ownership', status: 'pending', workspaceId: w.ws.id, workspaceName: w.ws.name, params: { email: admin.email }, reason: 'The founder left the company; the managing director asked in writing.', requestedBy: 'cofounder@fllare.test', requestedAt: iso(ctx.now() - 5 * HOUR), expiresAt: iso(ctx.now() + 67 * HOUR), decidedBy: null, decidedAt: null, note: null });
    }

    if (path === '/op/v1/staff' && method === 'GET') {
      const logins = ctx.db().audit.filter((a) => a.action === 'auth.login' && a.result === 'ok');
      return ctx.send(200, { source: 'Gateway configuration', staff: OPERATORS.map((o) => ({ email: o.email, role: o.role, twoFactor: o.twoFactor, status: o.twoFactor ? 'active' : 'disabled', lastSignInAt: logins.filter((a) => a.operator === o.email).sort((a, b) => b.id - a.id)[0]?.at ?? null })) }), true;
    }
    if (path === '/op/v1/roles' && method === 'GET') {
      return ctx.send(200, { roles: ROLES.map((r) => ({ id: r, label: ROLE_LABEL[r], summary: ROLE_SUMMARY[r] })), permissions: Object.entries(PERMISSIONS).map(([id, p]) => ({ id, label: p.label, group: p.group, roles: p.roles })) }), true;
    }

    if (path === '/op/v1/approvals' && method === 'GET') {
      const st = q.get('status');
      const now = ctx.now();
      for (const a of approvals) if (a.status === 'pending' && Date.parse(a.expiresAt) < now) a.status = 'expired';
      return ctx.send(200, { approvals: approvals.filter((a) => !st || a.status === st).sort((a, b) => b.requestedAt.localeCompare(a.requestedAt)) }), true;
    }
    if (path === '/op/v1/approvals' && method === 'POST') {
      const b = await ctx.body(); const action = b.action as ApprovalAction;
      if (action !== 'workspace.delete' && action !== 'workspace.transfer_ownership') return ctx.err(422, 'invalid_action', 'Unknown action.'), true;
      if (!ctx.require(action === 'workspace.delete' ? 'org.delete_request' : 'org.transfer_request')) return true;
      const w = ctx.wsById(String(b.workspaceId)); if (!w) return ctx.err(404, 'not_found', 'Organization not found.'), true;
      const reason = String(b.reason ?? '').trim(); if (!reason) return ctx.err(422, 'reason_required', 'A reason is required.'), true;
      if (w.ws.status === 'deleted') return ctx.err(409, 'workspace_deleted', 'This organization is already deleted.'), true;
      if (action === 'workspace.delete' && w.ws.source === 'bootstrap') return ctx.err(400, 'bootstrap_workspace', 'The server’s own organization cannot be deleted.'), true;
      if (action === 'workspace.transfer_ownership') {
        const next = w.people.find((p) => p.email === b.params?.email);
        if (!next) return ctx.err(422, 'not_a_member', 'That person is not in this organization.'), true;
        if (next.role === 'owner') return ctx.err(409, 'already_owner', 'That person is already the owner.'), true;
      }
      if (approvals.some((a) => a.status === 'pending' && a.workspaceId === w.ws.id && a.action === action)) return ctx.err(409, 'already_requested', 'There is already a pending request for this.'), true;
      const a: Approval = { id: `apr_${randomBytes(4).toString('hex')}`, action, status: 'pending', workspaceId: w.ws.id, workspaceName: w.ws.name, params: action === 'workspace.transfer_ownership' ? { email: String(b.params.email) } : {}, reason, requestedBy: ctx.op, requestedAt: iso(ctx.now()), expiresAt: iso(ctx.now() + 72 * HOUR), decidedBy: null, decidedAt: null, note: null };
      approvals.unshift(a); ctx.audit(ctx.op, 'approval.request', w.ws.name, 'ok', `${action}: ${reason}`);
      return ctx.send(201, a), true;
    }
    const m = path.match(/^\/op\/v1\/approvals\/([^/]+)\/(approve|reject|cancel)$/);
    if (m && method === 'POST') {
      const a = approvals.find((x) => x.id === m[1]); if (!a) return ctx.err(404, 'not_found', 'Request not found.'), true;
      const kind = m[2]!; const b = await ctx.body();
      if (a.status !== 'pending') return ctx.err(409, 'not_pending', `This request is already ${a.status}.`), true;
      if (kind === 'cancel') {
        if (a.requestedBy !== ctx.op) return ctx.err(403, 'forbidden', 'Only the person who made the request can cancel it.'), true;
        a.status = 'cancelled'; a.decidedBy = ctx.op; a.decidedAt = iso(ctx.now()); ctx.audit(ctx.op, 'approval.cancel', a.workspaceName); return ctx.send(200, a), true;
      }
      if (!ctx.require('approval.decide')) return true;
      if (a.requestedBy === ctx.op) { ctx.audit(ctx.op, 'access.denied', a.id, 'denied', 'own_request'); return ctx.err(403, 'own_request', 'A second staff member must decide this request.'), true; }
      a.decidedBy = ctx.op; a.decidedAt = iso(ctx.now()); a.note = b.note ? String(b.note) : null;
      if (kind === 'reject') { a.status = 'rejected'; ctx.audit(ctx.op, 'approval.reject', a.workspaceName, 'ok', a.note ?? ''); return ctx.send(200, a), true; }
      const w = ctx.wsById(a.workspaceId); if (!w) return ctx.err(404, 'not_found', 'Organization not found.'), true;
      if (a.action === 'workspace.delete') ctx.actions.deleteWorkspace(w, a.requestedBy);
      else if (!ctx.actions.transferOwnership(w, a.requestedBy, a.params.email ?? '')) return ctx.err(409, 'not_a_member', 'That person is no longer in this organization.'), true;
      a.status = 'executed'; ctx.audit(ctx.op, 'approval.approve', a.workspaceName, 'ok', `${a.action} requested by ${a.requestedBy}`);
      return ctx.send(200, a), true;
    }
    return false;
  },
};
