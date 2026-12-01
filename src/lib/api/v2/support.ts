// Operator API v2: support requests and assistant conversations.
import { useV2 } from '../v2';
import type { Paged } from './people';

export type RequestStatus = 'open' | 'pending' | 'solved';
export type SupportRequest = {
  id: string; subject: string; status: RequestStatus; priority: 'normal' | 'high';
  workspaceId: string | null; workspaceName: string | null; requester: string; assignee: string | null; openedAt: string; updatedAt: string;
};
export type RequestQuery = { q?: string; status?: RequestStatus; limit: number; offset: number };
export type RequestList = Paged & { counts: Record<RequestStatus, number>; requests: SupportRequest[] };

export type HandledBy = 'assistant' | 'human' | 'handed_off';
export type Conversation = {
  id: string; workspaceId: string | null; workspaceName: string | null; person: string; handledBy: HandledBy;
  topic: string; lastMessageAt: string; messages: number; resolved: boolean;
};
export type ConversationQuery = { q?: string; handledBy?: HandledBy; limit: number; offset: number };
export type ConversationList = Paged & { conversations: Conversation[] };
export type ConversationDetail = Conversation & { transcript: { at: string; from: 'customer' | 'assistant' | 'staff'; text: string }[] };

export const useRequests = (q: RequestQuery) => useV2<RequestList>(['support-requests', q], '/support/requests', q, { keepPrevious: true });
export const useConversations = (q: ConversationQuery) => useV2<ConversationList>(['support-conversations', q], '/support/conversations', q, { keepPrevious: true });
export const useConversation = (id: string | null) => useV2<ConversationDetail>(['support-conversation', id], `/support/conversations/${encodeURIComponent(id ?? '')}`, undefined, { enabled: !!id });
