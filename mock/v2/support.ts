// Mock v2: support requests and assistant conversations (read-only; the in-house assistant and helpdesk come later).
import { iso } from '../data';
import type { Conversation, ConversationDetail, HandledBy, RequestStatus, SupportRequest } from '../../src/lib/api/v2/support';
import { paged, type V2Ctx, type V2Module } from './index';

const HOUR = 3_600_000;
const SUBJECTS = ['Cannot sign in after changing phone', 'Domain records not verifying', 'Move mail from Google Workspace', 'Shared mailbox permissions', 'Storage almost full', 'Mail from us goes to spam at a customer', 'Add a second domain', 'Two-step code stopped working', 'Invoice question', 'Calendar invite shows wrong time zone', 'Bulk-create mailboxes', 'Remove a former employee'];
const TOPICS = ['Sign-in help', 'DNS records', 'Importing mail', 'Mailbox storage', 'Spam folder', 'Two-step sign-in', 'Adding a domain', 'Shared mailboxes'];

function build(ctx: V2Ctx) {
  const ws = ctx.db().workspaces.filter((w) => w.ws.status === 'active' && w.ws.source === 'signup'); const now = ctx.now();
  const requests: SupportRequest[] = SUBJECTS.map((subject, i) => {
    const w = ws[(i * 3 + 1) % ws.length]!; const status: RequestStatus = i % 4 === 3 ? 'solved' : i % 4 === 2 ? 'pending' : 'open';
    return { id: `REQ-${1040 + i}`, subject, status, priority: (i % 5 === 0 ? 'high' : 'normal') as SupportRequest['priority'], workspaceId: i === 8 ? null : w.ws.id, workspaceName: i === 8 ? null : w.ws.name, requester: w.people[1]?.email ?? w.ws.owner, assignee: status === 'open' && i % 3 === 0 ? null : 'support@fllare.test', openedAt: iso(now - (i + 1) * 7 * HOUR), updatedAt: iso(now - (i + 1) * 3 * HOUR) };
  }).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  const conversations: Conversation[] = TOPICS.map((topic, i) => {
    const w = ws[(i * 2 + 2) % ws.length]!; const handledBy: HandledBy = i % 3 === 0 ? 'handed_off' : i % 3 === 1 ? 'assistant' : 'human';
    return { id: `cv_${1000 + i}`, workspaceId: w.ws.id, workspaceName: w.ws.name, person: w.people[i % w.people.length]!.email, handledBy, topic, lastMessageAt: iso(now - (i + 1) * 5 * HOUR), messages: 3 + (i % 4) * 2, resolved: handledBy === 'assistant' && i % 2 === 1 };
  });
  return { requests, conversations };
}

export const support: V2Module = {
  name: 'support',
  handle(ctx) {
    if (ctx.method !== 'GET') return false;
    const term = (ctx.q.get('q') ?? '').trim().toLowerCase();
    if (ctx.path === '/op/v1/support/requests') {
      const { requests } = build(ctx); const st = ctx.q.get('status');
      const counts = { open: 0, pending: 0, solved: 0 }; for (const r of requests) counts[r.status]++;
      const rows = requests.filter((r) => (!st || r.status === st) && (!term || [r.subject, r.requester, r.workspaceName, r.id].some((v) => v?.toLowerCase().includes(term))));
      ctx.send(200, { ...paged(ctx, 'requests', rows), counts }); return true;
    }
    if (ctx.path === '/op/v1/support/conversations') {
      const { conversations } = build(ctx); const hb = ctx.q.get('handledBy');
      const rows = conversations.filter((c) => (!hb || c.handledBy === hb) && (!term || [c.person, c.topic, c.workspaceName].some((v) => v?.toLowerCase().includes(term))));
      ctx.send(200, paged(ctx, 'conversations', rows)); return true;
    }
    const m = ctx.path.match(/^\/op\/v1\/support\/conversations\/([^/]+)$/);
    if (m) {
      const c = build(ctx).conversations.find((x) => x.id === decodeURIComponent(m[1]!)); if (!c) { ctx.err(404, 'not_found', 'Conversation not found.'); return true; }
      const t = Date.parse(c.lastMessageAt);
      const transcript: ConversationDetail['transcript'] = [
        { at: iso(t - 12 * 60_000), from: 'customer', text: `Hi, I need help with: ${c.topic.toLowerCase()}.` },
        { at: iso(t - 11 * 60_000), from: 'assistant', text: 'Thanks. I can help with that. Can you tell me what you see on your screen?' },
        { at: iso(t - 8 * 60_000), from: 'customer', text: 'It says the setting is unavailable for my account.' },
        ...(c.handledBy === 'assistant' ? [{ at: iso(t), from: 'assistant' as const, text: 'That setting is controlled by your organization owner. I have sent them a note.' }] : [{ at: iso(t - 5 * 60_000), from: 'assistant' as const, text: 'I am passing this to a person on the team.' }, { at: iso(t), from: 'staff' as const, text: 'Picking this up now. I can see the account and will fix it.' }]),
      ];
      ctx.send(200, { ...c, transcript }); return true;
    }
    return false;
  },
};
