import { readFileSync } from 'fs';
import { join } from 'path';

const student = readFileSync(
  join(__dirname, '..', 'src/features/student/screens/StudentSettingsScreen.tsx'),
  'utf8',
);
const expert = readFileSync(
  join(__dirname, '..', 'src/features/expert/screens/ExpertSettingsScreen.tsx'),
  'utf8',
);

describe('Settings cleanup (Varun, 20 Dec 2026)', () => {
  it('profile screen has no notification bell beside the title', () => {
    expect(student).not.toContain('Announcements on home');
  });

  it('keeps Notifications but drops Dark Mode and Language rows', () => {
    expect(student).toContain("'Notifications'");
    expect(student).not.toContain('Dark Mode');
    expect(student).not.toContain("'Language'");
    expect(expert).not.toContain('Dark Mode');
    expect(expert).not.toContain("'Language'");
  });

  it('replaces Emergency Contacts with Need Help and a question mark', () => {
    expect(student).not.toContain('Emergency Contacts');
    expect(student).toContain("row('help-circle-outline', 'Need Help?'");
    expect(student).toContain("router.push('/help' as never)");
    expect(expert).not.toContain('Emergency Contacts');
  });
});
