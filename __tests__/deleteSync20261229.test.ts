import * as fs from 'fs';
import { mergeChatClearCutoffs } from '../lib/chatClearSync';
import { filterDeletedMessages, mergeDeletedMessageIds, parseDeletedMessageIds } from '../lib/messageDeleteSync';
import { mergeJournalEntries, mergeGratitudeEntries } from '../lib/journalSync';
jest.mock('@react-native-async-storage/async-storage', () => ({
  getAllKeys: jest.fn(async () => []), multiGet: jest.fn(async () => []),
  multiSet: jest.fn(async () => {}), getItem: jest.fn(async () => null),
  setItem: jest.fn(async () => {}),
}));
jest.mock('../lib/supabase', () => ({ supabase: { from: jest.fn() } }));
jest.mock('../lib/ensureSession', () => ({ ensureSession: jest.fn(async () => null) }));
describe('delete sync sab device', () => {
  it('chat cutoff naya wala jeet-ta hai', () => {
    expect(mergeChatClearCutoffs(new Map([['a', 10]]), new Map([['a', 20], ['b', 5]])))
      .toEqual(new Map([['a', 20], ['b', 5]]));
  });
  it('dusre phone delete journal wapas nahi aata', () => {
    const local = [{ date: '2026-12-28', text: 'purana', updatedAt: '2026-12-28T10:00:00Z' }];
    expect(mergeJournalEntries(local, [], { '2026-12-28': '2026-12-28T10:00:00Z' })).toEqual([]);
    const edited = [{ ...local[0], text: 'naya', updatedAt: '2026-12-29T10:00:00Z' }];
    expect(mergeJournalEntries(edited, [], { '2026-12-28': '2026-12-28T10:00:00Z' })).toHaveLength(1);
  });
  it('gratitude delete wapas nahi aata', () => {
    const local = [{ id: 'g', date: '2026-12-28', items: ['x'], timestamp: '2026-12-28T10:00:00Z' }];
    expect(mergeGratitudeEntries(local, [], { '2026-12-28': '2026-12-28T10:00:00Z' })).toEqual([]);
  });
  it('sab panel chat clear account sync use karte hain', () => {
    for (const f of ['src/features/student/screens/MessagesScreen.tsx',
      'src/features/student/screens/ChatScreen.tsx',
      'src/features/expert/screens/ConsultationScreen.tsx',
      'src/features/expert/screens/ExpertChatScreen.tsx']) {
      expect(fs.readFileSync(f, 'utf8')).toContain('chatClearSync');
    }
    expect(fs.readFileSync('supabase/migrations/20261229_chat_clears_delete_sync.sql', 'utf8'))
      .toContain('chat_clears_own');
  });
  it('ek message delete sab device sync: tombstone merge/filter', () => {
    const merged = mergeDeletedMessageIds(new Set(['m1']), new Set(['m2', 'm3']));
    expect([...merged].sort()).toEqual(['m1', 'm2', 'm3']);
    expect(filterDeletedMessages([{ id: 'm1' }, { id: 'm4' }], merged))
      .toEqual([{ id: 'm4' }]);
    expect(parseDeletedMessageIds('["m1", 5, ""]')).toEqual(new Set(['m1']));
    expect(parseDeletedMessageIds('kharab')).toEqual(new Set());
  });
  it('sab panel message delete sync + realtime use karte hain', () => {
    for (const f of ['src/features/student/screens/MessagesScreen.tsx',
      'src/features/student/screens/ChatScreen.tsx',
      'src/features/expert/screens/ConsultationScreen.tsx',
      'src/features/expert/screens/ExpertChatScreen.tsx']) {
      const text = fs.readFileSync(f, 'utf8');
      expect(text).toContain('messageDeleteSync');
      expect(text).toContain('message_deletes');
    }
    expect(fs.readFileSync('supabase/migrations/20261229_message_deletes_sync.sql', 'utf8'))
      .toContain('message_deletes_own');
    // Server error chup nahi: chat clear push error check karta hai.
    expect(fs.readFileSync('lib/chatClearSync.ts', 'utf8')).toContain('if (!error) return true');
  });
});
