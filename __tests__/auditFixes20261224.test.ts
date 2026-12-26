import * as fs from 'fs';
import * as path from 'path';
import { REMINDER_HOURS } from '@/lib/accountSettings';
import { MOOD_TIME_SLOTS } from '@/lib/moodSafety';
import {
  flushQueuedMoods, isValidQueuedMood, queueMood, readQueuedMoods,
} from '@/lib/offlineMoodQueue';
import {
  peekCachedMessages, saveCachedMessages,
} from '@/lib/chatMessageCache';
import {
  isCommunityOpen, setCommunityOpen,
} from '@/lib/useCommunityBadge';

jest.mock('@react-native-async-storage/async-storage', () => {
  const store = new Map<string, string>();
  return {
    __esModule: true,
    default: {
      getItem: jest.fn(async (key: string) => store.get(key) ?? null),
      setItem: jest.fn(async (key: string, value: string) => {
        store.set(key, value);
      }),
      removeItem: jest.fn(async (key: string) => { store.delete(key); }),
      getAllKeys: jest.fn(async () => [...store.keys()]),
      multiRemove: jest.fn(async (keys: string[]) => {
        keys.forEach((key) => store.delete(key));
      }),
      __store: store,
    },
  };
});

jest.mock('@/lib/supabase', () => ({
  supabase: {
    from: jest.fn(),
    channel: jest.fn(),
    removeChannel: jest.fn(),
  },
}));

const read = (rel: string) =>
  fs.readFileSync(path.join(__dirname, '..', rel), 'utf8');

describe('audit fixes 24 Dec 2026', () => {
  it('1. Home tab dismissTo se ek hi Home, Peer embedded me apni bar nahi', () => {
    const bar = read('components/PanelTabBar.tsx');
    expect(bar).toContain('router.dismissTo(href as never)');
    const buddy = read('src/features/student/screens/BuddyConnectScreen.tsx');
    expect(buddy).toContain("router.dismissTo('/student/student-home?tab=home'");
    expect(buddy).not.toContain("router.replace('/student/student-home?tab=");
    const peer = read('src/features/student/screens/PeerScreen.tsx');
    expect(peer).toContain('embedded = false');
    expect(peer).toContain('{!embedded && (');
    expect(read('src/features/student/screens/StudentHomeScreen.tsx'))
      .toContain('<PeerScreen embedded />');
  });

  it('2. React Query retry bandha hai, infinite nahi', () => {
    const provider = read('src/providers/QueryProvider.tsx');
    expect(provider).toContain('retry: 2');
    expect(provider).not.toContain('retry: true');
  });

  it('3. unlock promise turant register, derive delay andar', () => {
    const login = read('src/features/auth/screens/LoginScreen.tsx');
    expect(login).toContain('beforeDerive');
    expect(login).toContain('setTimeout(resolve, 100)');
    expect(login).not.toContain('}, 100);');
    const register = read('src/features/auth/screens/StudentRegisterScreen.tsx');
    expect(register).toContain('beforeDerive: () => profileReady');
    const priv = read('lib/privateData.ts');
    expect(priv).toContain('unlockGeneration');
    expect(priv).toContain('recoveryNeededKey(userId)');
    // unlock-settled par chat/inbox/consultation reload
    for (const file of [
      'src/features/student/screens/ChatScreen.tsx',
      'src/features/expert/screens/ExpertChatScreen.tsx',
      'src/features/student/screens/MessagesScreen.tsx',
      'src/features/expert/screens/ConsultationScreen.tsx',
    ]) {
      expect(read(file)).toContain('onPrivateKeyUnlockSettled');
    }
    // Private preview inbox cache me nahi
    expect(read('src/features/student/screens/MessagesScreen.tsx'))
      .toContain('hasPrivatePreview');
    expect(read('src/features/expert/screens/ConsultationScreen.tsx'))
      .toContain('isLockedText(item.message)');
  });

  it('3b. Private message chat cache me save nahi hota', () => {
    const base = {
      sender_id: 'me', receiver_id: 'other', sender_name: 'Me',
      sender_type: 'STUDENT', is_read: true, reply_to: null,
      created_at: new Date().toISOString(),
    };
    saveCachedMessages('me', 'other', [
      { ...base, id: '1', message: 'Private' } as never,
      { ...base, id: '2', message: 'asal text' } as never,
    ]);
    const cached = peekCachedMessages('me', 'other');
    expect(cached.map((m) => m.message)).toEqual(['asal text']);
  });

  it('4. PIN clear se pehle profile gate mount nahi, gates key=userId', () => {
    const layout = read('app/_layout.tsx');
    expect(layout).toContain('pinClearUserId === userId');
    expect(layout).toContain('key={`profile-${userId}`}');
    expect(layout).toContain('key={`pin-${userId}`}');
    const gate = read('components/RecoveryPinGate.tsx');
    expect(gate).toContain('waitForUnlock');
    expect(gate).toContain('onClearChange');
  });

  it('5. logout guard, timeouts, signOut ke baad hi local clear, busy state', () => {
    const logout = read('lib/sessionLogout.ts');
    expect(logout).toContain('logoutInFlight');
    expect(logout).toContain('withNetworkTimeout');
    expect(logout.indexOf('supabase.auth.signOut()'))
      .toBeLessThan(logout.indexOf('clearLocalAccountData(userId, [], true)', logout.indexOf('supabase.auth.signOut()')));
    for (const file of [
      'src/features/student/screens/StudentSettingsScreen.tsx',
      'src/features/expert/screens/ExpertSettingsScreen.tsx',
      'src/features/admin/screens/AdminSettingsScreen.tsx',
    ]) {
      const screen = read(file);
      expect(screen).toContain('loggingOut');
      expect(screen).toContain('Logging out...');
    }
  });

  it('6. mood reminder lock/dedupe, expert duplicate notification nahi, hours slot ke andar', () => {
    const notif = read('lib/notificationService.ts');
    expect(notif).toContain('moodReminderInFlight');
    expect(notif).toContain('moodScheduled');
    const consult = read('src/features/expert/screens/ConsultationScreen.tsx');
    expect(consult).not.toContain('sendLocalNotification');
    // Varun ke bole hours (8,11,2,4,6,8) har ek apne slot ke andar hai.
    expect([...REMINDER_HOURS]).toEqual([8, 11, 14, 16, 18, 20]);
    REMINDER_HOURS.forEach((hour, index) => {
      const slot = MOOD_TIME_SLOTS[index];
      expect(hour).toBeGreaterThanOrEqual(slot.start);
      expect(hour).toBeLessThan(slot.end);
    });
  });

  it('7. community khula ho to badge nahi badhta, generation guard, server created_at', () => {
    setCommunityOpen('badge-user', true);
    expect(isCommunityOpen('badge-user')).toBe(true);
    setCommunityOpen('badge-user', true);
    setCommunityOpen('badge-user', false);
    expect(isCommunityOpen('badge-user')).toBe(true);
    setCommunityOpen('badge-user', false);
    expect(isCommunityOpen('badge-user')).toBe(false);

    const badge = read('lib/useCommunityBadge.ts');
    expect(badge).toContain('generationRef');
    expect(badge).toContain('isCommunityOpen(owner)');
    for (const file of [
      'src/features/community/hooks/useCommunity.ts',
      'src/features/student/screens/BuddyConnectScreen.tsx',
      'src/features/admin/hooks/useAdminCommunity.ts',
    ]) {
      const src = read(file);
      const insertAt = src.indexOf("from('community_post').insert");
      const insertBlock = src.slice(insertAt, insertAt + 420);
      expect(insertBlock).not.toContain('created_at:');
      expect(src).toContain("select('id, profile_id, created_at')".slice(0, 12));
    }
  });

  it('8. mood offline handled-mark, prompt stale guard, poison queue skip', async () => {
    const mood = read('src/features/mood/hooks/useMoodTracking.ts');
    expect(mood).toContain('promptCheckSeq');
    expect(mood).toContain('queuedSlots');
    // offline queue + saveError queue dono par handled mark
    expect(mood.split("recordMoodSlotHandled(\n            userId, moodEntry.entry_date").length)
      .toBeGreaterThan(2);

    const good = {
      emoji: '😄', label: 'Happy', entryDate: '2026-12-24',
      entryTime: '09:00:00', scheduledLabel: 'Morning (8-11 AM)',
      scheduleKey: 'slot_1', notes: null, userType: 'STUDENT',
    };
    expect(isValidQueuedMood(good)).toBe(true);
    expect(isValidQueuedMood({ ...good, entryDate: 'kharab' })).toBe(false);
    expect(isValidQueuedMood(null)).toBe(false);
    expect(isValidQueuedMood({ emoji: '😄' })).toBe(false);

    await queueMood('poison-user', good);
    await queueMood('poison-user', {
      ...good, scheduleKey: 'slot_2', entryTime: '12:00:00',
    });
    // Pehli entry fail ho to dusri phir bhi jaati hai.
    const sent = await flushQueuedMoods('poison-user', async (item) =>
      item.scheduleKey !== 'slot_1');
    expect(sent).toBe(1);
    const left = await readQueuedMoods('poison-user');
    expect(left.map((item) => item.scheduleKey)).toEqual(['slot_1']);
  });

  it('9. pull-refresh spinner nahi, update cache save par', () => {
    for (const file of [
      'src/features/student/screens/StudentSettingsScreen.tsx',
      'src/features/expert/screens/ExpertSettingsScreen.tsx',
      'src/features/admin/screens/AdminSettingsScreen.tsx',
    ]) {
      expect(read(file)).not.toContain('RefreshControl');
      expect(read(file)).not.toContain('useAppRefresh');
    }
    const update = read('lib/appUpdate.ts');
    const saveAt = update.indexOf('export async function saveAppVersionConfig');
    expect(update.slice(saveAt)).toContain('await cacheAppVersionConfig(saved);');
  });

  it('10. community getUser nahi, student maxPages, poll focus-gated', () => {
    expect(read('src/features/community/hooks/useCommunity.ts'))
      .not.toContain('auth.getUser()');
    const buddy = read('src/features/student/screens/BuddyConnectScreen.tsx');
    expect(buddy).not.toContain('auth.getUser()');
    expect(buddy).toContain('maxPages: FEED_MAX_PAGES');
    expect(buddy).toContain('useFocusEffect(useCallback(() => {');
    const expertTab = read('components/expert/ExpertCommunityTab.tsx');
    expect(expertTab).toContain('if (!currentUserId || !active) return;');
    expect(read('src/features/expert/screens/ExpertHomeScreen.tsx'))
      .toContain("active={activeTab === 'community'}");
  });
});
