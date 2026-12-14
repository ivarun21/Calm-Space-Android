import {
  isAuthenticatedMessageAccount,
  isAuthenticatedChatParticipant,
  isMessageForAccount,
  isConfirmedMessageInsert,
} from '@/lib/messageAccessSafety';

describe('message API account isolation', () => {
  it('rejects message list reads for a different or missing signed-in account', () => {
    expect(isAuthenticatedMessageAccount('a', 'a')).toBe(true);
    expect(isAuthenticatedMessageAccount('a', 'b')).toBe(false);
    expect(isAuthenticatedMessageAccount('a', null)).toBe(false);
    expect(isAuthenticatedMessageAccount('', '')).toBe(false);
  });

  it('requires authenticated membership of the requested two-person chat', () => {
    expect(isAuthenticatedChatParticipant('expert', 'expert', 'student')).toBe(true);
    expect(isAuthenticatedChatParticipant('student', 'expert', 'student')).toBe(true);
    expect(isAuthenticatedChatParticipant('other', 'expert', 'student')).toBe(false);
    expect(isAuthenticatedChatParticipant('expert', 'expert', 'expert')).toBe(false);
    expect(isAuthenticatedChatParticipant(null, 'expert', 'student')).toBe(false);
  });

  it('ignores fetched rows for unrelated users', () => {
    expect(isMessageForAccount({ sender_id: 'a', receiver_id: 'b' }, 'a')).toBe(true);
    expect(isMessageForAccount({ sender_id: 'a', receiver_id: 'b' }, 'b')).toBe(true);
    expect(isMessageForAccount({ sender_id: 'a', receiver_id: 'b' }, 'c')).toBe(false);
    expect(isMessageForAccount(null, 'a')).toBe(false);
  });

  it('requires a matching saved message before reporting a successful send', () => {
    const requested = { sender_id: 'a', receiver_id: 'b', message: 'hello' };
    expect(isConfirmedMessageInsert({ id: 'id-1', ...requested }, requested)).toBe(true);
    expect(isConfirmedMessageInsert(null, requested)).toBe(false);
    expect(isConfirmedMessageInsert({ id: 'id-1', ...requested, sender_id: 'c' }, requested)).toBe(false);
    expect(isConfirmedMessageInsert({ id: 'id-1', ...requested, message: 'other' }, requested)).toBe(false);
  });
});
