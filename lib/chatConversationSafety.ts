import type { ChatMessage } from '@/types/Message';
import { isLockedText } from '@/lib/privateDataCrypto';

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

/** Sender types arrive as 'EXPERT' from messages and 'expert' from profiles. */
export function normalizeSenderType(
    value: unknown,
): 'student' | 'expert' | 'peer' | 'admin' {
    const normalized = typeof value === 'string' ? value.trim().toLowerCase() : '';
    return normalized === 'expert' || normalized === 'peer' || normalized === 'admin'
        ? normalized
        : 'student';
}

/**
 * Merge a polled server snapshot with what is already on screen.
 * Optimistic (temp_) messages and realtime arrivals newer than the
 * snapshot must not vanish because a poll started before they landed.
 */
export function mergeChatMessages<T extends { id: string; created_at: string; sender_id?: string; message?: string; send_state?: 'sending' | 'failed' }>(
    serverMessages: readonly T[],
    currentMessages: readonly T[],
): T[] {
    const serverIds = new Set(serverMessages.map(message => message.id));
    const newestServerTime = serverMessages.reduce((latest, message) => {
        const time = Date.parse(message.created_at);
        return Number.isFinite(time) && time > latest ? time : latest;
    }, Number.NEGATIVE_INFINITY);

    const preserved = currentMessages.filter(message => {
        if (serverIds.has(message.id)) return false;
        // Fail hua / bheja ja raha message poll se kabhi gayab
        // nahi hota: saamne wale ka naya message aa jaye tab bhi
        // woh bubble retry ke saath screen par rehta hai. Server
        // par wahi id aa jaye to upar wali line use pakka kar
        // deti hai, duplicate nahi banta.
        if (message.send_state) return true;
        if (message.id.startsWith('temp_')) {
            // Realtime/poll may deliver the saved row before the send
            // confirms: drop the optimistic copy it matches.
            const tempTime = Date.parse(message.created_at);
            const confirmed = !!message.sender_id && !!message.message &&
              serverMessages.some(server =>
                server.sender_id === message.sender_id &&
                server.message === message.message &&
                Math.abs(Date.parse(server.created_at) - tempTime) <= 2 * 60 * 1000);
            return !confirmed;
        }
        const time = Date.parse(message.created_at);
        return Number.isFinite(time) && time > newestServerTime;
    });

    // Key ready hone se pehle wala snapshot "Private" la sakta
    // hai. Screen par asal text pehle se dikh raha ho to use
    // "Private" se kabhi mat badlo.
    const currentById = new Map(
        currentMessages.map(message => [message.id, message]),
    );
    const serverWithOriginal = serverMessages.map(message => {
        const current = currentById.get(message.id);
        if (message.message && isLockedText(message.message)
            && current?.message && !isLockedText(current.message)) {
            return { ...message, message: current.message };
        }
        return message;
    });

    const seen = new Set<string>();
    return [...serverWithOriginal, ...preserved]
        .filter(message => {
            if (seen.has(message.id)) return false;
            seen.add(message.id);
            return true;
        })
        .sort((a, b) => {
            const diff = Date.parse(a.created_at) - Date.parse(b.created_at);
            return Number.isFinite(diff) && diff !== 0 ? diff : a.id.localeCompare(b.id);
        });
}

/** Auto-scroll only while the reader is already at (near) the bottom. */
export function isNearChatBottom(input: {
    contentOffsetY: number;
    layoutHeight: number;
    contentHeight: number;
    threshold?: number;
}): boolean {
    const threshold = input.threshold ?? 80;
    if (!Number.isFinite(input.contentHeight) || input.contentHeight <= 0) return true;
    return input.contentOffsetY + input.layoutHeight >= input.contentHeight - threshold;
}

/** The unread dot is only for incoming, unread messages. */
export function isUnreadIncomingMessage(
    message: { is_read?: boolean | null; originalSenderId?: string; sender_id?: string },
    viewerId: string | null | undefined,
): boolean {
    if (!viewerId || message.is_read) return false;
    const actualSender = message.originalSenderId ?? message.sender_id;
    return Boolean(actualSender) && actualSender !== viewerId;
}
