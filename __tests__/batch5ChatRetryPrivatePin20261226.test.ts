import * as fs from 'fs';
import * as path from 'path';
import { applySendState, cachedSendState, isFailedMessage } from '@/lib/chatSendState';
import { mergeChatMessages } from '@/lib/chatConversationSafety';
import { MAX_CHAT_PINS, sanitizeChatPins, toggleChatPin } from '@/lib/chatPins';

const read = (p: string) => fs.readFileSync(path.join(process.cwd(), p), 'utf8');

// Varun, 26 Dec 2026 batch 5: (13) fail hua message screen par
// rahe, tap se retry, draft na khoye, duplicate na bane;
// (14) dusre ki key na mile to "Private" atka na rahe;
// (15) pin server sync database haan ke bina nahi, local pakka.
describe('batch 5 chat retry, private key, pin', () => {
  it('fail nishan lagta aur pakka hone par hat-ta hai, id wahi rehti hai', () => {
    const messages = [{ id: 'a', message: 'hello' }, { id: 'b', message: 'hi' }];
    const failed = applySendState(messages, 'a', 'failed');
    expect(isFailedMessage(failed[0])).toBe(true);
    expect(failed[0].id).toBe('a');
    expect(failed[1]).toEqual(messages[1]);
    const sent = applySendState(failed, 'a', null);
    expect(sent[0]).toEqual({ id: 'a', message: 'hello' });
    // App band hone par bheja-ja-raha bhi failed bankar wapas
    // aata hai, retry usi id se jaata hai.
    expect(cachedSendState({ id: 'a', send_state: 'sending' })).toBe('failed');
    expect(cachedSendState({ id: 'a' })).toBeUndefined();
  });

  it('poll merge fail hue message ko nahi girata, server id aate hi pakka', () => {
    const failed = {
      id: 'mine-1', sender_id: 'me', message: 'hello',
      created_at: '2026-12-26T10:00:00.000Z', send_state: 'failed' as const,
    };
    const newerFromOther = {
      id: 'other-1', sender_id: 'other', message: 'reply',
      created_at: '2026-12-26T10:05:00.000Z',
    };
    const merged = mergeChatMessages([newerFromOther], [failed]);
    expect(merged.map((m) => m.id)).toEqual(['mine-1', 'other-1']);
    const confirmed = mergeChatMessages(
      [{ ...failed, send_state: undefined }, newerFromOther], [failed]);
    expect(confirmed.filter((m) => m.id === 'mine-1')).toHaveLength(1);
    expect(confirmed[0].send_state).toBeUndefined();
  });

  it('dono chat mein fail bubble retry ke saath rehta hai, gayab nahi hota', () => {
    for (const file of [
      'src/features/student/screens/ChatScreen.tsx',
      'src/features/expert/screens/ExpertChatScreen.tsx',
    ]) {
      const src = read(file);
      expect(src).toContain('Not sent. Tap to retry');
      expect(src).toContain('applySendState(');
      expect(src).toContain("tempId, 'failed')");
      expect(src).not.toContain('prev.filter(item => item.id !== tempId)');
      expect(src).not.toContain('previous.filter(item => item.id !== tempId)');
      // Retry wahi id bhejta hai: duplicate ka rasta band.
      expect(src).toContain('item.message, item.id');
      // Loading spinner/text nahi, seedha load; header mein Chat word nahi.
      expect(src).toContain('<ChatLoading />');
      expect(src).not.toContain('ActivityIndicator');
      expect(src).not.toContain('>Chat</Text>');
    }
    // Admin wahi shared chat use karta hai.
    expect(read('src/features/admin/screens/AdminChatScreen.tsx'))
      .toContain("from '@/src/features/student/screens/ChatScreen'");
    // Fail cache mein nishan ke saath, inbox seed use nahi mitata.
    const cache = read('lib/chatMessageCache.ts');
    expect(cache).toContain('cachedSendState(message)');
    expect(cache).toContain('keptFailed');
  });

  it('key fetch error par retry, saaf mana par turant rukta hai', () => {
    const src = read('lib/privateData.ts');
    expect(src).toContain('attempt < 3');
    expect(src).toContain('if (!view.failed) return null;');
    // Bhejte aur kholte samay taaza key ki ek aur koshish.
    expect(src).toContain('otherPublic = await fetchPublicKeyFresh(otherUserId);');
    expect(src).toContain('const fresh = await fetchPublicKeyFresh(otherUserId);');
    // Plain kabhi database nahi: key na mile to apni key se band.
    expect(src).toContain('otherPublic ?? bytesToBase64(own.publicKey)');
  });

  it('sender dobara encrypt inbox khulte hi karta hai, sirf chat par nahi', () => {
    expect(read('src/features/student/screens/MessagesScreen.tsx'))
      .toContain('migratePlainSentMessages(');
    expect(read('src/features/expert/screens/ConsultationScreen.tsx'))
      .toContain('migratePlainSentMessages(');
    const src = read('lib/privateData.ts');
    // Taaza recipient key, purani row par hi update, confirm karke ginti.
    expect(src).toContain('pending = fetchPublicKeyFresh(receiverId);');
    expect(src).toContain(".eq('message', row.message)");
    expect(src).toContain("if (!error && updated?.length) migrated += 1;");
    // Recipient ke khule chat mein dobara encrypt hua message
    // UPDATE se asal text ban jata hai.
    for (const file of [
      'src/features/student/screens/ChatScreen.tsx',
      'src/features/expert/screens/ExpertChatScreen.tsx',
    ]) {
      expect(read(file)).toContain("event: 'UPDATE'");
    }
  });

  it('pin local pakka hai, limit andar hai, number screen par nahi', () => {
    expect(MAX_CHAT_PINS).toBe(3);
    expect(sanitizeChatPins(['a', 'a', 'b', 'c', 'd', 5, ''])).toEqual(['a', 'b', 'c']);
    expect(sanitizeChatPins('kharab')).toEqual([]);
    expect(toggleChatPin(['a', 'b'], 'c')).toEqual({ kind: 'ok', next: ['a', 'b', 'c'] });
    expect(toggleChatPin(['a', 'b', 'c'], 'd')).toEqual({ kind: 'limit' });
    expect(toggleChatPin(['a', 'b', 'c'], 'b')).toEqual({ kind: 'ok', next: ['a', 'c'] });
    const hook = read('lib/useChatPins.ts');
    expect(hook).toContain('Unpin one chat first to pin this chat.');
    expect(hook).not.toContain('3 chats');
    // Account badalne par purani load naye account par nahi aati.
    expect(hook).toContain('ownerRef.current !== owner');
    for (const file of [
      'src/features/student/screens/MessagesScreen.tsx',
      'src/features/expert/screens/ConsultationScreen.tsx',
    ]) {
      expect(read(file)).toContain('useChatPins(');
      expect(read(file)).not.toContain('chatPins:${');
    }
  });
});
