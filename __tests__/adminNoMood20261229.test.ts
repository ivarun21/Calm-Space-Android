import * as fs from 'fs';
import * as path from 'path';
const root = path.join(__dirname, '..');
const read = (rel: string) => fs.readFileSync(path.join(root, rel), 'utf8');

// Varun, 29 Dec 2026: Admin ka mood na poochha jaye, Admin Home
// par Mood tab na ho, Admin ki mood entry na ho.
describe('admin no mood 2026-12-29', () => {
  it('admin home par mood tab/calendar nahi', () => {
    const home = read('src/features/admin/screens/AdminHomeScreen.tsx');
    expect(home).not.toContain('MoodCalendar');
    expect(home).not.toContain('useMoodTracking');
    expect(home).not.toContain("'mood'");
    expect(home).toContain('moodReminders: false');
  });
  it('ADMIN type par prompt aur entry band', () => {
    const hook = read('src/features/mood/hooks/useMoodTracking.ts');
    expect(hook).toContain("moodDisabled = (userType ?? '').toUpperCase() === 'ADMIN'");
    expect(hook).toContain('if (!userId || moodDisabled) return false;');
    expect(hook).toContain('if (moodDisabled) return false;');
  });
  it('asal admin account role-switch me bhi mood nahi', () => {
    expect(read('src/features/student/screens/StudentHomeScreen.tsx'))
      .toContain("isAdminAccountEmail(session?.user.email) ? 'ADMIN'");
    expect(read('src/features/expert/screens/ExpertHomeScreen.tsx'))
      .toContain("isAdminAccountEmail(session?.user.email) ? 'ADMIN'");
  });
  it('admin account par mood reminder cancel, schedule nahi', () => {
    const auth = read('src/providers/AuthProvider.tsx');
    expect(auth).toContain('cancelDailyMoodReminder(session.user.id)');
    const home = read('lib/useHomeNotifications.ts');
    expect(home).toContain('moodReminders ? ensureDailyMoodReminder');
  });
});
