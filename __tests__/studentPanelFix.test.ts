import * as fs from 'fs';
import * as path from 'path';

// 21 Dec Student panel deep scan ki raksha: koi screen loading ya
// khaali list par chup-chaap na atke, error par Retry dikhe, Admin
// normal user ko Support Team dikhe, journal save par sync flush ho.
const root = path.join(__dirname, '..');
const read = (rel: string) => fs.readFileSync(path.join(root, rel), 'utf8');

describe('student panel fix 2026-12-21', () => {
  it('mood save timeout ke saath hai, modal band ho sakta hai', () => {
    expect(read('src/features/mood/hooks/useMoodTracking.ts'))
      .toContain('withNetworkTimeout');
    expect(read('components/student/MoodCheckInModal.tsx'))
      .not.toContain('Skip for now');
  });

  it('announcement mein admin Support Team dikhta hai', () => {
    expect(read('components/student/AnnouncementsCard.tsx'))
      .toContain("item.sender_type === 'ADMIN' ? 'Support Team'");
  });

  it('session history error par khaali list ka jhooth nahi', () => {
    expect(read('src/features/student/hooks/useSessionHistory.ts'))
      .toContain('historyError');
    expect(read('components/student/SessionHistoryItem.tsx'))
      .toContain('Waiting for approval');
  });

  it('booking search-empty aur directory error alag dikhte hain', () => {
    const modal = read('components/student/modals/BookingModal.tsx');
    expect(modal).toContain('No one matches');
    expect(modal).not.toContain('Go to My Sessions');
  });

  it('settings Need Help? aur safe profile', () => {
    const settings = read('src/features/student/screens/StudentSettingsScreen.tsx');
    expect(settings).toContain('Need Help?');
    expect(settings).toContain('safeProfile');
  });

  it('messages delete label sachha hai, comments loading spinner nahi dikhta', () => {
    expect(read('src/features/student/screens/MessagesScreen.tsx'))
      .toContain('onLongPress={() => startSelecting(item.sender_id)}');
    expect(read('src/features/student/screens/MessagesScreen.tsx'))
      .not.toContain('Hide Chats');
    expect(read('src/features/student/screens/BuddyConnectScreen.tsx'))
      .not.toContain('Loading comments');
  });

  it('doodle technical shabd nahi, focus rang padha jata hai', () => {
    const doodle = read('src/features/student/screens/DoodleScreen.tsx');
    expect(doodle).not.toContain('Expo Go');
    expect(read('src/features/toolkit/screens/toolkit-focus.tsx'))
      .toContain('#B8860B');
  });
});
