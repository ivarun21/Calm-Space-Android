import type { ChatMessage } from '@/types/Message';

// Frontend checks prevent stale cached data from crossing account boundaries.
// Supabase RLS must still enforce actual server-side access.
export function isExpertConversationReady(
    authenticatedUserId: string | null,
    expertProfileId: string | null,
    studentProfileId: string | null,
    requestedStudentId: string | null,
): boolean {
    return Boolean(authenticatedUserId && expertProfileId && studentProfileId &&
        requestedStudentId &&
        authenticatedUserId === expertProfileId &&
        studentProfileId === requestedStudentId &&
        expertProfileId !== studentProfileId);
}

export function isConversationMessage(
    message: Partial<ChatMessage> | null | undefined,
    expertId: string,
    studentId: string,
): boolean {
    if (!message || typeof message.id !== 'string' || !message.id ||
        typeof message.sender_id !== 'string' ||
        typeof message.receiver_id !== 'string') return false;
    return (message.sender_id === expertId && message.receiver_id === studentId) ||
        (message.sender_id === studentId && message.receiver_id === expertId);
}
