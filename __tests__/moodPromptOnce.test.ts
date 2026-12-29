/**
 * Mood asked-once tests.
 * Supabase and AsyncStorage are mocked: no live data is touched.
 */
import * as fs from 'fs';
import * as path from 'path';

import {
  completedMoodScheduleKeys,
  moodSlotForEntryTime,
  promptableMoodSlot,
} from '@/lib/moodSafety';
import {
  moodPromptMarkerStorageKey,
  parseMoodPromptMarkers,
} from '@/lib/moodPromptState';

const mockStore = new Map<string, string>();

jest.mock('@react-native-async-storage/async-storage', () => ({
  getItem: jest.fn(async (key: string) => mockStore.get(key) ?? null),
  setItem: jest.fn(async (key: string, value: string) => {
    mockStore.set(key, value);
  }),
}));

jest.mock('@/lib/supabase', () => ({
  supabase: { from: jest.fn() },
  SUPABASE_URL: 'https://example.supabase.co',
}));

const read = (rel: string) =>
  fs.readFileSync(path.join(process.cwd(), rel), 'utf8');

describe('mood asked once per slot', () => {
  it('maps entry times to their slot', () => {
    expect(moodSlotForEntryTime('08:16:00')?.scheduleKey).toBe('slot_1');
    expect(moodSlotForEntryTime('12:59')?.scheduleKey).toBe('slot_2');
    expect(moodSlotForEntryTime('07:59')).toBeNull();
    expect(moodSlotForEntryTime('21:00')).toBeNull();
    expect(moodSlotForEntryTime('bad')).toBeNull();
    expect(moodSlotForEntryTime(null)).toBeNull();
  });

  it('counts legacy unscheduled entries inside a slot as that slot done', () => {
    const done = completedMoodScheduleKeys([
      { schedule_key: '', entry_time: '08:16:00' },
      { schedule_key: null, entry_time: '18:05:00' },
      { schedule_key: 'slot_3', entry_time: '13:10:00' },
      { schedule_key: '', entry_time: '23:30:00' },
    ]);
    expect([...done].sort()).toEqual(['slot_1', 'slot_3', 'slot_5']);
    // 08:16 slot_1 done means no re-ask inside the grace hour.
    expect(promptableMoodSlot(new Date(2026, 11, 17, 8, 30), done)).toBeNull();
  });

  it('parses handled markers defensively and keys them per account', () => {
    expect(parseMoodPromptMarkers(null)).toEqual({});
    expect(parseMoodPromptMarkers('not json')).toEqual({});
    expect(parseMoodPromptMarkers(JSON.stringify({
      '2026-12-17': ['slot_1', 'slot_1', 'slot_99', 7],
      'bad-date': ['slot_2'],
      '2026-12-16': 'slot_3',
    }))).toEqual({ '2026-12-17': ['slot_1'] });
    expect(moodPromptMarkerStorageKey('user-a')).not.toBe(
      moodPromptMarkerStorageKey('user-b'),
    );
  });

  it('save updates the same slot row instead of inserting a duplicate', () => {
    const hook = read('src/features/mood/hooks/useMoodTracking.ts');
    expect(hook).toContain('updateExistingSlotEntry');
    expect(hook).toContain("code === '23505'");
    expect(hook).toContain("recordMoodSlotHandled(userId, entryDate, finalScheduleKey, 'done')");
  });

  it('delete handled mark; bahar-click pending, agli login phir', () => {
    const hook = read('src/features/mood/hooks/useMoodTracking.ts');
    expect(hook).toContain("recordMoodSlotHandled(userId, entryDate, scheduleKey, 'deleted')");
    expect(hook).not.toContain("recordMoodSlotHandled(userId, getTodayKey(), scheduleKey, 'skipped')");
    expect(hook).toContain('dismissedThisLogin');
    expect(hook).toContain('handledMoodScheduleKeys(userId, today)');
    const modal = read('components/student/MoodCheckInModal.tsx');
    expect(modal).not.toContain('Skip for now');
    expect(modal).toContain('onPress={resetAndClose}');
    for (const screen of [
      'src/features/student/screens/StudentHomeScreen.tsx',
      'src/features/expert/screens/ExpertHomeScreen.tsx',
    ]) {
      expect(read(screen)).toContain('dismissMoodPrompt');
    }
  });

  it('mood compulsory hai: net band par bhi, app khula rahe to agle slot par bhi', () => {
    const hook = read('src/features/mood/hooks/useMoodTracking.ts');
    expect(hook).toContain('readLocalMoodMarkers(userId, today)');
    expect(hook).not.toContain('Mood prompt check skipped');
    for (const screen of [
      'src/features/student/screens/StudentHomeScreen.tsx',
      'src/features/expert/screens/ExpertHomeScreen.tsx',
    ]) {
      const src = read(screen);
      expect(src).toContain('setInterval');
      expect(src).toContain('checkForMoodPrompt()');
    }
    // Slot ke beech login: 9 baje bhi, 10:59 par bhi poochha jayega.
    expect(promptableMoodSlot(new Date(2026, 11, 22, 9, 0), new Set())?.scheduleKey)
      .toBe('slot_1');
    expect(promptableMoodSlot(new Date(2026, 11, 22, 10, 59), new Set())?.scheduleKey)
      .toBe('slot_1');
    // Entry ho chuki ho to dobara kabhi nahi.
    expect(promptableMoodSlot(new Date(2026, 11, 22, 10, 59), new Set(['slot_1'])))
      .toBeNull();
  });

  it('message aur announcement notification app band par bhi jaate hain', () => {
    // Har chat raaste se message push jaata hai.
    expect(read('src/features/student/screens/ChatScreen.tsx'))
      .toContain('notifyNewMessage(contact, owner, data.id)');
    expect(read('src/features/expert/screens/ExpertChatScreen.tsx'))
      .toContain('notifyNewMessage(studentId, expertId, data.id)');
    // Announcement bante hi push jaata hai.
    expect(read('api/Notifications.ts'))
      .toContain("requestEventPush('announcement', String(data.id))");
    // Login par permission popup aur push token register hota hai.
    const home = read('lib/useHomeNotifications.ts');
    expect(home).toContain("requestPermission('notifications')");
    expect(home).toContain('registerForPushNotificationsAsync(userId)');
    // Server dono ke liye channel ke saath push bhejta hai.
    const fn = read('supabase/functions/send-push/index.ts');
    expect(fn).toContain("channelId = 'announcements'");
    expect(fn).toContain("channelId: 'messages'");
    expect(fn).toContain("priority: 'high'");
  });

  it('mood notification har slot par, app band ho tab bhi', () => {
    const service = read('lib/notificationService.ts');
    expect(service).toContain('ensureDailyMoodReminder');
    expect(service).toContain('SchedulableTriggerInputTypes.DAILY');
    const settings = read('lib/accountSettings.ts');
    expect(settings).toContain('REMINDER_HOURS = [8, 11, 14, 16, 18, 20]');
    // Login par schedule ho jata hai, har panel ke liye.
    expect(read('src/providers/AuthProvider.tsx')).toContain('ensureDailyMoodReminder(session.user.id)');
  });

  it('community nayi post notification aur tab badge number', () => {
    for (const file of [
      'src/features/community/hooks/useCommunity.ts',
      'src/features/student/screens/BuddyConnectScreen.tsx',
      'src/features/admin/hooks/useAdminCommunity.ts',
    ]) {
      expect(read(file)).toContain("requestEventPush('community_post', String(data.id))");
    }
    const fn = read('supabase/functions/send-push/index.ts');
    expect(fn).toContain("event.type === 'community_post'");
    expect(fn).toContain("channelId = 'community'");
    expect(fn).toContain("title = 'New community post'");
    const badge = read('lib/useCommunityBadge.ts');
    expect(badge).toContain("from('community_post')");
    expect(badge).toContain('markCommunitySeen');
    for (const screen of [
      'src/features/student/screens/StudentHomeScreen.tsx',
      'src/features/expert/screens/ExpertHomeScreen.tsx',
    ]) {
      expect(read(screen)).toContain('badge: communityBadge');
    }
    // Admin me badge home ke Community Posts button par hai.
    expect(read('src/features/admin/screens/AdminHomeScreen.tsx'))
      .toContain('communityBadge={communityBadge}');
    expect(read('components/admin/AdminOverview.tsx'))
      .toContain('<UnreadBadge count={communityBadge} />');
  });

  it('migration enforces one entry per slot and server handled marks', () => {
    const sql = read('supabase/migrations/20261217_mood_slot_once.sql');
    expect(sql).toContain('mood_entries_one_per_slot');
    expect(sql).toContain('create unique index');
    expect(sql).toContain('mood_prompt_state');
    expect(sql).toContain('enable row level security');
  });
});
