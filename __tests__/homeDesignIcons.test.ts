import * as fs from 'fs';
import * as path from 'path';

const src = fs.readFileSync(
  path.join(__dirname, '..', 'src/features/student/screens/StudentHomeScreen.tsx'),
  'utf8',
);

describe('home design (Varun Evening Calm screenshot, 19 Dec)', () => {
  it('tab bar is a light pill with plain real icons, Home active blue', () => {
    expect(src).toContain("icon: 'home'");
    expect(src).toContain("icon: 'bar-chart'");
    expect(src).toContain("icon: 'people'");
    expect(src).toContain("icon: 'settings-outline'");
    expect(src).toContain("tabBar: '#F6F4FD'");
    // Bar ab shared GlassTabBar hai: sliding bubble active tab ke
    // peeche, icon plain (koi circle background nahi), active blue
    expect(src).not.toContain('<GlassTabBar');
    const bar = fs.readFileSync(
      path.join(__dirname, '..', 'components/GlassTabBar.tsx'), 'utf8');
    expect(bar).toContain('styles.bubble');
    expect(bar).toContain("color={selected ? '#2E6BD8' : '#6E6A85'}");
    expect(bar).toContain('rgba(246,244,253,0.55)');
  });

  it('header shows real date, time-based Calm heading and real streak only', () => {
    expect(src).toContain('todayLabel()');
    // Greeting shared lib me hai (student + expert ek hi).
    const greeting = fs.readFileSync(
      path.join(__dirname, '..', 'lib/greeting.ts'), 'utf8');
    expect(greeting).toContain("'Evening Calm'");
    expect(src).toContain('Take a gentle breath and check in with yourself.');
    expect(src).toContain('moodStreak(dailyMoodEntries)');
    expect(src).toContain('streak >= 2');
    expect(src).not.toContain('5-Day Streak');
  });

  it('streak pill sits below the date and the date icon follows the time', () => {
    // Date wali row mein sirf date + profile; streak uske neeche,
    // taaki pill date ko kaate nahi
    expect(src.indexOf('{todayLabel()}')).toBeLessThan(src.indexOf('-Day Streak'));
    expect(src.indexOf('-Day Streak')).toBeLessThan(src.indexOf('{getGreeting()}'));
    expect(src).toContain("alignSelf: 'flex-start'");
    expect(src).toContain('adjustsFontSizeToFit');
    // Subah ugta suraj, din suraj, shaam doobta suraj, raat moon
    // (icon logic shared lib/greeting me hai)
    const greeting = fs.readFileSync(
      path.join(__dirname, '..', 'lib/greeting.ts'), 'utf8');
    expect(greeting).toContain("'weather-sunset-up'");
    expect(greeting).toContain("'weather-sunny'");
    expect(greeting).toContain("'weather-sunset-down'");
    expect(greeting).toContain("'weather-night'");
    expect(src).not.toContain('name="moon"');
  });

  it('check-in faces use new labels on the same saved mood values', () => {
    for (const label of ['Stressed', 'Restless', 'Neutral', 'Calm', 'Joyful']) {
      expect(src).toContain(`label: '${label}'`);
    }
    expect(src).toContain('Daily Check-in');
    expect(src).toContain('How is your heart feeling right now?');
  });

  it('Breathe, Journal (not Reflect) and Create cards render', () => {
    expect(src).toContain('<WindIcon />');
    expect(src).toContain('Start Session');
    expect(src).toContain('<JournalIcon />');
    expect(src).toContain('Write your thoughts');
    expect(src).toContain("router.push('/student/journal'");
    expect(src).not.toContain('Reflect');
    expect(src).toContain('<CreateIcon />');
    expect(src).toContain('Doodle & unwind');
  });

  it('below buttons, peer tile, announcements and profile stay on home', () => {
    for (const label of ['Toolkit', 'CALM Support', 'Support', 'Messages']) {
      expect(src).toContain(`label="${label}"`);
    }
    expect(src).toContain('<AnnouncementsCard');
    expect(src).toContain("profile?.type === 'PEER'");
    expect(src).toContain('Profile and settings');
    expect(src).toContain('<MoodCheckInModal');
    expect(src).toContain('<ToolkitModal');
    expect(src).toContain('<PermissionRationaleModal');
  });
});
