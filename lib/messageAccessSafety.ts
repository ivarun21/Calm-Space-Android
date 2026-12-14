import type { ChatMessage } from '@/types/Message';

/** Client-side data isolation. Supabase RLS is still the authorization boundary. */
export function isAuthenticatedMessageAccount(
  requestedId: string | null | undefined,
  authenticatedId: string | null | undefined,
): boolean {
  return Boolean(requestedId && authenticatedId && requestedId === authenticatedId);
}

export function isAuthenticatedChatParticipant(
  authenticatedId: string | null | undefined,
  firstId: string | null | undefined,
  secondId: string | null | undefined,
): boolean {
  return Boolean(authenticatedId && firstId && secondId && firstId !== secondId &&
    (authenticatedId === firstId || authenticatedId === secondId));
}

export function isMessageForAccount(
  message: Partial<ChatMessage> | null | undefined,
  accountId: string,
): boolean {
  return Boolean(message && accountId &&
    (message.sender_id === accountId || message.receiver_id === accountId));
}

export function isConfirmedMessageInsert(
  saved: Partial<ChatMessage> | null | undefined,
  requested: Pick<ChatMessage, 'sender_id' | 'receiver_id' | 'message'>,
): boolean {
  return Boolean(saved && typeof saved.id === 'string' && saved.id &&
    saved.sender_id === requested.sender_id &&
    saved.receiver_id === requested.receiver_id &&
    saved.message === requested.message);
}
