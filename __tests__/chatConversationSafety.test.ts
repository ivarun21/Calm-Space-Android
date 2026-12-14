import { isConversationMessage, isExpertConversationReady } from '@/lib/chatConversationSafety';

describe('expert chat identity and message isolation', () => {
    it('waits until both profiles match the signed-in expert and requested student', () => {
        expect(isExpertConversationReady('expert-a', 'expert-a', 'student-a', 'student-a')).toBe(true);
        expect(isExpertConversationReady('expert-a', null, 'student-a', 'student-a')).toBe(false);
    });

    it('rejects a cached expert profile after account switching', () => {
        expect(isExpertConversationReady('expert-b', 'expert-a', 'student-a', 'student-a')).toBe(false);
    });

    it('rejects a stale or self-addressed student profile', () => {
        expect(isExpertConversationReady('expert-a', 'expert-a', 'student-b', 'student-a')).toBe(false);
        expect(isExpertConversationReady('expert-a', 'expert-a', 'expert-a', 'expert-a')).toBe(false);
    });

    it('accepts messages in either direction for this conversation', () => {
        expect(isConversationMessage({ id: '1', sender_id: 'expert', receiver_id: 'student' }, 'expert', 'student')).toBe(true);
        expect(isConversationMessage({ id: '2', sender_id: 'student', receiver_id: 'expert' }, 'expert', 'student')).toBe(true);
    });

    it('ignores messages involving any third party or malformed payload', () => {
        expect(isConversationMessage({ id: '3', sender_id: 'other', receiver_id: 'expert' }, 'expert', 'student')).toBe(false);
        expect(isConversationMessage({ id: '4', sender_id: 'expert', receiver_id: 'other' }, 'expert', 'student')).toBe(false);
        expect(isConversationMessage(null, 'expert', 'student')).toBe(false);
        expect(isConversationMessage({ sender_id: 'expert', receiver_id: 'student' }, 'expert', 'student')).toBe(false);
    });
});
